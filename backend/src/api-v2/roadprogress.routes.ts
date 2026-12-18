import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAuth } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/rbac.middleware";
import { prisma } from "../lib/prisma";
import { logAudit } from "../utils/audit";
import { moduleAutorise, modulesAutorisesDe } from "../lib/access";
import { filtreRegion, regionsVisibles } from "../territoire/territoire.lecture";
import { perimetreObservations } from "./observations.routes";
import { perimetreDefauts } from "./defauts.routes";
import { verdictDelegation } from "../governance/delegation.service";
import { validationPermise, EXPLICATIONS as EXPLICATIONS_VALIDATION } from "../governance/validation";
import { activiteDocumentable, EXPLICATIONS as EXPLICATIONS_ACTIVITE } from "../roadprogress/activites.regles";
import {
  EXPLICATIONS as EXPLICATIONS_PRESENTATION,
  peutCreerPresentation,
  peutModifierPresentation,
  perimetrePresentations,
} from "../roadprogress/presentations.regles";

/**
 * `/api/v2/roadprogress` -- la surface de lecture du visualiseur, et les presentations
 * qui sont SA seule donnee propre.
 *
 * UN AGRÉGATEUR, PAS UN SECOND REGISTRE
 *
 * Le Lot 0 (docs/reports/ROADPROGRESS-LOT-00-RAPPORT.md, section 7) a fixe la regle :
 * ce routeur ne cree aucune donnee metier, il recompose celles des modules sources --
 * chantiers, sections, activites documentees, observations, photos, ordres de travaux,
 * missions. Il n'y a donc PAS de cle de module « roadprogress » : chaque objet servi
 * porte le controle d'accet de son module source, recalculé ici comme le ferait sa
 * propre route. La leçon de /api/search (deux implémentations, l'une sans garde) est
 * consignée dans lib/access.ts ; ce routeur n'en est pas une troisième.
 *
 * CE QU'IL NE SERVIRA JAMAIS
 *
 * Aucun champ financier, même masqué : pas d'entreprise, pas de bailleur, pas de
 * montant, pas de numéro de contrat. Le visualiseur montre où, quoi et quand -- le
 * combien-ça-coûte vit dans les marchés (DigitalRoad pour la certification), et les
 * listes `select` ci-dessous ne peuvent pas renvoyer ce qu'elles ne demandent pas.
 *
 * AUCUN POURCENTAGE GLOBAL N'EST CALCULÉ ICI
 *
 * Les indicateurs du portefeuille comptent des OBJETS DOCUMENTÉS (projets géoréférencés,
 * sections en vigueur, photos disponibles). Aucun n'est un avancement : couverture
 * documentaire, avancement physique et avancement financier ne se confondent pas
 * (cahier v1.1, section 21), et la méthode de chaque indicateur est servie AVEC lui.
 */
export const roadprogressV2Router = Router();

// ===================== SCHÉMAS =====================

const vueSchema = z.object({
  centre: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]),
  zoom: z.number().min(3).max(20),
  dateReference: z.string().datetime().nullish(),
  couches: z
    .object({
      chantiers: z.boolean().optional(),
      sections: z.boolean().optional(),
      activites: z.boolean().optional(),
      ouvrages: z.boolean().optional(),
      voirieLocale: z.boolean().optional(),
      reseauxConcessionnaires: z.boolean().optional(),
      medias: z.boolean().optional(),
      observations: z.boolean().optional(),
    })
    .optional(),
  selection: z
    .object({
      type: z.enum(["chantier", "section", "ouvrage", "troncon"]),
      id: z.string().min(1),
    })
    .nullish(),
  mediaId: z.string().nullish(),
}).strict();

/** Champs du chantier que le visualiseur a le droit de montrer. Aucun champ financier. */
const CHAMPS_PROJET = {
  id: true,
  intitule: true,
  regionId: true,
  tronconId: true,
  pkDebut: true,
  pkFin: true,
  avancementPct: true,
  statut: true,
  statutLocalisation: true,
  statutValidation: true,
  dateDebutPrevue: true,
  dateFinPrevue: true,
  dateDebutReelle: true,
  dateFinReelle: true,
} as const;

// ===================== PERIMETRE TERRITORIAL =====================

/**
 * Le compte ne voit que ses regions -- la meme regle que le module chantiers (v1) :
 * la liste et la carte y filtrent par `regionsVisibles`, et /stats y refuse tout total
 * national a un compte regional. L'agregateur rouvre les MEMES chantiers : il ne peut
 * pas les rouvrir plus largement que la route qui les possede.
 */
async function fragmentChantiersVisibles(user: { id: string; role: string }): Promise<Record<string, unknown>> {
  const regions = await regionsVisibles(user);
  return regions === null ? {} : { regionId: { in: [...regions] } };
}

/**
 * Predicat SQL brut equivalent du fragment Prisma : `Prisma.empty` pour un compte
 * national, `AND <colonne> IN (...)` pour un compte regional. Le nom de colonne vient
 * du code appelant (jamais de la requete) et doit etre INLINE -- une simple
 * interpolation en ferait un PARAMETRE (`AND $1 IN (...)`, toujours faux) : Prisma.raw.
 * Un perimetre vide ne peut rien matcher : `AND 1=0`, pas un IN () invalide.
 */
function predicatSqlRegions(regions: readonly number[] | null, colonne: string) {
  if (regions === null) return Prisma.empty;
  if (regions.length === 0) return Prisma.sql` AND 1=0`;
  return Prisma.sql` AND ${Prisma.raw(colonne)} IN (${Prisma.join([...regions])})`;
}

// ===================== PORTEFEUILLE =====================

