import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  BORNES, filtrerActivites, methodeSection, motifSansGeometrie, resumerEtats, resumeVide, toleranceSimplification,
  LIBELLES_METHODE, LIBELLES_SANS_GEOMETRIE, type FiltreActivites, type ResumeEtats,
} from "./carte.regles";

/**
 * Lectures de la carte RoadProgress (Lot 2, docs/roadprogress/CONTRAT-LOT-02.md). LECTURE SEULE : aucune ecriture, aucune copie.
 *
 * LA GEOMETRIE D'UNE SECTION EST DERIVEE A LA LECTURE (contrat 3.1), jamais stockee : portion, intervalle en metres le long du
 * trace (fraction = metres / longueur geodesique, la convention de `reseau/portions.service.ts` et de `sections.service.ajouter`),
 * ou troncon entier. Un trace absent ou invalide ne produit AUCUNE geometrie : la section reste listee, avec son motif.
 *
 * AUCUN CHAMP FINANCIER : les SELECT ci-dessous nomment leurs colonnes une a une ; entreprise, bailleur, montant, numero de
 * contrat et observations libres n'y figurent pas (teste sur le SQL envoye).
 *
 * `regions` : null = compte national ; sinon les regions visibles (perimetre recalcule par l'appelant a chaque requete).
 */

/**
 * Geometrie d'une section en vigueur ou retiree. Aliases attendus : `s` (chantier_sections), `t` (troncons), `p` (portions,
 * LEFT JOIN). Fragment UNIQUE : la carte des projets, la carte d'un projet, la fiche de section et le compte des projets
 * non localises l'emploient tous, pour qu'ils ne divergent jamais sur ce qui est localisable.
 */
export const GEOM_SECTION_SQL = `(CASE
    WHEN s."portionId" IS NOT NULL THEN p.geom
    WHEN t.geom IS NULL OR NOT ST_IsValid(t.geom) OR ST_Length(t.geom::geography) <= 0 THEN NULL
    WHEN s."debutM" IS NOT NULL AND s."finM" IS NOT NULL THEN
      CASE WHEN s."debutM" >= ST_Length(t.geom::geography) THEN NULL
      ELSE ST_LineSubstring(t.geom,
        LEAST(1, GREATEST(0, s."debutM" / ST_Length(t.geom::geography))),
        LEAST(1, GREATEST(0, s."finM" / ST_Length(t.geom::geography)))) END
    ELSE t.geom END)`;
const GEOM_SECTION = Prisma.raw(GEOM_SECTION_SQL);

function perimetreChantier(regions: readonly number[] | null, alias = "c"): Prisma.Sql {
  if (regions === null) return Prisma.empty;
  if (regions.length === 0) return Prisma.sql`AND FALSE`;
  return Prisma.sql`AND ${Prisma.raw(`${alias}."regionId"`)} IN (${Prisma.join([...regions])})`;
}

/** Condition SQL « au moins une activite du chantier `c` repond au filtre » (meme regle de periode que `chevauchement`). */
function existeActivite(f: FiltreActivites): Prisma.Sql {
  const conds: Prisma.Sql[] = [Prisma.sql`a."chantierId" = c.id`, Prisma.sql`a."deletedAt" IS NULL`];
  if (f.codes?.length) conds.push(Prisma.sql`k.code IN (${Prisma.join([...f.codes])})`);
  if (f.statuts?.length) conds.push(Prisma.sql`a."statutValidation"::text IN (${Prisma.join([...f.statuts])})`);
  if (f.au) conds.push(Prisma.sql`COALESCE(a."debutLe", a."finLe") <= ${f.au}`);
  if (f.du) conds.push(Prisma.sql`COALESCE(a."finLe", a."debutLe") >= ${f.du}`);
  return Prisma.sql`AND EXISTS (SELECT 1 FROM activites_chantier a JOIN catalogue_activites_travaux k ON k.id = a."catalogueId" WHERE ${Prisma.join(conds, " AND ")})`;
}

