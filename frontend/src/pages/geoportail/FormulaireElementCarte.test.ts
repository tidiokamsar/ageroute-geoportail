import { describe, expect, it } from "vitest";
import { corpsElement } from "./FormulaireElementCarte";

/** Postes et points noirs se modifient depuis leur fiche (16/12/2026) : seuls les champs changes partent, convertis. */
describe("modification d'un poste ou d'un point noir", () => {
  it("point noir : gravite et nombre d'accidents changes, le reste non envoye", () => {
    const avant = { description: "Virage", gravite: "MOYENNE", nbAccidents: "2", pk: "", causes: "", mesuresCorrectives: "" };
    expect(corpsElement("pointNoir", avant, { ...avant, gravite: "FORTE", nbAccidents: "3,0", mesuresCorrectives: "Signalisation" }))
      .toEqual({ gravite: "FORTE", nbAccidents: 3, mesuresCorrectives: "Signalisation" });
  });
  it("poste : statut et trafic ; un champ vide n'efface rien", () => {
    const avant = { nom: "Péage de Coyah", type: "PEAGE", statut: "EN_SERVICE", pk: "45", traficJma: "", recettesMensuellesGnf: "" };
    expect(corpsElement("poste", avant, { ...avant, statut: "HORS_SERVICE", traficJma: "1200", pk: "" })).toEqual({ statut: "HORS_SERVICE", traficJma: 1200 });
  });
});
