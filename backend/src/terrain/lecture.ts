/**
 * Briques communes des lectures du dernier releve (lot F1) : portee d'un compte, fragments SQL, resume d'un releve.
 *
 * LECTURE SEULE. Rien ici n'ecrit, et rien ici n'est lu par un calcul (voir `securite/non-contamination.test.ts`).
 *
 * LA PORTEE EST DANS LA REQUETE, JAMAIS APRES COUP. Un releve hors portee n'est ni charge, ni compte, ni distinguable d'un releve
 * inexistant. ADMIN et GESTIONNAIRE voient tous les releves de leur perimetre regional ; un autre role voit les siens et ceux de ses
 * missions (meme regle que `/v2/observations` et `/v2/defauts`). La region d'un releve est celle de son premier lien renseigne
 * (troncon, ouvrage, chantier, mission) : une region inconnue est invisible d'un compte regional.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { regionsVisibles } from "../territoire/territoire.lecture";
import { estDansLeFutur, validationDuReleve, type TypeReleve } from "./regles";

// ------------------------------------------------------------------ portee

export interface Portee {
  /** ADMIN ou GESTIONNAIRE : tous les releves du perimetre. */
  gestion: boolean;
  userId: string;
  /** `null` : compte national. */
  regions: readonly number[] | null;
}

export async function porteeDeReleves(user: { id: string; role: string }): Promise<Portee> {
  return { gestion: user.role === "ADMIN" || user.role === "GESTIONNAIRE", userId: user.id, regions: await regionsVisibles(user) };
}

const SOUS_REQUETE_MISSIONS = (userId: string) => Prisma.sql`SELECT m."id" FROM "missions" m WHERE m."deletedAt" IS NULL AND (m."assigneId" = ${userId} OR m."createurId" = ${userId})`;

/** Auteur ou mission de l'agent. `colMission` nulle : seul l'auteur compte (une portion n'a pas de mission). */
export function visibiliteReleve(p: Portee, colAuteur: Prisma.Sql, colMission: Prisma.Sql | null): Prisma.Sql {
  if (p.gestion) return Prisma.sql`TRUE`;
  return colMission === null
    ? Prisma.sql`${colAuteur} = ${p.userId}`
    : Prisma.sql`(${colAuteur} = ${p.userId} OR ${colMission} IN (${SOUS_REQUETE_MISSIONS(p.userId)}))`;
}

/** Les regions en TEXTE puis converties cote SQL : Prisma type un tableau de nombres d'apres son premier element (voir roulage). */
const listeRegions = (regions: readonly number[]) => Prisma.sql`ANY(${regions.map(String)}::text[]::int[])`;

/**
 * Region derivee de l'ordre troncon, REGION DE LA SAISIE (observation arbitree non rattachee, lot G1), ouvrage, chantier, mission :
 * le meme ordre que `territoire.v2.regionObservation`. Alias attendus : `t`, `ou`, `ch`, `mi`.
 */
export function filtreRegionObservationSql(p: Portee): Prisma.Sql {
  if (p.regions === null) return Prisma.sql`TRUE`;
  return Prisma.sql`(CASE WHEN o."tronconId" IS NOT NULL THEN t."regionId" WHEN o."regionSaisieId" IS NOT NULL THEN o."regionSaisieId" WHEN o."ouvrageId" IS NOT NULL THEN ou."regionId" WHEN o."chantierId" IS NOT NULL THEN ch."regionId" ELSE mi."regionId" END) = ${listeRegions(p.regions)}`;
}

/** Idem pour un defaut : troncon, ouvrage, mission, puis l'observation qui le contient. Alias : `t`, `ou`, `mi`, `ob`, `obt`, `obou`, `obch`, `obmi`. */
export function filtreRegionDefautSql(p: Portee): Prisma.Sql {
  if (p.regions === null) return Prisma.sql`TRUE`;
  return Prisma.sql`(CASE
      WHEN d."tronconId" IS NOT NULL THEN t."regionId"
      WHEN d."ouvrageId" IS NOT NULL THEN ou."regionId"
      WHEN d."missionId" IS NOT NULL THEN mi."regionId"
      WHEN ob."tronconId" IS NOT NULL THEN obt."regionId"
      WHEN ob."regionSaisieId" IS NOT NULL THEN ob."regionSaisieId"
      WHEN ob."ouvrageId" IS NOT NULL THEN obou."regionId"
      WHEN ob."chantierId" IS NOT NULL THEN obch."regionId"
      ELSE obmi."regionId" END) = ${listeRegions(p.regions)}`;
}