// ============================ CARTE DES PROJETS ============================

export interface OptionsCarteProjets {
  regions: readonly number[] | null;
  regionId?: number;
  statuts?: readonly string[];
  filtre: FiltreActivites;
  zoom?: number;
  limite?: number;
}

export interface ProjetCarte {
  id: string;
  intitule: string;
  statut: string;
  regionId: number;
  region: string | null;
  referenceReseauNational: string | null;
  pkDebut: number | null;
  pkFin: number | null;
  /** D'ou vient le trace dessine : la geometrie du chantier, ou la reunion de ses sections en vigueur ; null = non localise. */
  methodeEmprise: "GEOMETRIE_CHANTIER" | "SECTIONS" | null;
  geometrie: unknown | null;
  sectionsEnVigueur: number;
  etatsActivites: ResumeEtats;
}

export async function carteProjets(o: OptionsCarteProjets) {
  const limite = Math.min(o.limite ?? BORNES.projetsParDefaut, BORNES.projetsMax);
  const tol = toleranceSimplification(o.zoom);
  const filtreActivite = o.filtre.codes?.length || o.filtre.statuts?.length || o.filtre.du || o.filtre.au ? existeActivite(o.filtre) : Prisma.empty;
  const where = Prisma.sql`c."deletedAt" IS NULL ${perimetreChantier(o.regions)}
    ${o.regionId ? Prisma.sql`AND c."regionId" = ${o.regionId}` : Prisma.empty}
    ${o.statuts?.length ? Prisma.sql`AND c.statut::text IN (${Prisma.join([...o.statuts])})` : Prisma.empty}
    ${filtreActivite}`;

  const lignes = await prisma.$queryRaw<
    { id: string; intitule: string; statut: string; regionId: number; region: string | null; referenceReseauNational: string | null;
      pkDebut: number | null; pkFin: number | null; methodeEmprise: "GEOMETRIE_CHANTIER" | "SECTIONS" | null; geometrie: string | null }[]
  >`
    SELECT c.id, c.intitule, c.statut::text AS statut, c."regionId", r.nom AS region, c."referenceReseauNational", c."pkDebut", c."pkFin",
           CASE WHEN c.geom IS NOT NULL THEN 'GEOMETRIE_CHANTIER' WHEN sec.geom IS NOT NULL THEN 'SECTIONS' END AS "methodeEmprise",
           ST_AsGeoJSON(ST_SimplifyPreserveTopology(COALESCE(c.geom, sec.geom), ${tol}), 6) AS geometrie
      FROM chantiers c
      LEFT JOIN regions r ON r.id = c."regionId"
      LEFT JOIN LATERAL (
        SELECT ST_Collect(${GEOM_SECTION}) AS geom
          FROM chantier_sections s JOIN troncons t ON t.id = s."tronconId" LEFT JOIN portions p ON p.id = s."portionId"
         WHERE s."chantierId" = c.id AND s."retireLe" IS NULL
      ) sec ON TRUE
     WHERE ${where}
     ORDER BY c.intitule, c.id
     LIMIT ${limite + 1}
  `;
  const tronque = lignes.length > limite;
  const page = lignes.slice(0, limite);

  const [compte] = await prisma.$queryRaw<{ total: number; nonLocalises: number }[]>`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE c.geom IS NULL AND NOT EXISTS (
             SELECT 1 FROM chantier_sections s JOIN troncons t ON t.id = s."tronconId" LEFT JOIN portions p ON p.id = s."portionId"
              WHERE s."chantierId" = c.id AND s."retireLe" IS NULL AND ${GEOM_SECTION} IS NOT NULL))::int AS "nonLocalises"
      FROM chantiers c WHERE ${where}
  `;

  const ids = page.map((l) => l.id);
  const [etats, sections] = ids.length
    ? await Promise.all([
        prisma.activiteChantier.groupBy({ by: ["chantierId", "statutValidation"], where: { chantierId: { in: ids }, deletedAt: null }, _count: { _all: true } }),
        prisma.chantierSection.groupBy({ by: ["chantierId"], where: { chantierId: { in: ids }, retireLe: null }, _count: { _all: true } }),
      ])
    : [[], []];
  const etatsPar = new Map<string, ResumeEtats>();
  for (const e of etats) {
    const r = etatsPar.get(e.chantierId) ?? resumeVide();
    r[e.statutValidation as keyof ResumeEtats] += e._count._all;
    etatsPar.set(e.chantierId, r);
  }
  const sectionsPar = new Map(sections.map((s) => [s.chantierId, s._count._all]));

  const projets: ProjetCarte[] = page.map((l) => ({
    ...l,
    geometrie: l.geometrie ? JSON.parse(l.geometrie) : null,
    sectionsEnVigueur: sectionsPar.get(l.id) ?? 0,
    etatsActivites: etatsPar.get(l.id) ?? resumeVide(),
  }));
  return { projets, total: compte?.total ?? projets.length, nonLocalises: compte?.nonLocalises ?? 0, tronque, limite };
}

