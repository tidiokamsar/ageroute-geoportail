/**
 * Capture sur le téléphone (lot G2) : les LOTS de photos automatiques dans la file hors ligne EXISTANTE.
 * Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 3.4.
 *
 * AUCUN SECOND CIRCUIT. Un lot est une observation de la file `pending_observations` (chiffrée, cloisonnée par compte) : type AUTRE,
 * sans gravité, marqueur `capture: { nature: "PHOTOS_AUTO" }`, position et rattachement de la première photo ; ses photos sont les médias
 * de cette observation, envoyés un à un par la synchronisation existante (`POST /v2/observations/:id/photos`).
 *
 * LOT OUVERT, LOT FERMÉ. Tant que la capture l'alimente, le lot porte `captureOuverte` et la synchronisation l'ignore : seule la capture
 * y écrit, il n'y a donc pas de course avec l'envoi. Fermé, il part comme toute observation quand le réseau permet les photos
 * (D-C1-3 « collecte », 01/12/2026 : Wi-Fi, ou données mobiles autorisées ; l'ancien drapeau `envoiDiffere` n'a plus d'effet). Les écritures d'un même écran sont SÉRIALISÉES par l'appelant (une promesse à la fois).
 *
 * Rien n'est supprimé : un lot quitte la file seulement quand le serveur a confirmé l'observation et chacune de ses photos.
 */
import { addPendingObservation, getAllPendingObservations, getPendingObservation, updatePendingObservation, type PendingObservation, type RattachementLocal } from "./offlineDb";
import { refreshPendingCount, syncPendingOfflineData } from "./offlineSync";
import { construireObservation, nouvelIdentifiant, type PhotoSaisie } from "./observationsTerrain";
import type { EtatFileCapture } from "../capture/plafonds";

export interface PhotoAuto {
  blob: Blob;
  capturedA: string;
  lat: number;
  lon: number;
  precisionM: number | null;
  capDeg: number | null;
}

export interface ContexteLot {
  userId: string;
  sessionId: string;
  missionId: string | null;
  /** Rattachement du bandeau G1 à la PREMIÈRE photo du lot (ou `null` : la mission porte la région). */
  rattachement: RattachementLocal | null;
  pasM: number;
  envoiDiffere: boolean;
}

export interface IssueAjout { lotId: string; nbPhotos: number; nouveauLot: boolean }

const nomPhoto = (capturedA: string) => `auto-${capturedA.replace(/[:.]/g, "-")}.jpg`;

function versPhotoSaisie(p: PhotoAuto): PhotoSaisie {
  return {
    name: nomPhoto(p.capturedA), blob: p.blob, capturedA: p.capturedA, lat: p.lat, lon: p.lon, auto: true,
    ...(p.precisionM !== null ? { precisionM: p.precisionM } : {}),
    // Le cap n'est joint que s'il est connu ; jamais inventé.
    ...(p.capDeg !== null && Number.isFinite(p.capDeg) && p.capDeg >= 0 && p.capDeg <= 360 ? { cap: p.capDeg } : {}),
  };
}

/** Description du lot : elle dit, en mots, que ce n'est pas un constat (le serveur, lui, le sait par le marqueur). */
export function descriptionLot(sessionId: string, pasM: number): string {
  return `Photos automatiques en roulant, aucun constat (session ${sessionId.slice(0, 8)}, pas de ${pasM} m).`;
}

/**
 * Ajoute une photo au lot ouvert, ou ouvre un lot. Lève l'erreur typée du stockage local (coffre verrouillé, stockage plein) : la photo
 * n'est alors PAS gardée, et l'appelant doit le dire. Un lot introuvable ou déjà fermé n'est jamais rouvert : un nouveau lot commence.
 */
