import { describe, expect, it } from "vitest";
import { ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M, accrochagesCorridorSurs, cleChemin, corridorSecuritairePourModification, localitesSurTrace, tracesCheminGeoJson, tronconsUniquesDuChemin, type CheminEntreVilles, type TronconDuChemin } from "./cheminVilles";
import type { Ville } from "./villes";

const ville = (nom: string, lat: number, lon: number): Ville => ({
  nom, lat, lon, region: "Labé", niveau: "localité", prefecture: "Labé",
});

function troncon(trace: [number, number][]): Pick<TronconDuChemin, "trace" | "parcourM"> {
  return { trace, parcourM: 11_000 };
}

it("distingue deux localités homonymes dans le cache des itinéraires", () => {
  const fria = ville("Fria", 10.36, -13.58);
  expect(cleChemin(ville("Tanéné", 10.08, -13.69), fria))
    .not.toEqual(cleChemin(ville("Tanéné", 10.87, -14.35), fria));
});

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

describe("géométrie et garde du corridor", () => {
  it("déduplique les tronçons parcourus avant comptage et édition", () => {
    expect(tronconsUniquesDuChemin([{ id: "a", ordre: 1 }, { id: "a", ordre: 2 }, { id: "b", ordre: 3 }]))
      .toEqual([{ id: "a", ordre: 2 }, { id: "b", ordre: 3 }]);
  });

  it("n'exporte que les portions réellement parcourues et ignore les traces invalides", () => {
    const g = tracesCheminGeoJson([
      { id: "t1", trace: [[-14.6, 10.6], [-14.5, 10.5]] },
      { id: "vide", trace: [] },
      { id: "invalide", trace: [[Number.NaN, 10], [-14, 10]] },
    ]);
    expect(g.features).toEqual([{
      type: "Feature",
      geometry: { type: "LineString", coordinates: [[-14.6, 10.6], [-14.5, 10.5]] },
      properties: { id: "t1" },
    }]);
  });

  it("un accrochage à plus d'un kilomètre interdit l'édition en masse", () => {
    const base = {
      depart: { accrochageM: 900, tronconId: "a" },
      arrivee: { accrochageM: 1_100, tronconId: "b" },
    } as Pick<CheminEntreVilles, "depart" | "arrivee">;
    expect(ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M).toBe(1_000);
    expect(accrochagesCorridorSurs(base)).toBe(false);
    expect(accrochagesCorridorSurs({ ...base, arrivee: { ...base.arrivee, accrochageM: 1_000 } })).toBe(true);
  });

  it("un détour de plus du double de la distance directe interdit l'édition en masse", () => {
    const base = {
      depart: { accrochageM: 20, tronconId: "a" }, arrivee: { accrochageM: 30, tronconId: "b" },
      droiteM: 10_000, longueurM: 20_001,
    } as Pick<CheminEntreVilles, "depart" | "arrivee" | "longueurM" | "droiteM">;
    expect(corridorSecuritairePourModification(base)).toBe(false);
    expect(corridorSecuritairePourModification({ ...base, longueurM: 20_000 })).toBe(true);
  });
});
