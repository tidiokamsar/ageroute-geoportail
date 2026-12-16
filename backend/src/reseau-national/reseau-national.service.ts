import { createHash, randomUUID } from "node:crypto";
import { SITUATIONS_CHANTIER, archiverRegistreAnterieur, synchroniserChantiers, type BilanChantiers } from "./chantiers.sync";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logAuditTransactionnelle } from "../utils/audit";
import { juger, lireCodeTroncon, rangReferentiel, SITUATIONS, CORRESPONDANCES, type Situation, type Correspondance } from "./rapprochement";
import donneesLivrees from "./donnees/sections-2026-12-14.json";

/**
 * Referentiel du reseau routier national et situation des travaux (mandat du 14/12/2026).
 * Contrat : docs/reseau-national/CONTRAT-RESEAU-NATIONAL.md. Rapprochement : rapprochement.ts.
 */

export interface SectionSource {
  ligneSource: number;
  route: string;
  rang: number;
  origine: string | null;
  extremite: string | null;
  revetementSource: string | null;
  distanceKm: number | null;
  mention: string | null;
  situation: string;
  situationMotif: string | null;
}
export interface DonneesSource {
  source: string;
  feuille: string | null;
  dateReference: string;
  sections: SectionSource[];
}

/** Les donnees normalisees livrees avec le code (fichier du 14/12/2026). */
export const DONNEES_LIVREES = donneesLivrees as DonneesSource;

interface TronconRn { id: string; code: string; longueurKm: number; pkFin: number }

export interface ResultatSection {
  route: string;
  rang: number;
  origine: string | null;
  extremite: string | null;
  distanceKm: number | null;
  situation: string;
  correspondance: Correspondance;
  confiance: number;
  longueurTronconsKm: number;
  tronconIds: string[];
  criteres: Record<string, unknown>;
}

/** Rapproche toutes les sections du fichier des troncons existants (lecture seule). */
export async function rapprocher(donnees: DonneesSource): Promise<ResultatSection[]> {
  const troncons = await prisma.$queryRaw<TronconRn[]>`
    SELECT t.id, t.code, ST_Length(t.geom::geography) / 1000.0 AS "longueurKm", t."pkFin" AS "pkFin"
      FROM troncons t
     WHERE t."deletedAt" IS NULL AND t.geom IS NOT NULL AND t.classe::text = 'RN'`;
  // Par route : rang -> troncons.
  const parRoute = new Map<string, Map<number, TronconRn[]>>();
  for (const t of troncons) {
    const lu = lireCodeTroncon(t.code);
    if (!lu) continue;
    const rangs = parRoute.get(lu.route) ?? new Map<number, TronconRn[]>();
    rangs.set(lu.rang, [...(rangs.get(lu.rang) ?? []), t]);
    parRoute.set(lu.route, rangs);
  }
  const lignesParRoute = new Map<string, number>();
  for (const s of donnees.sections) lignesParRoute.set(s.route, (lignesParRoute.get(s.route) ?? 0) + 1);

  return donnees.sections.map((s) => {
    const rangs = parRoute.get(s.route) ?? new Map<number, TronconRn[]>();
    const listeRangs = [...rangs.keys()].sort((a, b) => a - b);
    const rangRef = rangReferentiel(s.rang, listeRangs);
    const retenus = rangs.get(rangRef) ?? [];
    const longueurGeoKm = Math.round(retenus.reduce((n, t) => n + Number(t.longueurKm), 0) * 1000) / 1000;
    const j = juger({
      nbTroncons: retenus.length, longueurGeoKm, distanceKm: s.distanceKm,
      rangsReferentiel: listeRangs.length, lignesFichier: lignesParRoute.get(s.route) ?? 0,
    });
    const pkMax = retenus.length ? Math.max(...retenus.map((t) => Number(t.pkFin) || 0)) : null;
    return {
      route: s.route, rang: s.rang, origine: s.origine, extremite: s.extremite, distanceKm: s.distanceKm, situation: s.situation,
      correspondance: j.correspondance, confiance: j.confiance, longueurTronconsKm: longueurGeoKm, tronconIds: retenus.map((t) => t.id),
      criteres: {
        methode: "route + rang de section (code GN Nxxxx k), juge par la longueur geographique et la coherence des rangs",
        rangReferentiel: rangRef,
        rangsDeLaRouteAuReferentiel: listeRangs,
        lignesDeLaRouteAuFichier: lignesParRoute.get(s.route) ?? 0,
        rangsCoherents: j.rangsCoherents,
        ecartRelatifLongueur: j.ecartRelatif,
        longueurGeographiqueKm: longueurGeoKm,
        pkMaxDesTroncons: pkMax,
        localites: "non comparees : le referentiel des troncons ne porte pas les localites d'origine et d'extremite",
      },
    };
  });
}

