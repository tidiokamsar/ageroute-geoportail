import { describe, expect, it } from "vitest";
import { construireIndex, M_PAR_DEG, type IndexPack } from "./indexPack";
import {
  SUIVI_INITIAL, choisirTroncon, doitRecalculer, identifier, noterPassage, prochainsOuvrages, retirerChoix,
  type EtatSuivi, type Identification, type Passage,
} from "./identification";
import { encoderPolyligne } from "./polyligne";
import type { OuvragePack, PositionDirecte, TronconPack } from "./types";

/**
 * Identification locale du troncon : cas GEOMETRIQUES CALCULABLES A LA MAIN.
 *
 * LE TERRAIN D'ESSAI. Tout est pose sur la grille des 5 decimales de la polyligne, autour de 9,5 degres nord :
 *
 *     0,00001 degre de latitude  = 1,112 m      (M_PAR_DEG = 111 195 m par degre)
 *     0,00001 degre de longitude = 1,097 m      (cosinus de 9,5 degres = 0,98629)
 *
 *   A  est-ouest, latitude 9,50000, de la longitude -13,51000 a -13,49000 : 2 193 m, cap du trace 90 degres
 *   B  nord-sud, part du MILIEU de A (-13,50000) vers le nord jusqu'a 9,51000 : carrefour en T, cap du trace 0 degre
 *   C  parallele a A, 0,00027 degre plus au nord : 30,0 m
 *   E  prolonge A vers l'est, de -13,49000 a -13,48000 : extremite de troncon
 *   D  isole, 2,2 km au sud
 *   L  une boucle qui repasse a 10 m de son propre debut
 *
 * Les seuils sont ceux du noyau du serveur : 50 m au trace, 50 m de precision, confiance 0,35 ; designation franche a 0,85.
 */

const M_LAT = M_PAR_DEG;                                    // metres par degre de latitude
const M_LON = M_PAR_DEG * Math.cos((9.5 * Math.PI) / 180);  // metres par degre de longitude a 9,5 degres nord

function longueur(points: readonly (readonly [number, number])[]): number {
  let l = 0;
  for (let i = 1; i < points.length; i += 1) {
    const cos = Math.cos((((points[i][0] + points[i - 1][0]) / 2) * Math.PI) / 180);
    l += Math.hypot((points[i][1] - points[i - 1][1]) * cos * M_PAR_DEG, (points[i][0] - points[i - 1][0]) * M_PAR_DEG);
  }
  return l;
}

function troncon(id: string, points: readonly (readonly [number, number])[], p: Partial<TronconPack> = {}): TronconPack {
  return {
    id, code: `GN ${id}`, nom: `Route ${id}`, classe: "RN", revetement: "BITUME", etat: "BON", etatDeclare: false,
    longueurM: longueur(points), longueurKm: longueur(points) / 1000, regionId: 1, pkDebut: 0, pkFin: 0, evalueLe: null,
    trace: encoderPolyligne(points), ...p,
  };
}

const A = troncon("A", [[9.5, -13.51], [9.5, -13.49]]);
const B = troncon("B", [[9.5, -13.5], [9.51, -13.5]]);
const C = troncon("C", [[9.50027, -13.51], [9.50027, -13.49]]);
const E = troncon("E", [[9.5, -13.49], [9.5, -13.48]]);
const D = troncon("D", [[9.48, -13.51], [9.48, -13.49]]);

function index(troncons: TronconPack[], ouvrages: OuvragePack[] = []): IndexPack {
  return construireIndex({ version: 1, empreinte: "essai" }, troncons, ouvrages) as IndexPack;
}

let horloge = 0;
/** Une position ; l'heure avance d'une seconde par defaut. */
function pos(lat: number, lon: number, p: Partial<PositionDirecte> = {}): PositionDirecte {
  horloge += 1000;
  return { lat, lon, precisionM: 8, capDeg: 90, vitesseKmH: 40, tMs: horloge, ...p };
}

