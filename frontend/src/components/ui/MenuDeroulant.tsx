import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import clsx from "clsx";

/**
 * Menu deroulant accessible (bouton de menu, pattern « menu button » de l'APG), sans portail.
 *
 * POURQUOI PAS LE DropdownMenu RADIX DE components/ui
 *
 * Il n'etait utilise nulle part dans l'application avant ce chantier. Sous jsdom (Vitest), choisir un element de ce menu puis
 * demonter l'arbre bloquait le processus de test (boucle synchrone, travailleur tue au bout du delai : constate le 30/11/2026 sur
 * le menu du compte et sur le menu « ⋯ » des pages), ce qui rendait le menu du compte intestable, axe compris. Ce composant fait la
 * meme chose en peu de lignes, sans dependance nouvelle, et se teste.
 *
 * Clavier : Entree, Espace ou fleche bas ouvrent et placent le focus sur le premier element ; fleches haut et bas, Debut et Fin
 * parcourent ; Echap ferme et rend le focus au bouton ; Tab ferme. Un clic hors du menu le ferme.
 */
export interface ElementMenu {
  id: string;
  libelle: ReactNode;
  icone?: LucideIcon;
  onSelect: () => void;
  desactive?: boolean;
  /** Trait de separation AVANT cet element. */
  separe?: boolean;
}

export function MenuDeroulant({
  contenuBouton, classeBouton, titreBouton, libelleBouton, elements, entete, classeElement, largeur = "w-64",
}: {
  contenuBouton: ReactNode;
  classeBouton: string;
  titreBouton?: string;
  /** Nom accessible du bouton, quand son contenu n'en donne pas un. */
  libelleBouton?: string;
  elements: ElementMenu[];
  /** Bloc d'information au-dessus des elements (nom, role) : hors du role « menu », il n'est pas un element. */
  entete?: ReactNode;
  classeElement?: string;
  largeur?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const idBouton = useId();
  const idMenu = useId();
  const bouton = useRef<HTMLButtonElement>(null);
  const conteneur = useRef<HTMLDivElement>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const actifs = elements.map((e, i) => ({ e, i })).filter(({ e }) => !e.desactive).map(({ i }) => i);

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (ev: MouseEvent) => { if (!conteneur.current?.contains(ev.target as Node)) setOuvert(false); };
    document.addEventListener("mousedown", dehors);
    return () => document.removeEventListener("mousedown", dehors);
  }, [ouvert]);

  const focaliser = (i: number | undefined) => { if (i !== undefined) refs.current[i]?.focus(); };
  const ouvrir = (premier: "debut" | "fin" = "debut") => {
    setOuvert(true);
    // Le focus va au premier element une fois le menu rendu.
    setTimeout(() => focaliser(premier === "debut" ? actifs[0] : actifs[actifs.length - 1]), 0);
  };
  const fermer = (rendreFocus = true) => { setOuvert(false); if (rendreFocus) bouton.current?.focus(); };

  const surToucheBouton = (ev: KeyboardEvent<HTMLButtonElement>) => {
    if (ev.key === "ArrowDown" || ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ouvrir("debut"); }
    if (ev.key === "ArrowUp") { ev.preventDefault(); ouvrir("fin"); }
  };
  const surToucheMenu = (ev: KeyboardEvent<HTMLDivElement>) => {
    const courant = refs.current.findIndex((r) => r === document.activeElement);
    const pos = actifs.indexOf(courant);
    if (ev.key === "Escape") { ev.preventDefault(); fermer(); return; }
    if (ev.key === "Tab") { fermer(false); return; }
    const cible = ev.key === "ArrowDown" ? actifs[(pos + 1) % actifs.length]
      : ev.key === "ArrowUp" ? actifs[(pos - 1 + actifs.length) % actifs.length]
        : ev.key === "Home" ? actifs[0]
          : ev.key === "End" ? actifs[actifs.length - 1]
            : undefined;
    if (cible !== undefined) { ev.preventDefault(); focaliser(cible); }
  };

  return (
    <div ref={conteneur} className="relative inline-block">
      <button
        ref={bouton}
        id={idBouton}
        type="button"
        aria-haspopup="menu"
        aria-expanded={ouvert}
        aria-controls={ouvert ? idMenu : undefined}
        aria-label={libelleBouton}
        title={titreBouton}
        className={classeBouton}
        onClick={() => (ouvert ? fermer(false) : ouvrir())}
        onKeyDown={surToucheBouton}
      >
        {contenuBouton}
      </button>
      {ouvert && (
        <div className={clsx("absolute right-0 z-50 mt-1 rounded-md border border-gray-200 bg-white p-1 text-gray-800 shadow-[var(--ombre-2)]", largeur)}>
          {entete && <div className="px-2 py-1.5">{entete}</div>}
          {entete && <div aria-hidden="true" className="-mx-1 my-1 h-px bg-muted" />}
          {/* tabIndex -1 : le menu est focalisable par programme (pattern APG), le focus va a ses elements. */}
          <div id={idMenu} role="menu" aria-labelledby={idBouton} tabIndex={-1} onKeyDown={surToucheMenu}>
            {elements.map((e, i) => {
              const Icone = e.icone;
              return (
                <div key={e.id} role="none">
                  {e.separe && <div role="separator" className="-mx-1 my-1 h-px bg-muted" />}
                  <button
                    ref={(el) => { refs.current[i] = el; }}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    disabled={e.desactive}
                    onClick={() => { fermer(); e.onSelect(); }}
                    className={clsx(
                      "flex w-full min-h-[44px] items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-gray-100 focus:bg-gray-100 disabled:opacity-50 xl:min-h-9",
                      classeElement,
                    )}
                  >
                    {Icone && <Icone className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    {e.libelle}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
