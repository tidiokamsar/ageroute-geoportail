/**
 * INDICE D'IRRÉGULARITÉ par accéléromètre (SMART FIELD, phase 3).
 *
 * CE QUE C'EST ET CE QUE CE N'EST PAS
 *
 * L'appareil échantillonne l'accélération verticale ; les chocs (nid-de-poule, dalle
 * cassée, ralentisseur) se voient comme des pics. Ce module agrège ces pics en un INDICE
 * expérimental par fenêtre de terrain — jamais un défaut, jamais une position de défaut :
 * le GPS du téléphone ne suffit pas à localiser précisément un choc, et le montage du
 * téléphone (où, comment fixé) domine le signal.
 *
 * RÈGLES DU MANDAT (V11 § 23.3 / 24.6) : les capteurs produisent des INDICES avec
 * méthode, version et incertitude ; le résultat porte le mot « expérimental » tant que
 * la calibration n'a pas été faite ; la collecte manuelle reste complète sans ce module
 * (téléphones sans accéléromètre : l'écran ne bloque rien).
 */

import { distanceM } from "./geodesie";

export interface EchantillonAccel {
  tMs: number;
  /** Accélération verticale en m/s² (gravité soustraite par l'hôte). */
  zMs2: number;
}

export interface IndiceFenetre {
  debutMs: number;
  finMs: number;
  /** Nombre de pics détectés (seuil dépassé sur l'accélération absolue). */
  pics: number;
  /** Indice expérimental 0..100 : pics normalisés par la distance ou la durée de la fenêtre. */
  indice: number;
}

export interface ResultatIndice {
  /** Version du calcul — un indice sans sa version ne se rejoue pas. */
  version: "indice-irregularite-1";
  seuilMs2: number;
  fenetres: IndiceFenetre[];
  totalPics: number;
  /** Vrai si l'appareil n'a fourni aucun échantillon : le module est absent ou refusé. */
  capteurAbsent: boolean;
  avertissement: string;
}

const FENETRE_MS = 30_000;
const SEUIL_DEFAUT_MS2 = 12;

/**
 * Pics = échantillons dont |z| dépasse le seuil, groupés par fenêtres de 30 s. L'indice
 * d'une fenêtre est min(100, pics × 10) : dix pics dans une demi-minute, c'est déjà une
 * chaussée très irrégulière — l'échelle sera recalibrée après le pilote corridor.
 */
export function indiceIrregularite(
  echantillons: readonly EchantillonAccel[],
  opts: { seuilMs2?: number; vitesseKmhMoyenne?: number } = {},
): ResultatIndice {
  const seuil = opts.seuilMs2 ?? SEUIL_DEFAUT_MS2;
  if (echantillons.length === 0) {
    return {
      version: "indice-irregularite-1", seuilMs2: seuil, fenetres: [], totalPics: 0,
      capteurAbsent: true,
      avertissement: "Aucun accéléromètre disponible ou module refusé : la collecte manuelle reste complète sans cet indice.",
    };
  }

  const fenetres: IndiceFenetre[] = [];
  let courant: { debut: number; fin: number; pics: number } | null = null;
  for (const e of echantillons) {
    if (!courant || e.tMs - courant.debut >= FENETRE_MS) {
      if (courant) {
        fenetres.push({ debutMs: courant.debut, finMs: courant.fin, pics: courant.pics, indice: Math.min(100, courant.pics * 10) });
      }
      courant = { debut: e.tMs, fin: e.tMs, pics: 0 };
    }
    courant.fin = e.tMs;
    if (Math.abs(e.zMs2) >= seuil) courant.pics += 1;
  }
  if (courant) {
    fenetres.push({ debutMs: courant.debut, finMs: courant.fin, pics: courant.pics, indice: Math.min(100, courant.pics * 10) });
  }

  const totalPics = fenetres.reduce((n, f) => n + f.pics, 0);
  return {
    version: "indice-irregularite-1", seuilMs2: seuil, fenetres, totalPics,
    capteurAbsent: false,
    avertissement: "Indice EXPÉRIMENTAL — dépend du téléphone, du montage et de la vitesse ; jamais un défaut confirmé.",
  };
}