/** Rejoue un parcours et rend les resultats successifs. */
function parcourir(idx: IndexPack, positions: PositionDirecte[], depart: EtatSuivi = SUIVI_INITIAL) {
  let suivi = depart;
  const resultats: Identification[] = [];
  for (const p of positions) {
    const r = identifier(idx, p, suivi);
    suivi = r.suivi;
    resultats.push(r.resultat);
  }
  return { resultats, suivi };
}

const idDe = (r: Identification) => (r.issue === "TROUVE" ? r.troncon.tronconId : r.issue);
/** Nombre de changements dans une suite : A A B B vaut 1 ; A B A B vaut 3 (oscillation). */
const changements = (l: string[]) => l.filter((x, i) => i > 0 && x !== l[i - 1]).length;

describe("une route seule", () => {
  const idx = index([A, D]);

  it("a 2 m du trace, precision 8 m : TROUVE, franc, avec ses attributs officiels et son abscisse", () => {
    // 0,00002 degre au nord de A : 2,2 m. A 0,00500 degre a l'est du debut de A : 548,3 m.
    const { resultat } = identifier(idx, pos(9.50002, -13.505), SUIVI_INITIAL);
    expect(resultat.issue).toBe("TROUVE");
    if (resultat.issue !== "TROUVE") return;
    expect(resultat.motif).toBe("FRANC");
    expect(resultat.troncon).toMatchObject({ tronconId: "A", code: "GN A", nom: "Route A", classe: "RN", revetement: "BITUME", etat: "BON", etatDeclare: false });
    expect(resultat.troncon.distanceM).toBeCloseTo(0.00002 * M_LAT, 1);
    expect(resultat.troncon.abscisseM).toBeCloseTo(0.005 * M_LON, 0);
    // Seul candidat, a moins d'une incertitude du trace : confiance entiere.
    expect(resultat.troncon.confiance).toBe(1);
    // PK non exploitable (pkFin <= pkDebut) : nul, jamais derive de la geometrie.
    expect(resultat.troncon.pk).toBeNull();
  });

  it("PK calcule quand le troncon porte un intervalle exploitable", () => {
    const avecPk = index([troncon("A", [[9.5, -13.51], [9.5, -13.49]], { pkDebut: 10, pkFin: 12 })]);
    const { resultat } = identifier(avecPk, pos(9.5, -13.5), SUIVI_INITIAL);
    // Au milieu d'un troncon de PK 10 a PK 12 : PK 11.
    expect(resultat.issue === "TROUVE" && resultat.troncon.pk).toBe(11);
  });

  it("GPS a 80 m de precision, a 1 m du trace : PRECISION_INSUFFISANTE, jamais TROUVE", () => {
    const { resultat } = identifier(idx, pos(9.50001, -13.505, { precisionM: 80 }), SUIVI_INITIAL);
    expect(resultat).toEqual({ issue: "PRECISION_INSUFFISANTE", precisionM: 80, dernier: null });
  });

  it("le seuil de precision est celui du serveur : 50 m passe, 50,1 m ne passe pas", () => {
    expect(identifier(idx, pos(9.50001, -13.505, { precisionM: 50 }), SUIVI_INITIAL).resultat.issue).toBe("TROUVE");
    expect(identifier(idx, pos(9.50001, -13.505, { precisionM: 50.1 }), SUIVI_INITIAL).resultat.issue).toBe("PRECISION_INSUFFISANTE");
  });

  it("precision absente : 15 m supposes (pire cas plausible), pas une position exacte", () => {
    // A 0,00030 degre du trace : 33,4 m. Avec 15 m d'incertitude, l'ecart au trace degrade la confiance sous le seuil franc.
    const { resultat } = identifier(idx, pos(9.5003, -13.505, { precisionM: null }), SUIVI_INITIAL);
    expect(resultat.issue).toBe("AMBIGU");
  });

  it("precision insuffisante apres un troncon trouve : le dernier troncon connu est rappele, pas affirme", () => {
    const { resultats } = parcourir(idx, [pos(9.50002, -13.505), pos(9.50002, -13.5049, { precisionM: 90 })]);
    expect(resultats[1]).toMatchObject({ issue: "PRECISION_INSUFFISANTE", dernier: { tronconId: "A", code: "GN A" } });
  });

  it("hors reseau : a 78 m du trace (0,00070 degre), HORS_RESEAU avec la distance ; a 220 m, HORS_RESEAU sans rien de proche", () => {
    const proche = identifier(idx, pos(9.5007, -13.505), SUIVI_INITIAL).resultat;
    expect(proche.issue).toBe("HORS_RESEAU");
    expect(proche.issue === "HORS_RESEAU" && proche.plusProcheM).toBeCloseTo(0.0007 * M_LAT, 0);
    expect(identifier(idx, pos(9.502, -13.505), SUIVI_INITIAL).resultat).toEqual({ issue: "HORS_RESEAU", plusProcheM: null, dernier: null });
  });

  it("le seuil de distance est celui du serveur : 49 m est a portee, 51 m est hors reseau", () => {
    // 0,00044 degre = 48,9 m ; 0,00046 degre = 51,1 m. Avec 50 m de precision, 48,9 m est a moins d'une incertitude du trace.
    expect(identifier(idx, pos(9.50044, -13.505, { precisionM: 50 }), SUIVI_INITIAL).resultat.issue).toBe("TROUVE");
    expect(identifier(idx, pos(9.50046, -13.505, { precisionM: 50 }), SUIVI_INITIAL).resultat.issue).toBe("HORS_RESEAU");
  });

  it("pack absent : PACK_ABSENT, et le suivi n'est pas touche", () => {
    const r = identifier(null, pos(9.5, -13.5), SUIVI_INITIAL);
    expect(r.resultat).toEqual({ issue: "PACK_ABSENT" });
    expect(r.suivi).toBe(SUIVI_INITIAL);
  });

  it("pack d'une version inconnue : pas d'index, donc pack absent", () => {
    expect(construireIndex({ version: 2, empreinte: "x" }, [A], [])).toBeNull();
  });
});

