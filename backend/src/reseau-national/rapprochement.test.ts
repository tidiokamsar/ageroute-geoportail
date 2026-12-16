import { describe, expect, it } from "vitest";
import { juger, lireCodeTroncon, rangReferentiel } from "./rapprochement";

describe("lireCodeTroncon", () => {
  it("route et rang, avec ou sans espace, rang a plusieurs chiffres", () => {
    expect(lireCodeTroncon("GN N0001 3-1214")).toEqual({ route: "RN1", rang: 3 });
    expect(lireCodeTroncon("GN N0001 0")).toEqual({ route: "RN1", rang: 0 });
    expect(lireCodeTroncon("GN N000110-1042")).toEqual({ route: "RN1", rang: 10 });
    expect(lireCodeTroncon("GN N0022 2-77")).toEqual({ route: "RN22", rang: 2 });
  });
  it("un autre code n'est pas lu", () => {
    expect(lireCodeTroncon("CKYL-OSM-w554585218")).toBeNull();
    expect(lireCodeTroncon("RES-3")).toBeNull();
  });
});

describe("rangReferentiel", () => {
  it("une route qui compte a partir de 0 (RN1) decale de 1 ; les autres non", () => {
    expect(rangReferentiel(1, [0, 1, 2])).toBe(0);
    expect(rangReferentiel(11, [0, 1, 10])).toBe(10);
    expect(rangReferentiel(1, [1, 2, 3])).toBe(1);
  });
});

describe("juger", () => {
  const base = { nbTroncons: 3, longueurGeoKm: 100, distanceKm: 100, rangsReferentiel: 4, lignesFichier: 4 };
  it("une longueur proche ne prouve pas la position : partielle au mieux, a verifier au-dela de 35 %", () => {
    expect(juger({ ...base, longueurGeoKm: 104 }).correspondance).toBe("PARTIELLE");
    expect(juger({ ...base, longueurGeoKm: 112 }).correspondance).toBe("PARTIELLE");
    expect(juger({ ...base, longueurGeoKm: 70 }).correspondance).toBe("PARTIELLE");
    expect(juger({ ...base, longueurGeoKm: 40 }).correspondance).toBe("A_VERIFIER");
  });
  it("plafonne aussi la confiance car aucun controle spatial n'est fait", () => {
    expect(juger({ ...base, longueurGeoKm: 100 }).confiance).toBe(0.5);
  });
  it("sans troncon : sans correspondance, confiance nulle", () => {
    expect(juger({ ...base, nbTroncons: 0, longueurGeoKm: 0 })).toMatchObject({ correspondance: "SANS_CORRESPONDANCE", confiance: 0 });
  });
  it("des rangs incoherents plafonnent a « partielle » et baissent la confiance", () => {
    const j = juger({ ...base, longueurGeoKm: 101, rangsReferentiel: 3 });
    expect(j.correspondance).toBe("PARTIELLE");
    expect(j.confiance).toBeLessThan(0.75);
  });
  it("sans distance au fichier, la longueur ne prouve rien", () => {
    expect(juger({ ...base, distanceKm: null }).correspondance).toBe("PARTIELLE");
  });
});