export async function ajouterPhotoAuLot(lotId: string | null, photo: PhotoAuto, ctx: ContexteLot, maintenant = new Date()): Promise<IssueAjout> {
  const saisie = versPhotoSaisie(photo);
  if (lotId) {
    const lot = await getPendingObservation(lotId);
    if (lot && lot.captureOuverte && lot.ownerUserId === ctx.userId) {
      const photos = [...(lot.photos ?? []), saisie];
      await updatePendingObservation({ ...lot, photos, octetsCapture: (lot.octetsCapture ?? 0) + photo.blob.size });
      return { lotId, nbPhotos: photos.length, nouveauLot: false };
    }
  }
  const construit = construireObservation({
    type: "AUTRE", description: descriptionLot(ctx.sessionId, ctx.pasM),
    lat: photo.lat, lon: photo.lon, precisionM: photo.precisionM,
    missionId: ctx.missionId ?? undefined, photos: [saisie], capture: { nature: "PHOTOS_AUTO" },
    ...(ctx.rattachement ? { rattachement: ctx.rattachement } : {}),
  }, { userId: ctx.userId, maintenant, identifiant: nouvelIdentifiant() });
  if (!construit.ok) throw new Error(construit.erreurs.join(" "));
  const observation: PendingObservation = {
    ...construit.observation, captureOuverte: true, envoiDiffere: ctx.envoiDiffere, octetsCapture: photo.blob.size,
  };
  await addPendingObservation(observation);
  try { await refreshPendingCount(); } catch { /* le badge se mettra à jour à la prochaine lecture */ }
  return { lotId: observation.localId, nbPhotos: 1, nouveauLot: true };
}

async function envoyerSiPermis(differe: boolean): Promise<void> {
  try { await refreshPendingCount(); } catch { /* idem */ }
  if (!differe && (typeof navigator === "undefined" || navigator.onLine !== false)) void syncPendingOfflineData().catch(() => undefined);
}

/** Ferme un lot : il rejoint la file d'envoi. Sans effet sur un lot absent ou déjà fermé. */
export async function fermerLot(lotId: string): Promise<boolean> {
  const lot = await getPendingObservation(lotId);
  if (!lot || !lot.captureOuverte) return false;
  await updatePendingObservation({ ...lot, captureOuverte: false });
  // La règle du réseau (photos en Wi-Fi) est appliquée par la synchronisation elle-même (`offlineSync.etatEnvoiPhotos`).
  await envoyerSiPermis(false);
  return true;
}

/**
 * Ferme tous les lots restés ouverts de ce compte (page fermée pendant la capture, téléphone redémarré). Appelée à l'ouverture de
 * l'écran : un lot ouvert d'une page précédente n'a plus personne pour le fermer, et la synchronisation l'ignorerait pour toujours.
 */
export async function fermerLotsOuverts(userId: string): Promise<number> {
  const legers = await getAllPendingObservations({ sansPhotos: true });
  let n = 0;
  for (const l of legers) {
    if (l.ownerUserId !== userId || !l.captureOuverte) continue;
    if (await fermerLot(l.localId)) n += 1;
  }
  return n;
}

/** Photos automatiques en file et leurs octets (lecture légère : rien n'est déchiffré des photos). */
export async function compterFileCapture(userId: string): Promise<Pick<EtatFileCapture, "photosEnFile" | "octetsEnFile">> {
  const legers = await getAllPendingObservations({ sansPhotos: true });
  let photos = 0, octets = 0;
  for (const l of legers) {
    if (l.ownerUserId !== userId || !l.payload.capture) continue;
    photos += l.nbPhotos;
    octets += l.octetsCapture ?? 0;
  }
  return { photosEnFile: photos, octetsEnFile: octets };
}

/** Espace libre du navigateur pour ce site, ou `null` s'il ne le dit pas. */
export async function espaceRestant(): Promise<number | null> {
  try {
    const e = typeof navigator !== "undefined" ? await navigator.storage?.estimate?.() : undefined;
    if (!e || typeof e.quota !== "number" || typeof e.usage !== "number") return null;
    return Math.max(0, e.quota - e.usage);
  } catch {
    return null;
  }
}
