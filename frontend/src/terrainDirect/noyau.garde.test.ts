import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Le noyau du « troncon en direct » doit tourner a l'identique dans la PWA, sous Node et dans un test : ni DOM, ni stockage, ni
 * reseau, ni horloge globale, ni hasard. Meme garde que `roulage/noyau.garde.test.ts`.
 *
 * ET LE NOYAU D'APPARIEMENT EST CELUI DU SERVEUR, A L'OCTET PRES. `appariement.noyau.ts` est une COPIE de
 * `backend/src/geo/appariement.noyau.ts` (le frontend ne peut pas importer hors de son dossier). Les memes seuils ne tiennent que si
 * la copie ne derive pas : ce test compare les deux fichiers. Modifier l'un sans l'autre le fait echouer.
 */
const DOSSIER = __dirname;
const sources = readdirSync(DOSSIER).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
const retirerCommentaires = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("noyau pur", () => {
  it("le dossier porte les cinq fichiers du noyau", () => {
    expect([...sources].sort()).toEqual(["appariement.noyau.ts", "identification.ts", "indexPack.ts", "polyligne.ts", "types.ts"]);
  });

  for (const f of sources) {
    const code = retirerCommentaires(readFileSync(join(DOSSIER, f), "utf8"));

    it(`${f} n'importe que des fichiers du noyau`, () => {
      const imports = [...code.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
      expect(imports.filter((i) => !i.startsWith("./"))).toEqual([]);
    });

    it(`${f} n'utilise ni DOM, ni stockage, ni reseau, ni horloge globale, ni hasard`, () => {
      const interdits = /\b(document|window|localStorage|sessionStorage|indexedDB|navigator|fetch|XMLHttpRequest|axios|setTimeout|setInterval|Math\.random|performance)\b|Date\.now\(|new Date\(\)/;
      expect(code.match(interdits)).toBeNull();
    });
  }
});

describe("le noyau d'appariement est celui du serveur", () => {
  const normaliser = (s: string) => s.replace(/\r\n/g, "\n");
  const serveur = normaliser(readFileSync(join(DOSSIER, "..", "..", "..", "backend", "src", "geo", "appariement.noyau.ts"), "utf8"));
  const copie = normaliser(readFileSync(join(DOSSIER, "appariement.noyau.ts"), "utf8"));

  it("la copie du frontend est identique au fichier du backend", () => {
    expect(copie).toBe(serveur);
  });

  it("les seuils sont bien ceux annonces au contrat : 50 m, 50 m, 0,35, 0,85, 0,2", async () => {
    const n = await import("./appariement.noyau");
    expect([n.DISTANCE_MAX_PAR_DEFAUT_M, n.PRECISION_MAX_RATTACHEMENT_M, n.CONFIANCE_MINIMALE, n.SEUIL_PRESELECTION, n.SEPARATION_PRESELECTION, n.INCERTITUDE_PAR_DEFAUT_M, n.VITESSE_CAP_MINIMALE_KMH, n.PENALITE_DISCONTINUITE])
      .toEqual([50, 50, 0.35, 0.85, 0.2, 15, 3, 0.75]);
  });
});
