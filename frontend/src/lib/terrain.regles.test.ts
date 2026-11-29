import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ETAT_COLORS } from "../pages/geoportail/types";
import { COULEUR_NATURE } from "../pages/geoportail/symbolesReleves";

/**
 * Preuves PAR LE CODE SOURCE des règles du lot F2 (docs/terrain/CONTRAT-DERNIER-RELEVE.md, section 1.2). Un test statique ne prouve pas
 * un comportement ; il prouve ce qui ne peut pas arriver parce que la ligne n'existe pas. Les comportements sont éprouvés ailleurs.
 *
 *   1. L'écran PUBLIC (/carte, /embed/carte) ne charge rien de terrain : ni import, ni route `/v2/terrain`, dans toute sa fermeture d'imports.
 *   2. La carte principale lit le constaté dans `/v2/terrain/superposition` et JAMAIS dans `/troncons/geo` (contrat de l'API publique).
 *   3. `etatDeclare` et `constateNonValide` ne se fusionnent nulle part : aucune expression ne les mêle.
 *   4. Aucune gravité n'est convertie en état.
 *   5. Aucune donnée de terrain en localStorage, sessionStorage, ni dans l'adresse.
 */

const SRC = path.resolve(__dirname, "..");
const lire = (rel: string) => fs.readFileSync(path.join(SRC, rel), "utf8");

function sansCommentaires(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function resoudre(depuis: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(depuis), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

/** Tous les fichiers source atteignables par imports (statiques et dynamiques) depuis `entree`. */
function fermeture(entree: string): Map<string, string> {
  const vus = new Map<string, string>();
  const pile = [path.join(SRC, entree)];
  while (pile.length) {
    const f = pile.pop()!;
    if (vus.has(f)) continue;
    const src = fs.readFileSync(f, "utf8");
    vus.set(f, src);
    for (const m of sansCommentaires(src).matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)) {
      const r = resoudre(f, m[1]);
      if (r && !/\.test\.tsx?$/.test(r)) pile.push(r);
    }
  }
  return vus;
}

describe("1. L'écran public ne charge rien de terrain", () => {
  for (const page of ["pages/PublicCartePage.tsx", "pages/EmbedCartePage.tsx"]) {
    it(`${page} : aucun fichier de terrain dans sa fermeture d'imports, aucune route /v2/terrain`, () => {
      const f = fermeture(page);
      expect(f.size).toBeGreaterThan(5); // le parcours des imports a bien parcouru quelque chose
      const rel = [...f.keys()].map((p) => path.relative(SRC, p).replaceAll("\\", "/"));
      expect(rel.filter((p) => /terrain|ReleveTerrain|Superposition|symbolesReleves|PanneauReleves|VoletReleve/i.test(p))).toEqual([]);
      for (const [p, src] of f) {
        const code = sansCommentaires(src);
        expect(code, path.relative(SRC, p)).not.toMatch(/v2\/terrain|superposition|constateNonValide|etatConstate/);
      }
    });
  }
  it("le parcours des imports est capable de voir un fichier de terrain (contre-épreuve)", () => {
    const rel = [...fermeture("pages/GeoportailPage.tsx").keys()].map((p) => path.relative(SRC, p).replaceAll("\\", "/"));
    expect(rel).toContain("lib/terrainApi.ts");
    expect(rel).toContain("pages/geoportail/ReleveTerrainLayer.tsx");
  });
});

describe("2. La superposition vient de /v2/terrain/superposition, jamais de /troncons/geo", () => {
  it("le type d'un tronçon de la carte ne porte aucun champ « constaté » ; la page ne lit pas le constaté dans /troncons/geo", () => {
    const types = sansCommentaires(lire("pages/geoportail/types.ts"));
    expect(types).not.toMatch(/constat/i);
    const page = sansCommentaires(lire("pages/GeoportailPage.tsx"));
    // La requête de /troncons/geo ne reçoit aucun paramètre de terrain.
    const requete = page.match(/api\.get<TronconGeoFeature\[\]>\("\/troncons\/geo"[^)]*\)/);
    expect(requete?.[0]).toBe('api.get<TronconGeoFeature[]>("/troncons/geo")');
    // Le seul usage de l'état constaté dans la page vient de la superposition (`constatsOuvrages`, issu de useSuperposition), jamais d'un tronçon de la carte.
    for (const ligne of page.split("\n").filter((l) => /etatConstate|valeurConstatee/.test(l))) expect(ligne).toContain("constatsOuvrages");
  });
  it("le chargement de la superposition passe par la route dédiée", () => {
    const api = sansCommentaires(lire("lib/terrainApi.ts"));
    expect(api).toContain("/superposition");
    expect(api).not.toContain("/troncons/geo");
    expect(sansCommentaires(lire("lib/terrainHooks.ts"))).toContain("chargerSuperposition");
  });
});