// ============================ SECTIONS (geometrie derivee) ============================

interface LigneSection {
  id: string; chantierId: string; tronconId: string; portionId: string | null; debutM: number | null; finM: number | null;
  commentaire: string | null; creeLe: Date; retireLe: Date | null; motifRetrait: string | null;
  tronconCode: string; tronconNom: string; tronconAvecTrace: boolean; traceValide: boolean; portionAvecGeom: boolean;
  portionRemplacee: boolean; longueurTraceM: number | null; longueurM: number | null; geometrie: string | null; repere: string | null;
}

async function lireSections(where: Prisma.Sql, tol: number, limite: number): Promise<LigneSection[]> {
  return prisma.$queryRaw<LigneSection[]>`
    SELECT s.id, s."chantierId", s."tronconId", s."portionId", s."debutM", s."finM", s.commentaire, s."creeLe", s."retireLe", s."motifRetrait",
           t.code AS "tronconCode", t.nom AS "tronconNom",
           (t.geom IS NOT NULL) AS "tronconAvecTrace",
           (t.geom IS NOT NULL AND ST_IsValid(t.geom)) AS "traceValide",
           (p.geom IS NOT NULL) AS "portionAvecGeom",
           (p."remplaceeLe" IS NOT NULL) AS "portionRemplacee",
           CASE WHEN t.geom IS NOT NULL AND ST_IsValid(t.geom) THEN ST_Length(t.geom::geography) END AS "longueurTraceM",
           CASE WHEN g.geom IS NOT NULL THEN ST_Length(g.geom::geography) END AS "longueurM",
           ST_AsGeoJSON(ST_SimplifyPreserveTopology(g.geom, ${tol}), 6) AS geometrie,
           CASE WHEN g.geom IS NULL THEN NULL
                WHEN GeometryType(g.geom) = 'LINESTRING' THEN ST_AsGeoJSON(ST_LineInterpolatePoint(g.geom, 0.5), 6)
                ELSE ST_AsGeoJSON(ST_PointOnSurface(g.geom), 6) END AS repere
      FROM chantier_sections s
      JOIN troncons t ON t.id = s."tronconId"
      LEFT JOIN portions p ON p.id = s."portionId"
      LEFT JOIN LATERAL (SELECT ${GEOM_SECTION} AS geom) g ON TRUE
     WHERE ${where}
     ORDER BY s."creeLe", s.id
     LIMIT ${limite}
  `;
}

