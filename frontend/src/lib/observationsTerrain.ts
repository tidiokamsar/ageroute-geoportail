import {
  GRAVITES_OBSERVATION,
  TYPES_OBSERVATION,
  addPendingObservation,
  type GraviteObservation,
  type PendingObservation,
  type RattachementLocal,
  type TypeObservation,
} from "./offlineDb";
import { refreshPendingCount, syncPendingOfflineData } from "./offlineSync";

/**
 * Saisie d'une observation de terrain dans la file locale.
 *
 * CE FICHIER NE DECIDE RIEN DU PROTOCOLE
 *
 * Les champs, leurs bornes et les valeurs de `type` et `gravite` sont ceux du schema serveur
 * (`backend/src/field/observation-sync-payload.ts`, `creationObservation`), qui est STRICT : une cle de plus
 * ou une valeur hors liste fait refuser l'operation en entier, definitivement. On valide donc ici ce que le
 * serveur validera, pour que l'agent l'apprenne sur le terrain et non au retour du reseau, quand il ne
 * pourra plus corriger. Si le schema serveur change, ce fichier change avec lui.
 *
 * Auteur, statut, version et validation ne sont JAMAIS envoyes : le serveur les pose. Une observation sortie
 * du terrain est une PROPOSITION (`PROPOSEE`), pas une donnee officielle.
 */

export const LIBELLES_TYPE: Record<TypeObservation, string> = {
  DEGRADATION: "Dégradation",
  CHAUSSEE: "Chaussée",
  ASSAINISSEMENT: "Assainissement",
  SIGNALISATION: "Signalisation",
  OUVRAGE: "Ouvrage",
  SECURITE: "Sécurité",
  TRAFIC: "Trafic",
  ENVIRONNEMENT: "Environnement",
  CHANTIER: "Chantier",
  INCIDENT: "Incident",
  AUTRE: "Autre",
};

export const LIBELLES_GRAVITE: Record<GraviteObservation, string> = {
  FAIBLE: "Faible",
  MOYENNE: "Moyenne",
  FORTE: "Forte",
};

/** Limites du serveur (`upload-photo.middleware.ts` : 8 Mio, JPEG PNG WebP) et plafond retenu par observation pour le terrain. */
export const PHOTO_TAILLE_MAX_OCTETS = 8 * 1024 * 1024;
export const PHOTO_TYPES_ACCEPTES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTOS_MAX_PAR_OBSERVATION = 5;

export interface PhotoSaisie {
  name: string;
  blob: Blob;
  capturedA: string;
  lat?: number;
  lon?: number;
  precisionM?: number;
  /** Cap de déplacement au moment de la prise ; absent quand le GPS n'en donne pas. */
  cap?: number;
  /** Lot G2 : `AUDIO` pour une note vocale (même liste, même plafond de cinq médias, envoi par `/audio`). */
  nature?: "PHOTO" | "AUDIO";
  dureeMs?: number;
  /** Lot G2 : photo automatique. */
  auto?: boolean;
}

/** Lot G2 : types de note vocale acceptés par le serveur (paramètres `;codecs=` ignorés) et taille maximale. */
export const AUDIO_TYPES_ACCEPTES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/aac", "audio/mpeg"] as const;
export const AUDIO_TAILLE_MAX_OCTETS = 5 * 1024 * 1024;

/** Dit pourquoi une note vocale ne sera pas acceptée, AVANT qu'on la garde. */
export function motifRefusAudio(note: { name: string; blob: Blob }): string | null {
  const type = note.blob.type.split(";")[0].trim().toLowerCase();
  if (!(AUDIO_TYPES_ACCEPTES as readonly string[]).includes(type)) return `${note.name} : format de note vocale non accepté (WebM, Ogg, MP4, AAC ou MP3).`;
  if (note.blob.size > AUDIO_TAILLE_MAX_OCTETS) return `${note.name} : la note vocale dépasse 5 Mo.`;
  if (note.blob.size === 0) return `${note.name} : la note vocale est vide.`;
  return null;
}

