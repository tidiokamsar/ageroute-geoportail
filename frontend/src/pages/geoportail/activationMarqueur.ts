import type { LeafletEventHandlerFnMap, LeafletKeyboardEvent } from "leaflet";

/**
 * Un marqueur Leaflet 1.9 est un `role="button"` focalisable, mais ce n'est pas un bouton natif : Entrée n'y produit PAS de
 * `click`, Espace non plus. Les deux touches sont branchées ici avec la même action que le clic (revue F2, M3).
 */
export function activerAuClavier(action: () => void): LeafletEventHandlerFnMap {
  return {
    click: () => action(),
    keydown: (e: LeafletKeyboardEvent) => {
      const touche = e.originalEvent;
      if (touche.repeat || (touche.key !== "Enter" && touche.key !== " ")) return;
      touche.preventDefault(); // Espace ferait aussi défiler la page.
      action();
    },
  };
}