describe("carrefour en T (B part du milieu de A)", () => {
  const idx = index([A, B]);

  it("on continue TOUT DROIT sur A : jamais B, jamais ambigu, aucun changement ; au droit du carrefour, A est maintenu par continuite", () => {
    // De 110 m avant le carrefour a 110 m apres, par pas de 11 m, a 2,2 m au nord de A, cap 90 degres.
    const positions = Array.from({ length: 21 }, (_, i) => pos(9.50002, -13.501 + i * 0.0001));
    const { resultats } = parcourir(idx, positions);
    expect(resultats.map(idDe)).toEqual(Array(21).fill("A"));
    // Au carrefour meme (-13,50000), la position est SUR le trace de B : le noyau seul ne conclut pas, le suivi maintient A.
    const auCarrefour = resultats[10];
    expect(auCarrefour.issue === "TROUVE" && auCarrefour.motif).toBe("CONTINUITE");
    // A 110 m du carrefour, B est a plus d'une incertitude : designation franche.
    expect(resultats[0].issue === "TROUVE" && resultats[0].motif).toBe("FRANC");
    expect(resultats[20].issue === "TROUVE" && resultats[20].motif).toBe("FRANC");
  });

  it("on TOURNE sur B : un seul changement, de A vers B, 22 m apres le virage (deux designations franches), sans passer par ambigu", () => {
    const arrivee = Array.from({ length: 5 }, (_, i) => pos(9.50002, -13.5005 + i * 0.0001));           // sur A, vers l'est
    const virage = Array.from({ length: 8 }, (_, i) => pos(9.50005 + i * 0.0001, -13.50002, { capDeg: 0 })); // sur B, vers le nord
    const { resultats } = parcourir(idx, [...arrivee, ...virage]);
    const suite = resultats.map(idDe);
    expect(changements(suite)).toBe(1);
    expect(suite[0]).toBe("A");
    expect(suite[suite.length - 1]).toBe("B");
    expect(suite).not.toContain("AMBIGU");
    // A 5,6 m de A (encore a portee de l'incertitude) : A maintenu. A 16,7 m puis 27,8 m : B designe deux fois, on bascule.
    expect(suite.slice(5, 8)).toEqual(["A", "A", "B"]);
  });

  it("premiere position au carrefour, a l'arret, sans historique : AMBIGU avec les deux candidats, aucun n'est choisi a la place de l'agent", () => {
    const { resultat } = identifier(idx, pos(9.50002, -13.50002, { capDeg: null, vitesseKmH: 0 }), SUIVI_INITIAL);
    expect(resultat.issue).toBe("AMBIGU");
    if (resultat.issue !== "AMBIGU") return;
    expect(resultat.candidats.map((c) => c.tronconId).sort()).toEqual(["A", "B"]);
  });
});

