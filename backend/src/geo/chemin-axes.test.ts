import { describe, expect, it } from "vitest";
import { passagesImposes } from "./chemin-axes";

const kamsar = { lat: 10.6643896, lon: -14.5833317 };
const cite = { lat: 10.6621907, lon: -14.6029009 };
const fria = { lat: 10.363036, lon: -13.581185 };

describe("passages du corridor Kamsar–Fria", () => {
  it("passe par Kolaboui, la jonction de Tanéné et la N21, dans les deux sens", () => {
    const aller = passagesImposes(kamsar, fria);
    expect(aller.map((p) => p.nom)).toEqual([
      "Kolaboui", "Tanéné (Dubréka), jonction N21", "N21 vers Fria", "N21 à l’approche de Fria",
    ]);
    expect(passagesImposes(cite, fria)).toEqual(aller);
    expect(passagesImposes(fria, kamsar)).toEqual([...aller].reverse());
  });

  it("laisse le graphe calculer les autres couples sans passage imposé", () => {
    expect(passagesImposes({ lat: 11.319, lon: -12.29 }, { lat: 11.417, lon: -9.167 })).toEqual([]);
    expect(passagesImposes(kamsar, { lat: 10.7957753, lon: -14.3994432 })).toEqual([]);
  });
});
