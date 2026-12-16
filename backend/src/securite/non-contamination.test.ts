import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { detecter, motifsDepuisSchema, recomposer } from "./non-contamination.noyau";

/**
 * NON-CONTAMINATION PAR LE CODE SOURCE (lot F1, durci apres la revue M5).
 *
 * La decision d'architecture du lot : l'application immediate d'un releve de terrain est une SUPERPOSITION D'AFFICHAGE. Les colonnes
 * officielles (`troncons.etat`, `troncons.revetement`, `ouvrages.etat`) ne changent qu'a la validation. L'API publique, le RCI, le
 * moteur de programmation, les KPI, les exports et les rapports bailleur lisent ces colonnes : ils ne doivent JAMAIS lire un constat
 * non valide, donc jamais la table `mises_a_jour_terrain`, ses relations Prisma, ni les services de superposition.
 *
 * CE QUI CHANGE PAR RAPPORT A LA PREMIERE VERSION
 *   - les motifs sont DERIVES de `schema.prisma` (noms de modeles, delegues, tables, ET champs de relation des autres modeles :
 *     `misesAJourTerrain` sur Troncon, Ouvrage, User), pas ecrits a la main ;
 *   - le balayage couvre `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs` de `src`, `scripts`, `prisma` (seed) et `tests-integration`, et les fichiers
 *     SQL des migrations, des descentes et de `infra` (une vue ou un declencheur qui joindrait la table) ;
 *   - les formes contournees sont detectees : concatenation de litteraux, `require`, `import()`, reexportation, importation sans barre,
 *     acces calcule `prisma[...]` ;
 *   - la liste blanche est INVERSEE : tout fichier hors de la liste est interdit, et une entree de la liste doit encore referencer le constat.
 *
 * Le banc `tests-integration/mises-a-jour-terrain.integration.mts` prouve le meme fait sur les REPONSES (onze lecteurs identiques avant et
 * pendant les propositions en attente, differents apres la validation).
 *
 * Ajouter un fichier a la liste est une decision de securite : il lit ou ecrit un constat non valide. Il faut en dire la raison.
 */

const BACKEND = join(__dirname, "..", "..");
const DEPOT = join(BACKEND, "..");

/** Fichiers (relatifs a `backend/`, separateur `/`) autorises a referencer le constat non valide, avec la raison. */
const AUTORISES: Record<string, string> = {
  "src/securite/non-contamination.noyau.ts": "le garde-fou lui-meme : il nomme la table, les modeles et les formes qu'il cherche (commentaires et motifs)",
  "src/api-v2/terrain.routes.ts": "le routeur du lot : seul point d'entree HTTP des lectures de constat et des decisions",
  "src/field/sync.service.ts": "type d'entite MiseAJourTerrain de sync/push : cree une PROPOSITION, n'ecrit aucune colonne officielle",
  "src/territoire/territoire.v2.ts": "region de la cible d'une mise a jour, pour le masque 404 et le controle territorial de la synchronisation",
  "src/api-v2/observations.routes.ts": "validation d'un releve avec nouvel etat (15/12/2026) : appelle proposer puis trancher du lot, au nom du validateur ; n'ecrit aucune colonne officielle elle-meme (trancher le fait, audite)",
  "src/lib/access.ts": "module dont releve l'historique d'audit de MiseAJourTerrain (lecture du journal, aucun constat)",
  "prisma/migrations/20261105100000_mises_a_jour_terrain/migration.sql": "la migration du lot : cree les deux tables et leurs declencheurs",
  "prisma/descentes/20261105100000_mises_a_jour_terrain.sql": "la descente de la migration du lot",
  "prisma/migrations/20261216100000_admin_super_utilisateur/migration.sql": "ADMIN super-utilisateur (15/12/2026) : ajoute le marqueur autoValidationAdmin, elargit mut_separation et pose le declencheur du marqueur ; aucune lecture ni jointure du constat",
  "prisma/descentes/20261216100000_admin_super_utilisateur.sql": "descente de la migration ADMIN super-utilisateur : compte les lignes marquees (garde), puis rend mut_separation d'origine ; aucune jointure",
  "tests-integration/mises-a-jour-terrain.integration.mts": "le banc du lot : il lit la table pour la prouver contre une base reelle",
  "tests-integration/capture-terrain.integration.mts": "le banc du lot G2 : il ENVOIE une proposition fondee sur un lot de photos automatiques pour prouver qu'elle est REFUSEE (aucune lecture ni ecriture de constat)",
};
const DOSSIER_DU_LOT = "src/terrain/";

const EXTENSIONS_CODE = /\.(?:[cm]?ts|[cm]?js)$/;
const EXTENSIONS_SQL = /\.sql$/;
const IGNORES = new Set(["node_modules", "dist", ".git", "uploads", "coverage"]);

function fichiers(dossier: string, accepte: (nom: string) => boolean, sortie: string[] = []): string[] {
  if (!existsSync(dossier)) return sortie;
  for (const nom of readdirSync(dossier)) {
    if (IGNORES.has(nom)) continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) fichiers(chemin, accepte, sortie);
    else if (accepte(nom)) sortie.push(chemin);
  }
  return sortie;
}

