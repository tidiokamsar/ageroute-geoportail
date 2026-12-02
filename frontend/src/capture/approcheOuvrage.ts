/**
 * OUVRAGE À L'APPROCHE (lot G2, contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 7). NOYAU PUR.
 *
 * Source : les ouvrages du pack G1, qui ne portent que l'état OFFICIEL (`ouvrages.etat`). Ce noyau ne lit rien d'autre et ne voit
 * jamais une valeur « constatée, non validée » : il ne peut donc pas en montrer une.
 */
import { distanceM } from "../roulage/geodesie";

export const RAYON_ALERTE_M = 300;
/** Une alerte n'est réarmée qu'une fois l'agent éloigné de l'ouvrage de plus que cette distance. */
export const DISTANCE_REARMEMENT_M = 600;
export const PRECISION_MAX_M = 50;
/** Baisse minimale de la distance entre deux positions pour parler d'approche. */
export const APPROCHE_MIN_M = 10;
/** Sans baisse mesurée, l'ouvrage compte comme « devant » s'il est dans ce demi-angle autour du cap, au-delà de cette vitesse. */
export const DEMI_ANGLE_DEVANT_DEG = 60;
export const VITESSE_CAP_KMH = 10;

export interface OuvrageProche {
  id: string;
  nom: string;
  type: string;
  /** État OFFICIEL, tel que le pack le porte. */
  etat: string;
  tronconId: string | null;
  lat: number;
  lon: number;
}

export interface PositionApproche {
  lat: number;
  lon: number;
  precisionM: number | null;
  capDeg: number | null;
  vitesseKmH: number | null;
}

export interface EtatApproche {
  /** Distance de chaque ouvrage suivi à la position précédente (ceux du rayon de suivi seulement). */
  distances: ReadonlyMap<string, number>;
  /** Ouvrages déjà annoncés, non réarmés. */
  annonces: ReadonlySet<string>;
}

export const APPROCHE_INITIALE: EtatApproche = { distances: new Map(), annonces: new Set() };

export interface Alerte { ouvrage: OuvrageProche; distanceM: number }

export interface IssueApproche {
  etat: EtatApproche;
  /** Nouvelles alertes de cette position, de la plus proche à la plus lointaine. */
  alertes: Alerte[];
  /** `PRECISION` : aucune alerte, la position est trop incertaine. */
  raison: "OK" | "PRECISION";
}

/** Cap de a vers b, en degrés (0 = nord). */
export function capVers(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

const ecartAngle = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const fini = (v: number | null): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Une position de plus. Un ouvrage est annoncé UNE fois quand il est à moins de 300 m ET qu'on s'en approche (distance en baisse d'au
 * moins 10 m depuis la position précédente, ou devant selon le cap à plus de 10 km/h). Il est réarmé quand l'agent s'en est éloigné de
 * plus de 600 m. Aucune alerte avec une précision au-delà de 50 m.
 */
export function suivreApproche(etat: EtatApproche, position: PositionApproche, ouvrages: readonly OuvrageProche[]): IssueApproche {
  if (fini(position.precisionM) && position.precisionM > PRECISION_MAX_M) return { etat, alertes: [], raison: "PRECISION" };
  const distances = new Map<string, number>();
  const annonces = new Set(etat.annonces);
  const alertes: Alerte[] = [];
  for (const o of ouvrages) {
    if (!Number.isFinite(o.lat) || !Number.isFinite(o.lon)) continue;
    const d = distanceM(position, o);
    if (d > DISTANCE_REARMEMENT_M) { annonces.delete(o.id); continue; }
    distances.set(o.id, d);
    if (d > RAYON_ALERTE_M || annonces.has(o.id)) continue;
    const avant = etat.distances.get(o.id);
    const seRapproche = avant !== undefined && avant - d >= APPROCHE_MIN_M;
    const devant = fini(position.capDeg) && fini(position.vitesseKmH) && position.vitesseKmH >= VITESSE_CAP_KMH
      && ecartAngle(capVers(position, o), position.capDeg) <= DEMI_ANGLE_DEVANT_DEG;
    if (seRapproche || devant) {
      annonces.add(o.id);
      alertes.push({ ouvrage: o, distanceM: Math.round(d) });
    }
  }
  alertes.sort((a, b) => a.distanceM - b.distanceM);
  return { etat: { distances, annonces }, alertes, raison: "OK" };
}

/** Libellé de l'état officiel ; `NON_EVALUE` est dit tel quel, jamais remplacé par une valeur. */
export function libelleEtatOfficiel(etat: string): string {
  const l: Record<string, string> = { BON: "Bon", MOYEN: "Moyen", MAUVAIS: "Mauvais", CRITIQUE: "Critique", NON_EVALUE: "Non évalué" };
  return l[etat] ?? etat;
}
