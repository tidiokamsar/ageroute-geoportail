import { Router, raw } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { requireAuth } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/rbac.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { filtreRegion, regionsVisibles } from "../territoire/territoire.lecture";
import { prisma } from "../lib/prisma";
import { logAudit, logAuditTransactionnelle } from "../utils/audit";
import { moduleAutorise, modulesAutorisesDe } from "../lib/access";
import { perimetreObservations } from "./observations.routes";
import { perimetreDefauts } from "./defauts.routes";
import { verdictDelegation } from "../governance/delegation.service";
import { autoriteDeValidation, marqueAutoValidationAdmin } from "../governance/super-admin";
import { validationPermise, EXPLICATIONS as EXPLICATIONS_VALIDATION } from "../governance/validation";
import { activiteDocumentable, EXPLICATIONS as EXPLICATIONS_ACTIVITE } from "../roadprogress/activites.regles";
import { lirePreuvesProjet, STATUTS_PREUVES, TYPES_PREUVES } from "../roadprogress/preuves.service";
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
  fond: z.enum(["clair","osm","satellite"]).optional(),
  filtres: z.object({
    du: z.string().date().optional(),
    au: z.string().date().optional(),
    activite: z.array(z.string().max(100)).max(200).optional(),
    statutValidation: z.array(z.enum(["A_VALIDER","VALIDE","A_CORRIGER","REJETE"])).max(4).optional(),
  }).optional(),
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
    // Totaux NATIONAUX : comme /api/chantiers/stats, un compte regional ne recoit aucun total national (revue du 15/12/2026).
    if ((await regionsVisibles(req.user!)) !== null) {
      return res.status(403).json({ message: "Indicateurs nationaux : réservés aux comptes de portée nationale." });
    }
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
        (SELECT count(*) FROM chantiers WHERE "deletedAt" IS NULL)::int AS "projetsReferences",
        (SELECT count(*) FROM chantiers WHERE "deletedAt" IS NULL AND geom IS NOT NULL)::int AS "projetsCartographies",
        (SELECT count(DISTINCT "chantierId") FROM chantier_sections WHERE "retireLe" IS NULL)::int AS "projetsAvecSections",
        (SELECT count(*) FROM activites_chantier WHERE "deletedAt" IS NULL)::int AS "activitesDocumentees",
        (SELECT count(*) FROM ouvrages WHERE "deletedAt" IS NULL)::int AS "ouvragesReferences",
        (SELECT count(*) FROM chantiers c
          WHERE c."deletedAt" IS NULL
            AND (EXISTS (SELECT 1 FROM observations o
                          WHERE o."chantierId" = c.id AND o."deletedAt" IS NULL)
              OR EXISTS (SELECT 1 FROM activites_chantier a
                          WHERE a."chantierId" = c.id AND a."deletedAt" IS NULL)))::int AS "projetsAvecHistorique"
    `);

    // Les photos ne se comptent plus sur la table entiere : chacune dans le perimetre de
    // la route qui la liste (observations et defauts : affectation ; ordres de travaux :
    // module). Sans le module source, ses photos ne comptent pas et la methode le dit.
    const [perimetreObs, perimetreDefs, modules] = await Promise.all([
      perimetreObservations(req.user!),
      perimetreDefauts(req.user!),
      modulesAutorisesDe(req.user!),
    ]);
    const voitInspections = moduleAutorise(modules, "inspections");
    const photosObservations = voitInspections
      ? await prisma.mediaObservation.count({ where: { observation: { deletedAt: null, ...perimetreObs } } })
      : 0;
    const photosDefauts = voitInspections
      ? await prisma.mediaDefaut.count({ where: { defaut: { deletedAt: null, ...perimetreDefs } } })
      : 0;
    const photosOrdresTravaux = moduleAutorise(modules, "ordres-travaux")
      ? await prisma.otPhoto.count({ where: { deletedAt: null, ot: { deletedAt: null } } })
      : 0;

    const c = chiffres[0];
    return res.json({
      indicateurs: {
        projetsReferences: c.projetsReferences,
        projetsCartographies: c.projetsCartographies,
        projetsAvecSections: c.projetsAvecSections,
        activitesDocumentees: c.activitesDocumentees,
        ouvragesReferences: c.ouvragesReferences,
        mediasDisponibles: photosObservations + photosDefauts + photosOrdresTravaux,
        projetsAvecHistorique: c.projetsAvecHistorique,
      },
      methodes: {
        projetsReferences: "Chantiers non supprimés logiquement.",
        projetsCartographies: "Chantiers non supprimés dont la géométrie est posée (validation d'une proposition de localisation).",
        projetsAvecSections: "Chantiers portant au moins un lien de section en vigueur (chantier_sections non retiré).",
        activitesDocumentees: "Lignes d'activités non supprimées, tous statuts de validation — documenté n'est pas validé.",
        ouvragesReferences: "Ouvrages non supprimés du référentiel.",
        mediasDisponibles:
          "Photos que votre compte peut consulter : photos d'observations et de défauts si le module Inspections vous est ouvert, dans votre périmètre d'affectation ; photos d'ordres de travaux si ce module vous est ouvert. Sans un module, ses photos ne sont pas comptées. Le nombre de médias n'est pas un avancement.",
        projetsAvecHistorique: "Chantiers portant au moins une observation non supprimée OU une activité documentée : ceux qu'on peut relire dans le temps.",
      },
      avertissement:
        "Aucun de ces indicateurs n'est un avancement physique ou financier : ils mesurent la couverture documentaire (cahier des charges v1.1, section 21).",
    });
  } catch (err) {
    return next(err);
  }
});

// ===================== PROJETS (CHANTIERS) =====================

/** Recherche paginée dans les métadonnées autorisées. Les pièces restent liées au
 * tronçon et chaque projet proposé doit appartenir au périmètre du lecteur. */
roadprogressV2Router.get("/recherche", requireAuth, requireModuleAccess("chantiers"), async (req, res, next) => {
  try {
    const q = z.object({ texte: z.string().trim().min(2).max(100), page: z.coerce.number().int().min(0).max(100).default(0) }).parse(req.query);
    const limite = 30;
    const territoire = await filtreRegion(req.user!);
    const modules = await modulesAutorisesDe(req.user!);
    const projets = await prisma.chantier.findMany({
      where: { deletedAt: null, ...territoire, intitule: { contains: q.texte, mode: "insensitive" } },
      select: { id: true, intitule: true, regionId: true, statut: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: q.page * limite, take: limite + 1,
    });
    const documents = moduleAutorise(modules, "documents") && moduleAutorise(modules, "troncons")
      ? await prisma.document.findMany({
          where: { deletedAt: null, titre: { contains: q.texte, mode: "insensitive" },
            troncon: { deletedAt: null, ...territoire, chantiers: { some: { deletedAt: null, ...territoire } } } },
          select: { id: true, titre: true, annee: true, createdAt: true,
            troncon: { select: { code: true, chantiers: { where: { deletedAt: null, ...territoire }, select: { id: true, intitule: true }, take: 10 } } } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: q.page * limite, take: limite + 1,
        }) : [];
    res.json({ projets: projets.slice(0, limite), documents: documents.slice(0, limite),
      pageSuivante: projets.length > limite || documents.length > limite ? q.page + 1 : null,
      note: "Les documents appartiennent aux tronçons. Leur présence ne mesure pas l'avancement d'un chantier." });
  } catch (err) { next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/projets:
 *   get:
 *     summary: Liste des chantiers visualisables, sans aucun champ financier
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets", requireAuth, async (req, res, next) => {
  try {
    const q = z
      .object({
        regionId: z.coerce.number().int().optional(),
        statut: z.enum(["PLANIFIE", "EN_COURS", "SUSPENDU", "TERMINE"]).optional(),
        limite: z.coerce.number().int().min(1).max(200).optional(),
        curseur: z.string().uuid().optional(),
      })
      .parse(req.query);

    const chantiers = await prisma.chantier.findMany({
      where: {
        AND: [
          { deletedAt: null },
          // Perimetre regional du compte, comme la liste du module Chantiers (revue du 15/12/2026).
          await filtreRegion(req.user!),
          q.regionId ? { regionId: q.regionId } : {},
          q.statut ? { statut: q.statut } : {},
        ],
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
 * /api/v2/roadprogress/projets/{id}:
 *   get:
 *     summary: Fiche de consultation d'un chantier, ses sections et ses activites
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets/:id", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const chantier = await prisma.chantier.findFirst({
      where: { id: req.params.id, deletedAt: null, ...(await filtreRegion(user)) },
      select: { ...CHAMPS_PROJET, region: { select: { id: true, nom: true } } },
    });
    if (!chantier) return res.status(404).json({ message: "Projet introuvable" });

    // Sections et activites suivent la regle de lecture de leur module source (chantier-sections.routes.ts : module
    // `chantiers`) ; hors de ce module elles valent null, « hors de vos modules » (correctif du Lot 2, 16/12/2026).
    const modules = await modulesAutorisesDe(user);
    const voitChantiers = moduleAutorise(modules, "chantiers");
    const sections = !voitChantiers ? null : await prisma.chantierSection.findMany({
      where: { chantierId: chantier.id, retireLe: null },
      include: {
        troncon: { select: { id: true, code: true, nom: true } },
        portion: { select: { id: true, debutM: true, finM: true } },
      },
      orderBy: { creeLe: "asc" },
    });

    const activites = !voitChantiers ? null : await prisma.activiteChantier.findMany({
      where: { chantierId: chantier.id, deletedAt: null },
      include: {
        catalogue: { select: { code: true, libelle: true, ordre: true } },
        section: { select: { id: true, debutM: true, finM: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    // Les comptages d'observations et de photos respectent le perimetre du compte : le
    // meme que la route qui les liste. Un agent ne voit pas, parce qu'il ouvre une fiche
    // de projet, les relevés des autres.
    const inspections = moduleAutorise(modules, "inspections");
    const perimetreObs = inspections ? await perimetreObservations(user) : {};
    const territoire = await filtreRegion(user);
    const [missions, observations, medias] = await Promise.all([
      inspections ? prisma.mission.count({ where: { chantierId: chantier.id, deletedAt: null, ...territoire } }) : null,
      inspections ? prisma.observation.groupBy({
        by: ["statut"],
        where: { chantierId: chantier.id, deletedAt: null, ...perimetreObs },
        _count: { _all: true },
      }) : null,
      inspections ? prisma.mediaObservation.count({
        where: { observation: { chantierId: chantier.id, deletedAt: null, ...perimetreObs } },
      }) : null,
    ]);

    // Les photos d'OT ne sont comptées que si le compte a le module : le perimetre du
    // module source s'applique a l'agregateur comme a sa propre route.
    const photosOt = moduleAutorise(modules, "ordres-travaux")
      ? await prisma.otPhoto.count({ where: { ot: { chantierId: chantier.id, deletedAt: null, ...territoire }, deletedAt: null } })
      : null;

    return res.json({
      projet: chantier,
      sections,
      activites,
      comptages: {
        missions,
        observations: observations && Object.fromEntries(observations.map((o) => [o.statut, o._count._all])),
        mediasObservation: medias,
        photosOrdresTravaux: photosOt,
        // Null dit « pas dans votre perimetre de modules », pas « aucun ».
      },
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
      where: { id: req.params.id, deletedAt: null, ...(await filtreRegion(user)) },
      select: { id: true, tronconId: true },
    });
    if (!chantier) return res.status(404).json({ message: "Projet introuvable" });

    // Le perimetre d'un evenement est celui de SA source : observations et photos par
    // affectation, ordres de travaux et missions par cle de module (le module `inspections`
    // pour les missions, comme /api/v2/missions ; la qualification Lot 0 du 18/12/2026 avait
    // montre que le perimetre par affectation seul laissait passer des releves refuses par
    // la route qui les liste).
    const modules = await modulesAutorisesDe(user);
    const voitOrdresTravaux = moduleAutorise(modules, "ordres-travaux");
    const voitMissions = moduleAutorise(modules, "inspections");
    const perimetreObs = voitMissions ? await perimetreObservations(user) : {};

    // UN EVENEMENT SE DATE PAR SON ANCRE : le debut, ou la fin si le debut manque. Ceux
    // qui n'ont AUCUNE date ne sont pas inventes dans la fenetre : ils sont comptes a
    // part, visibles, jamais glisses quelque part.
    type Evenement = { type: string; date: Date | null; [k: string]: unknown };
    const evenements: Evenement[] = [];
    const sansDate: Record<string, number> = { activites: 0, photos: 0, audios: 0, missions: 0 };
    let tronqueDocuments = false;

    // Chaque borne s'applique SEULE : `?debut=` sans `fin` garde tout ce qui est posterieur,
    // et une activite sans AUCUNE date n'est jamais dans la fenetre.
    const filtreDate = debut !== undefined || fin !== undefined;
    const dansFenetre = (d: Date | null) =>
      d !== null && (debut === undefined || d >= debut) && (fin === undefined || d <= fin);

    // Activites : module `chantiers` (correctif du Lot 2), comme les autres sources de cette chronologie.
    const activites = !moduleAutorise(modules, "chantiers") ? [] : await prisma.activiteChantier.findMany({
      where: { chantierId: chantier.id, deletedAt: null },
      include: { catalogue: { select: { code: true, libelle: true } }, section: { select: { id: true } } },
    });
    for (const a of activites) {
      const date = a.debutLe ?? a.finLe ?? null;
      if (date === null) {
        sansDate.activites++;
        if (filtreDate) continue;
        evenements.push({ type: "ACTIVITE", date: null, id: a.id, activite: a.catalogue.libelle, code: a.catalogue.code, sectionId: a.sectionId, statutValidation: a.statutValidation });
        continue;
      }
      if (dansFenetre(date)) {
        evenements.push({ type: "ACTIVITE", date, id: a.id, activite: a.catalogue.libelle, code: a.catalogue.code, debutLe: a.debutLe, finLe: a.finLe, sectionId: a.sectionId, statutValidation: a.statutValidation });
      }
    }

    const observations = !voitMissions ? [] : await prisma.observation.findMany({
      where: { chantierId: chantier.id, deletedAt: null, ...perimetreObs },
      // Lot 2 dossiers 360 : la mission et l'auteur accompagnent l'evenement, pour la lecture
      // « Inspections et observations » de la fiche projet (§6.1). Le detail complet (GPS, precision,
      // historique de validation) reste servi par /api/v2/observations/:id, qui refait les memes gardes.
      select: {
        id: true, observeA: true, statut: true, type: true, missionId: true,
        mission: { select: { code: true, intitule: true } }, agent: { select: { nomComplet: true } },
      },
    });
    for (const o of observations) {
      if (dansFenetre(o.observeA)) {
        evenements.push({
          type: "OBSERVATION", date: o.observeA, id: o.id, statut: o.statut, nature: o.type,
          missionId: o.missionId, missionCode: o.mission?.code ?? null, missionIntitule: o.mission?.intitule ?? null,
          agent: o.agent?.nomComplet ?? null,
        });
      }
    }

    // Les photos sont servies en METADONNEES : le fichier lui-même passe par
    // /api/photos/:fichier, qui refait la chaine propriétaire -> module -> permission.
    const photos = !voitMissions ? [] : await prisma.mediaObservation.findMany({
      where: { observation: { chantierId: chantier.id, deletedAt: null, ...perimetreObs } },
      select: { id: true, type: true, chemin: true, mimeType: true, capturedA: true, createdAt: true, lat: true, lon: true, precisionM: true, cap: true, observationId: true },
    });
    for (const p of photos) {
      // Les notes vocales partagent la table, mais ne sont pas des photos de galerie.
      if (p.type === "AUDIO" && p.mimeType.startsWith("audio/")) {
        const date = p.capturedA ?? null;
        if (date === null) sansDate.audios++;
        if (date === null ? !filtreDate : dansFenetre(date)) {
          evenements.push({ type: "AUDIO", date, mediaId: p.id, fichier: p.chemin, mimeType: p.mimeType, deposeLe: p.createdAt, lat: p.lat, lon: p.lon, precisionM: p.precisionM, observationId: p.observationId });
        }
        continue;
      }
      if (p.type !== "PHOTO" || !p.mimeType.startsWith("image/")) continue;
      const date = p.capturedA ?? null;
      if (date === null) {
        sansDate.photos++;
        if (filtreDate) continue;
        evenements.push({ type: "PHOTO", date: null, mediaId: p.id, fichier: p.chemin, deposeLe: p.createdAt, mimeType: p.mimeType, lat: p.lat, lon: p.lon, precisionM: p.precisionM, cap: p.cap, observationId: p.observationId });
        continue;
      }
      if (dansFenetre(date)) {
        evenements.push({ type: "PHOTO", date, mediaId: p.id, fichier: p.chemin, deposeLe: p.createdAt, mimeType: p.mimeType, lat: p.lat, lon: p.lon, precisionM: p.precisionM, cap: p.cap, observationId: p.observationId });
      }
    }

    if (voitOrdresTravaux) {
      const ot = { chantierId: chantier.id, deletedAt: null, ...(await filtreRegion(user)) };
      const photosOt = await prisma.otPhoto.findMany({
        where: { ot, deletedAt: null },
        select: { id: true, fileName: true, type: true, priseLe: true, lat: true, lon: true, otId: true },
      });
      for (const p of photosOt) {
        if (dansFenetre(p.priseLe)) {
          evenements.push({ type: "PHOTO_OT", date: p.priseLe, mediaId: p.id, fichier: p.fileName, prise: p.type, lat: p.lat, lon: p.lon, otId: p.otId });
        }
      }
      const transitions = await prisma.otHistorique.findMany({
        where: { ot },
        select: { id: true, action: true, ancienStatut: true, nouveauStatut: true, createdAt: true, otId: true },
      });
      for (const t of transitions) {
        if (dansFenetre(t.createdAt)) {
          evenements.push({ type: "TRANSITION_OT", date: t.createdAt, otId: t.otId, action: t.action, de: t.ancienStatut, vers: t.nouveauStatut });
        }
      }
    }

    // Les pièces du module Documents sont liées à un tronçon, pas directement à un
    // chantier. On ne les montre qu'en contexte des tronçons explicitement liés au
    // projet (tronçon principal ou section), avec une étiquette qui préserve cette
    // distinction. Le téléchargement repasse par la garde du module Documents.
    if (moduleAutorise(modules, "documents") && moduleAutorise(modules, "troncons")) {
      const sectionsLiees = moduleAutorise(modules, "chantiers")
        ? await prisma.chantierSection.findMany({ where: { chantierId: chantier.id, retireLe: null }, select: { tronconId: true } })
        : [];
      const tronconIds = [...new Set([chantier.tronconId, ...sectionsLiees.map((s) => s.tronconId)].filter((id): id is string => !!id))];
      if (tronconIds.length) {
        const regions = await regionsVisibles(user);
        const documents = await prisma.document.findMany({
          where: {
            deletedAt: null,
            tronconId: { in: tronconIds },
            ...(filtreDate ? { createdAt: { gte: debut, lte: fin } } : {}),
            ...(regions === null ? {} : { troncon: { regionId: { in: [...regions] } } }),
          },
          select: { id: true, titre: true, type: true, annee: true, mimeType: true, createdAt: true, troncon: { select: { id: true, code: true, nom: true } } },
          orderBy: { createdAt: "asc" },
          take: 201,
        });
        tronqueDocuments = documents.length > 200;
        for (const d of documents.slice(0, 200)) {
          if (!d.troncon) continue;
          if (dansFenetre(d.createdAt)) {
            evenements.push({ type: "DOCUMENT", date: d.createdAt, documentId: d.id, titre: d.titre, categorie: d.type, annee: d.annee, mimeType: d.mimeType, tronconId: d.troncon.id, troncon: `${d.troncon.code} · ${d.troncon.nom}` });
          }
        }
      }
    }

    if (voitMissions) {
      const missions = await prisma.mission.findMany({
        where: { chantierId: chantier.id, deletedAt: null, ...(await filtreRegion(user)) },
        select: { id: true, code: true, intitule: true, debutReel: true, finReelle: true },
      });
      for (const m of missions) {
        const date = m.debutReel ?? m.finReelle ?? null;
        if (date === null) {
          sansDate.missions++;
          if (filtreDate) continue;
          evenements.push({ type: "MISSION", date: null, id: m.id, code: m.code });
          continue;
        }
        if (dansFenetre(date)) {
          evenements.push({ type: "MISSION", date, id: m.id, code: m.code, intitule: m.intitule });
        }
      }
    }

    evenements.sort((a, b) => {
      if (a.date === null) return b.date === null ? 0 : 1;
      if (b.date === null) return -1;
      return a.date.getTime() - b.date.getTime();
    });

    return res.json({
      bornes: { debut: debut?.toISOString() ?? null, fin: fin?.toISOString() ?? null },
      evenements,
      sansDate,
      tronqueDocuments,
      note:
        "Les événements portent leur date métier (constat, capture, transition). Les périodes sans événement restent vides : aucune progression n'est interpolée entre deux observations.",
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/roadprogress/projets/{id}/medias:
 *   get:
 *     summary: Index des preuves d'un projet (Lot 3 IQ, cahier §8)
 *     description: >
 *       Une seule lecture qui recompose photos et notes d'observations, photos de défauts,
 *       photos d'ordres de travaux, pièces de tronçons liés et photos d'ouvrages, avec leurs
 *       métadonnées (identité, temps séparés capture/dépôt/validation, position déclarée,
 *       auteur tel que le module source l'expose, rattachement confirmé). Le fichier ne passe
 *       JAMAIS par ici : GET /api/photos/:fichier et GET /api/documents/:id/download refont
 *       leurs gardes à chaque demande. Aucun champ financier, aucune association par proximité.
 *     tags: [Roadprogress v2]
 */
roadprogressV2Router.get("/projets/:id/medias", requireAuth, async (req, res, next) => {
  try {
    const q = z
      .object({
        type: z.string().max(120).optional(),
        captureDu: z.string().date().optional(),
        captureAu: z.string().date().optional(),
        deposeDu: z.string().date().optional(),
        deposeAu: z.string().date().optional(),
        statut: z.string().max(120).optional(),
        ouvrage: z.string().max(64).optional(),
      })
      .parse(req.query);

    const types: (typeof TYPES_PREUVES)[number][] = q.type
      ? (q.type.split(",").map((t) => t.trim()).filter(Boolean) as (typeof TYPES_PREUVES)[number][])
      : [...TYPES_PREUVES];
    for (const t of types) {
      if (!(TYPES_PREUVES as readonly string[]).includes(t)) {
        return res.status(422).json({ message: `Type de preuve inconnu : ${t} (types servis : ${TYPES_PREUVES.join(", ")})` });
      }
    }
    const statuts = q.statut ? q.statut.split(",").map((s) => s.trim()).filter(Boolean) : [];
    for (const s of statuts) {
      if (!(STATUTS_PREUVES as readonly string[]).includes(s)) {
        return res.status(422).json({ message: `Statut inconnu : ${s} (les statuts gardent le vocabulaire de leur module source)` });
      }
    }
    const enDate = (v: string | undefined, fin: boolean) =>
      v === undefined ? undefined : new Date(`${v}T${fin ? "23:59:59.999" : "00:00:00.000"}Z`);

    const user = req.user!;
    const chantier = await prisma.chantier.findFirst({
      where: { id: req.params.id, deletedAt: null, ...(await filtreRegion(user)) },
      select: { id: true, tronconId: true },
    });
    if (!chantier) return res.status(404).json({ message: "Projet introuvable" });

    const reponse = await lirePreuvesProjet(user, chantier, {
      types,
      captureDu: enDate(q.captureDu, false),
      captureAu: enDate(q.captureAu, true),
      deposeDu: enDate(q.deposeDu, false),
      deposeAu: enDate(q.deposeAu, true),
      statuts,
      ouvrageId: q.ouvrage,
    });
    return res.json(reponse);
  } catch (err) {
    return next(err);
  }
});

/**
 * Journalise puis remet un rapport PDF cartographique rendu côté navigateur.
 * Les octets sont bornés, le SHA-256 est recalculé par le serveur, et le périmètre
 * est contrôlé sur le chantier. Le PDF n'est pas conservé côté serveur.
 */
roadprogressV2Router.post("/projets/:id/export-pdf", requireAuth, raw({ type: "application/pdf", limit: "4mb" }), async (req, res, next) => {
  try {
    const user = req.user!;
    const modules = await modulesAutorisesDe(user);
    if (!moduleAutorise(modules, "chantiers")) return res.status(403).json({ message: "Accès au module Chantiers requis pour exporter ce projet." });
    const chantier = await prisma.chantier.findFirst({
      where: { id: req.params.id, deletedAt: null, ...(await filtreRegion(user)) },
      select: { id: true, intitule: true },
    });
    if (!chantier) return res.status(404).json({ message: "Projet introuvable" });
    if (!Buffer.isBuffer(req.body) || req.body.length < 8 || req.body.subarray(0, 5).toString("ascii") !== "%PDF-") {
      return res.status(415).json({ message: "Un fichier PDF valide est requis." });
    }
    const bytes = req.body as Buffer;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const exportId = randomUUID();
    const visibles = await regionsVisibles(user);
    await prisma.$transaction(async (tx) => {
      await tx.exportJournal.create({ data: {
        id: exportId,
        type: "roadprogress:rapport-projet",
        format: "pdf",
        auteurId: user.id,
        auteurEmail: user.email ?? "",
        auteurRole: user.role,
        filtres: { projetId: chantier.id } as never,
        perimetre: { national: visibles === null, regionIds: visibles } as never,
        nbLignes: 1,
        tailleOctets: bytes.length,
        empreinteSha256: sha256,
        droitFinancier: false,
        colonnesRetirees: [] as never,
      } });
      await logAuditTransactionnelle(tx, {
        userId: user.id,
        action: "CREATE",
        entityType: "ExportJournal",
        entityId: exportId,
        after: { type: "roadprogress:rapport-projet", format: "pdf", projetId: chantier.id, tailleOctets: bytes.length, empreinteSha256: sha256 },
        ipAddress: req.ip,
      });
    });
    const nom = chantier.intitule.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "projet";
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="roadprogress-${nom}.pdf"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Export-Id": exportId,
      "X-Export-Empreinte-Sha256": sha256,
    });
    return res.send(bytes);
  } catch (err) { return next(err); }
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
  requireModuleAccess("chantiers"),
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
        where: { id: req.params.id, deletedAt: null, ...(await filtreRegion(user)) },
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
roadprogressV2Router.post("/activites/:id/decision", requireAuth, requireModuleAccess("chantiers"), async (req, res, next) => {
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
      where: { id: req.params.id, deletedAt: null, chantier: await filtreRegion(user) },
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
    const autorite = autoriteDeValidation(delegation.motif, verdict);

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
      after: { statutValidation: apres.statutValidation, version: apres.version, commentaire: c.commentaire ?? null, ...marqueAutoValidationAdmin(verdict.autoValidationAdmin) },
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
 * Fragment `where` Presentation : le perimetre par ROLE de `presentations.regles.ts`, ET l'ancrage qui suit le perimetre
 * territorial du compte. Un chantier d'une autre region est introuvable par /api/chantiers ; une presentation ancrée dessus
 * ne doit donc s'y rouvrir ni par la liste, ni par son identifiant (une presentation sans ancrage reste visible).
 */
async function filtrePresentationsVisibles(user: { id: string; role: string }): Promise<Prisma.PresentationWhereInput> {
  const regions = await regionsVisibles(user);
  return {
    ...perimetrePresentations(user),
    OR: [
      { chantierId: null },
      { chantier: { deletedAt: null, ...(regions === null ? {} : { regionId: { in: [...regions] } }) } },
    ],
  };
}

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
      where: await filtrePresentationsVisibles(req.user!),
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
      // Meme reponse pour un chantier inexistant et un chantier d'une autre region.
      const chantier = await prisma.chantier.findFirst({
        where: { id: c.chantierId, deletedAt: null, ...(await filtreRegion(user)) },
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
  // Le perimetre s'applique AUSSI a l'acces direct : filtrer la liste sans filtrer la
  // fiche laisserait tout voir a qui devine un identifiant. Un chantier d'une autre
  // region est introuvable par /api/chantiers ; une presentation ancrée dessus ne doit
  // donc s'y rouvrir ni par la liste, ni par son identifiant, ni par le libellé que le
  // figage copie (qualification Lot 0 du 18/12/2026, reprise par filtrePresentationsVisibles).
  return prisma.presentation.findFirst({ where: { id, ...(await filtrePresentationsVisibles(user)) } });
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
      const chantier = await prisma.chantier.findFirst({ where: { id: c.chantierId, deletedAt: null, ...(await filtreRegion(user)) }, select: { id: true } });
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
    // reecrira pas ce que l'ecran montrait. C'est un libelle, pas une donnee metier -- il
    // ne se copie que si le chantier est dans le perimetre de qui fige.
    const chantier = presentation.chantierId
      ? await prisma.chantier.findFirst({
          where: { id: presentation.chantierId, ...(await filtreRegion(user)) },
          select: { id: true, intitule: true },
        })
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
    // Un changement d’ancrage courant ne rend pas visible l’ancien chantier figé.
    const contenu = version.contenu as { presentation?: { chantierId?: unknown } } | null;
    const ancienChantierId = contenu?.presentation?.chantierId;
    if (typeof ancienChantierId === "string" && ancienChantierId !== presentation.chantierId) {
      const chantier = await prisma.chantier.findFirst({
        where: { id: ancienChantierId, deletedAt: null, ...(await filtreRegion(req.user!)) },
        select: { id: true },
      });
      if (!chantier) return res.status(404).json({ message: "Version introuvable" });
    }
    return res.json(version);
  } catch (err) {
    return next(err);
  }
});