/** Idem pour une inspection : troncon, puis ouvrage. Alias : `t`, `ou`. */
export function filtreRegionInspectionSql(p: Portee): Prisma.Sql {
  if (p.regions === null) return Prisma.sql`TRUE`;
  return Prisma.sql`(CASE WHEN i."tronconId" IS NOT NULL THEN t."regionId" ELSE ou."regionId" END) = ${listeRegions(p.regions)}`;
}

/** Une portion herite de la region de son troncon. Alias : `t`. */
export function filtreRegionPortionSql(p: Portee): Prisma.Sql {
  if (p.regions === null) return Prisma.sql`TRUE`;
  return Prisma.sql`t."regionId" = ${listeRegions(p.regions)}`;
}

// ------------------------------------------------------------------ lignes candidates (SQL) et resume (contrat 3.1)

export type NatureReleve = TypeReleve;

/** Ligne rendue par les requetes de candidats. Toutes les colonnes sont explicites : aucun `SELECT *` ne fuit vers la reponse. */
export interface LigneReleve {
  nature: NatureReleve;
  id: string;
  constateLe: Date;
  ecritLe: Date;
  auteurId: string;
  auteurNom: string;
  libelle: string | null;
  /** Observation : FAIBLE, MOYENNE, FORTE. Defaut : 1 a 5 en texte. Inspection et portion : nulle. */
  gravite: string | null;
  statutBrut: string | null;
  /** Portion : `ROULAGE` ou `SAISIE_PORTION`. Les autres natures en deduisent leur source. */
  source: string | null;
  tronconId: string | null;
  ouvrageId: string | null;
  chantierId: string | null;
  lat: number | null;
  lon: number | null;
  distanceM: number | null;
  /** Inspection : nombre et premiere photo, dans la ligne. */
  nbPhotosLigne: number | null;
  fichierLigne: string | null;
  /** Portion : observation dont elle est issue (ses photos). */
  observationPhotosId: string | null;
}

export interface GraviteVue { echelle: "FAIBLE_MOYENNE_FORTE" | "UN_A_CINQ"; valeur: string | number }

export interface ReleveResume {
  nature: NatureReleve;
  id: string;
  constateLe: string;
  ecritLe: string;
  auteur: { id: string; nom: string };
  source: "INSPECTION" | "OBSERVATION_TERRAIN" | "DEFAUT_TERRAIN" | "ROULAGE" | "SAISIE_PORTION";
  libelle: string | null;
  gravite: GraviteVue | null;
  validation: "A_VALIDER" | "VALIDE" | "REJETE" | "A_CORRIGER" | null;
  nbPhotos: number;
  vignette: { mediaId: string; fichier: string } | null;
  rattachement: "CONFIRME" | "A_CONFIRMER";
  dateFuture: boolean;
  misesAJour: Array<{ id: string; champ: string; valeur: string; statut: string }>;
  distanceM?: number;
  lat?: number;
  lon?: number;
  tronconId?: string | null;
  ouvrageId?: string | null;
}

export const SOURCE_DE_NATURE = {
  INSPECTION: "INSPECTION", OBSERVATION: "OBSERVATION_TERRAIN", DEFAUT: "DEFAUT_TERRAIN",
} as const;

interface Medias { n: number; mediaId: string | null; fichier: string | null }

/**
 * Photos et propositions de mise a jour d'un lot de releves, en TROIS requetes au plus quel que soit le nombre de releves
 * (observations, defauts, propositions). Les inspections portent leurs photos dans la ligne. Seuls les medias `PHOTO` d'une observation
 * sont des photos : une note vocale (lot G2, `AUDIO`) n'entre ni dans `nbPhotos` ni dans la vignette.
 */