const empreinteDe = (d: DonneesSource) => createHash("sha256").update(JSON.stringify(d)).digest("hex");

export interface BilanImport {
  importId: string | null;
  simulation: boolean;
  nbSections: number;
  parCorrespondance: Record<string, number>;
  parSituation: Record<string, number>;
  remplaceImportId: string | null;
  sections: ResultatSection[];
  /** Chantiers crees, mis a jour, archives ou inchanges par l'import (null en simulation). */
  chantiers: BilanChantiers | null;
  /** Sections en travaux, chacune un chantier apres l'import. */
  chantiersAttendus: number;
  /** Chantiers de l'ancien registre archives par cet import (null si non demande). */
  registreArchive: number | null;
}

/**
 * Importe (ou simule) le referentiel : rapproche, puis, en une transaction, desactive l'import actif et enregistre le nouveau.
 * Rien n'est supprime : l'ancien import reste lisible (historique). L'ecriture est auditee.
 */
export async function importer(opts: { donnees?: DonneesSource; userId: string | null; simuler?: boolean; ip?: string; archiverRegistre?: boolean }): Promise<BilanImport> {
  const donnees = opts.donnees ?? DONNEES_LIVREES;
  for (const s of donnees.sections) {
    if (!(SITUATIONS as readonly string[]).includes(s.situation)) throw new Error(`Situation inconnue « ${s.situation} » (ligne ${s.ligneSource})`);
  }
  const resultats = await rapprocher(donnees);
  const compter = (cles: string[]) => Object.fromEntries(cles.map((c) => [c, 0])) as Record<string, number>;
  const parCorrespondance = compter([...CORRESPONDANCES]);
  const parSituation = compter([...SITUATIONS]);
  for (const r of resultats) { parCorrespondance[r.correspondance] += 1; parSituation[r.situation] += 1; }
  const bilanBase = { nbSections: resultats.length, parCorrespondance, parSituation, sections: resultats };
  const sourceParCleSim = new Map(donnees.sections.map((s) => [`${s.route}#${s.rang}`, s]));
  const pourChantiers = resultats.map((r) => {
    const s = sourceParCleSim.get(`${r.route}#${r.rang}`)!;
    return { route: s.route, rang: s.rang, origine: s.origine, extremite: s.extremite, situation: s.situation, mention: s.mention, distanceKm: s.distanceKm, tronconIds: r.tronconIds };
  });
  const chantiersAttendus = pourChantiers.filter((s) => (SITUATIONS_CHANTIER as readonly string[]).includes(s.situation) && s.tronconIds.length > 0).length;
  if (opts.simuler) return { importId: null, simulation: true, remplaceImportId: null, ...bilanBase, chantiers: null, chantiersAttendus, registreArchive: null };

  const empreinte = empreinteDe(donnees);
  return prisma.$transaction(async (tx) => {
    const actif = await tx.reseauNationalImport.findFirst({ where: { actif: true }, select: { id: true, empreinte: true } });
    if (actif) await tx.reseauNationalImport.update({ where: { id: actif.id }, data: { actif: false } });
    const imp = await tx.reseauNationalImport.create({
      data: {
        source: donnees.source, feuille: donnees.feuille, dateReference: new Date(`${donnees.dateReference}T00:00:00Z`),
        empreinte, nbSections: resultats.length, actif: true, remplaceImportId: actif?.id ?? null, importeParId: opts.userId,
      },
    });
    const sourceParCle = new Map(donnees.sections.map((s) => [`${s.route}#${s.rang}`, s]));
    const liens: { sectionId: string; tronconId: string }[] = [];
    await tx.reseauNationalSection.createMany({
      data: resultats.map((r) => {
        const s = sourceParCle.get(`${r.route}#${r.rang}`)!;
        const id = randomUUID();
        for (const t of r.tronconIds) liens.push({ sectionId: id, tronconId: t });
        return {
          id, importId: imp.id, ligneSource: s.ligneSource, route: s.route, rang: s.rang, origine: s.origine, extremite: s.extremite,
          revetementSource: s.revetementSource, distanceKm: s.distanceKm, mention: s.mention, situation: s.situation,
          situationMotif: s.situationMotif, correspondance: r.correspondance, confiance: r.confiance,
          criteres: r.criteres as Prisma.InputJsonValue, longueurTronconsKm: r.longueurTronconsKm,
        };
      }),
    });
    if (liens.length) await tx.reseauNationalSectionTroncon.createMany({ data: liens });
    await logAuditTransactionnelle(tx, {
      userId: opts.userId, action: "CREATE", entityType: "ReseauNationalImport", entityId: imp.id, ipAddress: opts.ip,
      before: actif ? { importActifRemplace: actif.id } : null,
      after: { source: donnees.source, dateReference: donnees.dateReference, empreinte, nbSections: resultats.length, nbLiens: liens.length, parCorrespondance, parSituation },
    });
    // Les chantiers suivent le referentiel : une section en travaux = un chantier (voir chantiers.sync.ts).
    const chantiers = await synchroniserChantiers(tx, { sections: pourChantiers, dateReference: donnees.dateReference, userId: opts.userId, ip: opts.ip });
    const registreArchive = opts.archiverRegistre ? await archiverRegistreAnterieur(tx, { userId: opts.userId, ip: opts.ip }) : null;
    return { importId: imp.id, simulation: false, remplaceImportId: actif?.id ?? null, ...bilanBase, chantiers, chantiersAttendus, registreArchive };
  }, { timeout: 300_000 });
}