describe("deux routes paralleles a 30 m (A et C)", () => {
  const idx = index([A, C]);
  // Ecart lateral au nord de A, en degres : 3,3 m ; 14,5 m ; 16,7 m (plus pres de C) ; 12,2 m ; 15,6 m ; 5,6 m.
  const ecarts = [0.00003, 0.00013, 0.00015, 0.00011, 0.00014, 0.00005];

  it("on roule sur A avec un GPS qui derive jusqu'a mi-chemin de C : A est garde de bout en bout, jamais C, jamais ambigu", () => {
    const positions = ecarts.map((e, i) => pos(9.5 + e, -13.505 + i * 0.0002, { precisionM: 10 }));
    const { resultats } = parcourir(idx, positions);
    expect(resultats.map(idDe)).toEqual(Array(6).fill("A"));
    // Au premier point (3,3 m de A, 26,7 m de C) le noyau designe franchement ; quand C devient aussi proche, A est maintenu.
    expect(resultats[0].issue === "TROUVE" && resultats[0].motif).toBe("FRANC");
    expect(resultats[2].issue === "TROUVE" && resultats[2].motif).toBe("CONTINUITE");
  });

  it("UNE position aberrante pres de C ne fait pas changer ; DEUX de suite font changer (on a vraiment change de route)", () => {
    // 0,00025 degre au nord de A : 27,8 m de A, 2,2 m de C.
    const uneSeule = parcourir(idx, [pos(9.50003, -13.505, { precisionM: 10 }), pos(9.50025, -13.5048, { precisionM: 10 }), pos(9.50003, -13.5046, { precisionM: 10 })]);
    expect(uneSeule.resultats.map(idDe)).toEqual(["A", "A", "A"]);
    const deux = parcourir(idx, [pos(9.50003, -13.505, { precisionM: 10 }), pos(9.50025, -13.5048, { precisionM: 10 }), pos(9.50025, -13.5046, { precisionM: 10 })]);
    expect(deux.resultats.map(idDe)).toEqual(["A", "A", "C"]);
  });

  it("sans historique, a mi-chemin (15 m de chacune) : AMBIGU, les deux candidats ; l'agent choisit, et son choix est memorise comme tel", () => {
    // 0,00013 degre : 14,5 m de A, 15,6 m de C.
    const premiere = identifier(idx, pos(9.50013, -13.505, { precisionM: 10 }), SUIVI_INITIAL);
    expect(premiere.resultat.issue).toBe("AMBIGU");
    if (premiere.resultat.issue !== "AMBIGU") return;
    expect(premiere.resultat.candidats.map((c) => c.tronconId).sort()).toEqual(["A", "C"]);

    const choisi = choisirTroncon(idx, premiere.suivi, "C");
    const suite = parcourir(idx, [pos(9.50013, -13.5048, { precisionM: 10 }), pos(9.50012, -13.5046, { precisionM: 10 })], choisi);
    for (const r of suite.resultats) {
      expect(r.issue).toBe("TROUVE");
      expect(r.issue === "TROUVE" && r.motif).toBe("CHOISI_PAR_L_AGENT");
      expect(idDe(r)).toBe("C");
    }
    // L'agent retire son choix : l'identification locale reprend, et redevient ambigue au meme endroit.
    const apres = identifier(idx, pos(9.50013, -13.5044, { precisionM: 10 }), retirerChoix(suite.suivi));
    expect(apres.resultat.issue).toBe("AMBIGU");
  });

  it("un choix de l'agent tombe des que le troncon choisi n'est plus a portee (50 m)", () => {
    const choisi = choisirTroncon(idx, SUIVI_INITIAL, "C");
    // 0,00030 degre au SUD de A : 33,4 m de A, 63,4 m de C. C n'est plus a portee : le choix ne vaut plus.
    const { resultat } = identifier(idx, pos(9.4997, -13.505, { precisionM: 20 }), choisi);
    expect(idDe(resultat)).not.toBe("C");
    expect(resultat.issue === "TROUVE" ? resultat.motif : "").not.toBe("CHOISI_PAR_L_AGENT");
  });

  it("choisir un troncon qui n'est pas dans le pack est sans effet : rien n'est invente", () => {
    expect(choisirTroncon(idx, SUIVI_INITIAL, "FANTOME")).toBe(SUIVI_INITIAL);
  });
});