/**
 * @openapi
 * /api/v2/roadprogress/portefeuille:
 *   get:
 *     summary: Indicateurs du portefeuille, chacun avec sa methode
 *     description: >
 *       Compte des objets documentes, jamais un avancement. La methode de chaque
 *       indicateur est servie avec lui : un chiffre sans formule ne se discute pas.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/portefeuille", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const regions = await regionsVisibles(user);
    const surChantiers = predicatSqlRegions(regions, `c."regionId"`);
    const surOuvrages = predicatSqlRegions(regions, `o."regionId"`);
    const chiffres = await prisma.$queryRaw<
      Array<{
        projetsReferences: number;
        projetsCartographies: number;
        projetsAvecSections: number;
        activitesDocumentees: number;
        ouvragesReferences: number;
        projetsAvecHistorique: number;
      }>
    >(Prisma.sql`
      SELECT
        (SELECT count(*) FROM chantiers c WHERE c."deletedAt" IS NULL${surChantiers})::int AS "projetsReferences",
        (SELECT count(*) FROM chantiers c WHERE c."deletedAt" IS NULL AND c.geom IS NOT NULL${surChantiers})::int AS "projetsCartographies",
        (SELECT count(DISTINCT cs."chantierId") FROM chantier_sections cs JOIN chantiers c ON c.id = cs."chantierId" WHERE cs."retireLe" IS NULL${surChantiers})::int AS "projetsAvecSections",
        (SELECT count(*) FROM activites_chantier a JOIN chantiers c ON c.id = a."chantierId" WHERE a."deletedAt" IS NULL${surChantiers})::int AS "activitesDocumentees",
        (SELECT count(*) FROM ouvrages o WHERE o."deletedAt" IS NULL${surOuvrages})::int AS "ouvragesReferences",
        (SELECT count(*) FROM chantiers c
          WHERE c."deletedAt" IS NULL${surChantiers}
            AND (EXISTS (SELECT 1 FROM observations o
                          WHERE o."chantierId" = c.id AND o."deletedAt" IS NULL)
              OR EXISTS (SELECT 1 FROM activites_chantier a
                          WHERE a."chantierId" = c.id AND a."deletedAt" IS NULL)))::int AS "projetsAvecHistorique"
    `);

    // Les photos comptees sont celles que le compte peut CONSULTER : meme perimetre que
    // les routes qui les listent (observations, defauts), et le module pour les OT. Un
    // compte regional ne voit pas la couverture documentaire du pays.
    const [perimetreObs, perimetreDefs, perimetreOt] = await Promise.all([
      perimetreObservations(user),
      perimetreDefauts(user),
      filtreRegion(user),
    ]);
    const modules = await modulesAutorisesDe(user);
    const [photosObservations, photosDefauts, photosOrdresTravaux] = await Promise.all([
      prisma.mediaObservation.count({ where: { observation: { deletedAt: null, ...perimetreObs } } }),
      prisma.mediaDefaut.count({ where: { defaut: { deletedAt: null, ...perimetreDefs } } }),
      moduleAutorise(modules, "ordres-travaux")
        ? prisma.otPhoto.count({ where: { deletedAt: null, ot: { deletedAt: null, ...perimetreOt } } })
        : Promise.resolve(null),
    ]);

    const c = chiffres[0];
    return res.json({
      indicateurs: {
        projetsReferences: c.projetsReferences,
        projetsCartographies: c.projetsCartographies,
        projetsAvecSections: c.projetsAvecSections,
        activitesDocumentees: c.activitesDocumentees,
        ouvragesReferences: c.ouvragesReferences,
        mediasDisponibles: photosObservations + photosDefauts + (photosOrdresTravaux ?? 0),
        projetsAvecHistorique: c.projetsAvecHistorique,
      },
      methodes: {
        projetsReferences: "Chantiers non supprimés logiquement, dans les régions visibles de votre compte.",
        projetsCartographies: "Chantiers non supprimés, dans les régions visibles de votre compte, dont la géométrie est posée (validation d'une proposition de localisation).",
        projetsAvecSections: "Chantiers visibles portant au moins un lien de section en vigueur (chantier_sections non retiré).",
        activitesDocumentees: "Lignes d'activités non supprimées des chantiers visibles, tous statuts de validation — documenté n'est pas validé.",
        ouvragesReferences: "Ouvrages non supprimés du référentiel, dans les régions visibles de votre compte.",
        mediasDisponibles:
          "Photos que votre compte peut consulter : périmètre d'observations + périmètre de défauts + (si le module ordres de travaux vous est ouvert) photos d'ordres de travaux. Sans ce module, ses photos ne sont pas comptées. Le nombre de médias n'est pas un avancement.",
        projetsAvecHistorique: "Chantiers visibles portant au moins une observation non supprimée OU une activité documentée : ceux qu'on peut relire dans le temps.",
      },
      avertissement:
        "Aucun de ces indicateurs n'est un avancement physique ou financier : ils mesurent la couverture documentaire (cahier des charges v1.1, section 21).",
    });
  } catch (err) {
    return next(err);
  }
});

// ===================== PROJETS (CHANTIERS) =====================

/**
 * @openapi
 * /api/v2/roadprogress/projets:
 *   get:
 *     summary: Liste des chantiers visualisables, sans aucun champ financier
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const q = z
      .object({
        regionId: z.coerce.number().int().optional(),
        statut: z.enum(["PLANIFIE", "EN_COURS", "SUSPENDU", "TERMINE"]).optional(),
        limite: z.coerce.number().int().min(1).max(200).optional(),
        curseur: z.string().uuid().optional(),
      })
      .parse(req.query);

    // Le filtre de requete ne peut pas ELARGIR le perimetre du compte. Meme colonne
    // pour les deux : un objet literal a ecrasement de cle ne convient pas -- l'IntFilter
    // Prisma cumule `equals` (requete) et `in` (perimetre), qui s'intersectent en SQL.
    const regions = await regionsVisibles(user);
    const regionId: { equals?: number; in?: number[] } = {};
    if (q.regionId !== undefined) regionId.equals = q.regionId;
    if (regions !== null) regionId.in = [...regions];

    const chantiers = await prisma.chantier.findMany({
      where: {
        deletedAt: null,
        ...(q.statut ? { statut: q.statut } : {}),
        ...(Object.keys(regionId).length > 0 ? { regionId } : {}),
      },
      select: CHAMPS_PROJET,
      orderBy: { createdAt: "desc" },
      take: q.limite ?? 50,
      ...(q.curseur ? { cursor: { id: q.curseur }, skip: 1 } : {}),
    });

    // geom est une colonne Unsupported : sa PRESENCE se demande en SQL brut, jamais sa
    // valeur. Le visualiseur n'a pas besoin de la géométrie dans la liste -- il a besoin
    // de savoir si elle existe.
    const avecGeom = new Set(
      chantiers.length > 0
        ? (
            await prisma.$queryRaw<{ id: string }[]>(
              Prisma.sql`SELECT id FROM chantiers WHERE geom IS NOT NULL AND id IN (${Prisma.join(chantiers.map((c) => c.id))})`,
            )
          ).map((r) => r.id)
        : [],
    );

    const projets = chantiers.map((c) => ({
      ...c,
      cartographie: avecGeom.has(c.id),
    }));

    return res.json({
      projets,
      curseurSuivant: chantiers.length === (q.limite ?? 50) ? chantiers.at(-1)?.id : null,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/projets/geo:
 *   get:
 *     summary: Les traces des projets georeferences, en GeoJSON sans champ financier
 *     description: >
 *       Le contrat du visualiseur : la meme carte que /api/chantiers/geo v1, sans
 *       aucun des champs financiers -- ils ne sont pas demandes, donc pas servis.
 *       Le client du module n'a plus a consulter le v1.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets/geo", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const q = z.object({ regionId: z.coerce.number().int().optional() }).parse(req.query);
    // Meme perimetre que la liste : la carte ne peut pas montrer un chantier que la
    // liste refuserait, et inversement.
    const surChantiers = predicatSqlRegions(await regionsVisibles(user), `c."regionId"`);
    const lignes = await prisma.$queryRaw<
      Array<{ id: string; intitule: string; statut: string; avancementPct: number; statutValidation: string | null; geometry: string | null }>
    >(Prisma.sql`
      SELECT c.id, c.intitule, c.statut::text AS statut, c."avancementPct", c."statutValidation"::text AS "statutValidation",
             ST_AsGeoJSON(c.geom) AS geometry
        FROM chantiers c
       WHERE c."deletedAt" IS NULL AND c.geom IS NOT NULL
       ${q.regionId ? Prisma.sql`AND c."regionId" = ${q.regionId}` : Prisma.empty}
       ${surChantiers}
    `);
    return res.json({
      type: "FeatureCollection",
      features: lignes
        .filter((l) => l.geometry)
        .map((l) => ({
          type: "Feature" as const,
          properties: {
            id: l.id,
            intitule: l.intitule,
            statut: l.statut,
            avancementPct: l.avancementPct,
            statutValidation: l.statutValidation,
          },
          geometry: JSON.parse(l.geometry!),
        })),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/projets/{id}:
 *   get:
 *     summary: Fiche de consultation d'un chantier, ses sections et ses activites
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets/:id", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    // Un chantier hors des regions du compte est introuvable pour lui : meme reponse
    // que l'inconnu, sans reveler qu'il existe ailleurs.
    const chantier = await prisma.chantier.findFirst({
      where: { id: req.params.id, deletedAt: null, ...(await fragmentChantiersVisibles(user)) },
      select: { ...CHAMPS_PROJET, region: { select: { id: true, nom: true } } },
    });
    if (!chantier) return res.status(404).json({ message: "Projet introuvable" });

    const sections = await prisma.chantierSection.findMany({
      where: { chantierId: chantier.id, retireLe: null },
      include: {
        troncon: { select: { id: true, code: true, nom: true } },
        portion: { select: { id: true, debutM: true, finM: true } },
      },
      orderBy: { creeLe: "asc" },
    });

    const activites = await prisma.activiteChantier.findMany({
      where: { chantierId: chantier.id, deletedAt: null },
      include: {
        catalogue: { select: { code: true, libelle: true, ordre: true } },
        section: { select: { id: true, debutM: true, finM: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    // Les comptages d'observations et de photos respectent le perimetre du compte : le
    // meme que la route qui les liste. Un agent ne voit pas, parce qu'il ouvre une fiche
    // de projet, les relevés des autres. Les missions demandent leur module -- la
    // chronologie le fait deja ; la fiche ne peut pas compter ce qu'elle refuserait.
    const perimetreObs = await perimetreObservations(user);
    const modules = await modulesAutorisesDe(user);
    const voitMissions = moduleAutorise(modules, "inspections");
    const [missions, observations, medias] = await Promise.all([
      voitMissions
        ? prisma.mission.count({ where: { chantierId: chantier.id, deletedAt: null } })
        : Promise.resolve(null),
      prisma.observation.groupBy({
        by: ["statut"],
        where: { chantierId: chantier.id, deletedAt: null, ...perimetreObs },
        _count: { _all: true },
      }),
      prisma.mediaObservation.count({
        where: { observation: { chantierId: chantier.id, deletedAt: null, ...perimetreObs } },
      }),
    ]);

    // Les photos d'OT ne sont comptées que si le compte a le module : le perimetre du
    // module source s'applique a l'agregateur comme a sa propre route.
    const photosOt = moduleAutorise(modules, "ordres-travaux")
      ? await prisma.otPhoto.count({ where: { ot: { chantierId: chantier.id }, deletedAt: null } })
      : null;

    return res.json({
      projet: chantier,
      sections,
      activites,
      comptages: {
        missions,
        observations: Object.fromEntries(observations.map((o) => [o.statut, o._count._all])),
        mediasObservation: medias,
        photosOrdresTravaux: photosOt,
        // Null dit « pas dans votre perimetre de modules », pas « aucun ».
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/projets/{id}/medias:
 *   get:
 *     summary: Index des medias d'un projet, pour la galerie
 *     description: >
 *       Metadonnees seulement (le fichier passe par /api/photos/:fichier, qui refait
 *       la chaine proprietaire -> module -> permission). Capture distincte du depot ;
 *       photos d'ordres de travaux servies seulement avec le module.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets/:id/medias", requireAuth, async (req, res, next) => {
  try {
    const q = z
      .object({
        limite: z.coerce.number().int().min(1).max(200).optional(),
        curseur: z.string().uuid().optional(),
        prise: z.enum(["AVANT", "PENDANT", "APRES"]).optional(),
      })
      .parse(req.query);

    const user = req.user!;
    const chantier = await prisma.chantier.findFirst({
      where: { id: req.params.id, deletedAt: null, ...(await fragmentChantiersVisibles(user)) },
      select: { id: true },
    });
    if (!chantier) return res.status(404).json({ message: "Projet introuvable" });

    // Le perimetre du compte s'applique aux photos d'observation : les memes que la
    // route qui les liste. Les photos d'OT exigent leur module -- comme partout.
    const perimetreObs = await perimetreObservations(user);
    const modules = await modulesAutorisesDe(user);

    const photos = await prisma.mediaObservation.findMany({
      where: { observation: { chantierId: chantier.id, deletedAt: null, ...perimetreObs } },
      select: {
        id: true,
        chemin: true,
        type: true,
        capturedA: true,
        createdAt: true,
        lat: true,
        lon: true,
        precisionM: true,
        cap: true,
        observationId: true,
      },
      orderBy: [{ createdAt: "desc" }],
      take: q.limite ?? 50,
      ...(q.curseur ? { cursor: { id: q.curseur }, skip: 1 } : {}),
    });

    const voitOrdresTravaux = moduleAutorise(modules, "ordres-travaux");
    const photosOt = voitOrdresTravaux
      ? await prisma.otPhoto.findMany({
          where: { ot: { chantierId: chantier.id }, deletedAt: null, ...(q.prise ? { type: q.prise } : {}) },
          select: { id: true, fileName: true, type: true, priseLe: true, lat: true, lon: true, otId: true },
          orderBy: [{ priseLe: "desc" }, { id: "desc" }],
          take: q.limite ?? 50,
        })
      : [];

    return res.json({
      photos: photos.map((p) => ({
        id: p.id,
        fichier: p.chemin,
        type: p.type,
        captureLe: p.capturedA,
        deposeLe: p.createdAt,
        lat: p.lat,
        lon: p.lon,
        precisionM: p.precisionM,
        cap: p.cap,
        observationId: p.observationId,
        source: "observation",
      })),
      photosOrdresTravaux: photosOt.map((p) => ({
        id: p.id,
        fichier: p.fileName,
        prise: p.type,
        captureLe: p.priseLe,
        lat: p.lat,
        lon: p.lon,
        otId: p.otId,
        source: "ordre_travaux",
      })),
      // Null quand le module manque : « pas dans votre perimetre », pas « aucun ».
      ordresTravauxVisibles: voitOrdresTravaux,
      note:
        "Les fichiers se consultent par /api/photos/:fichier, qui vérifie vos droits à chaque demande ; ces métadonnées ne suffisent pas à ouvrir un média.",
    });
  } catch (err) {
    return next(err);
  }
});

// ===================== CHRONOLOGIE =====================

/**
 * @openapi
 * /api/v2/roadprogress/projets/{id}/chronologie:
 *   get:
 *     summary: Evenements documentes d'un projet, recomposes sans interpolation
 *     description: >
 *       Activites, observations, photos, transitions d'ordres de travaux et missions,
 *       chacun date de sa propre date metier. Les periodes sans donnees restent vides :
 *       aucune progression n'est inventee entre deux evenements.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets/:id/chronologie", requireAuth, async (req, res, next) => {
  try {
    const q = z
      .object({
        debut: z.string().datetime().optional(),
        fin: z.string().datetime().optional(),
      })
      .parse(req.query);

    const debut = q.debut ? new Date(q.debut) : undefined;
    const fin = q.fin ? new Date(q.fin) : undefined;
    if (debut && fin && fin < debut) {
      return res.status(422).json({ message: "La borne finale précède la borne initiale." });
    }

    const user = req.user!;
    const chantier = await prisma.chantier.findFirst({
      where: { id: req.params.id, deletedAt: null, ...(await fragmentChantiersVisibles(user)) },
      select: { id: true },
    });
    if (!chantier) return res.status(404).json({ message: "Projet introuvable" });

    // Le perimetre d'un evenement est celui de SA source : observations et photos par
    // affectation, ordres de travaux et missions par cle de module.
    const perimetreObs = await perimetreObservations(user);
    const modules = await modulesAutorisesDe(user);
    const voitOrdresTravaux = moduleAutorise(modules, "ordres-travaux");
    const voitMissions = moduleAutorise(modules, "inspections");

    // UN EVENEMENT SE DATE PAR SON ANCRE : le debut, ou la fin si le debut manque. Ceux
    // qui n'ont AUCUNE date ne sont pas inventes dans la fenetre : ils sont comptes a
    // part, visibles, jamais glisses quelque part.
    type Evenement = { type: string; date: Date | null; [k: string]: unknown };
    const evenements: Evenement[] = [];
    const sansDate: Record<string, number> = { activites: 0, photos: 0, missions: 0 };

    const dansFenetre = (d: Date | null) =>
      d === null ? false : debut === undefined || fin === undefined ? true : d >= debut && d <= fin;

    const activites = await prisma.activiteChantier.findMany({
      where: { chantierId: chantier.id, deletedAt: null },
      include: { catalogue: { select: { code: true, libelle: true } }, section: { select: { id: true } } },
    });
    for (const a of activites) {
      const date = a.debutLe ?? a.finLe ?? null;
      if (date === null) {
        sansDate.activites++;
        if (debut !== undefined) continue; // hors fenetre par absence de date : compte, pas cache
        evenements.push({ type: "ACTIVITE", date: null, id: a.id, activite: a.catalogue.libelle, code: a.catalogue.code, sectionId: a.sectionId, statutValidation: a.statutValidation });
        continue;
      }
      if (dansFenetre(date)) {
        evenements.push({ type: "ACTIVITE", date, id: a.id, activite: a.catalogue.libelle, code: a.catalogue.code, debutLe: a.debutLe, finLe: a.finLe, sectionId: a.sectionId, statutValidation: a.statutValidation });
      }
    }

    const observations = await prisma.observation.findMany({
      where: { chantierId: chantier.id, deletedAt: null, ...perimetreObs },
      select: { id: true, observeA: true, statut: true, type: true },
    });
    for (const o of observations) {
      if (dansFenetre(o.observeA)) {
        evenements.push({ type: "OBSERVATION", date: o.observeA, id: o.id, statut: o.statut, nature: o.type });
      }
    }

    // Les photos sont servies en METADONNEES : le fichier lui-même passe par
    // /api/photos/:fichier, qui refait la chaine propriétaire -> module -> permission.
    const photos = await prisma.mediaObservation.findMany({
      where: { observation: { chantierId: chantier.id, deletedAt: null, ...perimetreObs } },
      select: { id: true, chemin: true, capturedA: true, createdAt: true, lat: true, lon: true, observationId: true },
    });
    for (const p of photos) {
      const date = p.capturedA ?? null;
      if (date === null) {
        sansDate.photos++;
        if (debut !== undefined) continue;
        evenements.push({ type: "PHOTO", date: null, mediaId: p.id, fichier: p.chemin, observationId: p.observationId });
        continue;
      }
      if (dansFenetre(date)) {
        evenements.push({ type: "PHOTO", date, mediaId: p.id, fichier: p.chemin, lat: p.lat, lon: p.lon, observationId: p.observationId });
      }
    }

    if (voitOrdresTravaux) {
      const photosOt = await prisma.otPhoto.findMany({
        where: { ot: { chantierId: chantier.id }, deletedAt: null },
        select: { id: true, fileName: true, type: true, priseLe: true, otId: true },
      });
      for (const p of photosOt) {
        if (dansFenetre(p.priseLe)) {
          evenements.push({ type: "PHOTO_OT", date: p.priseLe, mediaId: p.id, fichier: p.fileName, prise: p.type, otId: p.otId });
        }
      }
      const transitions = await prisma.otHistorique.findMany({
        where: { ot: { chantierId: chantier.id } },
        select: { id: true, action: true, ancienStatut: true, nouveauStatut: true, createdAt: true, otId: true },
      });
      for (const t of transitions) {
        if (dansFenetre(t.createdAt)) {
          evenements.push({ type: "TRANSITION_OT", date: t.createdAt, otId: t.otId, action: t.action, de: t.ancienStatut, vers: t.nouveauStatut });
        }
      }
    }

    if (voitMissions) {
      const missions = await prisma.mission.findMany({
        where: { chantierId: chantier.id, deletedAt: null },
        select: { id: true, code: true, intitule: true, debutReel: true, finReelle: true },
      });
      for (const m of missions) {
        const date = m.debutReel ?? m.finReelle ?? null;
        if (date === null) {
          sansDate.missions++;
          if (debut !== undefined) continue;
          evenements.push({ type: "MISSION", date: null, id: m.id, code: m.code });
          continue;
        }
        if (dansFenetre(date)) {
          evenements.push({ type: "MISSION", date, id: m.id, code: m.code, intitule: m.intitule });
        }
      }
    }

    evenements.sort((a, b) => {
      if (a.date === null) return 1;
      if (b.date === null) return -1;
      return a.date.getTime() - b.date.getTime();
    });

    return res.json({
      bornes: { debut: debut?.toISOString() ?? null, fin: fin?.toISOString() ?? null },
      evenements,
      sansDate,
      note:
        "Les événements portent leur date métier (constat, capture, transition). Les périodes sans événement restent vides : aucune progression n'est interpolée entre deux observations.",
    });
  } catch (err) {
    return next(err);
  }
});

// ===================== ACTIVITÉS =====================

/**
 * @openapi
 * /api/v2/roadprogress/projets/{id}/activites:
 *   post:
 *     summary: Documente une activite de travaux sur un chantier
 *     description: >
 *       Un constat documente, pas un avancement. La coherence section-chantier est lue
 *       en base, jamais declaree par le client, et la provenance est obligatoire.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.post(
  "/projets/:id/activites",
  requireAuth,
  requireRole("ADMIN", "GESTIONNAIRE", "INSPECTEUR"),
  async (req, res, next) => {
    try {
      const c = z
        .object({
          catalogueCode: z.string().min(1).max(64),
          sectionId: z.string().uuid().optional(),
          debutLe: z.string().datetime().optional(),
          finLe: z.string().datetime().optional(),
          source: z.string().min(1).max(100),
          notes: z.string().max(2000).optional(),
        })
        .strict()
        .parse(req.body);

      const user = req.user!;
      const chantier = await prisma.chantier.findFirst({
        where: { id: req.params.id, deletedAt: null },
        select: { id: true },
      });
      if (!chantier) return res.status(404).json({ message: "Projet introuvable" });

      const catalogue = await prisma.catalogueActiviteTravaux.findUnique({ where: { code: c.catalogueCode } });
      if (!catalogue) {
        return res.status(422).json({ message: `Type d'activité inconnu : ${c.catalogueCode}` });
      }

      // LA COHERENCE SE LIT EN BASE. Le client designe une section ; c'est la base qui
      // dit a quel chantier elle se rattache, et la regle compare les deux.
      let section: { id: string; chantierId: string; retireLe: Date | null } | null = null;
      if (c.sectionId) {
        section = await prisma.chantierSection.findUnique({
          where: { id: c.sectionId },
          select: { id: true, chantierId: true, retireLe: true },
        });
        if (!section) {
          return res.status(422).json({ message: "Section introuvable." });
        }
        if (section.retireLe !== null) {
          return res.status(422).json({ message: "Cette section a été retirée du chantier : elle reste lisible, plus saisissable." });
        }
      }

      const verdict = activiteDocumentable({
        catalogueActif: catalogue.actif,
        chantierId: chantier.id,
        sectionId: section?.id ?? null,
        sectionChantierId: section?.chantierId ?? null,
        debutLe: c.debutLe ? new Date(c.debutLe) : null,
        finLe: c.finLe ? new Date(c.finLe) : null,
        source: c.source,
      });
      if (!verdict.permis) {
        return res.status(422).json({ message: EXPLICATIONS_ACTIVITE[verdict.motif], motif: verdict.motif });
      }

      const activite = await prisma.activiteChantier.create({
        data: {
          chantierId: chantier.id,
          sectionId: section?.id ?? null,
          catalogueId: catalogue.id,
          debutLe: c.debutLe ? new Date(c.debutLe) : null,
          finLe: c.finLe ? new Date(c.finLe) : null,
          source: c.source,
          constateParId: user.id, // L'AUTEUR VIENT DE LA LIGNE, jamais du corps de requête.
          notes: c.notes ?? null,
        },
      });

      await logAudit({
        userId: user.id,
        action: "CREATE",
        entityType: "ActiviteChantier",
        entityId: activite.id,
        after: { chantierId: chantier.id, catalogue: catalogue.code, debutLe: c.debutLe ?? null, finLe: c.finLe ?? null, source: c.source },
        ipAddress: req.ip,
      });

      return res.status(201).json(activite);
    } catch (err) {
      return next(err);
    }
  },
);

/**
 * @openapi
 * /api/v2/roadprogress/activites/{id}/decision:
 *   post:
 *     summary: Valide, rejette ou renvoie en correction une activite documentee
 *     description: >
 *       Decision de tiers habilite, par la gouvernance commune : l'auteur ne tranche
 *       pas sa propre saisie, un refus porte son motif, et l'historique vit dans
 *       validations. A_CORRIGER est audite comme UPDATE : l'enum d'audit n'a pas de
 *       valeur pour lui, et before/after le rend retrouverable.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.post("/activites/:id/decision", requireAuth, async (req, res, next) => {
  try {
    const c = z
      .object({
        decision: z.enum(["VALIDE", "REJETE", "A_CORRIGER"]),
        commentaire: z.string().max(2000).optional(),
      })
      .strict()
      .parse(req.body);

    const user = req.user!;
    const activite = await prisma.activiteChantier.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: { chantier: { select: { regionId: true } } },
    });
    if (!activite) return res.status(404).json({ message: "Activité introuvable" });

    // QUI EST DESIGNE POUR TRANCHER CE DOMAINE (paragraphe 35 du cahier) : la region de
    // l'activite est celle de SON CHANTIER, lue en base. On ne filtre pas sur
    // validateurId : distinguer « personne n'est designe » de « quelqu'un l'est, mais
    // pas vous » est le role du verdict, pas de la requete.
    const delegation = await verdictDelegation({
      domaine: "ACTIVITE_CHANTIER",
      regionId: activite.chantier.regionId,
      validateurId: user.id,
    });

    // L'AUTEUR VIENT DE LA LIGNE, PAS DE LA REQUETE. C'est le point ou la separation
    // des roles se tient ou tombe : un auteur fourni par le client desactiverait le
    // controle sans trace. Voir l'en-tete du fichier.
    const verdict = validationPermise({
      entityType: "ActiviteChantier",
      statutActuel: activite.statutValidation,
      auteurId: activite.constateParId,
      validateurId: user.id,
      validateurRole: user.role,
      decision: c.decision,
      commentaire: c.commentaire,
      delegation,
    });
    if (!verdict.permis) {
      // 403 pour un defaut d'autorite -- role, auto-validation, delegation -- et 409 pour
      // un defaut d'etat : la premiere categorie ne se corrige pas en reessayant.
      const code =
        verdict.motif === "ROLE_INSUFFISANT" ||
        verdict.motif === "AUTO_VALIDATION" ||
        verdict.motif === "HORS_DELEGATION"
          ? 403
          : 409;
      return res.status(code).json({
        message: EXPLICATIONS_VALIDATION[verdict.motif],
        motif: verdict.motif,
        statut: activite.statutValidation,
      });
    }

    // L'AUTORITE DE CETTE DECISION, inscrite dans l'historique : « personne n'est
    // designe sur ce domaine » et « vous etes designe » autorisent la meme action pour
    // des raisons opposees, et un audit voudra savoir laquelle a fonde la decision.
    const autorite = delegation.motif;

    const apres = await prisma.$transaction(async (tx) => {
      const maj = await tx.activiteChantier.update({
        where: { id: activite.id },
        data: {
          statutValidation: c.decision,
          // La version avance : un appareil parti avec l'ancienne verra un conflit
          // plutot que d'ecraser la decision.
          version: activite.version + 1,
        },
      });
      await tx.validation.create({
        data: {
          entityType: "ActiviteChantier",
          entityId: activite.id,
          statutAvant: activite.statutValidation,
          statutApres: c.decision,
          decideParId: user.id,
          auteurId: activite.constateParId,
          source: `roadprogress:${autorite}`,
          commentaire: c.commentaire ?? null,
        },
      });
      return maj;
    });

    await logAudit({
      userId: user.id,
      action: c.decision === "VALIDE" ? "VALIDATE" : c.decision === "REJETE" ? "REJECT" : "UPDATE",
      entityType: "ActiviteChantier",
      entityId: activite.id,
      before: { statutValidation: activite.statutValidation, version: activite.version },
      after: { statutValidation: apres.statutValidation, version: apres.version, commentaire: c.commentaire ?? null },
      ipAddress: req.ip,
    });

    return res.json(apres);
  } catch (err) {
    return next(err);
  }
});

// ===================== PRÉSENTATIONS =====================

const presentationSchema = z.object({
  titre: z.string().min(1).max(200),
  description: z.string().max(2000).nullish(),
  chantierId: z.string().uuid().nullish(),
}).strict();

/**
 * @openapi
 * /api/v2/roadprogress/presentations:
 *   get:
 *     summary: Presentations visibles par le compte (les siennes, ou toutes pour un responsable)
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/presentations", requireAuth, async (req, res, next) => {
  try {
    const q = z.object({ limite: z.coerce.number().int().min(1).max(200).optional() }).parse(req.query);
    const presentations = await prisma.presentation.findMany({
      where: perimetrePresentations(req.user!),
      include: { scenes: { orderBy: [{ ordre: "asc" }, { createdAt: "asc" }] }, _count: { select: { versions: true } } },
      orderBy: { createdAt: "desc" },
      take: q.limite ?? 50,
    });
    return res.json({ presentations });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations:
 *   post:
 *     summary: Cree une presentation
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.post("/presentations", requireAuth, async (req, res, next) => {
  try {
    const c = presentationSchema.parse(req.body);
    const user = req.user!;
    if (!peutCreerPresentation(user.role)) {
      return res.status(403).json({ message: EXPLICATIONS_PRESENTATION.ROLE_INSUFFISANT });
    }
    if (c.chantierId) {
      const chantier = await prisma.chantier.findFirst({
        where: { id: c.chantierId, deletedAt: null },
        select: { id: true },
      });
      if (!chantier) return res.status(422).json({ message: "Chantier d'ancrage introuvable." });
    }
    const presentation = await prisma.presentation.create({
      data: {
        titre: c.titre,
        description: c.description ?? null,
        chantierId: c.chantierId ?? null,
        createurId: user.id,
      },
    });
    await logAudit({
      userId: user.id,
      action: "CREATE",
      entityType: "Presentation",
      entityId: presentation.id,
      after: { titre: presentation.titre, chantierId: presentation.chantierId },
      ipAddress: req.ip,
    });
    return res.status(201).json(presentation);
  } catch (err) {
    return next(err);
  }
});

async function presentationVisible(id: string, user: { id: string; role: string }) {
  return prisma.presentation.findFirst({ where: { id, ...perimetrePresentations(user) } });
}

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}:
 *   get:
 *     summary: Une presentation et ses scenes
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/presentations/:id", requireAuth, async (req, res, next) => {
  try {
    // Le perimetre s'applique AUSSI a l'acces direct : filtrer la liste sans filtrer la
    // fiche laisserait tout voir a qui devine un identifiant.
    const presentation = await presentationVisible(req.params.id, req.user!);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });
    const scenes = await prisma.scenePresentation.findMany({
      where: { presentationId: presentation.id },
      orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
    });
    const versions = await prisma.versionPresentation.findMany({
      where: { presentationId: presentation.id },
      select: { id: true, numero: true, figeeA: true, figeeParId: true },
      orderBy: { numero: "desc" },
    });
    return res.json({ presentation, scenes, versions });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}:
 *   patch:
 *     summary: Modifie le titre, la description ou l'ancrage d'une presentation
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.patch("/presentations/:id", requireAuth, async (req, res, next) => {
  try {
    const c = z.object({
      titre: z.string().min(1).max(200).optional(),
      description: z.string().max(2000).nullish(),
      chantierId: z.string().uuid().nullish(),
    }).strict().parse(req.body);

    const user = req.user!;
    const presentation = await presentationVisible(req.params.id, user);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });

    const verdict = peutModifierPresentation(user, presentation);
    if (!verdict.permis) {
      return res.status(403).json({ message: EXPLICATIONS_PRESENTATION[verdict.motif] });
    }
    if (c.chantierId) {
      const chantier = await prisma.chantier.findFirst({ where: { id: c.chantierId, deletedAt: null }, select: { id: true } });
      if (!chantier) return res.status(422).json({ message: "Chantier d'ancrage introuvable." });
    }

    const apres = await prisma.presentation.update({
      where: { id: presentation.id },
      data: {
        ...(c.titre !== undefined ? { titre: c.titre } : {}),
        ...(c.description !== undefined ? { description: c.description } : {}),
        ...(c.chantierId !== undefined ? { chantierId: c.chantierId } : {}),
      },
    });
    await logAudit({
      userId: user.id,
      action: "UPDATE",
      entityType: "Presentation",
      entityId: presentation.id,
      before: { titre: presentation.titre, description: presentation.description, chantierId: presentation.chantierId },
      after: { titre: apres.titre, description: apres.description, chantierId: apres.chantierId },
      ipAddress: req.ip,
    });
    return res.json(apres);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}:
 *   delete:
 *     summary: Archive une presentation (suppression logique)
 *     description: >
 *       Les versions figees restent : une presentation montree en reunion garde sa
 *       trace, et l'archivage n'efface pas l'histoire.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.delete("/presentations/:id", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const presentation = await presentationVisible(req.params.id, user);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });

    const verdict = peutModifierPresentation(user, presentation);
    if (!verdict.permis) {
      return res.status(403).json({ message: EXPLICATIONS_PRESENTATION[verdict.motif] });
    }

    await prisma.presentation.update({ where: { id: presentation.id }, data: { deletedAt: new Date() } });
    await logAudit({
      userId: user.id,
      action: "DELETE",
      entityType: "Presentation",
      entityId: presentation.id,
      before: { titre: presentation.titre },
      after: { archivee: true },
      ipAddress: req.ip,
    });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

const sceneSchema = z.object({
  titre: z.string().min(1).max(200),
  ordre: z.number().int().min(1).max(999).optional(),
  commentaire: z.string().max(2000).nullish(),
  vue: vueSchema,
}).strict();

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}/scenes:
 *   post:
 *     summary: Ajoute une scene a une presentation
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.post("/presentations/:id/scenes", requireAuth, async (req, res, next) => {
  try {
    const c = sceneSchema.parse(req.body);
    const user = req.user!;
    const presentation = await presentationVisible(req.params.id, user);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });

    const verdict = peutModifierPresentation(user, presentation);
    if (!verdict.permis) {
      return res.status(403).json({ message: EXPLICATIONS_PRESENTATION[verdict.motif] });
    }

    const scene = await prisma.scenePresentation.create({
      data: {
        presentationId: presentation.id,
        titre: c.titre,
        ordre: c.ordre ?? 1,
        commentaire: c.commentaire ?? null,
        vue: c.vue as never,
      },
    });
    await logAudit({
      userId: user.id,
      action: "CREATE",
      entityType: "Presentation",
      entityId: presentation.id,
      after: { sceneAjoutee: scene.titre, ordre: scene.ordre },
      ipAddress: req.ip,
    });
    return res.status(201).json(scene);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}/scenes/{sceneId}:
 *   patch:
 *     summary: Modifie une scene
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.patch("/presentations/:id/scenes/:sceneId", requireAuth, async (req, res, next) => {
  try {
    const c = sceneSchema.partial().parse(req.body);
    const user = req.user!;
    const presentation = await presentationVisible(req.params.id, user);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });

    const verdict = peutModifierPresentation(user, presentation);
    if (!verdict.permis) {
      return res.status(403).json({ message: EXPLICATIONS_PRESENTATION[verdict.motif] });
    }

    const scene = await prisma.scenePresentation.findFirst({ where: { id: req.params.sceneId, presentationId: presentation.id } });
    if (!scene) return res.status(404).json({ message: "Scène introuvable" });

    const apres = await prisma.scenePresentation.update({
      where: { id: scene.id },
      data: {
        ...(c.titre !== undefined ? { titre: c.titre } : {}),
        ...(c.ordre !== undefined ? { ordre: c.ordre } : {}),
        ...(c.commentaire !== undefined ? { commentaire: c.commentaire } : {}),
        ...(c.vue !== undefined ? { vue: c.vue as never } : {}),
      },
    });
    await logAudit({
      userId: user.id,
      action: "UPDATE",
      entityType: "Presentation",
      entityId: presentation.id,
      before: { scene: scene.titre, ordre: scene.ordre },
      after: { scene: apres.titre, ordre: apres.ordre },
      ipAddress: req.ip,
    });
    return res.json(apres);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}/scenes/{sceneId}:
 *   delete:
 *     summary: Retire une scene de la presentation en cours
 *     description: >
 *       Les versions figees ne sont pas touchees : ce que la version a photographie,
 *       elle le garde.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.delete("/presentations/:id/scenes/:sceneId", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const presentation = await presentationVisible(req.params.id, user);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });

    const verdict = peutModifierPresentation(user, presentation);
    if (!verdict.permis) {
      return res.status(403).json({ message: EXPLICATIONS_PRESENTATION[verdict.motif] });
    }

    const scene = await prisma.scenePresentation.findFirst({ where: { id: req.params.sceneId, presentationId: presentation.id } });
    if (!scene) return res.status(404).json({ message: "Scène introuvable" });

    await prisma.scenePresentation.delete({ where: { id: scene.id } });
    await logAudit({
      userId: user.id,
      action: "DELETE",
      entityType: "Presentation",
      entityId: presentation.id,
      before: { sceneRetiree: scene.titre, ordre: scene.ordre },
      ipAddress: req.ip,
    });
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}/figer:
 *   post:
 *     summary: Figee la presentation courante en version reproductible
 *     description: >
 *       L'instantane conserve les scenes, leurs identifiants et les libelles resolus
 *       au moment du figage. Aucune donnee metier n'est copiee : jamais de geometrie,
 *       jamais de montant -- le figage ne peut pas creer une seconde source de verite.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.post("/presentations/:id/figer", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const presentation = await presentationVisible(req.params.id, user);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });

    const verdict = peutModifierPresentation(user, presentation);
    if (!verdict.permis) {
      return res.status(403).json({ message: EXPLICATIONS_PRESENTATION[verdict.motif] });
    }

    const scenes = await prisma.scenePresentation.findMany({
      where: { presentationId: presentation.id },
      orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
    });
    if (scenes.length === 0) {
      return res.status(422).json({ message: "Une présentation sans scène n'a rien à figer." });
    }

    // Le libelle du chantier d'ancrage est resolu AU FIGAGE : un renommage ulterieur ne
    // reecrira pas ce que l'ecran montrait. C'est un libelle, pas une donnee metier.
    const chantier = presentation.chantierId
      ? await prisma.chantier.findUnique({ where: { id: presentation.chantierId }, select: { id: true, intitule: true } })
      : null;

    const derniere = await prisma.versionPresentation.findFirst({
      where: { presentationId: presentation.id },
      orderBy: { numero: "desc" },
      select: { numero: true },
    });

    const version = await prisma.$transaction(async (tx) => {
      return tx.versionPresentation.create({
        data: {
          presentationId: presentation.id,
          numero: (derniere?.numero ?? 0) + 1,
          figeeParId: user.id,
          contenu: {
            figeeLe: new Date().toISOString(),
            presentation: {
              id: presentation.id,
              titre: presentation.titre,
              description: presentation.description,
              createurId: presentation.createurId,
              chantierId: presentation.chantierId,
              chantierLibelle: chantier?.intitule ?? null,
            },
            scenes: scenes.map((s) => ({
              id: s.id,
              ordre: s.ordre,
              titre: s.titre,
              commentaire: s.commentaire,
              vue: s.vue,
            })),
          } as never,
        },
      });
    });

    await logAudit({
      userId: user.id,
      action: "UPDATE",
      entityType: "Presentation",
      entityId: presentation.id,
      after: { versionFigee: version.numero, scenes: scenes.length },
      ipAddress: req.ip,
    });

    return res.status(201).json(version);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}/versions:
 *   get:
 *     summary: Liste les versions figees d'une presentation
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/presentations/:id/versions", requireAuth, async (req, res, next) => {
  try {
    const presentation = await presentationVisible(req.params.id, req.user!);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });
    const versions = await prisma.versionPresentation.findMany({
      where: { presentationId: presentation.id },
      select: { id: true, numero: true, figeeA: true, figeeParId: true },
      orderBy: { numero: "desc" },
    });
    return res.json({ versions });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/presentations/{id}/versions/{numero}:
 *   get:
 *     summary: Lit une version figee complete
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/presentations/:id/versions/:numero", requireAuth, async (req, res, next) => {
  try {
    const presentation = await presentationVisible(req.params.id, req.user!);
    if (!presentation) return res.status(404).json({ message: "Présentation introuvable" });
    const version = await prisma.versionPresentation.findFirst({
      where: { presentationId: presentation.id, numero: Number(req.params.numero) },
    });
    if (!version) return res.status(404).json({ message: "Version introuvable" });
    return res.json(version);
  } catch (err) {
    return next(err);
  }
});