function presenterSection(l: LigneSection) {
  const methode = methodeSection(l);
  const debutHorsTrace = methode === "INTERVALLE" && l.longueurTraceM !== null && l.debutM !== null && l.debutM >= l.longueurTraceM;
  const motif = debutHorsTrace ? null : motifSansGeometrie(methode, l);
  return {
    id: l.id,
    chantierId: l.chantierId,
    troncon: { id: l.tronconId, code: l.tronconCode, nom: l.tronconNom },
    portionId: l.portionId,
    portionRemplacee: l.portionId ? l.portionRemplacee : null,
    debutM: l.debutM,
    finM: l.finM,
    methode,
    methodeLibelle: LIBELLES_METHODE[methode],
    geometrie: l.geometrie ? JSON.parse(l.geometrie) : null,
    repere: l.repere ? JSON.parse(l.repere) : null,
    longueurM: l.longueurM === null ? null : Math.round(Number(l.longueurM)),
    longueurTraceM: l.longueurTraceM === null ? null : Math.round(Number(l.longueurTraceM)),
    // Une borne au-dela du trace n'est jamais « corrigee » en silence : elle est ramenee a la fin du trace ET dite.
    bornesAuDelaDuTrace: methode === "INTERVALLE" && l.longueurTraceM !== null && l.finM !== null && l.finM > Number(l.longueurTraceM) * 1.01,
    sansGeometrie: debutHorsTrace
      ? "Localisation non disponible : le début de l'intervalle est au-delà du tracé du tronçon."
      : motif ? LIBELLES_SANS_GEOMETRIE[motif] : null,
    commentaire: l.commentaire,
    creeLe: l.creeLe,
    retireLe: l.retireLe,
    motifRetrait: l.motifRetrait,
  };
}

export type SectionPresentee = ReturnType<typeof presenterSection>;

// ============================ ACTIVITES ============================

const SELECT_ACTIVITE = {
  id: true, chantierId: true, sectionId: true, debutLe: true, finLe: true, source: true, notes: true, statutValidation: true, createdAt: true,
  catalogue: { select: { code: true, libelle: true, ordre: true } },
  constatePar: { select: { nomComplet: true } },
} as const;

function presenterActivite(a: Prisma.ActiviteChantierGetPayload<{ select: typeof SELECT_ACTIVITE }>) {
  return {
    id: a.id, sectionId: a.sectionId, code: a.catalogue.code, libelle: a.catalogue.libelle, ordre: a.catalogue.ordre,
    debutLe: a.debutLe, finLe: a.finLe, source: a.source, notes: a.notes, statutValidation: a.statutValidation as string,
    auteur: a.constatePar?.nomComplet ?? null, documenteeLe: a.createdAt,
  };
}
export type ActivitePresentee = ReturnType<typeof presenterActivite>;

// ============================ PROVENANCE « INVENTAIRE DU RESEAU NATIONAL » ============================

/** Situation de la section du referentiel actif dont le chantier est issu (`route#rang`), ou null. Lue, jamais copiee. */
export async function provenanceInventaire(reference: string | null) {
  if (!reference) return null;
  const i = reference.lastIndexOf("#");
  const route = reference.slice(0, i);
  const rang = Number(reference.slice(i + 1));
  if (i <= 0 || !Number.isInteger(rang)) return null;
  const [s] = await prisma.$queryRaw<{ sectionId: string; situation: string; situationMotif: string | null; mention: string | null; dateReference: Date; source: string }[]>`
    SELECT s.id AS "sectionId", s.situation, s."situationMotif", s.mention, i."dateReference", i.source
      FROM reseau_national_sections s JOIN reseau_national_imports i ON i.id = s."importId" AND i.actif
     WHERE s.route = ${route} AND s.rang = ${rang}
     LIMIT 1
  `;
  return s ? { reference, ...s } : { reference, sectionId: null, situation: null, situationMotif: null, mention: null, dateReference: null, source: null };
}

// ============================ CARTE D'UN PROJET ============================

const CHAMPS_PROJET = {
  id: true, intitule: true, regionId: true, tronconId: true, pkDebut: true, pkFin: true, avancementPct: true, statut: true,
  statutLocalisation: true, statutValidation: true, dateDebutPrevue: true, dateFinPrevue: true, dateDebutReelle: true, dateFinReelle: true,
  referenceReseauNational: true, region: { select: { id: true, nom: true } },
} as const;

