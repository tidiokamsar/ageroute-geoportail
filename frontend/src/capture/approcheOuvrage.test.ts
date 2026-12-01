import { describe, expect, it } from "vitest";
import { APPROCHE_INITIALE, capVers, libelleEtatOfficiel, suivreApproche, type EtatApproche, type OuvrageProche, type PositionApproche } from "./approcheOuvrage";
import { deplacer } from "../roulage/geodesie";

/** Ouvrage à l'approche (contrat G2, 7.2). Une route droite vers l'est ; l'ouvrage est posé à une abscisse connue. */
const ORIGINE = { lat: 9.6, lon: -13.6 };
const ouvrage = (id: string, estM: number, etat = "MOYEN", nordM = 0): OuvrageProche => {
  const c = deplacer(ORIGINE, estM, nordM);
  return { id, nom: `Pont ${id}`, type: "PONT", etat, tronconId: null, lat: c.lat, lon: c.lon };
};
const pos = (estM: number, p: Partial<PositionApproche> = {}): PositionApproche => {
  const c = deplacer(ORIGINE, estM, 0);
  return { lat: c.lat, lon: c.lon, precisionM: 8, capDeg: 90, vitesseKmH: 40, ...p };
};

function rouler(ouvrages: OuvrageProche[], abscisses: number[], p: Partial<PositionApproche> = {}) {
  let etat: EtatApproche = APPROCHE_INITIALE;
  const alertes: Array<{ x: number; id: string; d: number }> = [];
  for (const x of abscisses) {
    const r = suivreApproche(etat, pos(x, p), ouvrages);
    etat = r.etat;
    for (const a of r.alertes) alertes.push({ x, id: a.ouvrage.id, d: a.distanceM });
  }
  return { alertes, etat };
}

describe("suivreApproche", () => {
  it("en roulant vers un pont à 1 000 m : UNE alerte, dès qu'il est à moins de 300 m", () => {
    const { alertes } = rouler([ouvrage("A", 1000)], Array.from({ length: 21 }, (_, i) => i * 50));
    expect(alertes).toHaveLength(1);
    expect(alertes[0]).toMatchObject({ id: "A", x: 700, d: 300 });
  });

  it("une fois dépassé et éloigné de plus de 600 m, l'alerte est réarmée (aller-retour : deux alertes)", () => {
    const aller = Array.from({ length: 41 }, (_, i) => i * 50); // 0 à 2 000 m
    const retour = Array.from({ length: 41 }, (_, i) => 2000 - i * 50);
    const r1 = rouler([ouvrage("A", 1000)], aller);
    expect(r1.alertes).toHaveLength(1);
    let etat = r1.etat;
    let n = 0;
    for (const x of retour) {
      const r = suivreApproche(etat, pos(x, { capDeg: 270 }), [ouvrage("A", 1000)]);
      etat = r.etat; n += r.alertes.length;
    }
    expect(n).toBe(1);
  });

  it("en s'éloignant (ouvrage derrière, distance en hausse), aucune alerte", () => {
    const { alertes } = rouler([ouvrage("A", 0)], [100, 150, 200, 250]);
    expect(alertes).toHaveLength(0);
  });

  it("à l'arrêt près d'un ouvrage, sans cap ni vitesse : aucune alerte (pas d'approche mesurée)", () => {
    const { alertes } = rouler([ouvrage("A", 100)], [0, 0, 0, 0], { capDeg: null, vitesseKmH: null });
    expect(alertes).toHaveLength(0);
  });

  it("première position, ouvrage DEVANT selon le cap à plus de 10 km/h : alerte immédiate", () => {
    const r = suivreApproche(APPROCHE_INITIALE, pos(0), [ouvrage("A", 200)]);
    expect(r.alertes.map((a) => a.ouvrage.id)).toEqual(["A"]);
  });

  it("devant mais hors du demi-angle de 60° : pas d'alerte sans baisse mesurée", () => {
    const r = suivreApproche(APPROCHE_INITIALE, pos(0), [ouvrage("A", 50, "BON", 200)]);
    expect(r.alertes).toHaveLength(0);
  });

  it("précision au-delà de 50 m : aucune alerte, et l'état n'avance pas", () => {
    const r = suivreApproche(APPROCHE_INITIALE, pos(0, { precisionM: 120 }), [ouvrage("A", 100)]);
    expect(r).toMatchObject({ alertes: [], raison: "PRECISION" });
    expect(r.etat).toBe(APPROCHE_INITIALE);
  });

  it("plusieurs ouvrages : les alertes sont rendues du plus proche au plus lointain", () => {
    const r = suivreApproche(APPROCHE_INITIALE, pos(0), [ouvrage("loin", 280), ouvrage("pres", 120), ouvrage("hors", 900)]);
    expect(r.alertes.map((a) => a.ouvrage.id)).toEqual(["pres", "loin"]);
  });

  it("l'état rendu est celui du pack, tel quel : aucun autre état n'entre dans le noyau", () => {
    const r = suivreApproche(APPROCHE_INITIALE, pos(0), [ouvrage("A", 100, "NON_EVALUE")]);
    expect(r.alertes[0].ouvrage.etat).toBe("NON_EVALUE");
    expect(libelleEtatOfficiel("NON_EVALUE")).toBe("Non évalué");
    expect(libelleEtatOfficiel("CRITIQUE")).toBe("Critique");
  });

  it("un ouvrage sans position finie est ignoré", () => {
    const r = suivreApproche(APPROCHE_INITIALE, pos(0), [{ ...ouvrage("A", 100), lat: Number.NaN }]);
    expect(r.alertes).toHaveLength(0);
  });

  it("capVers : est = 90°, nord = 0°", () => {
    expect(capVers(ORIGINE, deplacer(ORIGINE, 100, 0))).toBeCloseTo(90, 0);
    expect(capVers(ORIGINE, deplacer(ORIGINE, 0, 100))).toBeCloseTo(0, 0);
  });
});
