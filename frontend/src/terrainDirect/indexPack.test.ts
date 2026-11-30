import { describe, expect, it } from "vitest";
import { CANDIDATS_MAX, M_PAR_DEG, RAYON_CANDIDATS_M, candidatsAutour, construireIndex, type IndexPack } from "./indexPack";
import { SUIVI_INITIAL, identifier } from "./identification";
import { decoderPolyligne, encoderPolyligne } from "./polyligne";
import type { TronconPack } from "./types";

/** Polyligne, index et grille. La grille est verifiee contre une recherche EXHAUSTIVE : elle ne doit jamais manquer un troncon. */

function troncon(id: string, points: readonly (readonly [number, number])[], longueurM = 1000): TronconPack {
  return {
    id, code: id, nom: id, classe: "RR", revetement: "TERRE", etat: "NON_EVALUE", etatDeclare: false, longueurM, longueurKm: longueurM / 1000,
    regionId: 1, pkDebut: 0, pkFin: 0, evalueLe: null, trace: encoderPolyligne(points),
  };
}

/** Generateur pseudo-aleatoire deterministe (congruentiel) : le test rejoue toujours le meme reseau. */
function generateur(graine: number) {
  let g = graine;
  return () => { g = (g * 1103515245 + 12345) % 2147483648; return g / 2147483648; };
}

function reseau(n: number, graine: number): TronconPack[] {
  const alea = generateur(graine);
  const sortie: TronconPack[] = [];
  for (let i = 0; i < n; i += 1) {
    // Un degre carre (110 km de cote). Traces de 2 a 12 sommets, pas de 50 m a 3 km : des voies courtes et de longues lignes droites.
    let lat = 9 + alea();
    let lon = -14 + alea();
    const cap = alea() * 2 * Math.PI;
    const points: [number, number][] = [[lat, lon]];
    const nb = 1 + Math.floor(alea() * 11);
    const pas = 0.0005 + alea() * 0.027;
    for (let k = 0; k < nb; k += 1) {
      const c = cap + (alea() - 0.5) * 0.8;
      lat += Math.cos(c) * pas; lon += Math.sin(c) * pas;
      points.push([lat, lon]);
    }
    sortie.push(troncon(`T${i}`, points));
  }
  return sortie;
}

/** Distance exacte (plan local centre sur la position) d'un point a un trace : la reference, sans grille. */
function distanceExhaustive(c: Float64Array, lat: number, lon: number): number {
  const kx = Math.cos((lat * Math.PI) / 180) * M_PAR_DEG;
  let min = Infinity;
  for (let s = 0; s < c.length / 2 - 1; s += 1) {
    const ax = (c[2 * s + 1] - lon) * kx, ay = (c[2 * s] - lat) * M_PAR_DEG, bx = (c[2 * s + 3] - lon) * kx, by = (c[2 * s + 2] - lat) * M_PAR_DEG;
    const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
    const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l2));
    min = Math.min(min, Math.hypot(ax + u * vx, ay + u * vy));
  }
  return min;
}

const REFERENCE = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";

describe("polyligne encodee", () => {
  it("decode l'exemple de reference de l'algorithme", () => {
    // Exemple publie avec l'algorithme : (38.5, -120.2), (40.7, -120.95), (43.252, -126.453).
    expect(Array.from(decoderPolyligne(REFERENCE) as Float64Array)).toEqual([38.5, -120.2, 40.7, -120.95, 43.252, -126.453]);
    expect(encoderPolyligne([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]])).toBe(REFERENCE);
  });

  it("aller-retour a 5 decimales, coordonnees negatives comprises", () => {
    const points: [number, number][] = [[9.64, -13.6], [9.64001, -13.59999], [-0.00001, 0.00001], [10.12345, -8.54321]];
    expect(Array.from(decoderPolyligne(encoderPolyligne(points)) as Float64Array)).toEqual(points.flat());
  });

  it.each([["", "vide"], ["_p~iF", "tronquee apres une latitude"], ["_p~iF~ps|U", "un seul point"], ["_p~iF~ps|U_ulLénqC", "caractere hors alphabet"], ["_p~iF~ps|U_", "valeur inachevee"]])(
    "chaine invalide (%s : %s) : null, jamais un trace devine", (trace) => {
      expect(decoderPolyligne(trace)).toBeNull();
    });
});