// ---------------------------------------------------------------------------------------------------
// Version 2 : SECOUSSES PAR SECTION de 100 m (lot G2, contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 4)
// ---------------------------------------------------------------------------------------------------
//
// POURQUOI UNE VERSION 2. La version 1 ci-dessus suppose l'axe z vertical (gravite soustraite de z) : faux des que le telephone n'est
// pas pose a plat, et `iri.ts` rappelle que le repere vertical n'est PAS connu. La version 2 lit la NORME du vecteur
// `accelerationIncludingGravity`, independante de l'orientation, et en retire la moyenne glissante sur une seconde (gravite et
// inclinaison lente). Elle range le resultat par SECTION de 100 m parcourue, pas par fenetre de temps.
//
// CE QUE CE N'EST PAS : ni un IRI, ni un etat de la route, ni un defaut. Un indicateur de ce que CE telephone a ressenti, qui depend de
// l'appareil, de sa fixation, du vehicule et de la vitesse. Les seuils sont provisoires, non calibres. Rien n'est envoye au serveur.

export const VERSION_SECOUSSES = "indice-secousses-2" as const;
export const SECTION_SECOUSSES_M = 100;
export const FENETRE_MOYENNE_MS = 1_000;
export const VITESSE_MIN_SECOUSSES_KMH = 15;
export const ECHANTILLONS_MIN_SECTION = 20;
export const PRECISION_MAX_SECOUSSES_M = 50;
export const SECTIONS_GARDEES = 500;
/** Un trou de position (duree ou saut) clot la section en cours comme non mesuree. */
export const TROU_SECOUSSES_MS = 30_000;
export const SAUT_SECOUSSES_M = 500;

/** Seuils PROVISOIRES, non calibres (aucune mesure guineenne ne les fonde). Ecart quadratique moyen, en m/s2. */
export const SEUILS_SECOUSSES = { modereesMs2: 1.0, fortesMs2: 2.5, provenance: "PROVISOIRE_NON_CALIBRE" } as const;

export const AVERTISSEMENT_SECOUSSES = "Secousses ressenties par ce téléphone, à titre indicatif : elles dépendent du téléphone, de sa fixation, du véhicule et de la vitesse. Ce n'est ni un IRI ni un état de la route.";

export interface EchantillonMouvement {
  tMs: number;
  /** `accelerationIncludingGravity`, m/s2, repere de l'appareil (orientation inconnue). */
  ax: number;
  ay: number;
  az: number;
}

export interface PositionSecousses {
  tMs: number;
  lat: number;
  lon: number;
  precisionM: number | null;
  vitesseKmH: number | null;
}

export type ClasseSecousses = "FAIBLES" | "MODEREES" | "FORTES";
export type SectionNonMesuree = "VITESSE_FAIBLE" | "TROP_PEU_D_ECHANTILLONS" | "PRECISION" | "TROU";

export interface SectionSecousses {
  /** Rang de la section depuis le debut du suivi (0, 1, 2...). */
  indice: number;
  debutMs: number;
  finMs: number;
  longueurM: number;
  echantillons: number;
  vitesseMoyenneKmH: number | null;
  /** Ecart quadratique moyen des ecarts a la moyenne glissante, en m/s2 ; `null` quand la section n'est pas mesuree. */
  eqmMs2: number | null;
  classe: ClasseSecousses | null;
  nonMesuree: SectionNonMesuree | null;
}

interface SectionCourante {
  debutMs: number;
  longueurM: number;
  echantillons: number;
  sommeCarres: number;
  precisionDepassee: boolean;
  vitesses: number[];
}

export interface EtatSecousses {
  version: typeof VERSION_SECOUSSES;
  /** Fenetre glissante d'une seconde (heure, norme) et sa somme. */
  fenetre: { tMs: number; norme: number }[];
  sommeFenetre: number;
  derniere: PositionSecousses | null;
  courante: SectionCourante | null;
  sections: SectionSecousses[];
  prochainIndice: number;
  /** Echantillons recus depuis le debut, pour dire « aucun signal du capteur ». */
  recus: number;
}

export function nouvelEtatSecousses(): EtatSecousses {
  return { version: VERSION_SECOUSSES, fenetre: [], sommeFenetre: 0, derniere: null, courante: null, sections: [], prochainIndice: 0, recus: 0 };
}

export function classeSecousses(eqmMs2: number): ClasseSecousses {
  if (eqmMs2 >= SEUILS_SECOUSSES.fortesMs2) return "FORTES";
  if (eqmMs2 >= SEUILS_SECOUSSES.modereesMs2) return "MODEREES";
  return "FAIBLES";
}

/**
 * Un echantillon du capteur. L'ecart a la moyenne glissante n'entre dans la section qu'une fois la fenetre d'une seconde remplie
 * (avant, la moyenne n'a pas de sens), et seulement si une section est ouverte (une position a deja ete recue).
 */
