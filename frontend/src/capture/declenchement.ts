/**
 * Déclenchement des PHOTOS AUTOMATIQUES par la distance parcourue (lot G2, contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, 3.2).
 *
 * NOYAU PUR : ni DOM, ni stockage, ni réseau, ni horloge globale (voir `noyau.garde.test.ts`). L'heure vient de la position.
 *
 * La distance est la somme des déplacements entre positions RETENUES par l'enregistreur de roulage (une seule veille GPS par écran,
 * contrat G1, 7.1). Une photo n'est jamais un constat : ce noyau dit seulement QUAND prendre une image, jamais ce qu'elle montre.
 */
import { distanceM } from "../roulage/geodesie";

/** Pas proposés à l'agent, en mètres. */
export const PAS_PROPOSES = [25, 50, 100, 200, 500] as const;
export const PAS_DEFAUT_M = 100;
export const PAS_MIN_M = 25;
export const PAS_MAX_M = 500;
/**
 * Au-delà, la position ne compte pas et ne déclenche rien. Valeur PAR DÉFAUT seulement : le seuil en vigueur est le paramètre administré
 * `precisionGps.degradeeMaxM` (D-C1-4 « collecte », 01/12/2026), passé par l'appelant.
 */
export const PRECISION_MAX_M = 50;
/** Sous ce déplacement, ou sous cette vitesse annoncée, le mouvement est le bruit du GPS à l'arrêt. */
export const DEPLACEMENT_MIN_M = 5;
export const VITESSE_MIN_KMH = 3;
/** Trou : la distance repart de zéro, le saut ne compte pas (mêmes valeurs que la continuité du lot G1). */
export const TROU_DUREE_MS = 30_000;
export const TROU_SAUT_M = 500;
/** Intervalle minimal entre deux photos. */
export const INTERVALLE_MIN_MS = 2_000;
/** Tolerance de calcul (arrondis de la geodesie spherique) : un pas atteint a un demi-metre pres est atteint. */
const TOLERANCE_M = 0.5;

export interface PositionCapture {
  lat: number;
  lon: number;
  precisionM: number | null;
  capDeg: number | null;
  vitesseKmH: number | null;
  tMs: number;
}

export interface EtatDeclencheur {
  /** Dernière position COMPTÉE : les petits déplacements se mesurent depuis elle, pour ne pas perdre un mouvement lent. */
  reference: PositionCapture | null;
  /** Heure de la dernière position reçue et acceptée (précision suffisante) : sert à détecter un trou. */
  derniereMs: number | null;
  distanceM: number;
  dernierePhotoMs: number | null;
}

export const DECLENCHEUR_INITIAL: EtatDeclencheur = { reference: null, derniereMs: null, distanceM: 0, dernierePhotoMs: null };

export type IssueDeclencheur =
  | { etat: EtatDeclencheur; declenche: true; position: PositionCapture }
  | { etat: EtatDeclencheur; declenche: false; raison: "PRECISION" | "PREMIERE" | "TROU" | "IMMOBILE" | "PAS_ATTEINT" | "TROP_TOT" };

/** Ramène un pas quelconque dans les bornes ; une valeur non numérique donne le pas par défaut. */
export function bornerPas(pasM: unknown): number {
  if (typeof pasM !== "number" || !Number.isFinite(pasM)) return PAS_DEFAUT_M;
  return Math.min(PAS_MAX_M, Math.max(PAS_MIN_M, Math.round(pasM)));
}

const fini = (v: number | null): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Une position de plus. Rend le nouvel état et dit si une photo doit être prise MAINTENANT, à CETTE position (jamais interpolée).
 * Le pas est borné ici aussi : un appelant ne peut pas demander une photo tous les mètres.
 */
export function avancer(etat: EtatDeclencheur, position: PositionCapture, pas: number, precisionMaxM: number = PRECISION_MAX_M): IssueDeclencheur {
  const pasM = bornerPas(pas);
  if (fini(position.precisionM) && position.precisionM > precisionMaxM) return { etat, declenche: false, raison: "PRECISION" };
  if (!etat.reference || etat.derniereMs === null) {
    return { etat: { ...etat, reference: position, derniereMs: position.tMs, distanceM: 0 }, declenche: false, raison: "PREMIERE" };
  }
  const d = distanceM(etat.reference, position);
  const dt = position.tMs - etat.derniereMs;
  if (dt > TROU_DUREE_MS || dt < 0 || d > TROU_SAUT_M) {
    return { etat: { ...etat, reference: position, derniereMs: position.tMs, distanceM: 0 }, declenche: false, raison: "TROU" };
  }
  if (d < DEPLACEMENT_MIN_M - 0.01 || (fini(position.vitesseKmH) && position.vitesseKmH < VITESSE_MIN_KMH)) {
    return { etat: { ...etat, derniereMs: position.tMs }, declenche: false, raison: "IMMOBILE" };
  }
  const distance = etat.distanceM + d;
  const suivant: EtatDeclencheur = { ...etat, reference: position, derniereMs: position.tMs, distanceM: distance };
  if (distance + TOLERANCE_M < pasM) return { etat: suivant, declenche: false, raison: "PAS_ATTEINT" };
  if (etat.dernierePhotoMs !== null && position.tMs - etat.dernierePhotoMs < INTERVALLE_MIN_MS) {
    // Le pas est atteint trop tôt : la photo attend la position suivante, rien ne s'accumule au-delà d'une photo.
    return { etat: suivant, declenche: false, raison: "TROP_TOT" };
  }
  return { etat: { ...suivant, distanceM: 0, dernierePhotoMs: position.tMs }, declenche: true, position };
}
