/**
 * Écarts de rattachement constatés à l'envoi (lot G1, contrat section 6).
 *
 * Le tronçon identifié sur le téléphone est PROVISOIRE : à l'envoi, le serveur rejoue l'appariement sur sa géométrie et fait foi.
 * Quand il enregistre un AUTRE tronçon, ou aucun, l'agent doit le savoir : sa proposition d'état, qui vise le tronçon du téléphone,
 * sera refusée tant qu'un responsable n'a pas confirmé le rattachement.
 *
 * Ce module garde en MÉMOIRE les écarts rendus par `POST /v2/sync/push` pendant la session d'écran, pour que le bandeau les montre.
 * La trace durable est sur le serveur (`observations.rattachementDetail`), où le validateur la lit. Rien n'est écrit sur l'appareil, et
 * la liste ne survit pas à un changement de compte.
 */
import { compteCourant } from "./compteCourant";

export interface ArbitrageServeur {
  decision?: string;
  tronconId?: string | null;
  ecart?: boolean;
  motif?: string | null;
}

export interface EcartRattachement {
  observationId: string;
  /** Tronçon que le téléphone proposait. */
  tronconLocalId: string;
  /** Tronçon enregistré par le serveur ; `null` : l'observation n'est rattachée à aucun tronçon. */
  tronconServeurId: string | null;
  motif: string | null;
  /** Date du constat (ISO 8601). */
  observeA: string;
}

/** Au-delà, les plus anciens sortent : la liste sert à prévenir, pas à archiver. */
const ECARTS_MAX = 20;

let ecarts: readonly EcartRattachement[] = [];
/** Compte auquel appartiennent les écarts gardés. */
let compte: string | null = null;
const ecouteurs = new Set<() => void>();

function prevenir(): void {
  for (const e of [...ecouteurs]) { try { e(); } catch { /* un abonné défaillant ne bloque pas les autres */ } }
}

/**
 * Les écarts d'un compte ne sont jamais montrés au suivant : à chaque lecture et à chaque écriture, la liste est vidée si le compte
 * courant n'est plus celui qui l'a remplie. Vérifié À L'USAGE, sans abonnement posé au chargement du module : ce fichier est importé
 * par la file de synchronisation, et ne doit rien exécuter avant qu'elle soit prête.
 */
function aJour(): void {
  const courant = compteCourant()?.compteId ?? null;
  if (courant === compte) return;
  compte = courant;
  if (ecarts.length > 0) ecarts = [];
}

/**
 * Note la décision du serveur pour une observation envoyée. Sans écart, rien n'est gardé. Rend l'écart noté, ou `null`.
 */
export function noterArbitrage(observation: { localId: string; tronconLocalId: string | undefined; observeA: string }, arbitrage: ArbitrageServeur | undefined): EcartRattachement | null {
  if (!arbitrage || arbitrage.ecart !== true || !observation.tronconLocalId) return null;
  aJour();
  const ecart: EcartRattachement = {
    observationId: observation.localId, tronconLocalId: observation.tronconLocalId,
    tronconServeurId: typeof arbitrage.tronconId === "string" ? arbitrage.tronconId : null,
    motif: arbitrage.motif ?? null, observeA: observation.observeA,
  };
  ecarts = [...ecarts.filter((e) => e.observationId !== ecart.observationId), ecart].slice(-ECARTS_MAX);
  prevenir();
  return ecart;
}

export function ecartsRattachement(): readonly EcartRattachement[] {
  aJour();
  return ecarts;
}

export function surEcartsRattachement(rappel: () => void): () => void {
  ecouteurs.add(rappel);
  return () => { ecouteurs.delete(rappel); };
}

/** L'agent a lu : la liste est vidée. */
export function viderEcartsRattachement(): void {
  aJour();
  if (ecarts.length === 0) return;
  ecarts = [];
  prevenir();
}