/** Dit pourquoi une photo ne sera pas acceptee, AVANT qu'on la garde : le serveur la refuserait au retour du reseau, trop tard. */
export function motifRefusPhoto(photo: { name: string; blob: Blob }): string | null {
  if (!(PHOTO_TYPES_ACCEPTES as readonly string[]).includes(photo.blob.type)) return `${photo.name} : seuls les formats JPG, PNG et WebP sont acceptés.`;
  if (photo.blob.size > PHOTO_TAILLE_MAX_OCTETS) return `${photo.name} : la taille maximale est de 8 Mo (réduire la résolution de l'appareil photo).`;
  if (photo.blob.size === 0) return `${photo.name} : le fichier est vide.`;
  return null;
}

export interface SaisieObservation {
  type: string;
  gravite?: string;
  description?: string;
  lat?: number | null;
  lon?: number | null;
  precisionM?: number | null;
  tronconId?: string;
  /** Lot G2 : constat sur un ouvrage du pack (ouvrage à l'approche). */
  ouvrageId?: string;
  missionId?: string;
  photos?: PhotoSaisie[];
  /**
   * Lot G1 : rattachement posé depuis le bandeau « Vous êtes sur... ». Le tronçon du bloc DEVIENT celui de l'observation (les deux ne
   * peuvent pas diverger) et la position est alors obligatoire : le serveur rejoue l'appariement sur elle.
   */
  rattachement?: RattachementLocal | null;
  /**
   * Lot G2 : l'observation n'est que le porteur d'un lot de photos automatiques (aucun constat). Type AUTRE, sans gravité : le serveur
   * refuse tout autre cas.
   */
  capture?: { nature: "PHOTOS_AUTO" } | null;
}

