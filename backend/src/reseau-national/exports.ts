import ExcelJS from "exceljs";
import { lineaireFiable, sectionsActives, synthese, type FiltresSections, type SectionLue } from "./reseau-national.service";

/**
 * Exports du referentiel du reseau national : classeur Excel (9 feuilles), CSV, GeoJSON.
 * Trois longueurs ne sont jamais confondues : la DISTANCE DU FICHIER (section entiere, source), la LONGUEUR GEOGRAPHIQUE des
 * troncons rapproches (PostGIS) et le LINEAIRE REELLEMENT CONCERNE PAR LES TRAVAUX, qui n'est pas connu (le fichier ne localise
 * pas les travaux dans la section) et n'est donc jamais calcule.
 */

export const LIBELLE_SITUATION: Record<string, string> = {
  CONSTRUCTION_EN_COURS: "Construction en cours",
  RECONSTRUCTION_EN_COURS: "Reconstruction en cours",
  MARCHE_ATTRIBUE: "Marché attribué, travaux non démarrés",
  EN_PROJET: "En projet",
  ACHEVE_CONFIRME: "Achevé et confirmé",
  SITUATION_PARTICULIERE: "Situation particulière",
  A_VERIFIER: "À vérifier",
  SANS_INFORMATION: "Aucuns travaux signalés",
};
export const LIBELLE_CORRESPONDANCE: Record<string, string> = {
  EXACTE: "Exacte", FORTE: "Forte", PARTIELLE: "Partielle", A_VERIFIER: "À vérifier", SANS_CORRESPONDANCE: "Sans correspondance",
};
const LIBELLE_REVETEMENT: Record<string, string> = { RB: "Route bitumée", RT: "Route en terre" };

const COLONNES: { entete: string; cle: string; largeur: number; format?: string }[] = [
  { entete: "Route", cle: "route", largeur: 8 },
  { entete: "Rang", cle: "rang", largeur: 6 },
  { entete: "Origine", cle: "origine", largeur: 20 },
  { entete: "Extrémité", cle: "extremite", largeur: 22 },
  { entete: "Revêtement (source)", cle: "revetement", largeur: 16 },
  { entete: "Distance source (km)", cle: "distanceKm", largeur: 14, format: "#,##0.000" },
  { entete: "Longueur géographique des tronçons (km)", cle: "longueurGeo", largeur: 18, format: "#,##0.000" },
  { entete: "Situation des travaux", cle: "situation", largeur: 30 },
  { entete: "Mention originale", cle: "mention", largeur: 40 },
  { entete: "Motif", cle: "motif", largeur: 36 },
  { entete: "Correspondance", cle: "correspondance", largeur: 16 },
  { entete: "Confiance", cle: "confiance", largeur: 10, format: "0%" },
  { entete: "Identifiants des tronçons", cle: "troncons", largeur: 40 },
  { entete: "Régions", cle: "regions", largeur: 20 },
  { entete: "Ligne du fichier source", cle: "ligne", largeur: 10 },
  { entete: "Date de référence", cle: "date", largeur: 13 },
  { entete: "Source", cle: "source", largeur: 28 },
];

function ligne(s: SectionLue): Record<string, unknown> {
  return {
    route: s.route, rang: s.rang, origine: s.origine ?? "", extremite: s.extremite ?? "",
    revetement: s.revetementSource ? LIBELLE_REVETEMENT[s.revetementSource] ?? s.revetementSource : "non renseigné",
    distanceKm: s.distanceKm,
    // La longueur geographique n'est donnee que pour une correspondance exacte ou forte : ailleurs elle tromperait.
    longueurGeo: lineaireFiable(s) ? s.longueurTronconsKm : null,
    situation: LIBELLE_SITUATION[s.situation] ?? s.situation, mention: s.mention ?? "", motif: s.situationMotif ?? "",
    correspondance: LIBELLE_CORRESPONDANCE[s.correspondance] ?? s.correspondance, confiance: s.confiance,
    troncons: s.tronconIds.join(", "), regions: s.regions.join(", "), ligne: s.ligneSource, date: s.dateReference, source: s.source,
  };
}

const ENTETE_FOND = "FF1F3A5F";

function feuilleSections(wb: ExcelJS.Workbook, nom: string, sections: SectionLue[]) {
  const ws = wb.addWorksheet(nom, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = COLONNES.map((c) => ({ header: c.entete, key: c.cle, width: c.largeur, style: c.format ? { numFmt: c.format } : {} }));
  const entete = ws.getRow(1);
  entete.font = { bold: true, color: { argb: "FFFFFFFF" } };
  entete.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ENTETE_FOND } };
  entete.alignment = { vertical: "middle", wrapText: true };
  entete.height = 32;
  for (const s of sections) ws.addRow(ligne(s));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLONNES.length } };
  if (sections.length === 0) ws.addRow({ route: "Aucune section" });
  return ws;
}