export async function enrichir(lignes: readonly LigneReleve[], options: { rattachement: "CONFIRME" | "A_CONFIRMER"; maintenant: Date; portee: Pick<Portee, "gestion" | "userId"> }): Promise<ReleveResume[]> {
  const idsObservations = [...new Set(lignes.flatMap((l) => (l.nature === "OBSERVATION" ? [l.id] : l.nature === "PORTION" && l.observationPhotosId ? [l.observationPhotosId] : [])))];
  const idsDefauts = [...new Set(lignes.filter((l) => l.nature === "DEFAUT").map((l) => l.id))];

  const [mediasObs, mediasDef, propositions] = await Promise.all([
    idsObservations.length === 0 ? [] : prisma.$queryRaw<Array<{ id: string } & Medias>>`
      SELECT m."observationId" AS "id", count(*)::int AS "n",
             (array_agg(m."id" ORDER BY m."createdAt", m."id"))[1] AS "mediaId",
             (array_agg(m."chemin" ORDER BY m."createdAt", m."id"))[1] AS "fichier"
        FROM "medias_observation" m WHERE m."observationId" = ANY(${idsObservations}::text[]) AND m."type" = 'PHOTO' GROUP BY m."observationId"`,
    idsDefauts.length === 0 ? [] : prisma.$queryRaw<Array<{ id: string } & Medias>>`
      SELECT m."defautId" AS "id", count(*)::int AS "n",
             (array_agg(m."id" ORDER BY m."createdAt", m."id"))[1] AS "mediaId",
             (array_agg(m."chemin" ORDER BY m."createdAt", m."id"))[1] AS "fichier"
        FROM "medias_defaut" m WHERE m."defautId" = ANY(${idsDefauts}::text[]) GROUP BY m."defautId"`,
    lignes.length === 0 ? [] : prisma.miseAJourTerrain.findMany({
      where: {
        statut: { not: "REJETE" },
        OR: (["Observation", "Defaut", "Inspection", "Portion"] as const).flatMap((t) => {
          const ids = lignes.filter((l) => l.nature === (t.toUpperCase() as NatureReleve)).map((l) => l.id);
          return ids.length ? [{ releveType: t, releveId: { in: ids } }] : [];
        }),
      },
      select: { id: true, champ: true, valeurProposee: true, statut: true, releveType: true, releveId: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const parObs = new Map(mediasObs.map((m) => [m.id, m]));
  const parDef = new Map(mediasDef.map((m) => [m.id, m]));

  return lignes.map((l): ReleveResume => {
    let medias: Medias = { n: 0, mediaId: null, fichier: null };
    if (l.nature === "OBSERVATION") medias = parObs.get(l.id) ?? medias;
    else if (l.nature === "DEFAUT") medias = parDef.get(l.id) ?? medias;
    else if (l.nature === "PORTION" && l.observationPhotosId) medias = parObs.get(l.observationPhotosId) ?? medias;
    else if (l.nature === "INSPECTION") medias = { n: l.nbPhotosLigne ?? 0, mediaId: l.fichierLigne, fichier: l.fichierLigne };
    const source: ReleveResume["source"] = l.nature === "PORTION" ? (l.source?.startsWith("roulage:") ? "ROULAGE" : "SAISIE_PORTION") : SOURCE_DE_NATURE[l.nature];
    return {
      nature: l.nature,
      id: l.id,
      constateLe: l.constateLe.toISOString(),
      ecritLe: l.ecritLe.toISOString(),
      auteur: { id: l.auteurId, nom: l.auteurNom },
      source,
      libelle: l.libelle,
      gravite: l.gravite === null ? null : l.nature === "DEFAUT" ? { echelle: "UN_A_CINQ", valeur: Number(l.gravite) } : { echelle: "FAIBLE_MOYENNE_FORTE", valeur: l.gravite },
      validation: validationDuReleve(l.nature, l.statutBrut),
      nbPhotos: medias.n,
      // Une vignette que `GET /api/photos/:fichier` refuserait n'est pas rendue (revue F1, m11) : la photo d'une inspection est servie a son
      // auteur et aux responsables ; celle d'une portion vient d'une observation dont la portee n'est pas connue ici.
      vignette: medias.mediaId && medias.fichier && (options.portee.gestion || (l.nature !== "PORTION" && (l.nature !== "INSPECTION" || l.auteurId === options.portee.userId)))
        ? { mediaId: medias.mediaId, fichier: medias.fichier } : null,
      rattachement: options.rattachement,
      dateFuture: estDansLeFutur(l.constateLe, options.maintenant),
      misesAJour: propositions
        .filter((p) => p.releveType.toUpperCase() === l.nature && p.releveId === l.id)
        .map((p) => ({ id: p.id, champ: p.champ, valeur: p.valeurProposee, statut: p.statut })),
      ...(l.distanceM !== null ? { distanceM: Math.round(l.distanceM * 10) / 10 } : {}),
      ...(l.lat !== null && l.lon !== null ? { lat: l.lat, lon: l.lon } : {}),
    };
  });
}
