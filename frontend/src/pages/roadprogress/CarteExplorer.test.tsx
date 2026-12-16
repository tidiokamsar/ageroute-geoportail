import { describe, expect, it, vi } from "vitest";

vi.mock("react-leaflet", async () => (await import("../../components/decision/carte/leaflet.testutil")).moduleReactLeaflet());

import { htmlRepere, styleSection } from "./CarteExplorer";

describe("style d'une section : le motif porte l'information, pas la couleur seule", () => {
  const documentee = { activites: [{}] as never[], activitesDocumentees: 1 };
  const vide = { activites: [] as never[], activitesDocumentees: 0 };
  const ecartee = { activites: [] as never[], activitesDocumentees: 2 };
  it("documentee : trait continu ; sans activite : tirets ; ecartee par les filtres : pointille fin", () => {
    expect(styleSection(documentee, false, false).dashArray).toBeUndefined();
    expect(styleSection(vide, false, false).dashArray).toBe("4 6");
    expect(styleSection(ecartee, true, false).dashArray).toBe("1 6");
    // Sans filtre, une section aux activites documentees n'est jamais « ecartee ».
    expect(styleSection(ecartee, false, false).dashArray).toBeUndefined();
  });
  it("la selection epaissit le trait", () => {
    expect(styleSection(documentee, false, true).weight).toBeGreaterThan(styleSection(documentee, false, false).weight);
  });
});

describe("repere d'une section", () => {
  it("un compteur par etat (symbole + nombre) et un nom accessible qui les dit tous", () => {
    const html = htmlRepere({ A_VALIDER: 2, VALIDE: 1, A_CORRIGER: 0, REJETE: 1 }, false);
    expect(html).toContain("?2");
    expect(html).toContain("✓1");
    expect(html).toContain("✗1");
    expect(html).not.toContain("!0");
    expect(html).toContain('aria-label="Section : 2 déclarée, à valider, 1 validée, 1 rejetée"');
  });
  it("sans activite : 0, pas un etat invente", () => {
    expect(htmlRepere({ A_VALIDER: 0, VALIDE: 0, A_CORRIGER: 0, REJETE: 0 }, false)).toContain("Aucune activité documentée");
  });
});
