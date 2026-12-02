/**
 * Paramètres de collecte administrés (décision D-C1-4 « collecte », 01/12/2026 ; contrat G2, 14.2). NOYAU PUR.
 *
 * Les valeurs en vigueur viennent du serveur (`GET /api/v2/parametres-collecte`), gardées par compte sur l'appareil. Les valeurs ci-dessous
 * ne servent que tant que l'appareil n'en a jamais lu : ce sont celles du profil DEFAUT du serveur (identiques, vérifiées par un test).
 */

export interface ValeursCollecte {
  espacementPhotoM: number;
  precisionGps: { souhaiteeM: number; acceptableM: number; degradeeMaxM: number };
  stockage: { alertePct: number; critiquePct: number };
  capaciteIndicative: { photos: number; mo: number };
  /** Borne absolue de la capture locale (Mo), appliquée même quand le quota du navigateur est connu (revue du lot, MOYEN 3). */
  capaciteMaxMo: number;
}

export interface ParametresCollecte {
  profil: "DEFAUT" | "EXPERIMENTATION_RN1" | "PERSONNALISE";
  version: number;
  valeurs: ValeursCollecte;
  /** D'où viennent les valeurs : le serveur (lues ou gardées), ou le code (jamais lues sur cet appareil). */
  source: "SERVEUR" | "CODE";
  luesLe: string | null;
}

export const VALEURS_COLLECTE_DEFAUT: ValeursCollecte = Object.freeze({
  espacementPhotoM: 100,
  precisionGps: { souhaiteeM: 10, acceptableM: 20, degradeeMaxM: 50 },
  stockage: { alertePct: 70, critiquePct: 85 },
  capaciteIndicative: { photos: 400, mo: 120 },
  capaciteMaxMo: 2048,
}) as ValeursCollecte;

export const PARAMETRES_CODE: ParametresCollecte = Object.freeze({ profil: "DEFAUT", version: 0, valeurs: VALEURS_COLLECTE_DEFAUT, source: "CODE", luesLe: null }) as ParametresCollecte;

const entier = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Valide un jeu reçu ou gardé ; `null` s'il est illisible (on garde alors la version précédente ou le défaut, jamais un seuil inventé). */
export function lireValeurs(brut: unknown): ValeursCollecte | null {
  const v = brut as Partial<ValeursCollecte> | null;
  const p = v?.precisionGps, s = v?.stockage, c = v?.capaciteIndicative;
  if (!v || !entier(v.espacementPhotoM, 25, 500) || !p || !s || !c) return null;
  if (!entier(p.souhaiteeM, 1, 200) || !entier(p.acceptableM, 1, 200) || !entier(p.degradeeMaxM, 1, 200)) return null;
  if (!(p.souhaiteeM <= p.acceptableM && p.acceptableM <= p.degradeeMaxM)) return null;
  if (!entier(s.alertePct, 1, 99) || !entier(s.critiquePct, 1, 99) || !(s.alertePct < s.critiquePct)) return null;
  if (!entier(c.photos, 10, 10_000) || !entier(c.mo, 10, 10_000)) return null;
  // Absente d'une version posée avant elle : la valeur par défaut (comme le serveur).
  const capaciteMaxMo = v.capaciteMaxMo === undefined ? VALEURS_COLLECTE_DEFAUT.capaciteMaxMo : v.capaciteMaxMo;
  if (!entier(capaciteMaxMo, 50, 100_000)) return null;
  return { espacementPhotoM: v.espacementPhotoM, precisionGps: { ...p }, stockage: { ...s }, capaciteIndicative: { ...c }, capaciteMaxMo };
}

export type ClassePrecision = "SOUHAITEE" | "ACCEPTABLE" | "DEGRADEE" | "NON_FIABLE" | "INCONNUE";

/** Classe d'affichage d'une précision annoncée. La précision reste stockée brute ; seule l'affichage la classe. */
export function classePrecision(precisionM: number | null | undefined, seuils: ValeursCollecte["precisionGps"]): ClassePrecision {
  if (typeof precisionM !== "number" || !Number.isFinite(precisionM) || precisionM < 0) return "INCONNUE";
  if (precisionM <= seuils.souhaiteeM) return "SOUHAITEE";
  if (precisionM <= seuils.acceptableM) return "ACCEPTABLE";
  if (precisionM <= seuils.degradeeMaxM) return "DEGRADEE";
  return "NON_FIABLE";
}

export const LIBELLE_PRECISION: Record<ClassePrecision, string> = {
  SOUHAITEE: "souhaitée", ACCEPTABLE: "acceptable", DEGRADEE: "dégradée", NON_FIABLE: "non fiable (ne compte pas)", INCONNUE: "inconnue",
};

export const LIBELLE_PROFIL: Record<ParametresCollecte["profil"], string> = {
  DEFAUT: "par défaut", EXPERIMENTATION_RN1: "Expérimentation RN1", PERSONNALISE: "personnalisé",
};
