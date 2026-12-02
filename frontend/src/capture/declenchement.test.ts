import { describe, expect, it } from "vitest";
import { avancer, bornerPas, DECLENCHEUR_INITIAL, PAS_DEFAUT_M, type EtatDeclencheur, type PositionCapture } from "./declenchement";
import { deplacer } from "../roulage/geodesie";

/**
 * Déclenchement des photos automatiques par la distance (contrat G2, 3.2). Cas calculables à la main : une route droite vers l'est,
 * des positions espacées d'un nombre de mètres connu.
 */
const ORIGINE = { lat: 9.6, lon: -13.6 };
const pos = (estM: number, tMs: number, p: Partial<PositionCapture> = {}): PositionCapture => {
  const c = deplacer(ORIGINE, estM, 0);
  return { lat: c.lat, lon: c.lon, precisionM: 8, capDeg: 90, vitesseKmH: 40, tMs, ...p };
};

/** Fait rouler de `debut` à `fin` mètres par pas de `pasPosition` m, une position par seconde ; rend les abscisses des photos. */
function rouler(pasPhoto: number, fin: number, pasPosition = 10, debut = 0, etat0: EtatDeclencheur = DECLENCHEUR_INITIAL) {
  let etat = etat0;
  const photos: number[] = [];
  let t = 0;
  for (let x = debut; x <= fin; x += pasPosition) {
    const r = avancer(etat, pos(x, t), pasPhoto);
    etat = r.etat;
    if (r.declenche) photos.push(x);
    t += 1000;
  }
  return { photos, etat };
}

describe("bornerPas", () => {
  it("garde les valeurs proposées, ramène les autres dans [25, 500], et rend 100 pour une valeur absurde", () => {
    expect([25, 50, 100, 200, 500].map(bornerPas)).toEqual([25, 50, 100, 200, 500]);
    expect(bornerPas(1)).toBe(25);
    expect(bornerPas(10_000)).toBe(500);
    expect(bornerPas(Number.NaN)).toBe(PAS_DEFAUT_M);
    expect(bornerPas("100")).toBe(PAS_DEFAUT_M);
  });
});

describe("avancer : une photo tous les N mètres", () => {
  it("au pas de 100 m sur 1 km, positions tous les 10 m : 10 photos, à 100, 200, ... 1 000 m", () => {
    const { photos } = rouler(100, 1000);
    expect(photos).toHaveLength(10);
    photos.forEach((x, i) => expect(x).toBe((i + 1) * 100));
  });

  it("la première position ne déclenche rien : il n'y a pas encore de distance parcourue", () => {
    const r = avancer(DECLENCHEUR_INITIAL, pos(0, 0), 100);
    expect(r).toMatchObject({ declenche: false, raison: "PREMIERE" });
  });

  it("le pas demandé est borné : un pas de 1 m donne exactement les photos d'un pas de 25 m", () => {
    expect(rouler(1, 300, 5).photos).toEqual(rouler(25, 300, 5).photos);
    expect(rouler(25, 300, 5).photos).toEqual([25, 50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300]);
  });

  it("intervalle minimal de 2 s : à 50 m par seconde et 25 m de pas, une photo toutes les 2 positions au plus, sans rattrapage", () => {
    const { photos } = rouler(25, 300, 50);
    for (let i = 1; i < photos.length; i++) expect(photos[i] - photos[i - 1]).toBeGreaterThanOrEqual(100);
    expect(photos.length).toBeLessThanOrEqual(3);
  });

  it("une position de précision au-delà de 50 m est ignorée : elle ne compte pas et ne déclenche pas", () => {
    let e = avancer(DECLENCHEUR_INITIAL, pos(0, 0), 100).etat;
    const r = avancer(e, pos(150, 1000, { precisionM: 80 }), 100);
    expect(r).toMatchObject({ declenche: false, raison: "PRECISION" });
    expect(r.etat).toBe(e);
    e = avancer(e, pos(60, 2000), 100).etat;
    expect(e.distanceM).toBeCloseTo(60, 0);
  });

  it("le bruit du GPS à l'arrêt (moins de 5 m, ou vitesse sous 3 km/h) ne compte pas", () => {
    let etat = avancer(DECLENCHEUR_INITIAL, pos(0, 0), 25).etat;
    for (let i = 1; i <= 50; i++) {
      const r = avancer(etat, pos(i % 2 ? 4 : 0, i * 1000), 25);
      etat = r.etat;
      expect(r.declenche).toBe(false);
    }
    expect(etat.distanceM).toBe(0);
    const lent = avancer(etat, pos(30, 51_000, { vitesseKmH: 1 }), 25);
    expect(lent).toMatchObject({ declenche: false, raison: "IMMOBILE" });
  });

  it("un mouvement lent mais réel finit par compter : la référence ne bouge pas tant que le déplacement est sous 5 m", () => {
    let etat = avancer(DECLENCHEUR_INITIAL, pos(0, 0, { vitesseKmH: null }), 25).etat;
    let photos = 0;
    for (let i = 1; i <= 12; i++) {
      const r = avancer(etat, pos(i * 3, i * 1000, { vitesseKmH: null }), 25);
      etat = r.etat;
      if (r.declenche) photos += 1;
    }
    // 36 m parcourus par petits pas de 3 m : au moins une photo au pas de 25 m.
    expect(photos).toBe(1);
  });

  it("un trou de plus de 30 s : la distance repart de zéro, le saut ne compte pas", () => {
    let etat = rouler(100, 90).etat;
    expect(etat.distanceM).toBeCloseTo(90, 0);
    const r = avancer(etat, pos(120, 9 * 1000 + 31_000), 100);
    expect(r).toMatchObject({ declenche: false, raison: "TROU" });
    expect(r.etat.distanceM).toBe(0);
    etat = r.etat;
  });

  it("un saut de plus de 500 m : même règle", () => {
    const etat = rouler(100, 50).etat;
    const r = avancer(etat, pos(700, 6000), 100);
    expect(r).toMatchObject({ declenche: false, raison: "TROU" });
    expect(r.etat.distanceM).toBe(0);
  });

  it("la photo porte LA position qui a déclenché (jamais interpolée)", () => {
    let etat = avancer(DECLENCHEUR_INITIAL, pos(0, 0), 100).etat;
    etat = avancer(etat, pos(60, 1000), 100).etat;
    const declencheuse = pos(130, 2000);
    const r = avancer(etat, declencheuse, 100);
    expect(r.declenche).toBe(true);
    if (r.declenche) expect(r.position).toBe(declencheuse);
  });

  it("une horloge qui recule est traitée comme un trou", () => {
    const etat = rouler(100, 50).etat;
    expect(avancer(etat, pos(60, 0), 100)).toMatchObject({ raison: "TROU" });
  });
});

describe("seuil de précision administré (D-C1-4 « collecte »)", () => {
  it("une position à 30 m déclenche avec le seuil par défaut (50 m) mais pas avec un seuil administré de 20 m", () => {
    const p = { tMs: 0, lat: 9.6, lon: -13.6, precisionM: 30, vitesseKmH: 40, capDeg: null };
    expect(avancer(DECLENCHEUR_INITIAL, p, 100)).not.toMatchObject({ raison: "PRECISION" });
    expect(avancer(DECLENCHEUR_INITIAL, p, 100, 20)).toMatchObject({ declenche: false, raison: "PRECISION" });
  });
});
