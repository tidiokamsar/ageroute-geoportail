import { useRef, type KeyboardEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import { useAuth } from "../../lib/auth";
import { entreeGlossaire } from "../../lib/glossaire";
import { libelleOnglet, ongletPourChemin, ongletsVisibles, sousChemin } from "../../lib/navigation";

/**
 * Barre d'onglets de l'espace courant (chantier « Simplification de la navigation », sections 7.2 et 8).
 *
 * Rendue par `AppLayout` d'apres l'adresse (`ongletPourChemin`) : aucune page n'a a l'afficher elle-meme. Chaque onglet est un
 * LIEN vers une route existante ; l'onglet de la page courante est le plus long prefixe de l'adresse (une fiche reste sur
 * l'onglet de sa liste).
 *
 * Accessibilite (WCAG 2.1 AA, pattern « tabs » de l'APG) : `role="tablist"` / `role="tab"`, `aria-selected`, un seul onglet dans
 * l'ordre de tabulation (tabindex mobile). Fleches gauche/droite, Debut et Fin DEPLACENT le focus ; Entree ouvre l'onglet. C'est
 * l'activation MANUELLE : une fleche ne change jamais de page, donc ne demonte jamais l'ecran en cours (un releve, une saisie).
 * Sur telephone, la barre defile horizontalement, sans deborder de la page. Le soulignement de l'onglet actif est navy et non or : sur
 * fond blanc, l'or ne mesure que 2,03:1, sous les 3:1 qu'exige un indicateur d'etat (WCAG 1.4.11) ; l'or reste celui du menu, sur navy.
 */
export type CompteursOnglets = Partial<Record<string, { texte: string; description: string }>>;

export function EspaceOnglets({ compteurs = {} }: { compteurs?: CompteursOnglets }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const refs = useRef<(HTMLAnchorElement | null)[]>([]);

  const courant = ongletPourChemin(pathname);
  if (!courant || courant.espace.sansOnglets) return null;
  const onglets = ongletsVisibles(courant.espace, user);
  // Un espace a un seul onglet n'a pas besoin de barre : le fil d'Ariane suffit.
  if (onglets.length < 2) return null;

  // L'onglet actif : le plus long prefixe parmi les onglets VISIBLES de l'espace.
  const actif = onglets.filter((o) => sousChemin(pathname, o.to)).sort((a, b) => b.to.length - a.to.length)[0]?.to;

  const surTouche = (e: KeyboardEvent<HTMLAnchorElement>, i: number) => {
    const n = onglets.length;
    const cible = e.key === "ArrowRight" ? (i + 1) % n
      : e.key === "ArrowLeft" ? (i - 1 + n) % n
        : e.key === "Home" ? 0
          : e.key === "End" ? n - 1
            : null;
    if (cible === null) return;
    e.preventDefault();
    refs.current[cible]?.focus();
  };

  // Hors de la page, aucun onglet n'est actif (adresse d'un onglet refuse a ce compte) : le premier recoit alors le focus clavier.
  const indexFocus = Math.max(0, onglets.findIndex((o) => o.to === actif));

  return (
    <div className="no-print -mx-4 mb-4 border-b border-gray-200 px-4 md:-mx-6 md:px-6">
      <div role="tablist" aria-label={`Pages de l'espace ${courant.espace.libelle}`} className="-mb-px flex gap-1 overflow-x-auto">
        {onglets.map((o, i) => {
          const selectionne = o.to === actif;
          const compteur = compteurs[o.to];
          return (
            <Link
              key={o.to}
              ref={(el) => { refs.current[i] = el; }}
              to={o.to}
              role="tab"
              aria-selected={selectionne}
              aria-current={selectionne ? "page" : undefined}
              tabIndex={i === indexFocus ? 0 : -1}
              title={entreeGlossaire(o.to)?.description}
              onKeyDown={(e) => surTouche(e, i)}
              className={clsx(
                "inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm transition-colors",
                selectionne ? "border-navy font-semibold text-navy" : "border-transparent text-gray-700 hover:border-gray-300 hover:text-navy",
              )}
            >
              {libelleOnglet(o, user)}
              {compteur && (
                <span className="rounded-full bg-navy px-2 py-0.5 text-xs font-bold text-white">
                  {compteur.texte}
                  <span className="sr-only"> {compteur.description}</span>
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
