import { Link, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { entreeEspace, libelleOnglet, ongletPourChemin, sousChemin } from "../../lib/navigation";

/**
 * Fil d'Ariane : Espace › Onglet › Fiche (chantier « Simplification de la navigation », section 7.1).
 *
 * Deduit de l'adresse (`ongletPourChemin`) ; la fiche est le titre de la route (`handle.title`) quand l'adresse est SOUS celle de
 * l'onglet (`/inspections/releve/envoyes/:id` -> « Relevé envoyé »). Le dernier element est la page courante (`aria-current`),
 * les precedents sont des liens. Rien n'est affiche hors d'un espace (connexion) ni sur la carte plein ecran, et un niveau qui
 * repete le precedent (« Alertes › Alertes ») est omis.
 */
export function FilAriane({ titrePage }: { titrePage?: string }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const courant = ongletPourChemin(pathname);
  if (!courant || courant.espace.id === "carte") return null;

  const { espace, onglet } = courant;
  const surOnglet = sousChemin(pathname, onglet.to) && (pathname.toLowerCase().replace(/\/+$/, "") || "/") === onglet.to;
  const libelle = libelleOnglet(onglet, user);
  const niveaux: { libelle: string; to?: string }[] = [];
  const entree = entreeEspace(espace, user);
  // L'espace n'est un lien que s'il mene ailleurs que la page courante.
  if (espace.libelle !== libelle) niveaux.push({ libelle: espace.libelle, to: surOnglet && entree === onglet.to ? undefined : entree });
  niveaux.push({ libelle, to: surOnglet ? undefined : onglet.to });
  if (!surOnglet && titrePage && titrePage !== libelle) niveaux.push({ libelle: titrePage });
  if (niveaux.length < 2) return null;

  return (
    <nav aria-label="Fil d'Ariane" className="no-print mb-2 text-sm">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-gray-700">
        {niveaux.map((n, i) => {
          const dernier = i === niveaux.length - 1;
          return (
            <li key={`${i}-${n.libelle}`} className="inline-flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-500" aria-hidden="true" />}
              {dernier || !n.to ? (
                <span aria-current={dernier ? "page" : undefined} className={dernier ? "font-medium text-navy" : undefined}>{n.libelle}</span>
              ) : (
                <Link to={n.to} className="underline-offset-2 hover:text-navy hover:underline">{n.libelle}</Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
