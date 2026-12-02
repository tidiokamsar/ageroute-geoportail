/**
 * Paramètres de collecte administrés (D-C1-4 « collecte », 01/12/2026 ; contrat G2, 14.2) et réglage « photos en données mobiles »
 * (D-C1-3). Lus au serveur quand le réseau le permet, GARDÉS par compte (préfixe du compte : effacés avec lui) pour servir hors ligne.
 * Jamais lus sur cet appareil : les valeurs du code, identiques au profil DEFAUT du serveur.
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { ecrireStockageLocal, lireStockageLocal } from "./compteCourant";
import { lireValeurs, PARAMETRES_CODE, type ParametresCollecte } from "../capture/parametres";
import { CLE_PHOTOS_DONNEES_MOBILES } from "../capture/reseau";

export const CLE_PARAMETRES_COLLECTE = "collecte.parametres";

/** Les paramètres gardés sur cet appareil pour ce compte, sinon ceux du code. Ne lève jamais. */
export function parametresCollecteLocaux(compteId?: string): ParametresCollecte {
  try {
    const brut = lireStockageLocal(CLE_PARAMETRES_COLLECTE, compteId);
    if (!brut) return PARAMETRES_CODE;
    const p = JSON.parse(brut) as Partial<ParametresCollecte>;
    const valeurs = lireValeurs(p.valeurs);
    if (!valeurs || typeof p.version !== "number") return PARAMETRES_CODE;
    const profil = p.profil === "EXPERIMENTATION_RN1" || p.profil === "PERSONNALISE" ? p.profil : "DEFAUT";
    return { profil, version: p.version, valeurs, source: "SERVEUR", luesLe: typeof p.luesLe === "string" ? p.luesLe : null };
  } catch {
    return PARAMETRES_CODE;
  }
}

/**
 * Relit les paramètres au serveur et les garde. Rend les paramètres gardés (inchangés) si le serveur ne répond pas ou rend un jeu
 * illisible : un échec de lecture ne remet jamais les seuils au défaut du code.
 */
export async function rafraichirParametresCollecte(compteId?: string): Promise<ParametresCollecte> {
  try {
    const { data } = await api.get("/v2/parametres-collecte");
    const valeurs = lireValeurs(data?.parametres?.valeurs);
    if (!valeurs || typeof data?.parametres?.version !== "number") return parametresCollecteLocaux(compteId);
    const p: ParametresCollecte = { profil: data.parametres.profil ?? "DEFAUT", version: data.parametres.version, valeurs, source: "SERVEUR", luesLe: new Date().toISOString() };
    ecrireStockageLocal(CLE_PARAMETRES_COLLECTE, JSON.stringify(p), compteId);
    return p;
  } catch {
    return parametresCollecteLocaux(compteId);
  }
}

/** Les paramètres pour un écran : les gardés tout de suite, puis ceux du serveur s'il répond. */
export function useParametresCollecte(compteId: string | undefined): ParametresCollecte {
  const [p, setP] = useState<ParametresCollecte>(() => parametresCollecteLocaux(compteId));
  useEffect(() => {
    if (!compteId) return undefined;
    let vivant = true;
    setP(parametresCollecteLocaux(compteId));
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      void rafraichirParametresCollecte(compteId).then((r) => { if (vivant) setP(r); });
    }
    return () => { vivant = false; };
  }, [compteId]);
  return p;
}

/** Réglage par compte : envoyer aussi les photos en données mobiles (désactivé par défaut). */
export function photosEnDonneesMobiles(compteId?: string): boolean {
  return lireStockageLocal(CLE_PHOTOS_DONNEES_MOBILES, compteId) === "oui";
}

export function useReglagePhotosMobiles(compteId: string | undefined): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => photosEnDonneesMobiles(compteId));
  useEffect(() => { setV(photosEnDonneesMobiles(compteId)); }, [compteId]);
  const changer = useCallback((nouveau: boolean) => {
    ecrireStockageLocal(CLE_PHOTOS_DONNEES_MOBILES, nouveau ? "oui" : "non", compteId);
    setV(nouveau);
    // Le réseau n'a pas changé, mais la règle oui : la synchronisation reprend les photos retenues.
    if (typeof window !== "undefined") window.dispatchEvent(new Event("bdri:reglage-photos"));
  }, [compteId]);
  return [v, changer];
}
