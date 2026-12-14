// Banc d'integration du referentiel du reseau national (mandat du 14/12/2026) : voir tests-integration/README.md.
// Lancer (DATABASE_URL pointe sur `replay`) : npx tsx tests-integration/reseau-national.integration.mts
//
// Clone jetable `essai_reseau_national` de `replay`, migration 20261215100000 appliquee si elle manque. Donnees SYNTHETIQUES :
// une route « RN99 » de trois sections dans une region dediee. Eprouve PAR LE SERVICE : rapprochement (exacte, partielle, sans
// correspondance), import transactionnel et audite, remplacement sans perte, aucun troncon modifie, filtres, exports.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { evaluerCible } from "./lib/garde.ts";
import { creerClone, supprimerClone, urlClone } from "./lib/clone.ts";
import { verifier, conclure } from "./lib/verdict.ts";

const ORIGINE = process.env.DATABASE_URL;
const cible = evaluerCible(ORIGINE);
if (!cible.ok || cible.base !== "replay") {
  console.error("Banc d'integration refuse : DATABASE_URL doit etre une base locale nommee replay (le clone est cree par le banc).");
  process.exit(3);
}
const NOM_CLONE = "essai_reseau_national";
await creerClone(ORIGINE!, NOM_CLONE);
const URL_CLONE = urlClone(ORIGINE!, NOM_CLONE);
process.env.DATABASE_URL = URL_CLONE;
console.log("Cible du banc : clone jetable " + NOM_CLONE);

const ICI = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const pg = require("pg");
const MIGRATION = join(ICI, "../prisma/migrations/20261215100000_reseau_national_sections/migration.sql");
async function sqlMulti(texte: string) {
  const c = new pg.Client({ connectionString: URL_CLONE });
  await c.connect();
  try { await c.query(texte); } finally { await c.end(); }
}
const R = new URL("../src/", pathToFileURL(process.argv[1]).href).href;
const imp = (p: string) => import(R + p + ".ts");