export interface FiltresSections {
  situations?: Situation[];
  correspondances?: Correspondance[];
  route?: string;
  recherche?: string;
  regionId?: number;
  revetement?: "RB" | "RT";
}

export interface SectionLue {
  id: string;
  route: string;
  rang: number;
  origine: string | null;
  extremite: string | null;
  revetementSource: string | null;
  distanceKm: number | null;
  mention: string | null;
  situation: string;
  situationMotif: string | null;
  correspondance: string;
  confiance: number | null;
  longueurTronconsKm: number | null;
  criteres: unknown;
  ligneSource: number;
  tronconIds: string[];
  regions: string[];
  source: string;
  dateReference: string;
  /** Geometrie reelle des troncons rapproches (GeoJSON MultiLineString simplifie), ou null. */
  geometrie: unknown | null;
}

/** Sections de l'import actif, filtrees, avec la geometrie reelle de leurs troncons. `geometrie: false` l'omet (listes, exports). */
export async function sectionsActives(f: FiltresSections = {}, opts: { geometrie?: boolean; tolerance?: number } = {}): Promise<SectionLue[]> {
  const conditions: Prisma.Sql[] = [Prisma.sql`i.actif`];
  if (f.situations?.length) conditions.push(Prisma.sql`s.situation IN (${Prisma.join(f.situations)})`);
  if (f.correspondances?.length) conditions.push(Prisma.sql`s.correspondance IN (${Prisma.join(f.correspondances)})`);
  if (f.route) conditions.push(Prisma.sql`upper(s.route) = upper(${f.route.replace(/\s+/g, "")})`);
  if (f.revetement) conditions.push(Prisma.sql`s."revetementSource" = ${f.revetement}`);
  if (f.recherche) {
    const motif = `%${f.recherche.trim()}%`;
    conditions.push(Prisma.sql`(unaccent(coalesce(s.origine, '')) ILIKE unaccent(${motif}) OR unaccent(coalesce(s.extremite, '')) ILIKE unaccent(${motif}) OR s.route ILIKE ${motif})`);
  }
  if (f.regionId !== undefined) {
    conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM reseau_national_sections_troncons l JOIN troncons t ON t.id = l."tronconId" WHERE l."sectionId" = s.id AND t."regionId" = ${f.regionId})`);
  }
  const tol = opts.tolerance ?? 0.0005;
  const geo = opts.geometrie === false
    ? Prisma.sql`NULL::text AS geometrie`
    : Prisma.sql`(SELECT ST_AsGeoJSON(ST_Multi(ST_Collect(ST_SimplifyPreserveTopology(t.geom, ${tol}))), 6)
                    FROM reseau_national_sections_troncons l JOIN troncons t ON t.id = l."tronconId"
                   WHERE l."sectionId" = s.id AND t."deletedAt" IS NULL AND t.geom IS NOT NULL) AS geometrie`;
  const lignes = await prisma.$queryRaw<(Omit<SectionLue, "geometrie" | "dateReference"> & { geometrie: string | null; dateReference: Date })[]>`
    SELECT s.id, s.route, s.rang, s.origine, s.extremite, s."revetementSource", s."distanceKm", s.mention, s.situation, s."situationMotif",
           CASE WHEN s.correspondance IN ('EXACTE', 'FORTE') THEN 'PARTIELLE' ELSE s.correspondance END AS correspondance,
           CASE WHEN s.correspondance IN ('EXACTE', 'FORTE') THEN LEAST(s.confiance, 0.5) ELSE s.confiance END AS confiance,
           s."longueurTronconsKm", s.criteres, s."ligneSource", i.source, i."dateReference",
           coalesce((SELECT array_agg(l."tronconId" ORDER BY l."tronconId") FROM reseau_national_sections_troncons l WHERE l."sectionId" = s.id), '{}') AS "tronconIds",
           coalesce((SELECT array_agg(DISTINCT r.nom ORDER BY r.nom) FROM reseau_national_sections_troncons l JOIN troncons t ON t.id = l."tronconId"
                      JOIN regions r ON r.id = t."regionId" WHERE l."sectionId" = s.id), '{}') AS regions,
           ${geo}
      FROM reseau_national_sections s JOIN reseau_national_imports i ON i.id = s."importId"
     WHERE ${Prisma.join(conditions, " AND ")}
     ORDER BY (substring(s.route from '[0-9]+'))::int, s.rang`;
  return lignes.map((l) => ({
    ...l,
    dateReference: l.dateReference instanceof Date ? l.dateReference.toISOString().slice(0, 10) : String(l.dateReference),
    geometrie: l.geometrie ? JSON.parse(l.geometrie) : null,
  }));
}

export async function sectionParId(id: string): Promise<SectionLue | null> {
  const [s] = (await sectionsActives({}, { tolerance: 0.0001 })).filter((x) => x.id === id);
  return s ?? null;
}

/** Linéaire « fiable » : seulement pour une correspondance exacte ou forte ; sinon on ne pretend pas connaitre le lineaire. */
export const lineaireFiable = (s: Pick<SectionLue, "correspondance">) => s.correspondance === "EXACTE" || s.correspondance === "FORTE";

export interface Synthese {
  importActif: { id: string; source: string; dateReference: string; createdAt: string; nbSections: number } | null;
  parSituation: { situation: string; sections: number; distanceSourceKm: number; lineaireFiableKm: number; sectionsLineaireNonFiable: number }[];
  parCorrespondance: { correspondance: string; sections: number }[];
  routes: number;
}

export async function synthese(): Promise<Synthese> {
  const imp = await prisma.reseauNationalImport.findFirst({ where: { actif: true } });
  const sections = imp ? await sectionsActives({}, { geometrie: false }) : [];
  const parSituation = SITUATIONS.map((situation) => {
    const de = sections.filter((s) => s.situation === situation);
    const fiables = de.filter(lineaireFiable);
    const somme = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 10) / 10;
    return {
      situation, sections: de.length, distanceSourceKm: somme(de.map((s) => s.distanceKm ?? 0)),
      lineaireFiableKm: somme(fiables.map((s) => s.longueurTronconsKm ?? 0)), sectionsLineaireNonFiable: de.length - fiables.length,
    };
  });
  return {
    importActif: imp ? { id: imp.id, source: imp.source, dateReference: imp.dateReference.toISOString().slice(0, 10), createdAt: imp.createdAt.toISOString(), nbSections: imp.nbSections } : null,
    parSituation,
    parCorrespondance: CORRESPONDANCES.map((correspondance) => ({ correspondance, sections: sections.filter((s) => s.correspondance === correspondance).length })),
    routes: new Set(sections.map((s) => s.route)).size,
  };
}

export async function historiqueImports() {
  return prisma.reseauNationalImport.findMany({
    orderBy: { createdAt: "desc" }, take: 50,
    select: { id: true, source: true, dateReference: true, nbSections: true, actif: true, createdAt: true, remplaceImportId: true, importePar: { select: { nomComplet: true } } },
  });
}

/**
 * Chantiers recalcules depuis l'import ACTIF, sans nouvel import (premiere mise en place du 15/12/2026, ou apres une correction).
 * `archiverRegistre` archive en plus l'ancien registre des chantiers. Simulation : rien n'est ecrit (transaction annulee).
 */
export async function synchroniserChantiersImportActif(opts: { userId: string | null; archiverRegistre?: boolean; simuler?: boolean; ip?: string }) {
  const actif = await prisma.reseauNationalImport.findFirst({ where: { actif: true }, select: { id: true, dateReference: true } });
  if (!actif) throw new Error("Aucun import actif du reseau national.");
  const sections = await prisma.reseauNationalSection.findMany({
    where: { importId: actif.id },
    select: { route: true, rang: true, origine: true, extremite: true, situation: true, mention: true, distanceKm: true, troncons: { select: { tronconId: true } } },
  });
  const pourChantiers = sections.map((s) => ({ ...s, tronconIds: s.troncons.map((t) => t.tronconId) }));
  const dateReference = actif.dateReference.toISOString().slice(0, 10);
  const ANNULER = "simulation-annulee";
  let resultat: { chantiers: BilanChantiers; registreArchive: number | null } | null = null;
  try {
    await prisma.$transaction(async (tx) => {
      const chantiers = await synchroniserChantiers(tx, { sections: pourChantiers, dateReference, userId: opts.userId, ip: opts.ip });
      const registreArchive = opts.archiverRegistre ? await archiverRegistreAnterieur(tx, { userId: opts.userId, ip: opts.ip }) : null;
      resultat = { chantiers, registreArchive };
      if (opts.simuler) throw new Error(ANNULER);
    }, { timeout: 300_000 });
  } catch (e) {
    if (!(opts.simuler && e instanceof Error && e.message === ANNULER)) throw e;
  }
  return { importId: actif.id, simulation: !!opts.simuler, ...resultat! };
}

/** Champs d'une section modifiables depuis sa fiche (ADMIN, GESTIONNAIRE). */
export interface ModificationSection { situation?: Situation; mention?: string | null; situationMotif?: string | null }

/**
 * Modifie une section de l'import ACTIF depuis sa fiche : situation, mention, motif. Auditee, et les chantiers suivent dans la meme
 * transaction (une section qui passe en travaux cree son chantier, une section qui n'en porte plus archive le sien). Un nouvel import
 * du fichier remplace ces modifications par le contenu du fichier.
 */
export async function modifierSection(id: string, champs: ModificationSection, opts: { userId: string; ip?: string }): Promise<SectionLue | null> {
  const ok = await prisma.$transaction(async (tx) => {
    const avant = await tx.reseauNationalSection.findFirst({ where: { id, import: { actif: true } } });
    if (!avant) return false;
    const apres = await tx.reseauNationalSection.update({
      where: { id },
      data: {
        ...(champs.situation !== undefined ? { situation: champs.situation } : {}),
        ...(champs.mention !== undefined ? { mention: champs.mention } : {}),
        ...(champs.situationMotif !== undefined ? { situationMotif: champs.situationMotif } : {}),
      },
    });
    await logAuditTransactionnelle(tx, {
      userId: opts.userId, action: "UPDATE", entityType: "ReseauNationalSection", entityId: id, ipAddress: opts.ip,
      before: { situation: avant.situation, mention: avant.mention, situationMotif: avant.situationMotif },
      after: { situation: apres.situation, mention: apres.mention, situationMotif: apres.situationMotif },
    });
    const imp = await tx.reseauNationalImport.findUnique({ where: { id: avant.importId }, select: { dateReference: true } });
    const sections = await tx.reseauNationalSection.findMany({
      where: { importId: avant.importId },
      select: { route: true, rang: true, origine: true, extremite: true, situation: true, mention: true, distanceKm: true, troncons: { select: { tronconId: true } } },
    });
    await synchroniserChantiers(tx, {
      sections: sections.map((s) => ({ ...s, tronconIds: s.troncons.map((t) => t.tronconId) })),
      dateReference: imp!.dateReference.toISOString().slice(0, 10), userId: opts.userId, ip: opts.ip,
    });
    return true;
  }, { timeout: 120_000 });
  return ok ? sectionParId(id) : null;
}
