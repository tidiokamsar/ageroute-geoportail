import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * NON-CONTAMINATION PAR LE CODE SOURCE (lot F1).
 *
 * La decision d'architecture du lot : l'application immediate d'un releve de terrain est une SUPERPOSITION D'AFFICHAGE. Les colonnes
 * officielles (`troncons.etat`, `troncons.revetement`, `ouvrages.etat`) ne changent qu'a la validation. L'API publique, le RCI, le
 * moteur de programmation, les KPI, les exports et les rapports bailleur lisent ces colonnes : ils ne doivent JAMAIS lire un constat
 * non valide, donc jamais la table `mises_a_jour_terrain` ni les services de superposition.
 *
 * Ce test ne dit pas que la valeur est juste ; il dit qu'AUCUN fichier hors de la liste ci-dessous ne parle de cette table. Une
 * lecture ajoutee demain par inadvertance dans la carte publique, un KPI ou un export fait ECHOUER ce test avant de contaminer un
 * chiffre. Le banc `tests-integration/mises-a-jour-terrain.integration.mts` prouve le meme fait sur les REPONSES (onze lecteurs
 * identiques avant et pendant les propositions en attente, differents apres la validation).
 *
 * Ajouter un fichier a la liste est une decision de securite : il lit ou ecrit un constat non valide. Il faut en dire la raison.
 */

const RACINE_SRC = join(__dirname, "..");
const RACINE_BACKEND = join(__dirname, "..", "..");

/** Ce qui designe la table ou ses services. */
const MOTIFS_TABLE = /mises_a_jour_terrain|miseAJourTerrain|MiseAJourTerrain/;
const MOTIFS_SERVICES = /from\s+["'](?:\.\.?\/)+terrain\//;

/** Fichiers (relatifs a `src/`, separateur `/`) autorises a referencer le constat non valide, avec la raison. */
const AUTORISES: Record<string, string> = {
  "api-v2/terrain.routes.ts": "le routeur du lot : seul point d'entree HTTP des lectures de constat et des decisions",
  "field/sync.service.ts": "type d'entite MiseAJourTerrain de sync/push : cree une PROPOSITION, n'ecrit aucune colonne officielle",
  "territoire/territoire.v2.ts": "region de la cible d'une mise a jour, pour le masque 404 et le controle territorial de la synchronisation",
  "lib/access.ts": "module dont releve l'historique d'audit de MiseAJourTerrain (lecture du journal, aucun constat)",
};

function fichiersTs(dossier: string, sortie: string[] = []): string[] {
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules" || nom === "dist") continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) fichiersTs(chemin, sortie);
    else if (nom.endsWith(".ts") && !nom.endsWith(".test.ts")) sortie.push(chemin);
  }
  return sortie;
}

const relatif = (chemin: string) => relative(RACINE_SRC, chemin).split(sep).join("/");
const sources = [...fichiersTs(RACINE_SRC), ...fichiersTs(join(RACINE_BACKEND, "scripts"))];

describe("non-contamination : qui parle du constat non valide", () => {
  it("le test lit bien le code (garde contre un balayage vide)", () => {
    expect(sources.length).toBeGreaterThan(300);
    expect(sources.some((f) => relatif(f) === "modules/public/public.controller.ts")).toBe(true);
    expect(sources.some((f) => relatif(f) === "terrain/mises-a-jour.service.ts")).toBe(true);
  });

  it("aucun fichier hors du lot et de la liste autorisee ne reference la table des mises a jour", () => {
    const fautifs = sources
      .filter((f) => !relatif(f).startsWith("terrain/") && !(relatif(f) in AUTORISES))
      .filter((f) => MOTIFS_TABLE.test(readFileSync(f, "utf8")))
      .map(relatif);
    expect(fautifs, `Fichiers qui lisent ou ecrivent un constat non valide sans etre autorises :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("aucun fichier hors du lot et de la liste autorisee n'importe les services de lecture du constat", () => {
    const fautifs = sources
      .filter((f) => !relatif(f).startsWith("terrain/") && !(relatif(f) in AUTORISES))
      .filter((f) => MOTIFS_SERVICES.test(readFileSync(f, "utf8")))
      .map(relatif);
    expect(fautifs, `Fichiers qui importent terrain/ sans etre autorises :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("l'API publique, le RCI, la programmation, les KPI, les exports, les rapports et listGeo n'en parlent pas", () => {
    const LECTEURS = [
      /^modules\/public\//, /^lib\/reseau\.ts$/, /^engines\//, /^programmation\//, /^aide-decision\//, /^tableau-de-bord\//, /^api-v2\/export\.routes\.ts$/,
      /^api-v2\/aide-decision\./, /^api-v2\/programmation\./, /^modules\/troncons\/troncons\.service\.ts$/, /^modules\/dashboard\//, /^modules\/marches\//, /^tuiles\//,
      /^integrations\//, /^qualite\//,
    ];
    const lus = sources.filter((f) => LECTEURS.some((m) => m.test(relatif(f))));
    expect(lus.length).toBeGreaterThan(40);
    const fautifs = lus.filter((f) => MOTIFS_TABLE.test(readFileSync(f, "utf8")) || MOTIFS_SERVICES.test(readFileSync(f, "utf8"))).map(relatif);
    expect(fautifs, `Lecteurs de donnees officielles qui parlent du constat non valide :\n${fautifs.join("\n")}`).toEqual([]);
  });

  it("aucune entree de la liste autorisee n'est perimee, ni sans raison", () => {
    for (const [fichier, raison] of Object.entries(AUTORISES)) {
      expect(raison.length, `${fichier} sans raison`).toBeGreaterThan(30);
      const chemin = join(RACINE_SRC, fichier);
      expect(MOTIFS_TABLE.test(readFileSync(chemin, "utf8")) || MOTIFS_SERVICES.test(readFileSync(chemin, "utf8")), `entree perimee : ${fichier}`).toBe(true);
    }
  });

  it("la lecture de la superposition ne passe que par la route voisine : listGeo ne porte aucun champ de constat", () => {
    const listGeo = readFileSync(join(RACINE_SRC, "modules/troncons/troncons.service.ts"), "utf8");
    const bloc = listGeo.slice(listGeo.indexOf("async function listGeo"), listGeo.indexOf("const EXPORT_COLUMNS"));
    expect(bloc.length).toBeGreaterThan(300);
    expect(bloc).not.toMatch(/mises_a_jour|miseAJour|valeurProposee|constateNonValide|etatConstate/i);
  });

  it("le service d'ecriture n'ecrit les colonnes officielles que dans `trancher`, apres la decision", () => {
    const service = readFileSync(join(RACINE_SRC, "terrain/mises-a-jour.service.ts"), "utf8");
    const ecritures = [...service.matchAll(/tx\.(troncon|ouvrage)\.update\(/g)];
    expect(ecritures.length).toBe(2); // troncon et ouvrage, a la validation
    const debutTrancher = service.indexOf("export async function trancher");
    const debutProposer = service.indexOf("export async function proposer(");
    const finProposer = service.indexOf("export async function proposerEnTransaction");
    for (const e of ecritures) {
      expect(e.index!, "une ecriture de colonne officielle hors de `trancher`").toBeGreaterThan(debutTrancher);
    }
    const corpsProposer = service.slice(debutProposer, finProposer);
    expect(corpsProposer).not.toMatch(/\.(update|updateMany|upsert)\(/);
    expect(corpsProposer).not.toMatch(/valeurQualite/);
  });
});
