import { describe, expect, it } from "vitest";
import { localitesSurTrace, type TronconDuChemin } from "./cheminVilles";
import type { Ville } from "./villes";

const ville = (nom: string, lat: number, lon: number): Ville => ({
  nom, lat, lon, region: "Labé", niveau: "localité", prefecture: "Labé",
});

function troncon(trace: [number, number][]): Pick<TronconDuChemin, "trace" | "parcourM"> {
  return { trace, parcourM: 11_000 };
}

describe("localités ordonnées le long de la géométrie du chemin", () => {
  it("suit les tronçons dans l'ordre et ne crée pas de liaison à travers un trou", () => {
    const troncons = [
      troncon([[-13, 10], [-12.9, 10]]),
      troncon([[-12.8, 10], [-12.7, 10]]),
    ];
    const localites = [
      ville("Début", 10, -12.96),
      ville("Localité du trou", 10, -12.85),
      ville("Après le trou", 10, -12.75),
    ];

    const resultat = localitesSurTrace(troncons, localites, 3_000);

    expect(resultat.map((x) => x.ville.nom)).toEqual(["Début", "Après le trou"]);
    expect(resultat[0].chainageM).toBeLessThan(resultat[1].chainageM);
  });

  it("conserve le départ et l'arrivée choisis, même s'ils sont hors du rayon de détection", () => {
    const depart = ville("Départ", 10, -13.03);
    const arrivee = ville("Arrivée", 10, -12.67);
    const resultat = localitesSurTrace(
      [troncon([[-13, 10], [-12.9, 10]])],
      [],
      500,
      { depart, arrivee },
    );

    expect(resultat.map((x) => x.ville.nom)).toEqual(["Départ", "Arrivée"]);
    expect(resultat[0].depart).toBe(true);
    expect(resultat[1].arrivee).toBe(true);
    expect(resultat[0].distanceM).toBeGreaterThan(500);
  });

  it("ignore les géométries absentes ou mal formées", () => {
    const resultat = localitesSurTrace(
      [{ trace: undefined as unknown as [number, number][], parcourM: 0 }],
      [ville("Test", 10, -13)],
    );
    expect(resultat).toEqual([]);
  });
});