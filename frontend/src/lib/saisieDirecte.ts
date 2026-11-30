/**
 * Saisie directe depuis le bandeau « Vous êtes sur... » (lot G1, contrat sections 5 et 6).
 *
 * RIEN DE NOUVEAU SOUS LA FILE. Chaque geste écrit dans les files hors ligne EXISTANTES (observations, propositions de mise à jour),
 * avec leurs règles : chiffrement, cloisonnement par compte, idempotence par identifiant généré une fois, envoi au retour du réseau.
 * Ce module ne fait qu'assembler ce que l'agent a désigné : le tronçon identifié, la position, et l'origine du rattachement.
 *
 *   État     une observation de constat (type CHAUSSEE) PUIS une proposition de mise à jour de l'état du tronçon fondée sur elle. La
 *            valeur est CHOISIE par l'agent : aucune n'est déduite ni présélectionnée. Rien n'écrit la colonne officielle.
 *   Photo    une observation (type AUTRE) portant la photo, envoyée après elle.
 *
 * LE TRONÇON ET LA POSITION VONT ENSEMBLE. Une saisie rattachée porte toujours la position qui a servi à l'identifier, et l'origine
 * du rattachement (identification locale, ou choix de l'agent). Le serveur rejoue l'appariement et fait foi.
 */
import { addPendingMiseAJour, addPendingObservation, type OrigineRattachement, type PendingMiseAJour, type RattachementLocal } from "./offlineDb";
import { refreshPendingCount, syncPendingOfflineData } from "./offlineSync";
import { construireObservation, nouvelIdentifiant, type PhotoSaisie } from "./observationsTerrain";
import { ETATS_PROPOSABLES, type EtatProposable } from "./terrain";
import type { Identification } from "../terrainDirect/identification";
import type { PositionDirecte } from "../terrainDirect/types";

export interface TronconDesigne {
  tronconId: string;
  code: string;
  nom: string | null;
  abscisseM: number;
  origine: OrigineRattachement;
}

/** Ce que la saisie directe sait du lieu : la position, et le tronçon s'il est désigné. */
export interface LieuDirect {
  position: PositionDirecte | null;
  troncon: TronconDesigne | null;
  rattachement: RattachementLocal | null;
}

/**
 * Le lieu d'une saisie, tiré de l'identification courante. Un tronçon n'est rendu que s'il est DÉSIGNÉ (`TROUVE`) ET que la position
 * est connue : jamais l'un sans l'autre. Ambigu, hors réseau, précision insuffisante : la position seule.
 */
export function lieuDepuis(identification: Identification | null, position: PositionDirecte | null, pack: { version: number; empreinte: string } | null): LieuDirect {
  if (!position || !identification || identification.issue !== "TROUVE") return { position, troncon: null, rattachement: null };
  const t = identification.troncon;
  const origine: OrigineRattachement = identification.motif === "CHOISI_PAR_L_AGENT" ? "CHOISI_PAR_L_AGENT" : "LOCAL_PROVISOIRE";
  return {
    position,
    troncon: { tronconId: t.tronconId, code: t.code, nom: t.nom, abscisseM: t.abscisseM, origine },
    rattachement: {
      origine, tronconId: t.tronconId, abscisseM: t.abscisseM, distanceM: t.distanceM, confiance: t.confiance,
      capDeg: position.capDeg, vitesseKmH: position.vitesseKmH, tronconPrecedentId: identification.precedentId,
      ...(pack ? { pack } : {}),
    },
  };
}

export type IssueSaisieDirecte =
  | { ok: true; observationId: string; miseAJourId: string | null }
  /** `observationId` présent : le constat est enregistré, mais pas la proposition d'état (à refaire). */
  | { ok: false; erreurs: string[]; observationId?: string };

const LIBELLE_ETAT: Record<EtatProposable, string> = { BON: "Bon", MOYEN: "Moyen", MAUVAIS: "Mauvais", CRITIQUE: "Critique" };

async function lancerEnvoi(): Promise<void> {
  // La saisie est ÉCRITE à ce stade : un compteur ou un envoi qui échoue ne doit pas faire croire qu'elle est perdue.
  try { await refreshPendingCount(); } catch { /* le badge se mettra à jour à la prochaine lecture */ }
  if (typeof navigator === "undefined" || navigator.onLine !== false) void syncPendingOfflineData().catch(() => undefined);
}

export interface ContexteSaisie { userId: string; missionId?: string | null; maintenant?: Date }