/** Classeur Excel : synthese nationale puis 8 feuilles d'inventaire, avec filtres automatiques. */
export async function classeurExcel(f: FiltresSections = {}): Promise<Buffer> {
  const [toutes, syn] = await Promise.all([sectionsActives(f, { geometrie: false }), synthese()]);
  const wb = new ExcelJS.Workbook();
  wb.creator = "BDRI - AGEROUTE Guinée";
  wb.created = new Date();

  const ws = wb.addWorksheet("Synthèse nationale");
  ws.columns = [{ width: 40 }, { width: 14 }, { width: 22 }, { width: 26 }, { width: 26 }];
  ws.addRow(["Réseau routier national : situation des routes et travaux"]).font = { bold: true, size: 14 };
  ws.addRow([`Source : ${syn.importActif?.source ?? "aucun import actif"}`]);
  ws.addRow([`Date de référence : ${syn.importActif?.dateReference ?? "-"} ; généré le ${new Date().toLocaleDateString("fr-FR")}`]);
  ws.addRow([`Périmètre de l'export : ${toutes.length} section(s)${Object.keys(f).length ? " (filtres appliqués)" : ""} ; ${new Set(toutes.map((s) => s.route)).size} route(s)`]);
  ws.addRow([]);
  const t = ws.addRow(["Situation", "Sections", "Distance source (km)", "Longueur géo. fiable (km)", "Sections sans longueur fiable"]);
  t.font = { bold: true, color: { argb: "FFFFFFFF" } };
  t.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ENTETE_FOND } };
  for (const sit of Object.keys(LIBELLE_SITUATION)) {
    const de = toutes.filter((s) => s.situation === sit);
    const fiables = de.filter(lineaireFiable);
    const r = ws.addRow([LIBELLE_SITUATION[sit], de.length,
      Math.round(de.reduce((n, s) => n + (s.distanceKm ?? 0), 0) * 10) / 10,
      Math.round(fiables.reduce((n, s) => n + (s.longueurTronconsKm ?? 0), 0) * 10) / 10, de.length - fiables.length]);
    r.getCell(3).numFmt = "#,##0.0"; r.getCell(4).numFmt = "#,##0.0";
  }
  ws.addRow([]);
  ws.addRow(["Correspondance avec les tronçons", "Sections"]).font = { bold: true };
  for (const c of Object.keys(LIBELLE_CORRESPONDANCE)) ws.addRow([LIBELLE_CORRESPONDANCE[c], toutes.filter((s) => s.correspondance === c).length]);
  ws.addRow([]);
  for (const note of [
    "Distance source : distance de la section entière, telle que donnée par le fichier source.",
    "Longueur géographique : longueur PostGIS des tronçons rapprochés, donnée seulement pour une correspondance exacte ou forte.",
    "Le linéaire réellement concerné par les travaux n'est pas connu : le fichier ne localise pas les travaux dans la section. Il n'est pas calculé.",
  ]) ws.addRow([note]).font = { italic: true, color: { argb: "FF555555" } };

  feuilleSections(wb, "Inventaire général", toutes);
  feuilleSections(wb, "Construction en cours", toutes.filter((s) => s.situation === "CONSTRUCTION_EN_COURS"));
  feuilleSections(wb, "Reconstruction en cours", toutes.filter((s) => s.situation === "RECONSTRUCTION_EN_COURS"));
  feuilleSections(wb, "Marchés attribués", toutes.filter((s) => s.situation === "MARCHE_ATTRIBUE"));
  feuilleSections(wb, "En projet", toutes.filter((s) => s.situation === "EN_PROJET"));
  feuilleSections(wb, "Situations particulières", toutes.filter((s) => s.situation === "SITUATION_PARTICULIERE" || s.situation === "A_VERIFIER"));
  feuilleSections(wb, "Correspondances à vérifier", toutes.filter((s) => s.correspondance === "PARTIELLE" || s.correspondance === "A_VERIFIER"));
  feuilleSections(wb, "Sans correspondance", toutes.filter((s) => s.correspondance === "SANS_CORRESPONDANCE"));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const csvCellule = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV (separateur « ; », UTF-8 avec BOM pour Excel). */
export async function csvSections(f: FiltresSections = {}): Promise<string> {
  const sections = await sectionsActives(f, { geometrie: false });
  const lignes = [COLONNES.map((c) => c.entete).join(";"), ...sections.map((s) => { const l = ligne(s); return COLONNES.map((c) => csvCellule(l[c.cle])).join(";"); })];
  return "﻿" + lignes.join("\r\n") + "\r\n";
}

/** GeoJSON : une entite par section, geometrie reelle des troncons rapproches (non simplifiee au-dela du metre). */
export async function geojsonSections(f: FiltresSections = {}) {
  const sections = await sectionsActives(f, { tolerance: 0.00001 });
  return {
    type: "FeatureCollection",
    features: sections.map((s) => ({
      type: "Feature",
      geometry: s.geometrie,
      properties: { id: s.id, ...ligne(s), situationCode: s.situation, correspondanceCode: s.correspondance, longueurTronconsKm: s.longueurTronconsKm },
    })),
  };
}