describe("extremite de troncon (E prolonge A)", () => {
  const idx = index([A, E]);

  it("on passe de A a E : un seul changement, 33 m apres la jonction ; l'abscisse sur A plafonne a sa longueur, celle de E repart de la jonction", () => {
    // De 33 m avant la jonction (-13,49000) a 55 m apres, par pas de 11 m, a 2,2 m au nord.
    const positions = Array.from({ length: 9 }, (_, i) => pos(9.50002, -13.4903 + i * 0.0001));
    const { resultats } = parcourir(idx, positions);
    const suite = resultats.map(idDe);
    // 11 m apres la jonction, A est a 11,2 m : sa qualite (0,80) est a moins de 0,2 de celle de E (1) : le noyau ne designe pas E
    // franchement (seconde condition de la preselection). A 22 m et a 33 m, E est designe : deux fois, on bascule.
    expect(suite).toEqual(["A", "A", "A", "A", "A", "A", "E", "E", "E"]);
    expect(changements(suite)).toBe(1);
    const surA = resultats[5];
    // 22 m APRES la fin de A, encore affiche sur A : l'abscisse ne depasse pas la longueur du troncon.
    expect(surA.issue === "TROUVE" && surA.troncon.abscisseM).toBeCloseTo(A.longueurM, 0);
    expect(surA.issue === "TROUVE" && surA.motif).toBe("CONTINUITE");
    const surE = resultats[6];
    expect(surE.issue === "TROUVE" && surE.troncon.abscisseM).toBeCloseTo(0.0003 * M_LON, 0);
  });

  it("au-dela de la fin du reseau : a 33 m du bout de E, plus rien n'est affirme (candidat propose) ; a 66 m, hors reseau", () => {
    const fin = [pos(9.5, -13.4805), pos(9.5, -13.4801)];
    const { suivi } = parcourir(idx, fin);
    // 0,00030 degre a l'est de la fin de E : 32,9 m, soit plus de trois incertitudes de 8 m.
    const a33 = identifier(idx, pos(9.5, -13.4797), suivi);
    expect(a33.resultat.issue).toBe("AMBIGU");
    expect(a33.resultat.issue === "AMBIGU" && a33.resultat.candidats.map((c) => c.tronconId)).toEqual(["E"]);
    const a66 = identifier(idx, pos(9.5, -13.4794), a33.suivi);
    expect(a66.resultat).toMatchObject({ issue: "HORS_RESEAU", dernier: { tronconId: "E" } });
  });
});