/**
 * L'agent constate un état du tronçon. Écrit l'observation, PUIS la proposition, PUIS lance un seul envoi : la synchronisation envoie
 * les observations avant les propositions, le relevé existe donc sur le serveur quand la proposition arrive.
 *
 * Refuse sans tronçon désigné, sans position, ou pour une valeur hors de la liste (`NON_EVALUE` n'est pas un constat).
 * Lève l'erreur typée du stockage local (coffre verrouillé, stockage plein) si l'OBSERVATION n'a pas pu être écrite : rien n'est alors
 * enregistré, et l'appelant doit le dire.
 */
export async function enregistrerEtatDirect(valeur: string, lieu: LieuDirect, contexte: ContexteSaisie): Promise<IssueSaisieDirecte> {
  const etat = ETATS_PROPOSABLES.find((e) => e === valeur);
  if (!etat) return { ok: false, erreurs: ["Choisissez l'état constaté : Bon, Moyen, Mauvais ou Critique."] };
  if (!lieu.troncon || !lieu.rattachement) return { ok: false, erreurs: ["Aucun tronçon n'est désigné : l'état d'un tronçon ne se constate pas sans savoir lequel."] };
  if (!lieu.position) return { ok: false, erreurs: ["Pas de position GPS : le constat n'est pas enregistré sans elle."] };

  const maintenant = contexte.maintenant ?? new Date();
  const construit = construireObservation({
    type: "CHAUSSEE",
    description: `Constat d'état en direct : ${LIBELLE_ETAT[etat]} (${lieu.troncon.code}, à ${Math.round(lieu.troncon.abscisseM)} m du début du tronçon)`,
    lat: lieu.position.lat, lon: lieu.position.lon, precisionM: lieu.position.precisionM,
    rattachement: lieu.rattachement, missionId: contexte.missionId ?? undefined,
  }, { userId: contexte.userId, maintenant });
  if (!construit.ok) return construit;

  await addPendingObservation(construit.observation);

  const proposition: PendingMiseAJour = {
    localId: nouvelIdentifiant(),
    ownerUserId: contexte.userId,
    payload: {
      cible: { type: "TRONCON", id: lieu.troncon.tronconId }, champ: "etat", valeur: etat,
      releve: { type: "OBSERVATION", id: construit.observation.localId },
      commentaire: "Constat en direct depuis le bandeau « Vous êtes sur »",
    },
    cibleLibelle: lieu.troncon.code,
    createdAt: maintenant.toISOString(),
    status: "pending",
  };
  try {
    await addPendingMiseAJour(proposition);
  } catch {
    await lancerEnvoi();
    return { ok: false, observationId: construit.observation.localId, erreurs: ["Le constat est conservé sur ce téléphone, mais la proposition d'état n'a pas pu l'être. Refaites le geste « État »."] };
  }
  await lancerEnvoi();
  return { ok: true, observationId: construit.observation.localId, miseAJourId: proposition.localId };
}

/**
 * Une photo prise en direct : une observation qui la porte. Rattachée au tronçon désigné s'il y en a un, avec la position ; sans
 * tronçon, la position seule ; sans position ni tronçon, refusée (une photo sans lieu ne se retrouve pas).
 */
export async function enregistrerPhotoDirecte(photo: PhotoSaisie, lieu: LieuDirect, contexte: ContexteSaisie): Promise<IssueSaisieDirecte> {
  if (!lieu.position) return { ok: false, erreurs: ["Pas de position GPS : la photo n'est pas enregistrée sans lieu."] };
  const maintenant = contexte.maintenant ?? new Date();
  const construit = construireObservation({
    type: "AUTRE",
    description: lieu.troncon ? `Photo prise en direct (${lieu.troncon.code}, à ${Math.round(lieu.troncon.abscisseM)} m du début du tronçon)` : "Photo prise en direct, hors de tout tronçon identifié",
    lat: lieu.position.lat, lon: lieu.position.lon, precisionM: lieu.position.precisionM,
    rattachement: lieu.rattachement, missionId: contexte.missionId ?? undefined,
    photos: [{
      ...photo,
      lat: lieu.position.lat, lon: lieu.position.lon,
      ...(lieu.position.precisionM !== null ? { precisionM: lieu.position.precisionM } : {}),
    }],
  }, { userId: contexte.userId, maintenant });
  if (!construit.ok) return construit;
  await addPendingObservation(construit.observation);
  await lancerEnvoi();
  return { ok: true, observationId: construit.observation.localId, miseAJourId: null };
}

export { LIBELLE_ETAT as LIBELLE_ETAT_DIRECT };