export function ajouterMouvement(etat: EtatSecousses, e: EchantillonMouvement): void {
  if (![e.ax, e.ay, e.az, e.tMs].every(Number.isFinite)) return;
  etat.recus += 1;
  const norme = Math.sqrt(e.ax * e.ax + e.ay * e.ay + e.az * e.az);
  etat.fenetre.push({ tMs: e.tMs, norme });
  etat.sommeFenetre += norme;
  while (etat.fenetre.length > 0 && e.tMs - etat.fenetre[0].tMs > FENETRE_MOYENNE_MS) {
    etat.sommeFenetre -= etat.fenetre[0].norme;
    etat.fenetre.shift();
  }
  const remplie = etat.fenetre.length > 1 && e.tMs - etat.fenetre[0].tMs >= FENETRE_MOYENNE_MS * 0.8;
  if (!remplie || !etat.courante) return;
  const ecart = norme - etat.sommeFenetre / etat.fenetre.length;
  etat.courante.sommeCarres += ecart * ecart;
  etat.courante.echantillons += 1;
}

function clore(etat: EtatSecousses, finMs: number, forcee: SectionNonMesuree | null): SectionSecousses | null {
  const c = etat.courante;
  if (!c) return null;
  const vitesse = c.vitesses.length > 0 ? c.vitesses.reduce((s, v) => s + v, 0) / c.vitesses.length
    : finMs > c.debutMs ? (c.longueurM / ((finMs - c.debutMs) / 1000)) * 3.6 : null;
  const raison: SectionNonMesuree | null = forcee
    ?? (c.precisionDepassee ? "PRECISION"
      : vitesse === null || vitesse < VITESSE_MIN_SECOUSSES_KMH ? "VITESSE_FAIBLE"
        : c.echantillons < ECHANTILLONS_MIN_SECTION ? "TROP_PEU_D_ECHANTILLONS" : null);
  const eqm = raison === null ? Math.sqrt(c.sommeCarres / c.echantillons) : null;
  const section: SectionSecousses = {
    indice: etat.prochainIndice, debutMs: c.debutMs, finMs, longueurM: Math.round(c.longueurM),
    echantillons: c.echantillons, vitesseMoyenneKmH: vitesse === null ? null : Math.round(vitesse * 10) / 10,
    eqmMs2: eqm === null ? null : Math.round(eqm * 100) / 100, classe: eqm === null ? null : classeSecousses(eqm), nonMesuree: raison,
  };
  etat.prochainIndice += 1;
  etat.sections.push(section);
  if (etat.sections.length > SECTIONS_GARDEES) etat.sections.splice(0, etat.sections.length - SECTIONS_GARDEES);
  etat.courante = null;
  return section;
}

const nouvelleSection = (debutMs: number): SectionCourante => ({ debutMs, longueurM: 0, echantillons: 0, sommeCarres: 0, precisionDepassee: false, vitesses: [] });

/**
 * Une position retenue de plus. Ouvre la premiere section, allonge la section courante, et la CLOT a 100 m (rendue). Un trou (plus de
 * 30 s ou plus de 500 m) clot la section en cours comme non mesuree et en ouvre une autre.
 */
export function ajouterPositionSecousses(etat: EtatSecousses, p: PositionSecousses): SectionSecousses | null {
  if (![p.lat, p.lon, p.tMs].every(Number.isFinite)) return null;
  const avant = etat.derniere;
  etat.derniere = p;
  if (!avant || !etat.courante) {
    etat.courante = nouvelleSection(p.tMs);
    return null;
  }
  const d = distanceM(avant, p);
  if (p.tMs - avant.tMs > TROU_SECOUSSES_MS || d > SAUT_SECOUSSES_M || p.tMs < avant.tMs) {
    const close = clore(etat, avant.tMs, "TROU");
    etat.courante = nouvelleSection(p.tMs);
    return close;
  }
  const c = etat.courante;
  c.longueurM += d;
  if (typeof p.precisionM === "number" && p.precisionM > PRECISION_MAX_SECOUSSES_M) c.precisionDepassee = true;
  if (typeof p.vitesseKmH === "number" && Number.isFinite(p.vitesseKmH)) c.vitesses.push(p.vitesseKmH);
  if (c.longueurM < SECTION_SECOUSSES_M) return null;
  const close = clore(etat, p.tMs, null);
  etat.courante = nouvelleSection(p.tMs);
  return close;
}
