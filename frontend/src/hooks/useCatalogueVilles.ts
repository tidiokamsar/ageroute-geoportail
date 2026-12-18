import { useEffect, useState } from "react";
import { chargerCatalogueVilles, VILLES, type CatalogueVilles, type Ville } from "../lib/villes";

/** Catalogue OSM local : chargé une fois et conservé en mémoire pendant la session. */
export function useCatalogueVilles(enabled = true): CatalogueVilles {
  const [catalogue, setCatalogue] = useState<CatalogueVilles>({ localites: VILLES, manifeste: null });

  useEffect(() => {
    if (!enabled) return;
    let actif = true;
    void chargerCatalogueVilles().then((charge) => {
      if (actif) setCatalogue(charge);
    });
    return () => { actif = false; };
  }, [enabled]);

  return catalogue;
}

/** Recherche partagée pour les sélecteurs de ville et de localité. */
export function useLocalites(): Ville[] {
  return useCatalogueVilles().localites;
}