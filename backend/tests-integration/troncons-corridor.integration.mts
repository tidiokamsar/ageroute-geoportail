// Banc d'integration du filtre « route entre deux villes » de la liste des troncons : voir tests-integration/README.md.
// Lancer (DATABASE_URL pointe sur `replay`) : npx tsx tests-integration/troncons-corridor.integration.mts
//
// Clone jetable `essai_troncons_corridor` de `replay`. Donnees SYNTHETIQUES dans une region dediee. Eprouve PAR LE SERVICE
// (tronconsService.list) les deux passes du corridor : bande de 20 km autour du segment A->B, PLUS tous les troncons des
// routes RN/RR qui touchent cette bande (le coude d'une route hors de la bande reste dans la liste), sans doublon, sans
// troncon supprime ; sans route classee dans la bande, la bande seule.
import { pathToFileURL } from "node:url";
import { evaluerCible } from "./lib/garde.ts";
import { creerClone, supprimerClone, urlClone } from "./lib/clone.ts";
import { verifier, conclure } from "./lib/verdict.ts";

const ORIGINE = process.env.DATABASE_URL;
const cible = evaluerCible(ORIGINE);
if (!cible.ok || cible.base !== "replay") {
  console.error("Banc d'integration refuse : DATABASE_URL doit etre une base locale nommee replay (le clone est cree par le banc).");
  process.exit(3);
}
const NOM_CLONE = "essai_troncons_corridor";
await creerClone(ORIGINE!, NOM_CLONE);
process.env.DATABASE_URL = urlClone(ORIGINE!, NOM_CLONE);
console.log("Cible du banc : clone jetable " + NOM_CLONE);

const R = new URL("../src/", pathToFileURL(process.argv[1]).href).href;
const imp = (p: string) => import(R + p + ".ts");
const { prisma } = await imp("lib/prisma");
const { tronconsService } = await imp("modules/troncons/troncons.service");

const sql = (q: string, ...a: unknown[]) => prisma.$executeRawUnsafe(q, ...a);

// Segment A -> B d'environ 109 km d'ouest en est sur le parallele 11 N (zone sans troncon reel dans replay : la base est vide).
const A = { lat: 11.0, lon: -13.0 };
const B = { lat: 11.0, lon: -12.0 };

async function troncon(code: string, nom: string, classe: string, wkt: string, supprime = false, sourceReference: string | null = null) {
  await sql(
    `INSERT INTO troncons (id, code, nom, classe, "regionId", "longueurKm", revetement, "pkDebut", "pkFin", geom, "deletedAt", "sourceReference", "updatedAt")
     VALUES ($1, $1, $2, $3::"ClasseRoute", (SELECT id FROM regions WHERE nom = 'Region banc corridor'), 10, 'BITUME', 0, 10,
             ST_SetSRID(ST_GeomFromText($4), 4326), $5, $6, now())`,
    code, nom, classe, wkt, supprime ? new Date() : null, sourceReference);
}

async function codes(corridor: { latA: number; lonA: number; latB: number; lonB: number }, autres: Record<string, unknown> = {}): Promise<string[]> {
  const r = await tronconsService.list({ corridor, page: 1, pageSize: 100, ...autres });
  return (r.data as { code: string }[]).map((t) => t.code).sort();
}

