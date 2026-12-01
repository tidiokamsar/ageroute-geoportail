/**
 * Plafonds de la capture sur le téléphone (lot G2, contrat 3.5 et 6.1). NOYAU PUR.
 *
 * Rien n'est jamais supprimé pour faire de la place : quand un plafond est atteint, la capture AUTOMATIQUE s'arrête et l'écran le dit.
 * Les saisies faites à la main ne sont jamais bloquées par ces plafonds.
 */

/** Photos automatiques en file sur l'appareil (lots fermés et lot ouvert). */
export const PLAFOND_PHOTOS_AUTO = 400;
export const PLAFOND_OCTETS_AUTO = 120 * 1024 * 1024;
/** Espace libre minimal du navigateur (quota moins usage) pour continuer à capturer. */
export const MARGE_ESPACE_OCTETS = 50 * 1024 * 1024;
/** Photos par lot : un lot est une observation, le serveur en accepte 30 médias. */
export const PHOTOS_PAR_LOT = 10;

export interface EtatFileCapture {
  photosEnFile: number;
  octetsEnFile: number;
  /** Quota moins usage du navigateur, ou `null` quand le navigateur ne le dit pas (on ne suppose rien). */
  espaceRestantOctets: number | null;
}

export type MotifPlafond = "PHOTOS" | "OCTETS" | "ESPACE";
export type VerdictPlafond = { ok: true } | { ok: false; motif: MotifPlafond; message: string };

const mo = (o: number) => Math.round(o / (1024 * 1024));

/** Peut-on prendre une photo automatique de plus ? Une photo de plus est comptée AVANT d'être prise. */
export function verdictPlafond(e: EtatFileCapture): VerdictPlafond {
  if (e.photosEnFile >= PLAFOND_PHOTOS_AUTO) {
    return { ok: false, motif: "PHOTOS", message: `${e.photosEnFile} photos automatiques attendent l'envoi sur ce téléphone (plafond : ${PLAFOND_PHOTOS_AUTO}). La capture automatique est arrêtée ; rien n'est effacé. Envoyez-les (bouton « Synchroniser », en Wi-Fi de préférence) puis relancez la capture.` };
  }
  if (e.octetsEnFile >= PLAFOND_OCTETS_AUTO) {
    return { ok: false, motif: "OCTETS", message: `Les photos automatiques en attente occupent ${mo(e.octetsEnFile)} Mo (plafond : ${mo(PLAFOND_OCTETS_AUTO)} Mo). La capture automatique est arrêtée ; rien n'est effacé. Envoyez-les puis relancez la capture.` };
  }
  if (e.espaceRestantOctets !== null && e.espaceRestantOctets < MARGE_ESPACE_OCTETS) {
    return { ok: false, motif: "ESPACE", message: `Il reste moins de ${mo(MARGE_ESPACE_OCTETS)} Mo libres pour ce site sur le téléphone. La capture automatique est arrêtée pour garder la place des saisies ; rien n'est effacé.` };
  }
  return { ok: true };
}

export type MotifFermetureLot = "PLEIN" | "TRONCON_CHANGE" | "RATTACHEMENT_PERDU";

/**
 * Faut-il fermer le lot ouvert avant d'y ajouter la photo suivante ? Un lot ne porte qu'UN tronçon (une observation n'en porte qu'un) :
 * il est fermé quand le tronçon désigné change ou disparaît, et quand il est plein.
 */
export function motifFermetureLot(lot: { nbPhotos: number; tronconId: string | null }, courant: { tronconId: string | null }): MotifFermetureLot | null {
  if (lot.nbPhotos >= PHOTOS_PAR_LOT) return "PLEIN";
  if (lot.tronconId !== null && courant.tronconId === null) return "RATTACHEMENT_PERDU";
  if (lot.tronconId !== courant.tronconId) return "TRONCON_CHANGE";
  return null;
}

/**
 * Peut-on capturer à cette position ? Il faut un lieu que le serveur saura ranger : un tronçon désigné par le bandeau (le lot porte
 * son rattachement), ou une mission liée à la session (la région vient de la mission). Sinon le lot d'un compte régional serait refusé
 * (`REGION_INCONNUE`, contrat G1, 6.2) et s'empilerait sur le téléphone.
 */
export function lieuCapturable(lieu: { tronconId: string | null; missionId: string | null }): boolean {
  return lieu.tronconId !== null || (lieu.missionId !== null && lieu.missionId !== "");
}

/** Note vocale (contrat 6.1). */
export const NOTE_DUREE_MAX_MS = 120_000;
export const NOTE_DUREE_MIN_MS = 1_000;
export const NOTE_TAILLE_MAX_OCTETS = 5 * 1024 * 1024;
export const NOTE_DEBIT_BPS = 32_000;
/** Formats essayés, dans cet ordre. Le serveur accepte les mêmes (paramètres `;codecs=` ignorés). */
export const FORMATS_NOTE = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/aac"] as const;

/** Le premier format que le navigateur sait enregistrer, ou `null` (l'écran dit alors que la note vocale n'est pas possible). */
export function choisirFormatNote(estSupporte: (type: string) => boolean): string | null {
  for (const f of FORMATS_NOTE) if (estSupporte(f)) return f;
  return null;
}

/** Extension du nom de fichier envoyé (le serveur fixe la sienne, celle-ci ne sert qu'à l'affichage et au navigateur). */
export function extensionNote(type: string): string {
  const nu = type.split(";")[0].trim().toLowerCase();
  return nu === "audio/ogg" ? "ogg" : nu === "audio/mp4" ? "m4a" : nu === "audio/aac" ? "aac" : nu === "audio/mpeg" ? "mp3" : "webm";
}

export type VerdictNote = { ok: true } | { ok: false; message: string };

/** Une note trop courte n'est pas gardée ; trop grosse, elle serait refusée par le serveur au retour du réseau, trop tard. */
export function verdictNote(n: { octets: number; dureeMs: number }): VerdictNote {
  if (n.octets === 0 || n.dureeMs < NOTE_DUREE_MIN_MS) return { ok: false, message: "Note vocale trop courte (moins d'une seconde) : elle n'est pas gardée." };
  if (n.octets > NOTE_TAILLE_MAX_OCTETS) return { ok: false, message: "La note vocale dépasse 5 Mo : elle ne serait pas acceptée par le serveur. Enregistrez une note plus courte." };
  return { ok: true };
}

/**
 * Image uniforme : la caméra n'était pas prête, ou l'objectif était masqué. Tous les échantillons de pixels (RVBA) sont égaux à
 * `tolerance` près. Une image sombre mais texturée (la nuit) n'est pas uniforme et reste gardée.
 */
export function imageUniforme(pixels: ArrayLike<number>, tolerance = 2): boolean {
  if (pixels.length < 4) return true;
  const r0 = pixels[0], g0 = pixels[1], b0 = pixels[2];
  for (let i = 4; i + 2 < pixels.length; i += 4) {
    if (Math.abs(pixels[i] - r0) > tolerance || Math.abs(pixels[i + 1] - g0) > tolerance || Math.abs(pixels[i + 2] - b0) > tolerance) return false;
  }
  return true;
}

/** Dimensions de l'image enregistrée : plus grand côté au plus `max` pixels, proportions gardées, jamais agrandie. */
export function dimensionsReduites(largeur: number, hauteur: number, max = 1280): { largeur: number; hauteur: number } {
  if (largeur <= 0 || hauteur <= 0) return { largeur: 0, hauteur: 0 };
  const k = Math.min(1, max / Math.max(largeur, hauteur));
  return { largeur: Math.round(largeur * k), hauteur: Math.round(hauteur * k) };
}
