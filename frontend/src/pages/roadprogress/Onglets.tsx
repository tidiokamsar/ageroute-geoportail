import { useRef } from "react";

/**
 * Onglets de la fiche projet (§6.1), sans dependance nouvelle : role="tablist" avec tabindex deplacement
 * (roving tabindex), selection au clic ET aux fleches / Debut / Fin, panneau announce par aria-labelledby.
 * L'onglet actif vit dans l'ADRESSE (§5.4 : le contexte de navigation se conserve).
 */
export function Onglets<T extends string>({ onglets, actif, onChoisir, etiquette }: {
  onglets: readonly { cle: T; libelle: string }[];
  actif: T;
  onChoisir: (cle: T) => void;
  etiquette: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const clavier = (e: React.KeyboardEvent, i: number) => {
    let cible: number | null = null;
    if (e.key === "ArrowLeft") cible = (i - 1 + onglets.length) % onglets.length;
    else if (e.key === "ArrowRight") cible = (i + 1) % onglets.length;
    else if (e.key === "Home") cible = 0;
    else if (e.key === "End") cible = onglets.length - 1;
    if (cible === null) return;
    e.preventDefault();
    onChoisir(onglets[cible].cle);
    refs.current[cible]?.focus();
  };
  return (
    <div role="tablist" aria-label={etiquette} className="flex flex-wrap gap-1 border-b border-gray-200 pb-1">
      {onglets.map((o, i) => (
        <button
          key={o.cle}
          ref={(el) => { refs.current[i] = el; }}
          role="tab"
          id={`rp-onglet-${o.cle}`}
          aria-selected={actif === o.cle}
          aria-controls={`rp-panneau-${o.cle}`}
          tabIndex={actif === o.cle ? 0 : -1}
          onClick={() => onChoisir(o.cle)}
          onKeyDown={(e) => clavier(e, i)}
          className={`min-h-11 rounded px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 ${actif === o.cle ? "bg-navy font-semibold text-white" : "text-gray-800 hover:bg-gray-100"}`}
        >
          {o.libelle}
        </button>
      ))}
    </div>
  );
}

/** Panneau d'un onglet. Rendu seulement quand il est actif : la galerie de medias ne telecharge aucun blob cache. */
export function PanneauOnglet({ cle, actif, children }: { cle: string; actif: string; children: React.ReactNode }) {
  if (actif !== cle) return null;
  return (
    <div role="tabpanel" id={`rp-panneau-${cle}`} aria-labelledby={`rp-onglet-${cle}`} tabIndex={0} className="mt-2">
      {children}
    </div>
  );
}
