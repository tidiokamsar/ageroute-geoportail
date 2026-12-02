import { useRef, type KeyboardEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import { useAuth } from "../../lib/auth";
import { entreeGlossaire } from "../../lib/glossaire";
import { libelleOnglet, ongletPourChemin, ongletsVisibles, sousChemin } from "../../lib/navigation";

/**
 * Barre d'onglets (pages) de l'espace courant (chantier « Simplification de la navigation », sections 7.2 et 8).
 *
 * Rendue par `AppLayout` d'apres l'adresse (`ongletPourChemin`) : aucune page n'a a l'afficher elle-meme. Chaque onglet est un
 * LIEN vers une route existante ; l'onglet de la page courante est le plus long prefixe de l'adresse (une fiche reste sur
 * l'onglet de sa liste).
 *
 * Accessibilite : une NAVIGATION, pas un jeu d'onglets ARIA (revue m4, 01/12/2026). Chaque element change de PAGE et d'adresse ;
 * le motif « tabs » de l'APG suppose des panneaux (`tabpanel`) dans la meme page et annonce « onglet 2 sur 7 », ce qui promet un
 * changement sur place qui n'a pas lieu. Le cahier (3.7) exige `aria-current="page"` : c'est l'attribut de ce motif. Donc :
 * `<nav aria-label="Pages de l'espace ...">`, une liste de liens, `aria-current="page"` sur la page courante. Chaque lien est
 * dans l'ordre de tabulation (Tab) et s'ouvre par Entree, comme tout lien. En plus, fleches gauche/droite, Debut et Fin deplacent
 * le focus d'un lien a l'autre (critere de l'etape 2) ; une fleche ne change jamais de page, donc ne demonte jamais l'ecran en cours.
 * La touche Espace n'ouvre pas un lien (comportement natif des navigateurs) : elle n'est pas attendue hors du motif « tabs ».
 *
 * Sur telephone, la barre defile horizontalement, sans deborder de la page. Le conteneur defilant a une marge interieure de 4 px :
 * l'anneau de focus global (2 px, decale de 2 px) n'est pas rogne par `overflow-x-auto`. Le soulignement de la page active est
 * navy et non or : sur fond blanc, l'or ne mesure que 2,03:1, sous les 3:1 qu'exige un indicateur d'etat (WCAG 1.4.11).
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

  return (
    <div className="no-print -mx-4 mb-4 border-b border-gray-200 px-4 md:-mx-6 md:px-6">
      <nav aria-label={`Pages de l'espace ${courant.espace.libelle}`}>
      <ul className="-mb-px flex gap-1 overflow-x-auto p-1 pb-0">
        {onglets.map((o, i) => {
          const selectionne = o.to === actif;
          const compteur = compteurs[o.to];
          return (
            <li key={o.to} className="shrink-0 pb-1">
            <Link
              ref={(el) => { refs.current[i] = el; }}
              to={o.to}
              aria-current={selectionne ? "page" : undefined}
              title={entreeGlossaire(o.to)?.description}
              onKeyDown={(e) => surTouche(e, i)}
              className={clsx(
                "inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm transition-colors",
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
            </li>
          );
        })}
      </ul>
      </nav>
    </div>
  );
}