describe("2 bis. Curseur temporel : aucun constat d'aujourd'hui sur une date passée", () => {
  it("la couche de superposition, le détail d'ouvrage et la substitution dépendent d'un curseur éteint", () => {
    const page = sansCommentaires(lire("pages/GeoportailPage.tsx"));
    expect(page).toContain("const superpositionDessinee = superpositionActive && !curseur.actif && !captureEnCours;");
    expect(page).toMatch(/\{superpositionDessinee && \(\s*<SuperpositionConstateLayer/);
    expect(page).toContain("superpositionDessinee && substituerConstate");
  });
});

describe("2 ter. L'interface ne promet pas ce qui est faux : les inspections écrivent encore directement l'état officiel", () => {
  const fichiers = [
    "lib/terrain.ts", "components/terrain/commun.tsx", "components/terrain/BlocDernierReleve.tsx", "components/terrain/ProposerMiseAJourDialog.tsx",
    "components/terrain/MisesAJourListe.tsx", "components/terrain/PropositionsLocales.tsx", "pages/MisesAJourTerrainPage.tsx",
    "pages/geoportail/PanneauReleves.tsx", "pages/geoportail/VoletReleveTerrain.tsx", "pages/geoportail/LegendeEtat.tsx", "pages/geoportail/DetailPanel.tsx",
  ];
  it.each(fichiers)("%s : aucune phrase ne dit que le public ne voit jamais un état non validé", (f) => {
    expect(sansCommentaires(lire(f))).not.toMatch(/public[^"'<\n]*(ne voit|jamais|ne verra)|jamais[^"'<\n]*(public|publi[ée])/i);
  });
  it("la rubrique des couches dit qu'une inspection écrit directement l'état officiel", () => {
    expect(lire("pages/geoportail/PanneauReleves.tsx")).toContain("une inspection, elle, écrit directement l'état officiel");
  });
});

describe("3. etatDeclare et constateNonValide ne se fusionnent jamais", () => {
  const fichiers = [
    "lib/terrain.ts", "lib/terrainApi.ts", "lib/terrainHooks.ts", "pages/GeoportailPage.tsx", "pages/geoportail/affichageTroncon.ts",
    "pages/geoportail/SuperpositionConstateLayer.tsx", "pages/geoportail/PanneauReleves.tsx", "pages/geoportail/LegendeEtat.tsx",
    "pages/geoportail/DetailPanel.tsx", "components/terrain/BlocDernierReleve.tsx", "components/terrain/commun.tsx",
  ];
  it.each(fichiers)("%s : aucune ligne ne mêle les deux drapeaux", (f) => {
    for (const ligne of sansCommentaires(lire(f)).split("\n")) {
      expect(/etatDeclare/.test(ligne) && /constateNonValide|etatConstate|valeurConstatee|ConstatAffiche|PastilleConstate|constatOuvrage/.test(ligne), ligne.trim()).toBe(false);
    }
  });
  it("l'état déclaré ne rend pas un état « constaté » et la superposition ne rend pas un état « déclaré »", () => {
    expect(sansCommentaires(lire("pages/geoportail/SuperpositionConstateLayer.tsx"))).not.toMatch(/etatDeclare/);
    expect(sansCommentaires(lire("pages/geoportail/affichageTroncon.ts"))).not.toMatch(/constateNonValide|etatConstate|valeurConstatee/);
  });
});

describe("4. Aucune gravité n'est convertie en état", () => {
  const fichiers = [
    "lib/terrain.ts", "lib/terrainApi.ts", "lib/terrainHooks.ts", "lib/propositionTerrain.ts", "components/terrain/ProposerMiseAJourDialog.tsx",
    "components/terrain/BlocDernierReleve.tsx", "pages/geoportail/VoletReleveTerrain.tsx", "pages/MisesAJourTerrainPage.tsx",
  ];
  it.each(fichiers)("%s : pas de fonction gravité vers état, et la gravité ne choisit aucune valeur du formulaire", (f) => {
    const code = sansCommentaires(lire(f));
    expect(code).not.toMatch(/graviteVersEtat|graviteEnEtat|etatDepuisGravite|etatDeLaGravite|gravite\w*\s*=>\s*["']?(BON|MOYEN|MAUVAIS|CRITIQUE)/i);
    expect(code).not.toMatch(/useState<[^>]*>\(\s*(?:\w+\.)?gravite/);
  });
});

describe("5. Aucune donnée de terrain en stockage local ni dans l'adresse", () => {
  const fichiers = [
    "lib/terrain.ts", "lib/terrainApi.ts", "lib/terrainHooks.ts", "components/terrain/commun.tsx", "components/terrain/BlocDernierReleve.tsx",
    "components/terrain/ProposerMiseAJourDialog.tsx", "components/terrain/MisesAJourListe.tsx", "pages/geoportail/ReleveTerrainLayer.tsx",
    "pages/geoportail/SuperpositionConstateLayer.tsx", "pages/geoportail/PanneauReleves.tsx", "pages/geoportail/VoletReleveTerrain.tsx",
    "pages/geoportail/symbolesReleves.ts", "pages/MisesAJourTerrainPage.tsx", "components/terrain/PropositionsLocales.tsx",
  ];
  it.each(fichiers)("%s : ni localStorage, ni sessionStorage, ni IndexedDB, ni paramètre d'adresse", (f) => {
    expect(sansCommentaires(lire(f))).not.toMatch(/localStorage|sessionStorage|indexedDB|URLSearchParams|setSearchParams|useSearchParams|history\.(push|replace)State|location\.(hash|search)\s*=/);
  });
  it("la page carte n'écrit ni la couche, ni la fenêtre, ni la substitution dans l'adresse de partage", () => {
    const page = sansCommentaires(lire("pages/GeoportailPage.tsx"));
    const partage = page.slice(page.indexOf("function buildShareUrl"), page.indexOf("async function handleShare"));
    expect(partage).not.toMatch(/relev|constat|fenetre|superposition/i);
  });
  it("une photo est lue en mémoire (URL blob révoquée), jamais mise en cache par l'application", () => {
    const commun = sansCommentaires(lire("components/terrain/commun.tsx"));
    expect(commun).toContain("URL.createObjectURL");
    expect(commun).toContain("URL.revokeObjectURL");
    expect(commun).not.toMatch(/caches\.|cache\.put|serviceWorker/);
  });
});

describe("Cohérence de la symbologie", () => {
  it("aucune couleur de nature d'épingle ne reprend une couleur de l'échelle d'état : une épingle n'est pas un état", () => {
    const etats = new Set(Object.values(ETAT_COLORS).map((c) => c.toLowerCase()));
    for (const c of Object.values(COULEUR_NATURE)) expect(etats.has(c.toLowerCase())).toBe(false);
  });
});