describe("index et grille", () => {
  it("un troncon dont le trace ne se decode pas est ecarte et COMPTE, les autres restent", () => {
    const idx = construireIndex({ version: 1, empreinte: "e" }, [troncon("bon", [[9.5, -13.5], [9.5, -13.49]]), { ...troncon("casse", [[9.5, -13.5], [9.5, -13.49]]), trace: "_p~iF" }], []) as IndexPack;
    expect(idx.troncons.map((t) => t.pack.id)).toEqual(["bon"]);
    expect(idx.tracesIllisibles).toBe(1);
  });

  it("une longue ligne droite de 33 km en DEUX sommets est trouvee depuis son milieu (le segment est parcouru, pas seulement ses bouts)", () => {
    const idx = construireIndex({ version: 1, empreinte: "e" }, [troncon("long", [[9.5, -13.8], [9.5, -13.5]], 32_900)], []) as IndexPack;
    const c = candidatsAutour(idx, { lat: 9.50005, lon: -13.65 });
    expect(c.map((x) => x.tronconId)).toEqual(["long"]);
    expect(c[0].distanceM).toBeCloseTo(0.00005 * M_PAR_DEG, 1);
    expect(c[0].capTronconDeg).toBeCloseTo(90, 5);
    // Au milieu : la moitie de la longueur annoncee par le serveur.
    expect(c[0].abscisseM).toBeCloseTo(32_900 / 2, 0);
  });

  it("l'abscisse se rapporte a la longueur du trace D'ORIGINE annoncee par le serveur, pas a celle du trace simplifie", () => {
    // Trace simplifie de 1 097 m, longueur d'origine annoncee 1 200 m : au milieu, l'abscisse vaut 600 m.
    const idx = construireIndex({ version: 1, empreinte: "e" }, [troncon("t", [[9.5, -13.5], [9.5, -13.49]], 1200)], []) as IndexPack;
    expect(candidatsAutour(idx, { lat: 9.5, lon: -13.495 })[0].abscisseM).toBeCloseTo(600, 0);
  });

  it("orientation locale du trace : 0 degre vers le nord, 90 vers l'est, 180 vers le sud", () => {
    const idx = construireIndex({ version: 1, empreinte: "e" }, [
      troncon("nord", [[9.5, -13.5], [9.51, -13.5]]), troncon("est", [[9.6, -13.5], [9.6, -13.49]]), troncon("sud", [[9.71, -13.5], [9.7, -13.5]]),
    ], []) as IndexPack;
    expect(candidatsAutour(idx, { lat: 9.505, lon: -13.5 })[0].capTronconDeg).toBeCloseTo(0, 3);
    expect(candidatsAutour(idx, { lat: 9.6, lon: -13.495 })[0].capTronconDeg).toBeCloseTo(90, 3);
    expect(candidatsAutour(idx, { lat: 9.705, lon: -13.5 })[0].capTronconDeg).toBeCloseTo(180, 3);
  });

  it("un segment en DIAGONALE est trouve de partout le long de son trace, et jusqu'a 50 m de part et d'autre, quel que soit son calage sur la grille", () => {
    // Le piege : ranger le segment par des points espaces d'une demi-cellule, chacun avec sa marge, laisse des trous entre deux points
    // quand le segment est en biais (les marges ne se recouvrent pas). On balaie donc TOUT le trace, tous les 2 m, a 0 m et a 50 m de
    // chaque cote, pour 40 calages differents du segment sur la grille.
    let manques = 0;
    let essais = 0;
    for (let calage = 0; calage < 40; calage += 1) {
      const lat0 = 9.5 + calage * 0.000137;
      const lon0 = -13.5 + calage * 0.000291;
      // Environ 4,7 km a 45 degres : 0,03 degre vers le nord et vers l'est.
      const idx = construireIndex({ version: 1, empreinte: "e" }, [troncon("diag", [[lat0, lon0], [lat0 + 0.03, lon0 + 0.03 / Math.cos((lat0 * Math.PI) / 180)]], 4700)], []) as IndexPack;
      const cos = Math.cos((lat0 * Math.PI) / 180);
      const pas = 2 / (M_PAR_DEG * Math.SQRT2);
      for (let t = 0; t <= 0.03; t += pas) {
        for (const ecartM of [0, 50, -50]) {
          // Decalage perpendiculaire au segment (vers le nord-ouest ou le sud-est).
          const dLat = (ecartM / Math.SQRT2) / M_PAR_DEG;
          const dLon = (-ecartM / Math.SQRT2) / (M_PAR_DEG * cos);
          essais += 1;
          if (candidatsAutour(idx, { lat: lat0 + t + dLat, lon: lon0 + t / cos + dLon }).length !== 1) manques += 1;
        }
      }
    }
    expect(essais).toBeGreaterThan(200_000);
    expect(manques).toBe(0);
  });

  const troncons = reseau(5000, 20261130);
  const idx = construireIndex({ version: 1, empreinte: "volume" }, troncons, []) as IndexPack;

  it("5 000 troncons : la grille rend EXACTEMENT les plus proches de la recherche exhaustive, sur 300 positions", () => {
    const decodes = troncons.map((x) => ({ id: x.id, c: decoderPolyligne(x.trace) as Float64Array }));
    const alea = generateur(77);
    let avecCandidats = 0;
    for (let i = 0; i < 300; i += 1) {
      // Positions tirees PRES d'un troncon (sinon presque toutes seraient en rase campagne) : un sommet, decale de 0 a 130 m.
      const t = troncons[Math.floor(alea() * troncons.length)];
      const c = decoderPolyligne(t.trace) as Float64Array;
      const s = Math.floor(alea() * (c.length / 2));
      const lat = c[2 * s] + (alea() - 0.5) * 0.0024;
      const lon = c[2 * s + 1] + (alea() - 0.5) * 0.0024;
      const attendus = decodes
        .map((x) => ({ id: x.id, d: distanceExhaustive(x.c, lat, lon) }))
        .filter((x) => x.d <= RAYON_CANDIDATS_M)
        .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
        .slice(0, CANDIDATS_MAX);
      const obtenus = candidatsAutour(idx, { lat, lon });
      expect(obtenus.map((x) => x.tronconId)).toEqual(attendus.map((x) => x.id));
      obtenus.forEach((x, k) => expect(x.distanceM).toBeCloseTo(attendus[k].d, 6));
      if (obtenus.length > 0) avecCandidats += 1;
    }
    expect(avecCandidats).toBeGreaterThan(150);
  });

  it("5 000 troncons : une identification repond en quelques millisecondes", () => {
    const alea = generateur(5);
    const positions = Array.from({ length: 2000 }, (_, i) => {
      const t = troncons[Math.floor(alea() * troncons.length)];
      const c = decoderPolyligne(t.trace) as Float64Array;
      return { lat: c[0] + (alea() - 0.5) * 0.0006, lon: c[1] + (alea() - 0.5) * 0.0006, precisionM: 10, capDeg: alea() * 360, vitesseKmH: 40, tMs: i * 1000 };
    });
    // Tour de chauffe, puis mesure.
    for (const p of positions.slice(0, 200)) identifier(idx, p, SUIVI_INITIAL);
    const debut = performance.now();
    let suivi = SUIVI_INITIAL;
    for (const p of positions) suivi = identifier(idx, p, suivi).suivi;
    const moyenneMs = (performance.now() - debut) / positions.length;
    console.info(`identification : ${moyenneMs.toFixed(4)} ms par position en moyenne (2 000 positions, 5 000 troncons, ${idx.grille.size} cellules)`);
    // Borne large : la suite complete charge le poste. La mesure reelle est dans le rapport du lot.
    expect(moyenneMs).toBeLessThan(5);
  });
});
