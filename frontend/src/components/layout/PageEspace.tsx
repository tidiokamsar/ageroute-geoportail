import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { MoreHorizontal } from "lucide-react";
import { entreeGlossaire } from "../../lib/glossaire";
import { MenuDeroulant } from "../ui/MenuDeroulant";

/**
 * Gabarit de page d'un espace (chantier « Simplification de la navigation », section 7.2). Ordre fixe :
 *   1. titre (h1) et UNE phrase « a quoi sert cet ecran » (par defaut celle du glossaire pour `chemin`) ;
 *   2. une seule action principale (bouton or, a droite), les actions secondaires dans un menu « ⋯ » ;
 *   3. (la barre d'onglets de l'espace est rendue AU-DESSUS par AppLayout, pour toutes les pages : aucune page n'a a la poser) ;
 *   4. les badges d'etat compacts (« Provisoire ») : une mention qui conditionne une decision reste VISIBLE ici ;
 *   5. le contenu ;
 *   6. le bouton « À propos de ces chiffres » (`InfoMethodologie`), qui porte les avertissements methodologiques deplaces.
 *
 * Le gabarit ne charge rien et ne decide rien : il range. Les etats de chargement, de vide et d'erreur restent ceux de la page.
 */
export interface ActionSecondaire {
  libelle: string;
  onSelect: () => void;
  icone?: LucideIcon;
  desactivee?: boolean;
}

export function PageEspace({
  titre, chemin, description, actionPrincipale, actionsSecondaires = [], badges, aPropos, children,
}: {
  titre: string;
  /** Adresse de l'ecran dans le glossaire : sa phrase sert de sous-titre si `description` n'est pas donnee. */
  chemin?: string;
  /** Phrase d'explication ; par defaut, celle du glossaire pour `chemin`. */
  description?: ReactNode;
  actionPrincipale?: ReactNode;
  actionsSecondaires?: ActionSecondaire[];
  badges?: ReactNode;
  aPropos?: ReactNode;
  children: ReactNode;
}) {
  // Pas de lecture de l'adresse ici : le gabarit reste utilisable hors routeur (tests de page isoles).
  const phrase = description ?? (chemin ? entreeGlossaire(chemin)?.description : undefined);
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-xl font-bold text-navy break-words">{titre}</h1>
          {phrase && <p className="mt-1 max-w-3xl text-sm text-gray-700">{phrase}</p>}
        </div>
        {(actionPrincipale || actionsSecondaires.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {actionPrincipale}
            {actionsSecondaires.length > 0 && (
              <MenuDeroulant
                libelleBouton="Autres actions"
                titreBouton="Autres actions"
                classeBouton="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-input bg-white text-navy hover:bg-gray-50 xl:min-h-9 xl:min-w-9"
                contenuBouton={<MoreHorizontal className="h-5 w-5" aria-hidden="true" />}
                largeur="w-56"
                elements={actionsSecondaires.map((a) => ({ id: a.libelle, libelle: a.libelle, icone: a.icone, onSelect: a.onSelect, desactive: a.desactivee }))}
              />
            )}
          </div>
        )}
      </header>
      {badges && <div className="flex flex-wrap items-center gap-2">{badges}</div>}
      {children}
      {aPropos && <div className="pt-2">{aPropos}</div>}
    </div>
  );
}

/** Badge d'etat compact (« Provisoire, non approuvé ») : la mention qui conditionne une decision, toujours visible. */
export function BadgeEtat({ children, ton = "avertissement" }: { children: ReactNode; ton?: "avertissement" | "info" }) {
  return (
    <span
      className={
        ton === "avertissement"
          ? "inline-flex items-center rounded-full border border-amber-300 bg-etat-moyen-fond px-2.5 py-0.5 text-xs font-semibold text-etat-moyen"
          : "inline-flex items-center rounded-full border border-gray-300 bg-gray-50 px-2.5 py-0.5 text-xs font-semibold text-gray-800"
      }
    >
      {children}
    </span>
  );
}