async function main() {
  const avant = new pg.Client({ connectionString: URL_CLONE });
  await avant.connect();
  const deja = (await avant.query(`SELECT to_regclass('reseau_national_imports') AS t`)).rows[0].t;
  await avant.end();
  if (!deja) await sqlMulti(readFileSync(MIGRATION, "utf8"));
  // Le clone est jetable : il part sans import, meme si `replay` en porte (base de developpement).
  else await sqlMulti(`TRUNCATE reseau_national_sections_troncons, reseau_national_sections, reseau_national_imports`);

  const { prisma } = await imp("lib/prisma");
  const svc = await imp("reseau-national/reseau-national.service");
  const exp = await imp("reseau-national/exports");
  const sql = (q: string, ...a: unknown[]) => prisma.$executeRawUnsafe(q, ...a);
  const lire = <T = Record<string, unknown>>(q: string, ...a: unknown[]) => prisma.$queryRawUnsafe<T[]>(q, ...a);

  await sql(`INSERT INTO regions (nom) VALUES ('Region banc reseau national')`);
  const region = (await lire<{ id: number }>(`SELECT id FROM regions WHERE nom = 'Region banc reseau national'`))[0].id;
  // RN99 : rang 1 (deux troncons ~ 22 km), rang 2 (un troncon ~ 11 km) ; la section 3 du fichier n'a aucun troncon.
  const troncon = async (code: string, wkt: string) => sql(
    `INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, "pkDebut", "pkFin", geom, "updatedAt")
     VALUES ($1, $1, 'RN99', 'RN', $2, 10, 'BITUME', 0, 10, ST_SetSRID(ST_GeomFromText($3), 4326), now())`, code, region, wkt);
  await troncon("GN N0099 1-1", "LINESTRING(-12.0 10.0, -11.9 10.0)");
  await troncon("GN N0099 1-2", "LINESTRING(-11.9 10.0, -11.8 10.0)");
  await troncon("GN N0099 2-1", "LINESTRING(-11.8 10.0, -11.7 10.0)");
  const empreinteTroncons = async () => (await lire<{ e: string }>(`SELECT md5(string_agg(id || code || coalesce(etat::text,'') || ST_AsText(geom), ',' ORDER BY id)) AS e FROM troncons`))[0].e;
  const empreinteAvant = await empreinteTroncons();

  const d1 = { source: "banc.xls", feuille: "RN", dateReference: "2026-12-14", sections: [
    { ligneSource: 4, route: "RN99", rang: 1, origine: "Alpha", extremite: "Beta", revetementSource: "RB", distanceKm: 21.9, mention: "En cours de construction", situation: "CONSTRUCTION_EN_COURS", situationMotif: null },
    { ligneSource: 5, route: "RN99", rang: 2, origine: "Beta", extremite: "Gamma", revetementSource: "RT", distanceKm: 16, mention: null, situation: "SANS_INFORMATION", situationMotif: null },
    { ligneSource: 6, route: "RN99", rang: 3, origine: "Gamma", extremite: "Frt", revetementSource: "RT", distanceKm: 30, mention: "En Projet de reconstruction", situation: "EN_PROJET", situationMotif: null },
  ] };

  const sim = await svc.importer({ donnees: d1, userId: null, simuler: true });
  const parRang = (b: { sections: { rang: number; correspondance: string; tronconIds: string[] }[] }, r: number) => b.sections.find((s) => s.rang === r)!;
  verifier("simulation : rien n'est ecrit", sim.importId === null && (await lire(`SELECT 1 FROM reseau_national_imports`)).length === 0);
  verifier("rang 1 : deux troncons, longueur a moins de 5 % : exacte (rangs 2 au referentiel pour 3 lignes : plafonnee a partielle)",
    parRang(sim, 1).tronconIds.length === 2 && parRang(sim, 1).correspondance === "PARTIELLE", parRang(sim, 1));
  verifier("rang 3 : aucun troncon : sans correspondance", parRang(sim, 3).correspondance === "SANS_CORRESPONDANCE" && parRang(sim, 3).tronconIds.length === 0);

  const i1 = await svc.importer({ donnees: d1, userId: null });
  verifier("import : 3 sections, 3 liens, un import actif", (await lire(`SELECT 1 FROM reseau_national_sections`)).length === 3
    && (await lire(`SELECT 1 FROM reseau_national_sections_troncons`)).length === 3
    && (await lire(`SELECT 1 FROM reseau_national_imports WHERE actif`)).length === 1);
  verifier("import audite (CREATE ReseauNationalImport)", (await lire(`SELECT 1 FROM audit_logs WHERE "entityType" = 'ReseauNationalImport' AND "entityId" = $1 AND action = 'CREATE'`, i1.importId)).length === 1);

  // Avec un fichier de deux lignes, les rangs tombent juste : le rang 1 devient exact.
  const d2 = { ...d1, dateReference: "2026-12-15", sections: d1.sections.slice(0, 2) };
  const i2 = await svc.importer({ donnees: d2, userId: null });
  verifier("remplacement : le nouvel import est seul actif, l'ancien est conserve", i2.remplaceImportId === i1.importId
    && (await lire(`SELECT 1 FROM reseau_national_imports`)).length === 2
    && (await lire<{ id: string }>(`SELECT id FROM reseau_national_imports WHERE actif`))[0].id === i2.importId);
  verifier("anciennes sections conservees (historique), nouvelles seules lues", (await lire(`SELECT 1 FROM reseau_national_sections`)).length === 5
    && (await svc.sectionsActives({}, { geometrie: false })).length === 2);
  const exacte = (await svc.sectionsActives({ route: "RN99" })).find((s: { rang: number }) => s.rang === 1);
  verifier("rangs coherents et longueur a moins de 5 % : exacte, avec la geometrie reelle des deux troncons",
    exacte.correspondance === "EXACTE" && exacte.geometrie?.type === "MultiLineString" && exacte.geometrie.coordinates.length === 2, exacte?.correspondance);
  verifier("aucun troncon cree, modifie ni supprime", (await empreinteTroncons()) === empreinteAvant);

  verifier("filtre par situation", (await svc.sectionsActives({ situations: ["CONSTRUCTION_EN_COURS"] }, { geometrie: false })).length === 1);
  verifier("filtre par recherche sans accent ni casse (origine)", (await svc.sectionsActives({ recherche: "gamma" }, { geometrie: false })).length === 1);
  verifier("filtre par region", (await svc.sectionsActives({ regionId: region }, { geometrie: false })).length === 2
    && (await svc.sectionsActives({ regionId: 999999 }, { geometrie: false })).length === 0);

  const syn = await svc.synthese();
  const constr = syn.parSituation.find((p: { situation: string }) => p.situation === "CONSTRUCTION_EN_COURS");
  verifier("synthese : lineaire fiable seulement pour une correspondance exacte ou forte", constr.sections === 1 && constr.lineaireFiableKm > 20 && constr.sectionsLineaireNonFiable === 0, constr);
  const sansInfo = syn.parSituation.find((p: { situation: string }) => p.situation === "SANS_INFORMATION");
  verifier("synthese : une section de correspondance non fiable ne compte pas dans le lineaire", sansInfo.lineaireFiableKm === 0 && sansInfo.sectionsLineaireNonFiable === 1, sansInfo);

  const tampon: Buffer = await exp.classeurExcel({});
  const ExcelJS = require("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tampon);
  verifier("Excel : 9 feuilles, synthese en tete, filtre automatique sur l'inventaire",
    wb.worksheets.length === 9 && wb.worksheets[0].name === "Synthèse nationale" && !!wb.getWorksheet("Inventaire général").autoFilter,
    wb.worksheets.map((w: { name: string }) => w.name));
  verifier("Excel : la longueur geographique n'est pas donnee pour une section non fiable",
    wb.getWorksheet("Inventaire général").getRow(3).getCell(7).value === null);
  const csv: string = await exp.csvSections({});
  verifier("CSV : BOM, en-tete et 2 lignes", csv.startsWith("﻿") && csv.trim().split("\r\n").length === 3);
  const gj = await exp.geojsonSections({});
  verifier("GeoJSON : 2 entites, geometrie et proprietes", gj.features.length === 2 && gj.features.some((f: { geometry: unknown }) => f.geometry !== null));
  conclure();
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exitCode = 2; }).finally(async () => { await supprimerClone(ORIGINE!, NOM_CLONE); });
