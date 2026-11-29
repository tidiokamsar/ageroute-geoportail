/**
 * Pack geographique du « troncon en direct » (lot G1) : les REGLES, sans base ni Express.
 *
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 2.
 *
 * CE QUE CE FICHIER DECIDE
 *
 * Quel est le perimetre d'un pack. C'est la seule decision delicate du pack : un compte regional ne doit rien recevoir hors de ses
 * regions, meme par le corridor d'une mission, et un compte national ne doit jamais recevoir le pays par defaut. La requete, elle,
 * vit dans `pack.service.ts` et ne fait qu'appliquer le perimetre rendu ici.
 */

/** Version du FORMAT du pack. Un client qui lit une version inconnue traite le pack comme absent. */
export const VERSION_PACK = 1;

/** Tolerance de simplification par defaut, en metres. Proposee apres mesure (docs/reports/LOT-G1-RAPPORT.md). */
export const TOLERANCE_PAR_DEFAUT_M = 5;
export const TOLERANCE_MAX_M = 20;
/** Largeur du corridor d'une mission, de part et d'autre de son itineraire. */
export const CORRIDOR_PAR_DEFAUT_KM = 5;
export const CORRIDOR_MIN_KM = 0.5;
export const CORRIDOR_MAX_KM = 20;
export const LIMITE_PAR_DEFAUT = 500;
export const LIMITE_MIN = 50;
export const LIMITE_MAX = 1000;
/** Au-dela, le pack n'est pas rendu : la region est trop dense pour un telephone, choisir le reseau classe ou une mission. */
export const PLAFOND_TRONCONS = 80_000;
export const PLAFOND_OUVRAGES = 5_000;
/** `statement_timeout` de chaque requete du pack. */
export const DELAI_REQUETE_MS = 15_000;

/**
 * Metres par degre retenus pour convertir la tolerance. 111 320 m est le degre de latitude ; un degre de longitude est plus court
 * (109 600 m a 10 degres de latitude). La tolerance en degres est donc au plus egale a la tolerance en metres demandee : l'ecart
 * reel du trace simplifie ne depasse jamais la valeur annoncee.
 */
export const METRES_PAR_DEGRE = 111_320;

export function toleranceEnDegres(toleranceM: number): number {
  return toleranceM <= 0 ? 0 : toleranceM / METRES_PAR_DEGRE;
}

export type Reseau = "reference" | "tout";

export interface DemandePack {
  regionId?: number;
  missionId?: string;
}

/** Ce que l'on sait de la mission demandee, une fois sa visibilite etablie par le service. */
export interface MissionPack {
  id: string;
  code: string;
  regionId: number | null;
  /** Vrai si la mission a un itineraire exploitable : troncons de programme ou de chantier, emprise ou itineraire geometrique. */
  corridorDefini: boolean;
}

export interface PerimetrePack {
  /** Regions dont TOUS les troncons entrent dans le pack. */
  regions: number[];
  /** Vrai si le corridor de la mission s'ajoute. */
  avecCorridor: boolean;
  /** Regions hors desquelles RIEN n'est rendu ; `null` pour un compte national. */
  restreintA: number[] | null;
  /** Le corridor n'est pas defini et le pack s'est replie sur la region de la mission. */
  repli: "REGION_DE_LA_MISSION" | null;
}

export type RefusPerimetre =
  | { code: "PERIMETRE_REQUIS"; status: 400; message: string }
  | { code: "HORS_PERIMETRE"; status: 403; message: string }
  | { code: "CORRIDOR_INDEFINI"; status: 422; message: string };

export type ResolutionPerimetre = { ok: true; perimetre: PerimetrePack } | { ok: false; refus: RefusPerimetre };

const unique = (v: readonly number[]) => [...new Set(v)].sort((a, b) => a - b);

/**
 * Le perimetre d'un pack.
 *
 * `regionsDuCompte` : `null` pour un compte national (ADMIN, ou aucun rattachement), sinon ses regions.
 * `mission` : la mission DEJA controlee par le service (visible du compte), ou `undefined` si aucune n'est demandee.
 *
 * LES QUATRE REGLES
 *
 *   1. Un compte regional ne recoit rien hors de ses regions : `restreintA` vaut ses regions, et la requete l'applique a TOUT
 *      (regions demandees, corridor, ouvrages). Demander une region qui n'est pas la sienne est un 403.
 *   2. Un compte national choisit une region ou une mission. Sans l'une ni l'autre : 400, jamais le pays.
 *   3. Le corridor d'une mission s'AJOUTE aux regions (decision de l'utilisateur : « la region du compte plus le corridor »).
 *   4. Une mission sans itineraire ni emprise n'a pas de corridor : le pack se replie sur SA region ; sans region, 422.
 */
export function resoudrePerimetre(
  regionsDuCompte: readonly number[] | null,
  demande: DemandePack,
  mission: MissionPack | undefined,
): ResolutionPerimetre {
  const national = regionsDuCompte === null;
  const regions: number[] = [];

  if (demande.regionId !== undefined) {
    if (!national && !regionsDuCompte.includes(demande.regionId)) {
      return { ok: false, refus: { code: "HORS_PERIMETRE", status: 403, message: "Cette région est hors de votre périmètre." } };
    }
    regions.push(demande.regionId);
  } else if (!national) {
    regions.push(...regionsDuCompte);
  }

  let avecCorridor = false;
  let repli: PerimetrePack["repli"] = null;
  if (mission) {
    if (mission.corridorDefini) {
      avecCorridor = true;
    } else if (mission.regionId !== null) {
      // Un compte regional ne voit que les missions de ses regions (controle fait par le service) : le repli reste dans son perimetre.
      regions.push(mission.regionId);
      repli = "REGION_DE_LA_MISSION";
    } else if (national && regions.length === 0) {
      return {
        ok: false,
        refus: { code: "CORRIDOR_INDEFINI", status: 422, message: "Cette mission n'a ni itinéraire, ni emprise, ni région : choisissez une région." },
      };
    }
  }

  if (national && regions.length === 0 && !avecCorridor) {
    return {
      ok: false,
      refus: { code: "PERIMETRE_REQUIS", status: 400, message: "Choisissez une région ou une mission : le pack ne couvre jamais tout le pays." },
    };
  }

  return {
    ok: true,
    perimetre: { regions: unique(regions), avecCorridor, restreintA: national ? null : unique(regionsDuCompte), repli },
  };
}

/** Le curseur de page est le dernier identifiant rendu. Encode pour rester opaque et sans caractere genant dans une URL. */
export function encoderCurseur(id: string): string {
  return Buffer.from(id, "utf8").toString("base64url");
}

/** `null` : curseur invalide (la route repond 400). Un identifiant de troncon fait au plus 128 caracteres. */
export function decoderCurseur(curseur: string): string | null {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(curseur)) return null;
  const id = Buffer.from(curseur, "base64url").toString("utf8");
  if (id.length === 0 || id.length > 128 || id.includes("\u0000")) return null;
  // Un curseur qui ne se reencode pas a l'identique n'a pas ete rendu par ce serveur.
  return encoderCurseur(id) === curseur ? id : null;
}
