/**
 * Rapprochement d'une section du fichier « RESEAU ROUTIER NATIONAL » avec les troncons existants (fonctions pures).
 *
 * CE QUE LE REFERENTIEL PORTE DEJA. Les troncons du reseau national ont un code « GN N0001 3-1214 » : « 0001 » est le numero de
 * la route, « 3 » le RANG de la section dans l'inventaire national, « 1214 » un numero de morceau. Le rang suit les lignes du
 * fichier : RN2 a 7 rangs (1 a 7) pour 7 lignes, RN5 6 pour 6 ; RN1 seule compte a partir de 0 (11 rangs, 0 a 10, pour 11
 * lignes). Le nom du troncon est le numero de route (« RN1 »).
 *
 * METHODE. Une section (route R, rang k) est rapprochee des troncons de R portant le rang k (decale de 1 si R compte a partir de
 * 0). Le rapprochement est ensuite JUGE sur deux criteres mesurables :
 *   - la coherence des rangs : la route a dans le referentiel autant de rangs que le fichier a de lignes ;
 *   - l'ecart de longueur : longueur GEOGRAPHIQUE des troncons retenus (PostGIS) contre la distance du fichier.
 * Les localites (origine, extremite) ne sont pas comparees : le referentiel ne les porte pas. Elles restent dans la fiche.
 * GARDE : route + rang + longueur totale ne valident PAS la position geographique. Ils ne peuvent donc produire qu'une
 * correspondance PARTIELLE au mieux. Exacte/Forte exigent un controle spatial (traces de reference et extremites), absent ici.
 * Sans troncon : « sans correspondance » ; au-dela des seuils : « a verifier ».
 */

export const SITUATIONS = [
  "CONSTRUCTION_EN_COURS", "RECONSTRUCTION_EN_COURS", "MARCHE_ATTRIBUE", "EN_PROJET",
  "ACHEVE_CONFIRME", "SITUATION_PARTICULIERE", "A_VERIFIER", "SANS_INFORMATION",
] as const;
export type Situation = (typeof SITUATIONS)[number];

export const CORRESPONDANCES = ["EXACTE", "FORTE", "PARTIELLE", "A_VERIFIER", "SANS_CORRESPONDANCE"] as const;
export type Correspondance = (typeof CORRESPONDANCES)[number];

/** Seuils d'ecart relatif de longueur (geographique contre fichier). */
export const SEUIL_PARTIELLE = 0.35;

/** Numero de route et rang d'un code de troncon du reseau national, ou null si le code n'a pas cette forme. */
export function lireCodeTroncon(code: string): { route: string; rang: number } | null {
  const m = /^GN N(\d{4}) ?(\d+)/.exec(code.trim());
  if (!m) return null;
  return { route: `RN${Number(m[1])}`, rang: Number(m[2]) };
}

/** Rang du referentiel qui correspond au rang (1, 2, ...) d'une ligne du fichier, selon que la route compte a partir de 0 ou 1. */
export function rangReferentiel(rangFichier: number, rangsDeLaRoute: number[]): number {
  return rangsDeLaRoute.includes(0) ? rangFichier - 1 : rangFichier;
}

export interface Mesure {
  /** Nombre de troncons retenus pour la section. */
  nbTroncons: number;
  /** Somme des longueurs geographiques (km) des troncons retenus. */
  longueurGeoKm: number;
  /** Distance du fichier (km), ou null. */
  distanceKm: number | null;
  /** Nombre de rangs distincts de la route dans le referentiel, et nombre de lignes de la route dans le fichier. */
  rangsReferentiel: number;
  lignesFichier: number;
}

export interface Jugement {
  correspondance: Correspondance;
  confiance: number;
  ecartRelatif: number | null;
  rangsCoherents: boolean;
}

const ORDRE: Correspondance[] = ["EXACTE", "FORTE", "PARTIELLE", "A_VERIFIER", "SANS_CORRESPONDANCE"];
const auPlus = (c: Correspondance, plafond: Correspondance): Correspondance => (ORDRE.indexOf(c) < ORDRE.indexOf(plafond) ? plafond : c);

/** Juge un rapprochement. Sans distance au fichier, la longueur ne peut rien prouver : au mieux « partielle ». */
export function juger(m: Mesure): Jugement {
  const rangsCoherents = m.rangsReferentiel === m.lignesFichier;
  if (m.nbTroncons === 0) return { correspondance: "SANS_CORRESPONDANCE", confiance: 0, ecartRelatif: null, rangsCoherents };
  if (m.distanceKm === null || m.distanceKm <= 0) {
    return { correspondance: rangsCoherents ? "PARTIELLE" : "A_VERIFIER", confiance: rangsCoherents ? 0.5 : 0.3, ecartRelatif: null, rangsCoherents };
  }
  const ecart = Math.abs(m.longueurGeoKm - m.distanceKm) / m.distanceKm;
  let c: Correspondance = ecart <= SEUIL_PARTIELLE ? "PARTIELLE" : "A_VERIFIER";
  // Des rangs qui ne tombent pas juste (une section de plus ou de moins dans le referentiel) : le rang peut etre decale.
  if (!rangsCoherents) c = auPlus(c, "PARTIELLE");
  // La confiance porte sur la selection par route/rang/longueur uniquement ; elle ne signifie jamais que le trace est sur la route.
  const confiance = Math.round(Math.min(0.5, Math.max(0, 1 - ecart) * (rangsCoherents ? 1 : 0.7)) * 100) / 100;
  return { correspondance: c, confiance, ecartRelatif: Math.round(ecart * 1000) / 1000, rangsCoherents };
}