describe("demi-tour", () => {
  const ouvrage: OuvragePack = { id: "o1", nom: "Pont du milieu", type: "PONT", etat: "MOYEN", tronconId: "A", regionId: 1, lat: 9.5, lon: -13.5, abscisseM: A.longueurM / 2, pk: null };
  const idx = index([A], [ouvrage]);

  it("on fait demi-tour sur A : A est garde meme en travers de la route, le sens s'inverse, et l'ouvrage depasse redevient « devant »", () => {
    const aller = Array.from({ length: 4 }, (_, i) => pos(9.50002, -13.4996 + i * 0.0001));                          // vers l'est, apres le pont
    const travers = [pos(9.50004, -13.4992, { capDeg: 180, vitesseKmH: 8 })];                                        // en travers : cap perpendiculaire
    const retour = Array.from({ length: 4 }, (_, i) => pos(9.49998, -13.4993 - i * 0.0001, { capDeg: 270 }));        // vers l'ouest
    const { resultats } = parcourir(idx, [...aller, ...travers, ...retour]);
    expect(resultats.map(idDe)).toEqual(Array(9).fill("A"));
    // En travers de la route, le facteur de cap du noyau est nul : le noyau ne designe pas, le suivi maintient.
    expect(resultats[4].issue === "TROUVE" && resultats[4].motif).toBe("CONTINUITE");

    const avant = resultats[3];
    const apres = resultats[8];
    if (avant.issue !== "TROUVE" || apres.issue !== "TROUVE") throw new Error("attendu TROUVE");
    expect(avant.troncon.sens).toBe(1);
    expect(apres.troncon.sens).toBe(-1);
    // A l'aller, le pont (au milieu) est DERRIERE : aucun ouvrage devant. Au retour, il est devant, a la distance le long du trace.
    expect(prochainsOuvrages(idx, avant.troncon)).toEqual([]);
    const devant = prochainsOuvrages(idx, apres.troncon);
    expect(devant).toHaveLength(1);
    expect(devant[0]).toMatchObject({ id: "o1", nom: "Pont du milieu", position: "DEVANT" });
    expect(devant[0].distanceM).toBeCloseTo(apres.troncon.abscisseM - A.longueurM / 2, -1);
  });

  it("sens inconnu (premiere position) : l'ouvrage est annonce sans dire qu'il est devant", () => {
    const { resultat } = identifier(idx, pos(9.5, -13.501), SUIVI_INITIAL);
    if (resultat.issue !== "TROUVE") throw new Error("attendu TROUVE");
    expect(resultat.troncon.sens).toBe(0);
    expect(prochainsOuvrages(idx, resultat.troncon)).toEqual([expect.objectContaining({ id: "o1", position: "SENS_INCONNU", distanceM: Math.round(0.001 * M_LON) })]);
  });
});

describe("trou de GPS", () => {
  const idx = index([A, B, D]);

  it("apres 60 s sans position, on reapparait sur D (2,2 km plus loin) : D tout de suite, sans attendre deux confirmations", () => {
    const avant = parcourir(idx, [pos(9.50002, -13.505), pos(9.50002, -13.5049)]);
    horloge += 60_000;
    const { resultat } = identifier(idx, pos(9.48002, -13.5), avant.suivi);
    expect(idDe(resultat)).toBe("D");
    expect(resultat.issue === "TROUVE" && resultat.motif).toBe("FRANC");
  });

  it("au carrefour, a l'arret : sans trou, A est maintenu ; apres un trou de 60 s, la continuite ne joue plus et c'est AMBIGU", () => {
    const approche = () => parcourir(idx, [pos(9.50002, -13.5003), pos(9.50002, -13.5002), pos(9.50002, -13.5001)]);
    const sansTrou = approche();
    expect(idDe(identifier(idx, pos(9.50002, -13.50002, { capDeg: null, vitesseKmH: 0 }), sansTrou.suivi).resultat)).toBe("A");

    const avecTrou = approche();
    horloge += 60_000;
    expect(identifier(idx, pos(9.50002, -13.50002, { capDeg: null, vitesseKmH: 0 }), avecTrou.suivi).resultat.issue).toBe("AMBIGU");
  });

  it("un saut de plus de 500 m en une seconde rompt aussi la continuite", () => {
    const avant = parcourir(idx, [pos(9.50002, -13.5003), pos(9.50002, -13.5002)]);
    // 1,1 km plus au nord, sur B, a l'arret : aucune penalite ni maintien en faveur de A.
    const { resultat } = identifier(idx, pos(9.51, -13.50002, { capDeg: null, vitesseKmH: 0 }), avant.suivi);
    expect(idDe(resultat)).toBe("B");
  });

  it("une horloge qui recule rompt la continuite plutot que de la prolonger", () => {
    const avant = parcourir(idx, [pos(9.50002, -13.5003), pos(9.50002, -13.5002), pos(9.50002, -13.5001)]);
    const { resultat } = identifier(idx, pos(9.50002, -13.50002, { capDeg: null, vitesseKmH: 0, tMs: 1 }), avant.suivi);
    expect(resultat.issue).toBe("AMBIGU");
  });
});

