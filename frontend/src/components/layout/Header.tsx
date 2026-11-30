import { useAuth } from "../../lib/auth";
import { GlobalSearch } from "./GlobalSearch";
import { SyncStatusBadge } from "./SyncStatusBadge";
import { ClocheAlertes } from "./ClocheAlertes";
import { MenuUtilisateur } from "./MenuUtilisateur";

/**
 * En-tete : titre, recherche globale, cloche des alertes, etat de la synchronisation, menu du compte.
 *
 * Chantier « Simplification de la navigation » (section 7.1) : les cinq commandes de compte (Session locale, Securite du compte,
 * nom, role, Tous appareils, Deconnexion) sont regroupees dans `MenuUtilisateur` ; les alertes ont leur cloche.
 */
export function Header({ title, onMenuClick }: { title: string; onMenuClick?: () => void }) {
  const { user } = useAuth();

  return (
    // Le titre de page n'est JAMAIS tronque (cahier AD paragraphe 4.2) : la hauteur est un minimum, l'en-tete passe a la
    // ligne plutot que de couper le titre ou de le faire disparaitre quand la place manque (mesure : « Aide a la de... »
    // a 1440 px, titre invisible a 768 et 375 px). La recherche, qui occupait 320 px, passe sur sa propre ligne de md a xl (elle reste disponible) ; les commandes de l'en-tete font 44 px de haut sous xl (cibles tactiles).
    <header className="no-print min-h-16 bg-white border-b border-gray-200 flex flex-wrap items-center justify-between px-4 md:px-6 py-2 gap-x-2 gap-y-1 md:gap-x-4">
      <div className="flex items-center gap-2 min-w-0 flex-1 basis-40">
        <button
          onClick={onMenuClick}
          className="md:hidden p-2 -ml-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-navy hover:bg-gray-100 rounded shrink-0"
          aria-label="Ouvrir le menu"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <h2 className="text-base md:text-lg font-semibold text-navy leading-tight break-words">{title}</h2>
      </div>
      {user && (
        // La recherche reste disponible des md (le tiroir mobile n'a la sienne que sous md). Etroite et sur sa propre ligne (ordre du DOM = ordre visuel)
        // sous xl, pour ne jamais voler la place du titre ; 14 rem a xl, 20 rem a 2xl.
        <div className="hidden md:block md:basis-full xl:basis-auto xl:w-56 2xl:w-80 [&>div]:!w-full">
          <GlobalSearch />
        </div>
      )}
      {user && (
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 md:gap-3">
          <ClocheAlertes />
          <SyncStatusBadge />
          <MenuUtilisateur />
        </div>
      )}
    </header>
  );
}