const relatif = (chemin: string) => relative(BACKEND, chemin).split(sep).join("/");
const estTest = (nom: string) => /\.test\.[cm]?[jt]s$/.test(nom);

const codes = [
  ...fichiers(join(BACKEND, "src"), (n) => EXTENSIONS_CODE.test(n) && !estTest(n)),
  ...fichiers(join(BACKEND, "scripts"), (n) => EXTENSIONS_CODE.test(n) && !estTest(n)),
  ...fichiers(join(BACKEND, "tests-integration"), (n) => EXTENSIONS_CODE.test(n)),
  ...fichiers(join(BACKEND, "prisma"), (n) => EXTENSIONS_CODE.test(n) && !estTest(n)),
];
const sqls = [
  ...fichiers(join(BACKEND, "prisma"), (n) => EXTENSIONS_SQL.test(n)),
  ...fichiers(join(DEPOT, "infra"), (n) => EXTENSIONS_SQL.test(n)),
];

const schema = readFileSync(join(BACKEND, "prisma", "schema.prisma"), "utf8");
const motifs = motifsDepuisSchema(schema);

const horsLot = (f: string) => !relatif(f).startsWith(DOSSIER_DU_LOT) && !(relatif(f) in AUTORISES);

describe("non-contamination : les motifs viennent du schema", () => {
  it("derive les modeles, delegues, tables ET les champs de relation des autres modeles", () => {
    expect(motifs.modeles.sort()).toEqual(["MiseAJourTerrain", "MiseAJourTerrainHistorique"]);
    expect(motifs.delegues.sort()).toEqual(["miseAJourTerrain", "miseAJourTerrainHistorique"]);
    expect(motifs.tables.sort()).toEqual(["mises_a_jour_terrain", "mises_a_jour_terrain_historique"]);
    // Le defaut de la premiere version : ces noms ne contiennent AUCUNE des trois chaines ecrites a la main.
    for (const relation of ["misesAJourTerrain", "misesAJourTerrainProposees", "misesAJourTerrainReleveAuteur", "misesAJourTerrainDecidees", "misesAJourTerrainEvenements"]) {
      expect(motifs.relations, relation).toContain(relation);
    }
  });

  it("un champ de relation ajoute au schema est detecte sans autre modification (derivation, pas liste)", () => {
    const etendu = schema.replace("model Poste {", "model Poste {\n  misesAJourTerrainDuPoste MiseAJourTerrain[]");
    expect(motifsDepuisSchema(etendu).relations).toContain("misesAJourTerrainDuPoste");
  });
});

describe("non-contamination : les formes contournees sont detectees", () => {
  // Les huit formes de la preuve P1 de la revue. Avant le durcissement, SEULE la derniere etait detectee.
  const FORMES: Array<[string, string]> = [
    ["relation Prisma en include", "const t = await prisma.troncon.findMany({ include: { misesAJourTerrain: true } });"],
    ["relation Prisma en filtre", "const t = await prisma.troncon.findMany({ where: { misesAJourTerrain: { some: { statut: 'A_VALIDER' } } } });"],
    ["SQL compose par concatenation", "const q = 'SELECT * FROM \"mises_a_' + 'jour_terrain\"';"],
    ["delegue compose", "const d = prisma[\"mise\" + \"AJourTerrain\"];"],
    ["require d'un service du lot", "const s = require(\"../terrain/superposition.service\");"],
    ["importation dynamique", "const s = await import(\"../terrain/superposition.service\");"],
    ["reexportation", "export { superposition } from \"../terrain/superposition.service\";"],
    ["SQL litteral entre guillemets", "await prisma.$queryRaw`SELECT * FROM \"mises_a_jour_terrain\" WHERE statut = 'A_VALIDER'`;"],
    ["importation sans barre finale", "import { x } from \"../terrain\";"],
    ["delegue direct", "await prisma.miseAJourTerrain.findMany();"],
    ["acces calcule", "const nom = 'x'; const d = prisma[nom];"],
  ];

  for (const [nom, source] of FORMES) {
    it(`detecte : ${nom}`, () => {
      expect(detecter(source, motifs).length, source).toBeGreaterThan(0);
    });
  }

  it("la concatenation est recomposee avant la recherche", () => {
    expect(recomposer("a + \"mises_a_\" + \"jour_terrain\" + b")).toContain("mises_a_jour_terrain");
  });

  it("une vue SQL qui joindrait la table est detectee (migrations, descentes, infra)", () => {
    expect(detecter("CREATE VIEW v AS SELECT t.* FROM troncons t JOIN mises_a_jour_terrain m ON m.\"tronconId\" = t.id;", motifs, { sql: true }).length).toBeGreaterThan(0);
  });

  it("ne declenche pas a tort sur du code ordinaire", () => {
    expect(detecter("const regex = /client[_-]?secret/; const x = tx.troncon.findMany(); import { a } from \"../lib/terrain-utils\";", motifs)).toEqual([]);
    expect(detecter("import { b } from \"./terrain.helpers\"; const territoire = 1;", motifs)).toEqual([]);
  });
});