describe("boucle : le trace repasse a 10 m de lui-meme", () => {
  // L part vers l'est le long de 9,50000, monte, revient vers l'ouest et redescend pour longer son propre debut a 0,00009 degre
  // (10,0 m) au nord : entre -13,5080 et -13,5050, deux passages du MEME troncon sont a 10 m l'un de l'autre.
  const points: [number, number][] = [[9.5, -13.51], [9.5, -13.5], [9.505, -13.5], [9.505, -13.505], [9.50009, -13.505], [9.50009, -13.508]];
  const L = troncon("L", points);
  const idx = index([L]);

  it("en longeant le PREMIER passage, 6,7 m au nord (donc plus pres du second) : l'abscisse avance sans sauter au second passage", () => {
    // Depart avant la zone double (-13,5095), puis entree dans la zone. 0,00006 degre au nord : 6,7 m du premier passage, 3,3 m du second.
    const positions = Array.from({ length: 12 }, (_, i) => pos(9.50006, -13.5095 + i * 0.0003, { precisionM: 10 }));
    const { resultats } = parcourir(idx, positions);
    const abscisses = resultats.map((r) => (r.issue === "TROUVE" ? r.troncon.abscisseM : NaN));
    expect(resultats.map(idDe)).toEqual(Array(12).fill("L"));
    for (let i = 0; i < abscisses.length; i += 1) {
      // Abscisse attendue : la distance depuis le debut du troncon le long du premier passage.
      expect(abscisses[i]).toBeCloseTo((0.0005 + i * 0.0003) * M_LON, 0);
      if (i > 0) expect(abscisses[i]).toBeGreaterThan(abscisses[i - 1]);
    }
  });

  it("sans historique dans la zone double, la projection la plus proche est prise (second passage) : c'est dit, pas cache", () => {
    const { resultat } = identifier(idx, pos(9.50006, -13.5065, { precisionM: 10 }), SUIVI_INITIAL);
    if (resultat.issue !== "TROUVE") throw new Error("attendu TROUVE");
    // Le second passage est a plus de 2 km du debut le long du trace.
    expect(resultat.troncon.abscisseM).toBeGreaterThan(2000);
  });
});

describe("ne jamais inventer", () => {
  const idx = index([A, B, C, D, E]);
  const connus = new Set(["A", "B", "C", "D", "E"]);

  it("sur 2 000 positions pseudo-aleatoires, tout troncon designe est dans le pack, a 50 m au plus, avec une precision de 50 m au plus", () => {
    let graine = 12345;
    const alea = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
    let suivi = SUIVI_INITIAL;
    let trouves = 0;
    for (let i = 0; i < 2000; i += 1) {
      const precisionM = alea() < 0.1 ? 60 + alea() * 100 : 3 + alea() * 40;
      // Deux positions sur trois dans une bande de 110 m autour de A, C et E ; les autres n'importe ou sur 4 km.
      const lat = alea() < 0.66 ? 9.5 + (alea() - 0.4) * 0.002 : 9.475 + alea() * 0.04;
      const p = pos(lat, -13.515 + alea() * 0.04, { precisionM, capDeg: alea() * 360, vitesseKmH: alea() * 80, tMs: i * 1000 });
      const r = identifier(idx, p, suivi);
      suivi = alea() < 0.3 ? SUIVI_INITIAL : r.suivi;
      if (r.resultat.issue === "TROUVE") {
        trouves += 1;
        expect(connus.has(r.resultat.troncon.tronconId)).toBe(true);
        expect(r.resultat.troncon.distanceM).toBeLessThanOrEqual(50);
        expect(precisionM).toBeLessThanOrEqual(50);
      }
      if (r.resultat.issue === "AMBIGU") for (const c of r.resultat.candidats) { expect(connus.has(c.tronconId)).toBe(true); expect(c.distanceM).toBeLessThanOrEqual(50); }
    }
    // Le tirage couvre bien des positions sur le reseau : le test ne passe pas a vide.
    expect(trouves).toBeGreaterThan(50);
  });
});

