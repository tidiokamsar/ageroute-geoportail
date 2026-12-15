/**
 * Import du referentiel du reseau routier national (fichier normalise livre avec le code, ou un autre JSON normalise).
 *
 *   npx tsx scripts/importer-reseau-national.ts --simuler            rapproche et affiche le bilan, n'ecrit rien
 *   npx tsx scripts/importer-reseau-national.ts --importer           importe (transaction, auditee, l'ancien import reste)
 *   ... [--fichier chemin.json] [--rapport chemin.md] [--archiver-registre] [--auteur <id du compte>]
 *   npx tsx scripts/importer-reseau-national.ts --chantiers [--appliquer] [--archiver-registre] --auteur <id>
 *       chantiers recalcules depuis l'import ACTIF (simulation sans --appliquer) ; --archiver-registre archive l'ancien registre.
 *
 * En production, l'import passe par l'API (POST /api/v2/reseau-national/imports, ADMIN), pas par ce script.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { importer, synchroniserChantiersImportActif, type DonneesSource } from "../src/reseau-national/reseau-national.service";
import { prisma } from "../src/lib/prisma";

const args = process.argv.slice(2);
const val = (nom: string) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const simuler = !args.includes("--importer");
const fichier = val("--fichier");
const donnees = fichier ? JSON.parse(readFileSync(fichier, "utf8")) as DonneesSource : undefined;

async function main() {
const auteur = val("--auteur") ?? null;
if (auteur && !(await prisma.user.findUnique({ where: { id: auteur }, select: { id: true } }))) throw new Error(`Compte --auteur introuvable : ${auteur}`);
if (args.includes("--chantiers")) {
  const r = await synchroniserChantiersImportActif({ userId: auteur, archiverRegistre: args.includes("--archiver-registre"), simuler: !args.includes("--appliquer") });
  console.log(`${r.simulation ? "SIMULATION" : "APPLIQUE"} (import actif ${r.importId}) : chantiers ${JSON.stringify(r.chantiers)} ; ancien registre archive : ${r.registreArchive ?? "non demande"}`);
  return;
}
const b = await importer({ donnees, userId: auteur, simuler, archiverRegistre: args.includes("--archiver-registre") });
console.log(`${b.simulation ? "SIMULATION" : "IMPORT"} : ${b.nbSections} sections ; import ${b.importId ?? "(aucun)"} ; remplace ${b.remplaceImportId ?? "(rien)"}`);
console.log("Correspondances :", JSON.stringify(b.parCorrespondance));
console.log("Situations      :", JSON.stringify(b.parSituation));
console.log("Chantiers       :", b.chantiers ? JSON.stringify(b.chantiers) : `${b.chantiersAttendus} attendus (simulation)`, "; ancien registre archive :", b.registreArchive ?? "non demande");
const rapport = val("--rapport");
if (rapport) {
  const ligne = (s: (typeof b.sections)[number]) => {
    const c = s.criteres as { ecartRelatifLongueur: number | null; rangReferentiel: number; rangsCoherents: boolean };
    return `| ${s.route} | ${s.rang} | ${s.origine ?? ""} | ${s.extremite ?? ""} | ${s.distanceKm ?? ""} | ${s.longueurTronconsKm} | ${c.ecartRelatifLongueur === null ? "" : Math.round(c.ecartRelatifLongueur * 1000) / 10 + " %"} | ${s.tronconIds.length} | ${c.rangReferentiel} | ${c.rangsCoherents ? "oui" : "non"} | ${s.correspondance} | ${s.confiance} | ${s.situation} |`;
  };
  writeFileSync(rapport, [
    "| Route | Rang | Origine | Extrémité | Distance fichier (km) | Longueur géo. (km) | Écart | Tronçons | Rang réf. | Rangs cohérents | Correspondance | Confiance | Situation |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...b.sections.map(ligne),
  ].join("\n") + "\n", "utf8");
  console.log(`Tableau ecrit : ${rapport}`);
}
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
