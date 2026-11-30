/**
 * Types du « troncon en direct » (lot G1). Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md.
 *
 * Ce dossier est un NOYAU PUR : ni DOM, ni stockage, ni reseau, ni horloge globale (voir `noyau.garde.test.ts`). Il tourne a
 * l'identique dans le navigateur, sous Node et dans un test.
 */

/** Un troncon du pack, tel que `GET /api/v2/field/pack-troncons` le rend. Toutes les valeurs sont OFFICIELLES. */
export interface TronconPack {
  id: string;
  code: string;
  nom: string;
  classe: string;
  revetement: string;
  /** Etat OFFICIEL. Jamais un constat non valide. */
  etat: string;
  /** Vrai si l'etat vient d'une declaration importee non verifiee. A ne jamais confondre avec « constate non valide ». */
  etatDeclare: boolean;
  /** Longueur geodesique du trace D'ORIGINE (serveur), en metres : l'abscisse locale s'y rapporte. */
  longueurM: number;
  longueurKm: number;
  regionId: number;
  pkDebut: number | null;
  pkFin: number | null;
  evalueLe: string | null;
  /** Trace simplifie, polyligne encodee a 5 decimales (latitude puis longitude). */
  trace: string;
}

export interface OuvragePack {
  id: string;
  nom: string;
  type: string;
  etat: string;
  tronconId: string | null;
  regionId: number;
  lat: number;
  lon: number;
  /** Position le long du troncon (geometrie d'origine), ou `null` sans troncon. */
  abscisseM: number | null;
  pk: number | null;
}

export interface EnTetePack {
  version: number;
  genereLe: string;
  empreinte: string;
  perimetre: {
    regions: { id: number; nom: string }[];
    mission: { id: string; code: string; corridorKm: number } | null;
    corridor: { defini: boolean; repli: string | null; troncons: number; horsPerimetre: number } | null;
    reseau: "reference" | "tout";
  };
  simplification: { toleranceM: number; methode: string; encodage: string };
  totaux: { troncons: number; ouvrages: number };
}

/** Version du format de pack que ce noyau sait lire. Une autre version vaut « pack absent ». */
export const VERSION_PACK_LUE = 1;

/** Une position, telle que le navigateur la rend. Rien n'y est invente : une valeur absente reste `null`. */
export interface PositionDirecte {
  lat: number;
  lon: number;
  /** Incertitude annoncee, en metres. */
  precisionM: number | null;
  /** Cap de deplacement, 0 = nord. */
  capDeg: number | null;
  vitesseKmH: number | null;
  /** Horodatage de la position, en millisecondes. */
  tMs: number;
}
