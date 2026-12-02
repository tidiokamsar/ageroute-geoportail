import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ratioContraste } from "../lib/contraste";
import { COULEURS_MODE_ROUTE, CONTRASTE_MIN } from "./modeRoute";

/**
 * Les noyaux de la capture (lot G2) sont PURS : ni DOM, ni stockage, ni réseau, ni horloge globale, ni hasard. Ils ne lisent que la
 * géodésie du noyau de roulage. Même règle que `roulage/noyau.garde.test.ts`.
 */
const DOSSIER = __dirname;
const sources = readdirSync(DOSSIER).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
const retirerCommentaires = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("noyau pur de la capture", () => {
  it("le dossier porte les noyaux attendus", () => {
    expect(sources.sort()).toEqual(["approcheOuvrage.ts", "declenchement.ts", "modeRoute.ts", "parametres.ts", "plafonds.ts", "reseau.ts"]);
  });

  for (const f of sources) {
    const code = retirerCommentaires(readFileSync(join(DOSSIER, f), "utf8"));
    it(`${f} n'importe que le noyau (capture et géodésie du roulage)`, () => {
      const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
      expect(imports.filter((i) => !i.startsWith("./") && i !== "../roulage/geodesie")).toEqual([]);
    });
    it(`${f} n'utilise ni DOM, ni stockage, ni réseau, ni horloge globale`, () => {
      const interdits = /\b(document|window|localStorage|sessionStorage|indexedDB|navigator|fetch|XMLHttpRequest|axios|setTimeout|setInterval|Math\.random)\b|Date\.now\(|new Date\(\)/;
      expect(code.match(interdits)).toBeNull();
    });
  }
});

describe("mode route : contraste (contrat G2, section 5)", () => {
  it("texte sur fond et texte sur la barre d'actions : au moins 7:1", () => {
    expect(ratioContraste(COULEURS_MODE_ROUTE.texte, COULEURS_MODE_ROUTE.fond)).toBeGreaterThanOrEqual(CONTRASTE_MIN);
    expect(ratioContraste(COULEURS_MODE_ROUTE.texte, COULEURS_MODE_ROUTE.action)).toBeGreaterThanOrEqual(CONTRASTE_MIN);
    expect(ratioContraste(COULEURS_MODE_ROUTE.bordure, COULEURS_MODE_ROUTE.fond)).toBeGreaterThanOrEqual(3);
  });

  it("la feuille de style applique exactement ces couleurs, 64 px et 18 px", () => {
    const css = readFileSync(join(DOSSIER, "..", "index.css"), "utf8");
    const bloc = css.slice(css.indexOf("MODE ROUTE"));
    expect(bloc).toMatch(/min-height:\s*64px/);
    expect(bloc).toMatch(/font-size:\s*1\.125rem/);
    expect(bloc.toLowerCase()).toContain(COULEURS_MODE_ROUTE.action);
    expect(bloc.toLowerCase()).toContain(COULEURS_MODE_ROUTE.texte);
    // Rien n'est masqué : le mode route ne pose aucune règle `display: none` ni `visibility: hidden`.
    expect(bloc).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });
});