describe("sobriete : quand recalculer", () => {
  const p = (lat: number, lon: number, tMs: number, precisionM: number | null = 8) => ({ lat, lon, tMs, precisionM });

  it("premiere position : oui", () => expect(doitRecalculer(null, p(9.5, -13.5, 0))).toBe(true));
  it("jamais plus d'une fois par seconde, meme apres 50 m", () => expect(doitRecalculer(p(9.5, -13.5, 0), p(9.5005, -13.5, 900))).toBe(false));
  it("oscillation de 2 m a l'arret : non", () => expect(doitRecalculer(p(9.5, -13.5, 0), p(9.50002, -13.5, 2000))).toBe(false));
  it("deplacement de 5,6 m : oui", () => expect(doitRecalculer(p(9.5, -13.5, 0), p(9.50005, -13.5, 2000))).toBe(true));
  it("la precision franchit le seuil de 50 m sans deplacement : oui, dans les deux sens", () => {
    expect(doitRecalculer(p(9.5, -13.5, 0, 45), p(9.5, -13.5, 2000, 55))).toBe(true);
    expect(doitRecalculer(p(9.5, -13.5, 0, 55), p(9.5, -13.5, 2000, 45))).toBe(true);
  });
  it("la precision s'ameliore d'un tiers (30 m vers 12 m) : oui ; de 10 m vers 9 m : non", () => {
    expect(doitRecalculer(p(9.5, -13.5, 0, 30), p(9.5, -13.5, 2000, 12))).toBe(true);
    expect(doitRecalculer(p(9.5, -13.5, 0, 10), p(9.5, -13.5, 2000, 9))).toBe(false);
  });
  it("immobile depuis 10 s : oui, pour ne pas laisser une position ancienne a l'ecran", () => {
    expect(doitRecalculer(p(9.5, -13.5, 0), p(9.5, -13.5, 9000))).toBe(false);
    expect(doitRecalculer(p(9.5, -13.5, 0), p(9.5, -13.5, 10_000))).toBe(true);
  });
});

describe("troncons parcourus", () => {
  const trouve = (id: string): Identification => ({
    issue: "TROUVE", motif: "FRANC", candidats: [], precedentId: null,
    troncon: { tronconId: id, code: `GN ${id}`, nom: null, classe: "RN", revetement: "BITUME", etat: "BON", etatDeclare: false, longueurM: 1, regionId: 1, evalueLe: null, abscisseM: 0, distanceM: 0, confiance: 1, pk: null, sens: 0 },
  });

  it("une entree par ENTREE sur un troncon, avec son heure ; rester sur le meme n'ajoute rien ; y revenir ajoute une entree", () => {
    let journal: readonly Passage[] = [];
    const etapes: [Identification, number, boolean][] = [
      [trouve("A"), 1000, true], [trouve("A"), 2000, false], [{ issue: "HORS_RESEAU", plusProcheM: null, dernier: null }, 3000, false],
      [trouve("A"), 4000, false], [trouve("B"), 5000, true], [trouve("A"), 6000, true],
    ];
    for (const [r, t, change] of etapes) {
      const n = noterPassage(journal, r, t);
      expect(n.change).toBe(change);
      journal = n.journal;
    }
    expect(journal.map((x) => [x.tronconId, x.entreeMs])).toEqual([["A", 1000], ["B", 5000], ["A", 6000]]);
  });
});
