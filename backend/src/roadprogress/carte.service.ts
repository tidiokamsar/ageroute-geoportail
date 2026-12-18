import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  BORNES, filtrerActivites, methodeSection, motifSansGeometrie, resumerEtats, resumeVide, toleranceSimplification,
  LIBELLES_METHODE, LIBELLES_SANS_GEOMETRIE, type FiltreActivites, type ResumeEtats,
} from "./carte.regles";


/**
 * Lectures de la carte RoadProgress (Lot 2, docs/roadprogress/CONTRAT-LOT-02.md ; Lot 1 unification :
 * docs/roadprogress/CONTRAT-LOT-01.md pour les couches de reference et les filtres de categorie). LECTURE SEULE :
 * aucune ecriture, aucune copie.
 *
 * LA GEOMETRIE D'UNE SECTION EST DERIVEE A LA LECTURE (contrat 3.1), jamais stockee : portion, intervalle en metres le long du
 * trace (fraction = metres / longueur geodesique, la convention de `reseau/portions.service.ts` et de `sections.service.ajouter`),
 * ou troncon entier. Un trace absent ou invalide ne produit AUCUNE geometrie : la section reste listee, avec son motif.
 *
 * AUCUN CHAMP FINANCIER : les SELECT ci-dessous nomment leurs colonnes une a une ; entreprise, bailleur, montant, numero de
 * contrat, `coutRehabEstime` et observations libres n'y figurent pas (teste sur le SQL envoye).
 *
 * `regions` : null = compte national ; sinon les regions visibles (perimetre recalcule par l'appelant a chaque requete).
 * Les couches de reference (referentielCarte, ouvragesReferentiel) appliquent le MEME perimetre, sur la region du troncon
 * ou de l'ouvrage.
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

/** Meme regle de perimetre, sur une table qui porte sa region (troncons, ouvrages). */
function perimetreRegional(regions: readonly number[] | null, alias: string): Prisma.Sql {
  return perimetreChantier(regions, alias);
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
  /** Categories de reseau touchees (RP-F-002) : le chantier porte le troncon principal ou une section en vigueur sur un troncon de cette classe. */
  classes?: readonly string[];
  /** Troncon designe (RP-F-002) : troncon principal du chantier OU troncon d'une de ses sections en vigueur. */
  tronconId?: string;
  filtre: FiltreActivites;
  zoom?: number;
  limite?: number;
}

/**
 * Condition « le chantier touche un troncon qui satisfait ces conditions » : son TRONCON PRINCIPAL, ou le troncon d'une de
 * ses sections en vigueur. C'est exactement la regle deja servie pour les ouvrages d'un projet (`METHODE_OUVRAGES`) : elle est
 * documentee avec la reponse, elle n'est pas une emprise. Un troncon archive (`deletedAt`) n'est jamais un rattachement.
 */
