import { describe, expect, it } from "vitest";
import {
  ajouterMouvement, ajouterPositionSecousses, classeSecousses, nouvelEtatSecousses, AVERTISSEMENT_SECOUSSES, SECTIONS_GARDEES, SEUILS_SECOUSSES,
  VERSION_SECOUSSES, type EtatSecousses, type SectionSecousses,
} from "./indices";
import { deplacer } from "./geodesie";

/**
 * Secousses par section de 100 m (indice-secousses-2, contrat G2, section 4). Le signal est fabriqué : une gravité de 9,81 m/s2
 * répartie sur les trois axes (orientation quelconque), plus une vibration d'amplitude connue. Ce qui est éprouvé : l'indicateur ne
 * dépend pas de l'orientation, il croît avec la vibration, il refuse ce qu'il ne peut pas mesurer, et il ne se présente jamais comme un
 * IRI ni comme un état.
 */
const ORIGINE = { lat: 9.6, lon: -13.6 };
const G = 9.81;

/**
 * Roule `metres` mètres à `vitesseKmH`, une position par seconde, 50 échantillons de capteur par seconde. `amplitude` : vibration
 * sinusoïdale à 7 Hz, appliquée le long du vecteur gravité (donc sur la norme). `axe` : orientation du téléphone.
 */
function rouler(etat: EtatSecousses, o: { metres: number; vitesseKmH: number; amplitude: number; axe?: [number, number, number]; t0?: number; x0?: number; precisionM?: number | null; avecVitesse?: boolean }): SectionSecousses[] {
  const [ux, uy, uz] = o.axe ?? [0, 0, 1];
  const n = Math.hypot(ux, uy, uz);
  const v = o.vitesseKmH / 3.6;
  const duree = Math.ceil(o.metres / v);
  const t0 = o.t0 ?? 0;
  const x0 = o.x0 ?? 0;
  const closes: SectionSecousses[] = [];
  for (let s = 0; s <= duree; s++) {
    for (let k = 0; k < 50; k++) {
      const t = t0 + s * 1000 + k * 20;
      const m = G + o.amplitude * Math.sin(2 * Math.PI * 7 * (t / 1000));
      ajouterMouvement(etat, { tMs: t, ax: (m * ux) / n, ay: (m * uy) / n, az: (m * uz) / n });
    }
    const c = deplacer(ORIGINE, x0 + s * v, 0);
    const close = ajouterPositionSecousses(etat, { tMs: t0 + s * 1000 + 999, lat: c.lat, lon: c.lon, precisionM: o.precisionM === undefined ? 8 : o.precisionM, vitesseKmH: o.avecVitesse === false ? null : o.vitesseKmH });
    if (close) closes.push(close);
  }
  return closes;
}

