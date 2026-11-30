// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROUTES_FILE_LOCALE, routeDisponibleHorsLigne } from "../../session/useSessionLocale";

/**
 * Où vit le bandeau « Vous êtes sur... », et ce que ces écrans garantissent (lot G1).
 *
 * DÉFAUT D2 DE L'ESSAI NAVIGATEUR (29/11/2026) : hors ligne, le Géoportail entier affiche « Disponible en ligne seulement ». Les écrans
 * de terrain équipés du bandeau, eux, DOIVENT fonctionner hors ligne : chacun doit être une route de la file locale (la seule famille
 * de routes que l'application laisse ouverte sans réseau). Ce test lit les sources : un écran équipé demain sur une route qui se ferme
 * hors ligne le fait échouer.
 *
 * Il vérifie aussi que rien du pack ne passe par localStorage ni par une URL.
 */

const SRC = join(__dirname, "..", "..");
const lire = (chemin: string) => readFileSync(join(SRC, chemin), "utf8");
const sansCommentaires = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const pages = readdirSync(join(SRC, "pages")).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));
const equipees = pages.filter((f) => /<BandeauTronconEnDirect\b/.test(lire(join("pages", f)))).map((f) => f.replace(/\.tsx$/, "")).sort();

describe("écrans équipés du bandeau", () => {
  it("les cinq écrans de terrain demandés le portent, et eux seuls", () => {
    expect(equipees).toEqual(["DefautTerrainPage", "EnregistrementRoulagePage", "InspectionTerrainPage", "ObservationsTerrainPage", "TerrainPortionsPage"]);
  });

  it("chacun est une route de la file locale : il reste ouvert HORS LIGNE (défaut D2 : pas de « Disponible en ligne seulement »)", () => {
    const app = lire("App.tsx");
    for (const page of equipees) {
      const m = app.match(new RegExp(`<Route path="([^"]+)" element=\\{<LazyPage><${page} /></LazyPage>\\}`));
      expect(m, `route de ${page} introuvable dans App.tsx`).not.toBeNull();
      const chemin = `/${(m as RegExpMatchArray)[1]}`;
      expect(ROUTES_FILE_LOCALE, `${page} (${chemin})`).toContain(chemin);
      expect(routeDisponibleHorsLigne(chemin)).toBe(true);
    }
  });
});

describe("le pack ne fuit ni dans localStorage ni dans une URL", () => {
  const fichiers = [
    "lib/packTroncons.ts", "hooks/useTronconEnDirect.ts", "lib/saisieDirecte.ts", "lib/ecartsRattachement.ts", "lib/rattachementDirect.ts",
    "components/terrain/BandeauTronconEnDirect.tsx", "components/terrain/PackTronconsPanneau.tsx", "components/terrain/SaisieDirecteTroncon.tsx",
    ...readdirSync(join(SRC, "terrainDirect")).filter((f) => f.endsWith(".ts") && !f.includes(".test.")).map((f) => `terrainDirect/${f}`),
  ];

  it.each(fichiers)("%s n'écrit ni ne lit localStorage, sessionStorage ou un stockage de compte en clair", (fichier) => {
    const code = sansCommentaires(lire(fichier));
    expect(code).not.toMatch(/\b(localStorage|sessionStorage|ecrireStockageLocal|lireStockageLocal)\b/);
  });

  it.each(fichiers)("%s ne compose aucune URL avec une donnée du pack (ni paramètre de recherche, ni fragment)", (fichier) => {
    const code = sansCommentaires(lire(fichier));
    expect(code).not.toMatch(/URLSearchParams|location\.(search|hash|href)|window\.history|\?\$\{|encodeURIComponent/);
  });

  it("la navigation vers « Défauts terrain » passe par l'ÉTAT de navigation, sur un chemin nu", () => {
    const code = sansCommentaires(lire("components/terrain/SaisieDirecteTroncon.tsx"));
    expect(code).toMatch(/navigate\("\/inspections\/terrain\/defauts", \{ state: /);
  });
});