async function main() {
  await sql(`INSERT INTO regions (nom) VALUES ('Region banc corridor')`);
  // La route RN-BANC : un troncon dans la bande, un second qui fait un coude a ~55 km au nord (hors de toute bande de 20 km).
  await troncon("C-RN-BANDE", "RN-BANC", "RN", "LINESTRING(-12.9 11.0, -12.7 11.02)");
  await troncon("C-RN-COUDE", "RN-BANC", "RN", "LINESTRING(-12.6 11.5, -12.4 11.55)");
  // Un troncon supprime de la meme route : jamais rendu.
  await troncon("C-RN-SUPPRIME", "RN-BANC", "RN", "LINESTRING(-12.5 11.0, -12.4 11.0)", true);
  // Une route regionale qui ne touche pas la bande : hors corridor.
  await troncon("C-RR-LOIN", "RR-LOINTAINE", "RR", "LINESTRING(-12.5 12.0, -12.3 12.05)");
  // Une piste dans la bande : rendue par la bande (passe 2), sans faire entrer sa route (non classee RN/RR).
  await troncon("C-PISTE-BANDE", "PISTE-LOCALE", "PISTE", "LINESTRING(-12.3 11.05, -12.2 11.06)");
  await troncon("C-PISTE-LOIN", "PISTE-LOCALE", "PISTE", "LINESTRING(-12.3 12.5, -12.2 12.5)");
  // La meme route nationale tres loin a l'est (~200 km au-dela de B) : hors du corridor entre les deux villes.
  await troncon("C-RN-AUTRE-BOUT", "RN-BANC", "RN", "LINESTRING(-10.2 11.0, -10.0 11.0)");
  // La meme route qui continue 55 km au-dela de B : hors du corridor (l'ellipse ne depasse les villes que de 20 km).
  await troncon("C-RN-APRES-B", "RN-BANC", "RN", "LINESTRING(-11.5 11.0, -11.45 11.0)");
  // Une voie de la voirie promue dans la bande : hors du reseau classe, rendue seulement avec perimetre=tout.
  await troncon("C-VOIRIE-BANDE", "Rue synthetique", "NON_CLASSEE", "LINESTRING(-12.8 11.03, -12.79 11.04)", false, "voirie_locale:banc-1");

  const c1 = await codes({ latA: A.lat, lonA: A.lon, latB: B.lat, lonB: B.lon });
  verifier("la meme route a l'autre bout du pays n'entre pas dans le corridor entre les deux villes", !c1.includes("C-RN-AUTRE-BOUT"), c1);
  verifier("la meme route 55 km au-dela de la ville d'arrivee n'entre pas dans le corridor", !c1.includes("C-RN-APRES-B"), c1);
  verifier("par defaut (reseau classe), la voirie promue de la bande n'est pas rendue", !c1.includes("C-VOIRIE-BANDE"), c1);
  const cTout = await codes({ latA: A.lat, lonA: A.lon, latB: B.lat, lonB: B.lon }, { perimetre: "tout" });
  verifier("perimetre=tout : la voirie promue de la bande est rendue", cTout.includes("C-VOIRIE-BANDE"), cTout);
  const cArch = await codes({ latA: A.lat, lonA: A.lon, latB: B.lat, lonB: B.lon }, { archived: true });
  verifier("vue Archives : le troncon supprime du corridor est rendu, et lui seul", JSON.stringify(cArch) === JSON.stringify(["C-RN-SUPPRIME"]), cArch);
  verifier("la bande rend le troncon de la route nationale et la piste qui la touchent", c1.includes("C-RN-BANDE") && c1.includes("C-PISTE-BANDE"), c1);
  verifier("la ROUTE est suivie : son coude a 55 km de la ligne droite est rendu", c1.includes("C-RN-COUDE"), c1);
  verifier("une route regionale qui ne touche pas la bande n'est pas rendue", !c1.includes("C-RR-LOIN"), c1);
  verifier("une piste ne fait pas entrer le reste de sa voie (seules les routes RN/RR sont suivies)", !c1.includes("C-PISTE-LOIN"), c1);
  verifier("un troncon supprime n'est jamais rendu", !c1.includes("C-RN-SUPPRIME"), c1);
  verifier("aucun doublon", new Set(c1).size === c1.length, c1);
  verifier("exactement les trois attendus", JSON.stringify(c1) === JSON.stringify(["C-PISTE-BANDE", "C-RN-BANDE", "C-RN-COUDE"]), c1);

  // Corridor sans route classee dans la bande : la bande seule (ici, la piste lointaine seulement).
  const c2 = await codes({ latA: 12.5, lonA: -12.6, latB: 12.5, lonB: -12.0 });
  // (la route regionale RR-LOINTAINE est a ~50 km au sud de ce segment : hors bande)
  verifier("sans route classee dans la bande : la bande seule, rien d'autre", JSON.stringify(c2) === JSON.stringify(["C-PISTE-LOIN"]), c2);

  // Corridor dans une zone vide : liste vide, pas d'erreur.
  const c3 = await codes({ latA: 7.5, lonA: -8.5, latB: 7.6, lonB: -8.4 });
  verifier("zone sans troncon : liste vide", c3.length === 0, c3);

  // Le filtre se combine aux autres : classe RN seulement.
  // Une seule ville (A = B, pres du debut de RN-BANC) : la bande de 20 km seule, aucune route suivie (le coude n'y est pas).
  const c5 = await codes({ latA: 11.0, lonA: -12.8, latB: 11.0, lonB: -12.8 });
  verifier("une seule ville : la bande seule, la route n'est pas suivie", JSON.stringify(c5) === JSON.stringify(["C-RN-BANDE"]), c5);

  const r4 = await tronconsService.list({ corridor: { latA: A.lat, lonA: A.lon, latB: B.lat, lonB: B.lon }, classe: "RN", page: 1, pageSize: 100 });
  const c4 = (r4.data as { code: string }[]).map((t) => t.code).sort();
  verifier("combine a un filtre de classe : seulement les troncons RN du corridor", JSON.stringify(c4) === JSON.stringify(["C-RN-BANDE", "C-RN-COUDE"]), c4);
  conclure();
}

main().catch((e) => { console.error(e); process.exitCode = 2; }).finally(async () => { await prisma.$disconnect(); await supprimerClone(ORIGINE!, NOM_CLONE); });