describe("indice-secousses-2", () => {
  it("porte sa version et un avertissement qui dit : ni IRI, ni état de la route", () => {
    expect(nouvelEtatSecousses().version).toBe(VERSION_SECOUSSES);
    expect(AVERTISSEMENT_SECOUSSES).toMatch(/ni un IRI ni un état de la route/);
    expect(SEUILS_SECOUSSES.provenance).toBe("PROVISOIRE_NON_CALIBRE");
  });

  it("route lisse (aucune vibration) à 50 km/h : sections de 100 m, secousses faibles, écart quadratique quasi nul", () => {
    const sections = rouler(nouvelEtatSecousses(), { metres: 520, vitesseKmH: 50, amplitude: 0 });
    expect(sections.length).toBeGreaterThanOrEqual(4);
    for (const s of sections) {
      expect(s.longueurM).toBeGreaterThanOrEqual(100);
      expect(s.nonMesuree).toBeNull();
      expect(s.classe).toBe("FAIBLES");
      expect(s.eqmMs2 as number).toBeLessThan(0.05);
    }
  });

  it("l'indicateur croît avec la vibration : 0,5 donne faibles, 2 donne modérées, 5 donne fortes (sinus : eqm = amplitude / racine de 2)", () => {
    const classe = (amplitude: number) => rouler(nouvelEtatSecousses(), { metres: 320, vitesseKmH: 50, amplitude }).filter((s) => s.classe)[1];
    const faible = classe(0.5), moderee = classe(2), forte = classe(5);
    expect(faible.classe).toBe("FAIBLES");
    expect(moderee.classe).toBe("MODEREES");
    expect(forte.classe).toBe("FORTES");
    expect(forte.eqmMs2 as number).toBeCloseTo(5 / Math.SQRT2, 0);
    expect(moderee.eqmMs2 as number).toBeLessThan(forte.eqmMs2 as number);
  });

  it("indépendant de l'orientation du téléphone (à plat, debout, penché) : même classe, même valeur à 0,1 près", () => {
    const val = (axe: [number, number, number]) => rouler(nouvelEtatSecousses(), { metres: 320, vitesseKmH: 50, amplitude: 2, axe }).filter((s) => s.eqmMs2 !== null)[1].eqmMs2 as number;
    const plat = val([0, 0, 1]), debout = val([0, 1, 0]), penche = val([1, 1, 1]);
    expect(Math.abs(plat - debout)).toBeLessThan(0.1);
    expect(Math.abs(plat - penche)).toBeLessThan(0.1);
  });

  it("sous 15 km/h : section non mesurée (VITESSE_FAIBLE), jamais une classe", () => {
    const sections = rouler(nouvelEtatSecousses(), { metres: 220, vitesseKmH: 10, amplitude: 5 });
    expect(sections.length).toBeGreaterThan(0);
    for (const s of sections) expect(s).toMatchObject({ classe: null, eqmMs2: null, nonMesuree: "VITESSE_FAIBLE" });
  });

  it("vitesse non annoncée : déduite de la distance et du temps", () => {
    const sections = rouler(nouvelEtatSecousses(), { metres: 320, vitesseKmH: 50, amplitude: 0, avecVitesse: false });
    expect(sections[1].vitesseMoyenneKmH as number).toBeCloseTo(50, -1);
    expect(sections[1].nonMesuree).toBeNull();
  });

  it("précision GPS au-delà de 50 m dans la section : non mesurée (PRECISION)", () => {
    const sections = rouler(nouvelEtatSecousses(), { metres: 220, vitesseKmH: 50, amplitude: 2, precisionM: 80 });
    for (const s of sections) expect(s.nonMesuree).toBe("PRECISION");
  });

  it("sans capteur (aucun échantillon) : non mesurée (TROP_PEU_D_ECHANTILLONS)", () => {
    const etat = nouvelEtatSecousses();
    let close: SectionSecousses | null = null;
    for (let s = 0; s <= 10 && !close; s++) {
      const c = deplacer(ORIGINE, s * 14, 0);
      close = ajouterPositionSecousses(etat, { tMs: s * 1000, lat: c.lat, lon: c.lon, precisionM: 8, vitesseKmH: 50 });
    }
    expect(close).toMatchObject({ nonMesuree: "TROP_PEU_D_ECHANTILLONS", classe: null });
    expect(etat.recus).toBe(0);
  });

  it("un trou de plus de 30 s clot la section en cours comme non mesurée (TROU)", () => {
    const etat = nouvelEtatSecousses();
    rouler(etat, { metres: 50, vitesseKmH: 50, amplitude: 1 });
    const c = deplacer(ORIGINE, 80, 0);
    const close = ajouterPositionSecousses(etat, { tMs: 120_000, lat: c.lat, lon: c.lon, precisionM: 8, vitesseKmH: 50 });
    expect(close).toMatchObject({ nonMesuree: "TROU", classe: null });
  });

  it("valeurs non finies du capteur ignorées ; mémoire bornée à 500 sections", () => {
    const etat = nouvelEtatSecousses();
    ajouterMouvement(etat, { tMs: 0, ax: Number.NaN, ay: 0, az: 9.81 });
    expect(etat.recus).toBe(0);
    for (let i = 0; i < SECTIONS_GARDEES + 20; i++) {
      etat.courante = { debutMs: i, longueurM: 0, echantillons: 0, sommeCarres: 0, precisionDepassee: false, vitesses: [] } as never;
      const a = deplacer(ORIGINE, i * 1000, 0), b = deplacer(ORIGINE, i * 1000 + 101, 0);
      etat.derniere = { tMs: i * 10_000, lat: a.lat, lon: a.lon, precisionM: 8, vitesseKmH: 50 };
      ajouterPositionSecousses(etat, { tMs: i * 10_000 + 5000, lat: b.lat, lon: b.lon, precisionM: 8, vitesseKmH: 50 });
    }
    expect(etat.sections.length).toBe(SECTIONS_GARDEES);
    expect(etat.sections[etat.sections.length - 1].indice).toBe(SECTIONS_GARDEES + 19);
  });

  it("classeSecousses : seuils provisoires", () => {
    expect(classeSecousses(0.99)).toBe("FAIBLES");
    expect(classeSecousses(1.0)).toBe("MODEREES");
    expect(classeSecousses(2.5)).toBe("FORTES");
  });
});