export async function carteProjet(o: { id: string; regions: readonly number[] | null; filtre: FiltreActivites; voitInventaire: boolean; zoom?: number }) {
  const projet = await prisma.chantier.findFirst({
    where: { id: o.id, deletedAt: null, ...(o.regions === null ? {} : { regionId: { in: [...o.regions] } }) },
    select: CHAMPS_PROJET,
  });
  if (!projet) return null;
  const tol = toleranceSimplification(o.zoom ?? 14);

  const [emprise] = await prisma.$queryRaw<{ geometrie: string | null }[]>`
    SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, ${tol}), 6) AS geometrie FROM chantiers WHERE id = ${projet.id}`;
  const lignes = await lireSections(Prisma.sql`s."chantierId" = ${projet.id} AND s."retireLe" IS NULL`, tol, BORNES.sectionsParProjet + 1);
  const sectionsTronquees = lignes.length > BORNES.sectionsParProjet;

  const brutes = await prisma.activiteChantier.findMany({
    where: { chantierId: projet.id, deletedAt: null },
    select: SELECT_ACTIVITE,
    orderBy: [{ debutLe: "asc" }, { createdAt: "asc" }],
    take: BORNES.activitesParProjet + 1,
  });
  const activitesTronquees = brutes.length > BORNES.activitesParProjet;
  const toutes = brutes.slice(0, BORNES.activitesParProjet).map(presenterActivite);
  const { retenues, nonDatees } = filtrerActivites(toutes, o.filtre);

  const sections = lignes.slice(0, BORNES.sectionsParProjet).map(presenterSection).map((s) => {
    const activites = retenues.filter((a) => a.sectionId === s.id);
    return { ...s, activites, etats: resumerEtats(activites), activitesDocumentees: toutes.filter((a) => a.sectionId === s.id).length };
  });
  const idsSections = new Set(sections.map((s) => s.id));
  // Activites rattachees au chantier sans section (emprise principale), ou a une section RETIREE : listees, jamais perdues.
  const activitesHorsSection = retenues.filter((a) => a.sectionId === null || !idsSections.has(a.sectionId));

  return {
    projet: { ...projet, avancementSaisi: projet.avancementPct, avancementPct: undefined },
    provenance: {
      systeme: projet.referenceReseauNational ? "Inventaire du réseau routier national (module Chantiers)" : "Module Chantiers",
      inventaire: o.voitInventaire ? await provenanceInventaire(projet.referenceReseauNational) : null,
    },
    emprise: emprise?.geometrie ? JSON.parse(emprise.geometrie) : null,
    sections,
    activitesHorsSection,
    comptes: {
      sections: sections.length,
      sectionsSansGeometrie: sections.filter((s) => s.geometrie === null).length,
      activitesDocumentees: toutes.length,
      activitesRetenues: retenues.length,
      activitesNonDateesEcartees: nonDatees,
    },
    tronque: { sections: sectionsTronquees, activites: activitesTronquees },
  };
}

// ============================ OUVRAGES D'UN PROJET ============================

export const METHODE_OUVRAGES =
  "Ouvrages du référentiel rattachés au tronçon principal du chantier ou au tronçon d'une de ses sections en vigueur. Ce rattachement ne dit pas que l'ouvrage est dans l'emprise des travaux.";

