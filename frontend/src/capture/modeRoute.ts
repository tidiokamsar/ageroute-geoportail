/**
 * Mode route (lot G2, contrat 5). Les couleurs sont ici, en un seul endroit, pour que le test de contraste et la feuille de style
 * (`index.css`, classe `.mode-route`) ne divergent pas. NOYAU PUR.
 */
export const COULEURS_MODE_ROUTE = {
  texte: "#000000",
  fond: "#ffffff",
  /** Fond des actions de la barre du pouce. */
  action: "#ffd400",
  bordure: "#000000",
} as const;

/** Hauteur minimale d'une commande en mode route, en pixels CSS. */
export const HAUTEUR_MIN_COMMANDE_PX = 64;
/** Taille minimale du texte en mode route, en pixels CSS. */
export const TAILLE_MIN_TEXTE_PX = 18;
/** Contraste minimal exigé (niveau AAA du texte courant). */
export const CONTRASTE_MIN = 7;

/** Clé du réglage, sous le préfixe du compte (`lib/compteCourant.ts`) : effacée avec les autres réglages du compte. */
export const CLE_MODE_ROUTE = "capture.modeRoute";
export const CLE_PAS_PHOTOS = "capture.pasPhotos";
export const CLE_ENVOI_DIFFERE = "capture.envoiDiffere";
