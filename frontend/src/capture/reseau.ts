/**
 * Envoi des photos selon le réseau (décision D-C1-3 « collecte » de l'utilisateur, 01/12/2026 ; contrat G2, 14.4). NOYAU PUR.
 *
 * Seul `navigator.connection.type` dit le TRANSPORT : `wifi` et `ethernet` permettent l'envoi des photos. `effectiveType` mesure un
 * débit (2g, 3g, 4g), pas un transport : il n'est pas lu. Tout autre type, ou l'absence de l'API (iPhone, Firefox, la plupart des postes de
 * bureau), vaut « pas Wi-Fi » : prudence. Le réglage par compte « photos en données mobiles » est la seule issue, y compris pour le bouton
 * « Synchroniser ».
 */

export type RaisonAttentePhotos = "DONNEES_MOBILES" | "RESEAU_INCONNU";
export type PolitiquePhotos = { permis: true } | { permis: false; raison: RaisonAttentePhotos };

/** Types de transport qui permettent l'envoi des photos sans réglage. */
export const TYPES_SANS_FORFAIT = ["wifi", "ethernet"] as const;
/** Types qui désignent clairement un réseau mobile ou partagé (le reste est « inconnu »). */
const TYPES_MOBILES = ["cellular", "bluetooth", "wimax"];

export function politiqueEnvoiPhotos(connexion: { type?: unknown } | null | undefined, photosEnDonneesMobiles: boolean): PolitiquePhotos {
  const type = typeof connexion?.type === "string" ? connexion.type : null;
  if (type !== null && (TYPES_SANS_FORFAIT as readonly string[]).includes(type)) return { permis: true };
  if (photosEnDonneesMobiles) return { permis: true };
  return { permis: false, raison: type !== null && TYPES_MOBILES.includes(type) ? "DONNEES_MOBILES" : "RESEAU_INCONNU" };
}

export function messageAttentePhotos(raison: RaisonAttentePhotos): string {
  return raison === "DONNEES_MOBILES"
    ? "Réseau mobile : les photos attendent le Wi-Fi (les observations, elles, partent). Vous pouvez autoriser l'envoi des photos en données mobiles."
    : "Type de réseau inconnu sur cet appareil : par prudence, les photos attendent le Wi-Fi (les observations, elles, partent). Si vous êtes en Wi-Fi ou acceptez les données mobiles, autorisez l'envoi des photos sur tout réseau.";
}

/** Clé du réglage, sous le préfixe du compte (`lib/compteCourant.ts`) : effacée avec les autres réglages du compte. */
export const CLE_PHOTOS_DONNEES_MOBILES = "collecte.photosDonneesMobiles";