export type ResultatConstruction =
  | { ok: true; observation: PendingObservation }
  | { ok: false; erreurs: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * UUID v4. `crypto.randomUUID` n'existe qu'en contexte securise (HTTPS) : sur une page servie autrement,
 * l'appel leve. Le repli garde la saisie possible plutot que de la refuser, et reste un v4 valide pour le
 * serveur (`z.string().uuid()`).
 */
export function nouvelIdentifiant(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const octets = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(octets);
  else for (let i = 0; i < 16; i++) octets[i] = Math.floor(Math.random() * 256);
  octets[6] = (octets[6] & 0x0f) | 0x40;
  octets[8] = (octets[8] & 0x3f) | 0x80;
  const hex = [...octets].map((o) => o.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function estUuid(valeur: string): boolean {
  return UUID.test(valeur);
}

const fini = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Le bloc `rattachement` tel que le serveur l'accepte : son schéma est STRICT et borné. Une valeur hors bornes ou non finie est OMISE
 * plutôt qu'envoyée (elle ferait refuser toute l'observation, définitivement) ; l'origine et le tronçon, eux, sont toujours présents.
 */
export function nettoyerRattachement(r: RattachementLocal): RattachementLocal {
  const sortie: RattachementLocal = { origine: r.origine, tronconId: r.tronconId };
  if (fini(r.abscisseM) && r.abscisseM >= 0) sortie.abscisseM = Math.round(r.abscisseM * 10) / 10;
  if (fini(r.distanceM) && r.distanceM >= 0) sortie.distanceM = Math.round(r.distanceM * 10) / 10;
  if (fini(r.confiance) && r.confiance >= 0 && r.confiance <= 1) sortie.confiance = r.confiance;
  if (r.capDeg === null || (fini(r.capDeg) && r.capDeg >= 0 && r.capDeg <= 360)) sortie.capDeg = r.capDeg;
  if (r.vitesseKmH === null) sortie.vitesseKmH = null;
  else if (fini(r.vitesseKmH) && r.vitesseKmH >= 0 && r.vitesseKmH <= 1000) sortie.vitesseKmH = Math.round(r.vitesseKmH * 10) / 10;
  if (r.tronconPrecedentId === null || (typeof r.tronconPrecedentId === "string" && r.tronconPrecedentId.length > 0 && r.tronconPrecedentId.length <= 128)) sortie.tronconPrecedentId = r.tronconPrecedentId;
  if (r.pack && Number.isInteger(r.pack.version) && r.pack.version >= 1 && typeof r.pack.empreinte === "string" && r.pack.empreinte.length > 0 && r.pack.empreinte.length <= 128) {
    sortie.pack = { version: r.pack.version, empreinte: r.pack.empreinte };
  }
  return sortie;
}

/**
 * Construit l'observation locale, ou dit ce qui manque. N'ecrit rien.
 *
 * `maintenant` est injectable : la date du CONSTAT est celle de la saisie, et un test doit pouvoir la figer.
 */
export function construireObservation(
  saisie: SaisieObservation,
  contexte: { userId: string; maintenant?: Date; identifiant?: string },
): ResultatConstruction {
  const erreurs: string[] = [];
  const type = TYPES_OBSERVATION.find((t) => t === saisie.type);
  if (!type) erreurs.push("Choisissez le type d'observation.");

  let gravite: GraviteObservation | undefined;
  if (saisie.gravite) {
    gravite = GRAVITES_OBSERVATION.find((g) => g === saisie.gravite);
    if (!gravite) erreurs.push("La gravité choisie n'existe pas.");
  }

  const description = saisie.description?.trim() ?? "";
  if (description.length > 5000) erreurs.push("La description dépasse 5 000 caractères.");

  const { lat, lon, precisionM } = saisie;
  const aLat = lat !== undefined && lat !== null;
  const aLon = lon !== undefined && lon !== null;
  if (aLat !== aLon) erreurs.push("La latitude et la longitude vont ensemble : renseignez les deux ou aucune.");
  if (aLat && (!Number.isFinite(lat) || lat < -90 || lat > 90)) erreurs.push("La latitude doit être comprise entre -90 et 90.");
  if (aLon && (!Number.isFinite(lon) || lon < -180 || lon > 180)) erreurs.push("La longitude doit être comprise entre -180 et 180.");
  if (precisionM !== undefined && precisionM !== null && (!Number.isFinite(precisionM) || precisionM < 0 || precisionM > 100_000)) {
    erreurs.push("La précision doit être un nombre de mètres positif.");
  }
  if (saisie.tronconId && saisie.tronconId.length > 128) erreurs.push("L'identifiant du tronçon est trop long.");
  if (saisie.ouvrageId !== undefined && (saisie.ouvrageId.length === 0 || saisie.ouvrageId.length > 128)) erreurs.push("L'identifiant de l'ouvrage n'est pas valide.");
  const rattachement = saisie.rattachement ?? null;
  if (rattachement) {
    if (saisie.tronconId && saisie.tronconId !== rattachement.tronconId) erreurs.push("Le tronçon de l'observation et celui du rattachement diffèrent.");
    // Jamais le tronçon sans la position quand le rattachement vient du GPS : le serveur n'aurait rien à vérifier.
    if (!aLat || !aLon) erreurs.push("Un rattachement fait par le téléphone exige la position GPS.");
  }
  if (saisie.missionId && !estUuid(saisie.missionId)) erreurs.push("L'identifiant de mission n'est pas valide.");

  const capture = saisie.capture ?? null;
  if (capture) {
    // Une photo n'est jamais un constat : un lot de photos automatiques ne porte ni type qualifié ni gravité.
    if (saisie.type !== "AUTRE") erreurs.push("Un lot de photos automatiques est de type « Autre » : ce n'est pas un constat.");
    if (saisie.gravite) erreurs.push("Un lot de photos automatiques n'a pas de gravité : ce n'est pas un constat.");
  }

  const photos = saisie.photos ?? [];
  if (photos.length > PHOTOS_MAX_PAR_OBSERVATION) erreurs.push(`Cinq photos au maximum (note vocale comprise) peuvent être jointes à une observation.`);
  for (const p of photos) {
    const motif = p.nature === "AUDIO" ? motifRefusAudio(p) : motifRefusPhoto(p);
    if (motif) erreurs.push(motif);
    if ((p.lat === undefined) !== (p.lon === undefined)) erreurs.push(`${p.name} : la position d'une photo va par paire (latitude et longitude).`);
  }

  if (!description && !aLat && !saisie.tronconId && !saisie.ouvrageId && !rattachement) {
    erreurs.push("Décrivez l'observation, ou localisez-la (position GPS ou tronçon) : une observation sans rien ne se retrouve pas.");
  }
  if (erreurs.length > 0 || !type) return { ok: false, erreurs };

  const identifiant = contexte.identifiant ?? nouvelIdentifiant();
  const maintenant = contexte.maintenant ?? new Date();
  // Aucune cle n'est emise sans valeur : le schema serveur est strict, mais une cle absente vaut mieux qu'un
  // `undefined` que JSON.stringify omettrait de toute facon, et que le test d'egalite verrait differemment.
  const payload: PendingObservation["payload"] = { type, observeA: maintenant.toISOString() };
  if (gravite) payload.gravite = gravite;
  if (description) payload.description = description;
  if (aLat && aLon) { payload.lat = lat; payload.lon = lon; }
  if (precisionM !== undefined && precisionM !== null) payload.precisionM = precisionM;
  if (saisie.tronconId) payload.tronconId = saisie.tronconId;
  if (saisie.ouvrageId) payload.ouvrageId = saisie.ouvrageId;
  if (rattachement) {
    payload.tronconId = rattachement.tronconId;
    payload.rattachement = nettoyerRattachement(rattachement);
  }
  if (saisie.missionId) payload.missionId = saisie.missionId;
  if (capture) payload.capture = { nature: capture.nature };

  return {
    ok: true,
    observation: {
      localId: identifiant,
      ownerUserId: contexte.userId,
      payload,
      // Les photos ne sont PAS dans le payload (schema serveur strict) : elles partent apres l'observation.
      ...(photos.length > 0 ? { photos: photos.map((p) => ({ ...p })) } : {}),
      createdAt: maintenant.toISOString(),
      status: "pending",
    },
  };
}

/**
 * Met l'observation en file locale, PUIS tente la remontee. L'ordre compte : la saisie est durable avant
 * tout envoi, un reseau qui tombe a la ligne suivante ne la perd pas.
 */
export async function enregistrerObservation(
  saisie: SaisieObservation,
  userId: string,
): Promise<ResultatConstruction> {
  const construit = construireObservation(saisie, { userId });
  if (!construit.ok) return construit;
  await addPendingObservation(construit.observation);
  // La saisie est ECRITE a ce stade. Le rafraichissement du badge peut lever une erreur typee (coffre verrouille entre
  // temps) : elle ne doit pas faire croire que la saisie est perdue.
  try { await refreshPendingCount(); } catch { /* le badge se mettra a jour a la prochaine lecture */ }
  if (navigator.onLine) void syncPendingOfflineData();
  return construit;
}

/** Le statut d'une saisie locale, en mots que l'agent comprend, et l'action qui lui revient. */
export function libelleStatutObservation(o: Pick<PendingObservation, "status" | "refusDefinitif">): { libelle: string; action: string } {
  switch (o.status) {
    case "conflit":
      return { libelle: "En conflit", action: "Un responsable doit trancher. Rien à refaire : votre saisie est conservée." };
    case "abandonnee":
      return {
        libelle: o.refusDefinitif ? "Refusée" : "Abandonnée",
        action: "Plus retentée automatiquement. Lisez le motif ; vous pouvez la relancer après correction.",
      };
    case "refus_droits":
      // Quarantaine d'un refus de DROITS (offlineSync.ts, SESSION-HORS-LIGNE-SERVEUR.md 2.3). Ni « en attente d'envoi » (elle ne part
      // pas toute seule : la synchronisation l'ignore), ni « abandonnee » (aucun bouton « Relancer » : un renvoi se fait par le panneau
      // des saisies refusees, qui dit la cause). La cause precise est dans `errorMessage` de la saisie.
      return {
        libelle: "Refusée : droits modifiés",
        action: "Elle ne part pas toute seule et reste conservée sur ce téléphone. Contactez votre responsable ; une fois vos droits rendus, renvoyez-la depuis « Saisies refusées : droits modifiés ».",
      };
    case "error":
      return { libelle: "Erreur, nouvel essai prévu", action: "Un nouvel envoi sera tenté au prochain retour du réseau." };
    default:
      // « tenté » et non « partira » : la synchronisation peut etre arretee (appareil retire, compte inactif) ou le serveur refuser.
      return { libelle: "En attente d'envoi", action: "Son envoi sera tenté dès que le réseau le permet." };
  }
}
