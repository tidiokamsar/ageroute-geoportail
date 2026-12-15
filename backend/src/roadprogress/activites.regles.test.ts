import { describe, expect, it } from "vitest";
import { activiteDocumentable, EXPLICATIONS, type DemandeActivite } from "./activites.regles";

/**
 * Ce que ces tests defendent : la coherence section-chantier (que la base ne peut pas
 * declarer), et le refus de fabriquer quoi que ce soit (bornes, provenance).
 *
 * La coherence est le point delicate : une activite rattachee a la section d'un AUTRE
 * chantier colorierait le mauvais troncon sur la carte sans que rien ne le signale --
 * et c'est exactement ce que le visualiseur existe pour montrer.
 */

function demandeValide(surcharge: Partial<DemandeActivite> = {}): DemandeActivite {
  return {
    catalogueActif: true,
    chantierId: "c1",
    sectionId: "s1",
    sectionChantierId: "c1",
    debutLe: null,
    finLe: null,
    source: "saisie_console",
    ...surcharge,
  };
}

describe("activiteDocumentable", () => {
  it("accepte une activite coherente, datee ou non", () => {
    expect(activiteDocumentable(demandeValide())).toEqual({ permis: true });
    expect(
      activiteDocumentable(demandeValide({ debutLe: new Date("2026-01-10"), finLe: new Date("2026-03-01") })),
    ).toEqual({ permis: true });
  });

  it("accepte une seule borne : un releve en cours n'est pas une erreur", () => {
    expect(activiteDocumentable(demandeValide({ finLe: null }))).toEqual({ permis: true });
  });

  it("refuse la section d'un autre chantier -- la coherence tient a la porte d'entree", () => {
    const v = activiteDocumentable(demandeValide({ sectionChantierId: "c-AUTRE" }));
    expect(v).toEqual({ permis: false, motif: "SECTION_FOREIGN" });
  });

  it("accepte une activite sans section (emprise principale du chantier)", () => {
    expect(activiteDocumentable(demandeValide({ sectionId: null, sectionChantierId: null }))).toEqual({
      permis: true,
    });
  });

  it("refuse un type retire du catalogue", () => {
    expect(activiteDocumentable(demandeValide({ catalogueActif: false }))).toEqual({
      permis: false,
      motif: "CATALOGUE_RETIRE",
    });
  });

  it("refuse des bornes inversees", () => {
    const v = activiteDocumentable(
      demandeValide({ debutLe: new Date("2026-03-01"), finLe: new Date("2026-01-10") }),
    );
    expect(v).toEqual({ permis: false, motif: "BORNES_INVERSES" });
  });

  it("refuse une provenance vide : le constat doit dire d'ou il vient", () => {
    expect(activiteDocumentable(demandeValide({ source: "   " }))).toEqual({
      permis: false,
      motif: "SOURCE_VIDE",
    });
  });

  it("chaque refus porte une explication lisible par un agent", () => {
    for (const motif of ["CATALOGUE_RETIRE", "SECTION_FOREIGN", "BORNES_INVERSES", "SOURCE_VIDE"] as const) {
      expect(EXPLICATIONS[motif].length).toBeGreaterThan(10);
    }
  });
});
