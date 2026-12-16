import { describe, expect, it } from "vitest";
import { STATUT_PAR_SITUATION, SITUATIONS_CHANTIER, intituleChantier, observationsChantier, referenceSection } from "./chantiers.sync";

/**
 * Les chantiers viennent du referentiel du reseau national (15/12/2026) : ce que ces tests defendent.
 *   - seules les situations de travaux font un chantier (jamais « aucuns travaux signales », « a verifier » ou « particuliere ») ;
 *   - construction et reconstruction : EN_COURS ; marche attribue et projet : PLANIFIE ; acheve : TERMINE ;
 *   - la reference (route#rang) retrouve le chantier d'un import a l'autre ; l'intitule dit la nature, la route et la section.
 */
const s = { route: "RN23", rang: 1, origine: "Boké", extremite: "Gaoual", situation: "MARCHE_ATTRIBUE", mention: "Marché attribué", tronconIds: ["t"] };

describe("chantiers issus du reseau national", () => {
  it("ne retient que les situations de travaux", () => {
    expect([...SITUATIONS_CHANTIER].sort()).toEqual(["ACHEVE_CONFIRME", "CONSTRUCTION_EN_COURS", "EN_PROJET", "MARCHE_ATTRIBUE", "RECONSTRUCTION_EN_COURS"]);
    expect(SITUATIONS_CHANTIER as readonly string[]).not.toContain("SANS_INFORMATION");
  });
  it("traduit la situation en statut de chantier", () => {
    expect(STATUT_PAR_SITUATION).toEqual({
      CONSTRUCTION_EN_COURS: "EN_COURS", RECONSTRUCTION_EN_COURS: "EN_COURS", MARCHE_ATTRIBUE: "PLANIFIE", EN_PROJET: "PLANIFIE", ACHEVE_CONFIRME: "TERMINE",
    });
  });
  it("reference, intitule et observations", () => {
    expect(referenceSection(s)).toBe("RN23#1");
    expect(intituleChantier(s)).toBe("Travaux (marché attribué) de la RN23 Boké – Gaoual (section 1)");
    expect(intituleChantier({ ...s, situation: "CONSTRUCTION_EN_COURS", origine: null, extremite: null })).toBe("Construction de la RN23 (section 1)");
    expect(observationsChantier(s, "2026-12-14")).toContain("« Marché attribué »");
  });
});

describe("PK cumules le long de la route (colonne « Distance » du fichier)", () => {
  it("chaque section commence ou finit la precedente ; une distance absente coupe le cumul", async () => {
    const { pkCumules } = await import("./chantiers.sync");
    const pk = pkCumules([
      { route: "RN38", rang: 2, distanceKm: 62.263 }, { route: "RN38", rang: 1, distanceKm: 54.648 },
      { route: "RN9", rang: 1, distanceKm: null }, { route: "RN9", rang: 2, distanceKm: 10 },
    ]);
    expect(pk.get("RN38#1")).toEqual({ pkDebut: 0, pkFin: 54.648 });
    expect(pk.get("RN38#2")).toEqual({ pkDebut: 54.648, pkFin: 116.911 });
    expect(pk.has("RN9#1")).toBe(false);
    expect(pk.has("RN9#2")).toBe(false);
  });
});
