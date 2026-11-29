/**
 * Noyau du garde-fou de non-contamination (lot F1, revue M5) : ce qui designe le constat non valide, DERIVE DU SCHEMA, et les formes de
 * lecture a detecter. Sans base, sans lecture de fichier (le test lit le disque et appelle ces fonctions).
 *
 * POURQUOI LES MOTIFS SONT DERIVES ET NON ECRITS A LA MAIN
 *
 * La premiere version cherchait trois chaines ecrites a la main (`mises_a_jour_terrain`, `miseAJourTerrain`, `MiseAJourTerrain`). Les champs
 * de RELATION que Prisma genere sur `Troncon`, `Ouvrage` et `User` s'appellent `misesAJourTerrain`, `misesAJourTerrainProposees`... : aucun
 * ne contenait une de ces chaines. `include: { misesAJourTerrain: true }` dans la carte publique passait donc le test. Les motifs sont
 * maintenant lus dans `schema.prisma` : un champ de relation ajoute demain est detecte sans que personne ait a y penser.
 */

export interface MotifsConstat {
  /** Noms de modeles Prisma du lot (`MiseAJourTerrain`, `MiseAJourTerrainHistorique`). */
  modeles: string[];
  /** Delegues du client (`miseAJourTerrain`, ...) : le premier caractere en minuscule. */
  delegues: string[];
  /** Tables (`@@map`). */
  tables: string[];
  /** Champs de relation des AUTRES modeles qui pointent vers un modele du lot. */
  relations: string[];
}

const MODELE = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;

/** Les modeles dont le nom commence par ce prefixe, leurs tables et les champs d'autres modeles qui les referencent. */
export function motifsDepuisSchema(schema: string, prefixe = "MiseAJourTerrain"): MotifsConstat {
  const modeles: Array<{ nom: string; corps: string }> = [];
  for (const m of schema.matchAll(MODELE)) modeles.push({ nom: m[1], corps: m[2] });
  const duLot = modeles.filter((m) => m.nom.startsWith(prefixe));
  const nomsDuLot = new Set(duLot.map((m) => m.nom));
  const tables = duLot.flatMap((m) => [...m.corps.matchAll(/@@map\("([^"]+)"\)/g)].map((x) => x[1]));
  const relations: string[] = [];
  for (const m of modeles) {
    if (nomsDuLot.has(m.nom)) continue;
    for (const ligne of m.corps.split("\n")) {
      // Le type peut terminer la ligne (`misesAJourTerrain MiseAJourTerrain[]`) ou etre suivi d'un attribut.
      const champ = /^\s*(\w+)\s+(\w+)(\[\])?\??(?=\s|$)/.exec(ligne.trimEnd());
      if (champ && nomsDuLot.has(champ[2])) relations.push(champ[1]);
    }
  }
  const minuscule = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  return {
    modeles: [...nomsDuLot],
    delegues: [...nomsDuLot].map(minuscule),
    tables,
    relations: [...new Set(relations)],
  };
}

/**
 * Retire ce qui cache un nom : concatenation de litteraux (`"mises_a_" + "jour_terrain"`, `prisma["mise" + "AJourTerrain"]`) et gabarits
 * sans interpolation coupes (`"a" + 'b'`). Le test cherche ensuite dans le texte ainsi recompose.
 */
export function recomposer(texte: string): string {
  let t = texte;
  for (let i = 0; i < 10; i++) {
    const suivant = t.replace(/(["'`])\s*\+\s*(["'`])/g, "");
    if (suivant === t) break;
    t = suivant;
  }
  return t;
}

export interface Detection { raison: string; extrait: string }

/** Formes de LECTURE de la table : nom, relation, delegue, table, importation (statique, `require`, dynamique, reexportation), acces calcule. */
export function detecter(texte: string, motifs: MotifsConstat, options: { sql?: boolean } = {}): Detection[] {
  const t = recomposer(texte);
  const trouvees: Detection[] = [];
  const noms = [...motifs.modeles, ...motifs.delegues, ...motifs.relations];
  for (const n of noms) {
    const m = new RegExp(`(?<![A-Za-z0-9_])${n}(?![A-Za-z0-9_])`).exec(t);
    if (m) trouvees.push({ raison: `nom Prisma « ${n} »`, extrait: t.slice(Math.max(0, m.index - 20), m.index + n.length + 20) });
  }
  for (const tbl of motifs.tables) {
    const m = new RegExp(tbl, "i").exec(t);
    if (m) trouvees.push({ raison: `table « ${tbl} »`, extrait: t.slice(Math.max(0, m.index - 20), m.index + tbl.length + 20) });
  }
  if (options.sql) return trouvees; // un fichier SQL n'importe pas de module
  // Importation des services du lot (statique, require, import(), export ... from), avec ou sans barre finale : `from "../terrain"` compte.
  const imp = /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*)["'](?:\.\.?\/)+(?:[\w./-]*\/)?terrain(?:\/[^"']*)?["']/.exec(t);
  if (imp) trouvees.push({ raison: "importation des services du lot (terrain/)", extrait: imp[0] });
  // Acces CALCULE a un delegue : `prisma[nom]`, `tx[...]`. Il contourne toute recherche de nom.
  // Sans espace avant le crochet (une phrase « dans le depot [...] » n'est pas du code), et jamais une classe de caracteres de regex.
  const calcule = /\b(?:prisma|tx|client|db|depot)\[(?!\s*\d)(?!_-\])(?!\.\.\.)/.exec(t);
  if (calcule) trouvees.push({ raison: "acces calcule a un delegue du client (prisma[...])", extrait: t.slice(calcule.index, calcule.index + 30) });
  return trouvees;
}