export async function ouvragesProjet(o: { id: string; regions: readonly number[] | null }) {
  const projet = await prisma.chantier.findFirst({
    where: { id: o.id, deletedAt: null, ...(o.regions === null ? {} : { regionId: { in: [...o.regions] } }) },
    select: { id: true, tronconId: true },
  });
  if (!projet) return null;
  const lignes = await prisma.$queryRaw<
    { id: string; nom: string; type: string; etat: string; pk: number | null; code: string | null; tronconId: string | null;
      tronconCode: string | null; lat: number | null; lon: number | null; ligne: string | null; repris: boolean; derniereInspectionDate: Date | null }[]
  >`
    SELECT o.id, o.nom, o.type::text AS type, o.etat::text AS etat, o.pk, o.code, o."tronconId", t.code AS "tronconCode",
           ST_Y(o.geom) AS lat, ST_X(o.geom) AS lon, ST_AsGeoJSON(o."geomLigne", 6) AS ligne,
           COALESCE(o."sourceReference" LIKE 'ouvrage_osm:%', false) AS repris, o."derniereInspectionDate"
      FROM ouvrages o
      LEFT JOIN troncons t ON t.id = o."tronconId"
     WHERE o."deletedAt" IS NULL
       AND o."tronconId" IN (
         SELECT ${projet.tronconId ?? ""} WHERE ${projet.tronconId !== null}
         UNION SELECT s."tronconId" FROM chantier_sections s WHERE s."chantierId" = ${projet.id} AND s."retireLe" IS NULL)
     ORDER BY t.code NULLS LAST, o.pk NULLS LAST, o.nom
     LIMIT ${BORNES.ouvragesParProjet + 1}
  `;
  const tronque = lignes.length > BORNES.ouvragesParProjet;
  return {
    methode: METHODE_OUVRAGES,
    ouvrages: lignes.slice(0, BORNES.ouvragesParProjet).map((l) => ({
      ...l,
      ligne: l.ligne ? JSON.parse(l.ligne) : null,
      localise: l.lat !== null && l.lon !== null,
    })),
    tronque,
  };
}

// ============================ FICHE DE SECTION ============================

export async function ficheSection(o: { id: string; regions: readonly number[] | null; voitInventaire: boolean }) {
  const [l] = await lireSections(Prisma.sql`s.id = ${o.id}`, 0, 1);
  if (!l) return null;
  const chantier = await prisma.chantier.findFirst({
    where: { id: l.chantierId, deletedAt: null, ...(o.regions === null ? {} : { regionId: { in: [...o.regions] } }) },
    select: { id: true, intitule: true, statut: true, regionId: true, referenceReseauNational: true, region: { select: { nom: true } } },
  });
  // Hors perimetre ou chantier archive : la section n'existe pas pour ce compte (404 uniforme, comme un identifiant inconnu).
  if (!chantier) return null;
  const [activites, portion] = await Promise.all([
    prisma.activiteChantier.findMany({ where: { sectionId: l.id, deletedAt: null }, select: SELECT_ACTIVITE, orderBy: [{ debutLe: "asc" }, { createdAt: "asc" }], take: BORNES.activitesParProjet }),
    l.portionId
      ? prisma.portion.findUnique({
          where: { id: l.portionId },
          select: { id: true, debutM: true, finM: true, revetement: true, etat: true, praticabilite: true, observeeLe: true, statutValidation: true, remplaceeLe: true, source: true },
        })
      : null,
  ]);
  const acts = activites.map(presenterActivite);
  return {
    section: presenterSection(l),
    chantier: { id: chantier.id, intitule: chantier.intitule, statut: chantier.statut, region: chantier.region?.nom ?? null, referenceReseauNational: chantier.referenceReseauNational },
    // La portion homogene est un ETAT DE ROUTE, distinct de la section de travaux (cahier 34) : montree comme contexte, pas comme activite.
    portion,
    activites: acts,
    etats: resumerEtats(acts),
    inventaire: o.voitInventaire ? await provenanceInventaire(chantier.referenceReseauNational) : null,
  };
}

// ============================ CATALOGUE ============================

export async function catalogueActivites() {
  return prisma.catalogueActiviteTravaux.findMany({
    select: { code: true, libelle: true, description: true, ordre: true, actif: true },
    orderBy: [{ ordre: "asc" }, { code: "asc" }],
    take: 200,
  });
}