function toucheTroncon(classes: readonly string[] | undefined, tronconId: string | undefined): Prisma.Sql {
  if (!classes?.length && !tronconId) return Prisma.empty;
  const conditions = (alias: Prisma.Sql, colonne: Prisma.Sql): Prisma.Sql[] => {
    const conds: Prisma.Sql[] = [];
    if (classes?.length) conds.push(Prisma.sql`${colonne}::text IN (${Prisma.join([...classes])})`);
    if (tronconId) conds.push(Prisma.sql`${alias} = ${tronconId}`);
    return conds;
  };
  const principal = conditions(Prisma.sql`t3.id`, Prisma.sql`t3.classe`);
  const sections = conditions(Prisma.sql`t4.id`, Prisma.sql`t4.classe`);
  return Prisma.sql`AND (
    EXISTS (SELECT 1 FROM troncons t3 WHERE t3.id = c."tronconId" AND t3."deletedAt" IS NULL AND ${Prisma.join(principal, " AND ")})
    OR EXISTS (
      SELECT 1 FROM chantier_sections s3 JOIN troncons t4 ON t4.id = s3."tronconId"
       WHERE s3."chantierId" = c.id AND s3."retireLe" IS NULL AND t4."deletedAt" IS NULL AND ${Prisma.join(sections, " AND ")}))`;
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
    ${toucheTroncon(o.classes, o.tronconId)}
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
  // Fraicheur du dossier (§6.1 Qualite) : la derniere mise a jour du projet dans son module source. Date systeme,
  // DISTINCTE des dates metier ; l'ecran la libelle comme telle.
  updatedAt: true,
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
  // Sections en vigueur ET sections RETIREES (§6.1 du cahier : « liste des sections en vigueur et retirees »). Une section
  // retiree reste lisible (suppression logique), avec son motif ; l'ecran la liste sans la dessiner.
  const [lignes, lignesRetirees] = await Promise.all([
    lireSections(Prisma.sql`s."chantierId" = ${projet.id} AND s."retireLe" IS NULL`, tol, BORNES.sectionsParProjet + 1),
    lireSections(Prisma.sql`s."chantierId" = ${projet.id} AND s."retireLe" IS NOT NULL`, tol, BORNES.sectionsRetirees + 1),
  ]);
  const sectionsTronquees = lignes.length > BORNES.sectionsParProjet;
  // Garde defensive : la requete ne rend que des retireLe NOT NULL ; une ligne sans retrait n'entre jamais dans cette liste.
  const retirees = lignesRetirees.filter((l) => l.retireLe !== null);
  const sectionsRetireesTronquees = retirees.length > BORNES.sectionsRetirees;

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
    sectionsRetirees: retirees.slice(0, BORNES.sectionsRetirees).map(presenterSection),
    activitesHorsSection,
    comptes: {
      sections: sections.length,
      sectionsRetirees: Math.min(retirees.length, BORNES.sectionsRetirees),
      sectionsSansGeometrie: sections.filter((s) => s.geometrie === null).length,
      activitesDocumentees: toutes.length,
      activitesRetenues: retenues.length,
      activitesNonDateesEcartees: nonDatees,
    },
    tronque: { sections: sectionsTronquees, sectionsRetirees: sectionsRetireesTronquees, activites: activitesTronquees },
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

// ============================ DOSSIERS 360 (Lot 2 IQ : fiches, §6 du cahier) ============================

/**
 * Fiche d'une ACTIVITE (§6.4) : vue detaillee en LECTURE SEULE d'un enregistrement ActiviteChantier -- catalogue, dates,
 * auteur, provenance, statut de validation et son HISTORIQUE (table `validations`, gouvernance commune). Ce n'est pas un
 * second formulaire de gestion : l'ecran renvoie au module Chantiers pour toute modification.
 *
 * Droits : le module source `chantiers` est verifie par la route ; ici, le PERIMETRE TERRITORIAL du chantier porteur
 * (404 uniforme hors perimetre ou chantier archive, comme la fiche d'un projet). SELECT nomme colonne par colonne :
 * aucun champ financier n'existe sur l'activite, et rien d'ailleurs n'est lu.
 */
export async function activiteDetail(o: { id: string; regions: readonly number[] | null }) {
  const a = await prisma.activiteChantier.findFirst({
    where: {
      id: o.id,
      deletedAt: null,
      chantier: { deletedAt: null, ...(o.regions === null ? {} : { regionId: { in: [...o.regions] } }) },
    },
    select: {
      id: true, chantierId: true, sectionId: true, debutLe: true, finLe: true, source: true, notes: true,
      statutValidation: true, version: true, createdAt: true,
      catalogue: { select: { code: true, libelle: true, ordre: true } },
      constatePar: { select: { nomComplet: true } },
      chantier: { select: { id: true, intitule: true, statut: true, regionId: true } },
      section: { select: { id: true, debutM: true, finM: true, retireLe: true, troncon: { select: { id: true, code: true, nom: true } } } },
    },
  });
  if (!a) return null;
  // L'historique de validation vit dans la table commune `validations` (ecrite par la route de decision) : chaque ligne
  // porte l'etat avant/apres, le decideur, sa date et son motif. Lecture seule ici ; les dates de DECISION restent
  // distinctes des dates metier de l'activite.
  const validations = await prisma.validation.findMany({
    where: { entityType: "ActiviteChantier", entityId: a.id },
    select: {
      id: true, statutAvant: true, statutApres: true, decideA: true, commentaire: true, source: true,
      decidePar: { select: { nomComplet: true } },
    },
    orderBy: { decideA: "asc" },
    take: 100,
  });
  return {
    activite: {
      ...presenterActivite(a),
      version: a.version,
    },
    chantier: a.chantier,
    section: a.section
      ? {
          id: a.section.id, debutM: a.section.debutM, finM: a.section.finM, retireLe: a.section.retireLe,
          troncon: a.section.troncon,
        }
      : null,
    validations: validations.map((v) => ({
      id: v.id, statutAvant: v.statutAvant, statutApres: v.statutApres, decideA: v.decideA,
      decidePar: v.decidePar?.nomComplet ?? null, commentaire: v.commentaire, source: v.source,
    })),
    // Aucune mecanique de rattachement d'un media a une activite n'existe dans le schema (constat du Lot 3) : l'ecran
    // le dit plutot que de proposer une association inventee.
    pieces: { disponible: false, raison: "Aucune pièce rattachée : le schéma ne porte pas de lien média-activité (rattachement prévu par un lot ultérieur)." },
  };
}

/**
 * Ordres de travaux d'un OUVRAGE (§6.3 « interventions associées ») : la cle metier `ordres_travaux.ouvrageId` du module
 * source. Le module ne propose aucune lecture filtree par ouvrage : cette route reprend SA regle (module `ordres-travaux`,
 * verifie par la route) et y ajoute le perimetre territorial DU MODULE (region de l'OT ; un OT sans region est invisible
 * d'un compte regional, meme regle que la liste du module). SELECT nomme colonne par colonne : numero, titre, types,
 * statuts et dates -- AUCUN champ financier (coutEstimeGnf, coutReelGnf, entreprise ne sont pas lus).
 */
export async function ordresTravauxOuvrage(o: { id: string; regions: readonly number[] | null }) {
  const ouvrage = await prisma.ouvrage.findFirst({ where: { id: o.id, deletedAt: null }, select: { id: true, nom: true } });
  if (!ouvrage) return null;
  const lignes = await prisma.ordreTravaux.findMany({
    where: { ouvrageId: o.id, deletedAt: null, ...(o.regions === null ? {} : { regionId: { in: [...o.regions] } }) },
    select: {
      id: true, numero: true, titre: true, typeIntervention: true, statut: true, priorite: true,
      dateEcheance: true, dateDebutReel: true, dateFinReelle: true, createdAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: BORNES.ordresTravauxParOuvrage + 1,
  });
  return {
    ouvrage: { id: ouvrage.id, nom: ouvrage.nom },
    ordres: lignes.slice(0, BORNES.ordresTravauxParOuvrage),
    tronque: lignes.length > BORNES.ordresTravauxParOuvrage,
  };
}

// ============================ COUCHES DE REFERENCE (Lot 1 : unification, cahier 5.3) ============================

/**
 * Les couches du REFERENTIEL, distinctes de la carte des travaux : le reseau routier (troncons par classe RN, RR, RU...)
 * et les ouvrages du patrimoine. Elles lisent LES TABLES DE LEUR MODULE SOURCE, avec la regle de lecture de ce module
 * (lecture du patrimoine ouverte a tout compte connecte, decision documentee dans `inventaire-acces.test.ts`,
 * entree `GET /api/(troncons|ouvrages|...)`) -- et le PERIMETRE TERRITORIAL en plus, plus strict que cette lecture
 * ouverte : un compte regional ne recoit que les troncons et ouvrages de ses regions.
 *
 * RP-F-005 : chaque couche porte sa provenance et sa date de reference, CALCULEE DANS LE PERIMETRE FILTRE (max de
 * `updatedAt`) -- jamais une date inventee. Un objet portant `sourceType`/`sourceDetectedAt` les transporte tels quels.
 * AUCUN CHAMP FINANCIER : `coutRehabEstime` et `observations` des troncons ne sont PAS lus, comme partout dans ce service.
 */

export const PROVENANCE_REFERENTIEL =
  "Référentiel routier (module Tronçons) : lecture du patrimoine ouverte aux comptes connectés, périmètre régional appliqué.";
export const PROVENANCE_OUVRAGES =
  "Référentiel des ouvrages : lecture du patrimoine ouverte aux comptes connectés, périmètre régional appliqué.";

export interface OptionsReferentiel {
  regions: readonly number[] | null;
  /** Region CHOISIE dans l'ecran (filtre d'adresse) : elle restreint encore le perimetre, jamais l'inverse. */
  regionId?: number;
  classes?: readonly string[];
  prefecture?: string;
  zoom?: number;
  limite?: number;
}

export interface TronconCarte {
  id: string;
  code: string;
  nom: string;
  classe: string;
  regionId: number;
  region: string | null;
  prefecture: string | null;
  longueurKm: number;
  sourceType: string | null;
  sourceDetectedAt: Date | null;
  geometrie: unknown | null;
}

interface FiltreReferentiel { where: Prisma.Sql; whereAvecTrace: Prisma.Sql }

function filtreReferentiel(o: OptionsReferentiel, avecTrace: boolean): FiltreReferentiel {
  const base = Prisma.sql`t."deletedAt" IS NULL ${perimetreRegional(o.regions, "t")}
    ${o.regionId ? Prisma.sql`AND t."regionId" = ${o.regionId}` : Prisma.empty}
    ${o.classes?.length ? Prisma.sql`AND t.classe::text IN (${Prisma.join([...o.classes])})` : Prisma.empty}
    ${o.prefecture ? Prisma.sql`AND lower(t.prefecture) = lower(${o.prefecture})` : Prisma.empty}`;
  return { where: base, whereAvecTrace: avecTrace ? Prisma.sql`${base} AND t.geom IS NOT NULL` : base };
}

/**
 * Couche RESEAU ROUTIER : troncons du referentiel par classe. Un troncon sans tracé n'est jamais dessine ni place :
 * il reste compte (`sansTrace`) pour que la couche ne fasse pas croire a un reseau complet.
 */
export async function referentielCarte(o: OptionsReferentiel) {
  const limite = Math.min(o.limite ?? BORNES.referentielParDefaut, BORNES.referentielMax);
  const tol = toleranceSimplification(o.zoom);
  const { whereAvecTrace, where } = filtreReferentiel(o, true);

  const lignes = await prisma.$queryRaw<
    { id: string; code: string; nom: string; classe: string; regionId: number; region: string | null; prefecture: string | null;
      longueurKm: number; sourceType: string | null; sourceDetectedAt: Date | null; geometrie: string | null }[]
  >`
    SELECT t.id, t.code, t.nom, t.classe::text AS classe, t."regionId", r.nom AS region, t.prefecture,
           t."longueurKm", t."sourceType"::text AS "sourceType", t."sourceDetectedAt",
           ST_AsGeoJSON(ST_SimplifyPreserveTopology(t.geom, ${tol}), 6) AS geometrie
      FROM troncons t LEFT JOIN regions r ON r.id = t."regionId"
     WHERE ${whereAvecTrace}
     ORDER BY t.code
     LIMIT ${limite + 1}
  `;
  const tronque = lignes.length > limite;

  const [compte] = await prisma.$queryRaw<{ total: number; sansTrace: number; majLe: Date | null }[]>`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE t.geom IS NULL)::int AS "sansTrace",
           max(t."updatedAt") AS "majLe"
      FROM troncons t WHERE ${where}
  `;

  // La liste des prefectures sert le filtre du meme nom (RP-F-002) : valeurs DISTINCTES du perimetre du compte, jamais
  // une liste nationale. `prefecture` est une saisie libre du referentiel : elle peut etre absente pour une partie du reseau.
  const prefectures = await prisma.$queryRaw<{ prefecture: string }[]>`
    SELECT DISTINCT t.prefecture AS prefecture FROM troncons t
     WHERE t."deletedAt" IS NULL AND t.prefecture IS NOT NULL ${perimetreRegional(o.regions, "t")}
     ${o.regionId ? Prisma.sql`AND t."regionId" = ${o.regionId}` : Prisma.empty}
     ORDER BY 1 LIMIT 200
  `;

  return {
    provenance: PROVENANCE_REFERENTIEL,
    dateReference: compte?.majLe ?? null,
    troncons: lignes.slice(0, limite).map((l) => ({
      ...l,
      geometrie: l.geometrie ? JSON.parse(l.geometrie) : null,
    })),
    total: compte?.total ?? 0,
    sansTrace: compte?.sansTrace ?? 0,
    tronque,
    limite,
    prefectures: prefectures.map((p) => p.prefecture),
  };
}

export type ReponseReferentiel = Awaited<ReturnType<typeof referentielCarte>>;

export interface OptionsOuvragesReferentiel {
  regions: readonly number[] | null;
  /** Region CHOISIE dans l'ecran : restreint encore le perimetre, jamais l'inverse. */
  regionId?: number;
  zoom?: number;
  limite?: number;
}

/**
 * Couche OUVRAGES du patrimoine : actifs PONCTUELS (geom, une position) ET LINEAIRES (geomLigne, une etendue le long du
 * troncon, derivee des abscisses -- convention du modele, jamais recalculée ici). Un ouvrage ni ponctue ni lineaire
 * n'est pas place : il reste compte (`sansLocalisation`).
 */
export async function ouvragesReferentiel(o: OptionsOuvragesReferentiel) {
  const limite = Math.min(o.limite ?? BORNES.ouvragesReferentielParDefaut, BORNES.ouvragesReferentielMax);
  const perimetre = Prisma.sql`${perimetreRegional(o.regions, "o")}
    ${o.regionId ? Prisma.sql`AND o."regionId" = ${o.regionId}` : Prisma.empty}`;

  const lignes = await prisma.$queryRaw<
    { id: string; nom: string; type: string; etat: string; pk: number | null; code: string | null; tronconId: string | null;
      tronconCode: string | null; region: string | null; lat: number | null; lon: number | null; ligne: string | null;
      sourceType: string | null; sourceDetectedAt: Date | null; repris: boolean; derniereInspectionDate: Date | null }[]
  >`
    SELECT o.id, o.nom, o.type::text AS type, o.etat::text AS etat, o.pk, o.code, o."tronconId", t.code AS "tronconCode", r.nom AS region,
           ST_Y(o.geom) AS lat, ST_X(o.geom) AS lon, ST_AsGeoJSON(o."geomLigne", 6) AS ligne,
           o."sourceType"::text AS "sourceType", o."sourceDetectedAt",
           COALESCE(o."sourceReference" LIKE 'ouvrage_osm:%', false) AS repris, o."derniereInspectionDate"
      FROM ouvrages o
      LEFT JOIN troncons t ON t.id = o."tronconId"
      LEFT JOIN regions r ON r.id = o."regionId"
     WHERE o."deletedAt" IS NULL ${perimetre}
     ORDER BY o.type, o.nom, o.id
     LIMIT ${limite + 1}
  `;
  const tronque = lignes.length > limite;

  const [compte] = await prisma.$queryRaw<{ total: number; sansLocalisation: number; majLe: Date | null }[]>`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE o.geom IS NULL AND o."geomLigne" IS NULL)::int AS "sansLocalisation",
           max(o."updatedAt") AS "majLe"
      FROM ouvrages o WHERE o."deletedAt" IS NULL ${perimetre}
  `;

  return {
    provenance: PROVENANCE_OUVRAGES,
    dateReference: compte?.majLe ?? null,
    ouvrages: lignes.slice(0, limite).map((l) => ({
      ...l,
      ligne: l.ligne ? JSON.parse(l.ligne) : null,
      localise: l.lat !== null && l.lon !== null,
    })),
    total: compte?.total ?? 0,
    sansLocalisation: compte?.sansLocalisation ?? 0,
    tronque,
    limite,
  };
}

export type ReponseOuvragesReferentiel = Awaited<ReturnType<typeof ouvragesReferentiel>>;