describe("non-contamination : qui parle du constat non valide", () => {
  it("le test lit bien le code (garde contre un balayage vide ou partiel)", () => {
    expect(codes.length).toBeGreaterThan(400);
    expect(sqls.length).toBeGreaterThan(95);
    for (const attendu of ["src/modules/public/public.controller.ts", "src/terrain/mises-a-jour.service.ts", "tests-integration/sync.integration.mts", "prisma/seed.ts"]) {
      expect(codes.some((f) => relatif(f) === attendu), attendu).toBe(true);
    }
    expect(sqls.some((f) => relatif(f).startsWith("prisma/migrations/"))).toBe(true);
    expect(codes.some((f) => relatif(f).endsWith(".mts"))).toBe(true);
  });

  it("aucun fichier de code hors du lot et de la liste autorisee ne reference le constat (table, modele, relation, importation)", () => {
    const fautifs = codes.filter(horsLot).flatMap((f) => detecter(readFileSync(f, "utf8"), motifs).map((d) => `${relatif(f)} : ${d.raison}`));
    expect(fautifs, `Fichiers qui lisent ou ecrivent un constat non valide sans etre autorises :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("aucune migration, descente ni script SQL de l'infrastructure ne joint la table (vue, declencheur, requete) hors de ceux du lot", () => {
    const fautifs = sqls.filter(horsLot).flatMap((f) => detecter(readFileSync(f, "utf8"), motifs, { sql: true }).map((d) => `${relatif(f)} : ${d.raison}`));
    expect(fautifs, `Fichiers SQL qui referencent le constat non valide sans etre autorises :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("l'API publique, le RCI, la programmation, les KPI, les exports, les rapports et listGeo sont balayes ET n'en parlent pas", () => {
    const LECTEURS = [
      /^src\/modules\/public\//, /^src\/lib\/reseau\.ts$/, /^src\/engines\//, /^src\/programmation\//, /^src\/aide-decision\//, /^src\/tableau-de-bord\//,
      /^src\/api-v2\/export\.routes\.ts$/, /^src\/api-v2\/aide-decision\./, /^src\/api-v2\/programmation\./, /^src\/modules\/troncons\/troncons\.service\.ts$/,
      /^src\/modules\/dashboard\//, /^src\/modules\/marches\//, /^src\/tuiles\//, /^src\/integrations\//, /^src\/qualite\//,
    ];
    const lus = codes.filter((f) => LECTEURS.some((m) => m.test(relatif(f))));
    expect(lus.length).toBeGreaterThan(40);
    const fautifs = lus.flatMap((f) => detecter(readFileSync(f, "utf8"), motifs).map((d) => `${relatif(f)} : ${d.raison}`));
    expect(fautifs, `Lecteurs de donnees officielles qui parlent du constat non valide :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("aucune entree de la liste autorisee n'est perimee, ni sans raison", () => {
    for (const [fichier, raison] of Object.entries(AUTORISES)) {
      expect(raison.length, `${fichier} sans raison`).toBeGreaterThan(30);
      const chemin = join(BACKEND, fichier);
      expect(existsSync(chemin), `fichier absent : ${fichier}`).toBe(true);
      expect(detecter(readFileSync(chemin, "utf8"), motifs, { sql: EXTENSIONS_SQL.test(fichier) }).length, `entree perimee : ${fichier}`).toBeGreaterThan(0);
    }
  });

  it("listGeo (utilise par l'API publique) ne porte aucun champ de constat", () => {
    const listGeo = readFileSync(join(BACKEND, "src/modules/troncons/troncons.service.ts"), "utf8");
    const bloc = listGeo.slice(listGeo.indexOf("async function listGeo"), listGeo.indexOf("const EXPORT_COLUMNS"));
    expect(bloc.length).toBeGreaterThan(300);
    expect(bloc).not.toMatch(/mises_a_jour|miseAJour|valeurProposee|constateNonValide|etatConstate/i);
  });

  it("le service d'ecriture n'ecrit les colonnes officielles que dans `trancher`, apres la decision", () => {
    const service = readFileSync(join(BACKEND, "src/terrain/mises-a-jour.service.ts"), "utf8");
    const ecritures = [...service.matchAll(/tx\.(troncon|ouvrage)\.update\(/g)];
    expect(ecritures.length).toBe(2); // troncon et ouvrage, a la validation
    const debutTrancher = service.indexOf("export async function trancher");
    const debutProposer = service.indexOf("export async function proposer(");
    const finProposer = service.indexOf("export async function proposerEnTransaction");
    for (const e of ecritures) expect(e.index!, "une ecriture de colonne officielle hors de `trancher`").toBeGreaterThan(debutTrancher);
    const corpsProposer = service.slice(debutProposer, finProposer);
    expect(corpsProposer).not.toMatch(/\.(update|updateMany|upsert)\(/);
    expect(corpsProposer).not.toMatch(/valeurQualite/);
  });
});
