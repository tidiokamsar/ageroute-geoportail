import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Bell } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { hasModuleAccess } from "../../lib/modules";
import { sousChemin } from "../../lib/navigation";
import { useEnLigne } from "../../lib/terrainHooks";
import { requeteAlertes, nombreAlertes } from "../../lib/requetesNavigation";

/**
 * Cloche des alertes, dans l'en-tete (chantier « Simplification de la navigation », section 4) : « Alertes » quitte le menu.
 *
 * Le compteur reprend la requete de la page Alertes (MEME cle, MEME fonction : `requeteAlertes`), donc le cache est partage
 * et le chiffre est celui que la page affiche. Il n'est demande qu'a un compte qui a le module `alertes` et en ligne ; sinon
 * la cloche reste un lien, sans chiffre. Aucun chiffre n'est invente : en chargement ou en erreur, pas de pastille.
 */
export function ClocheAlertes() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const enLigne = useEnLigne();
  const autorise = !!user && hasModuleAccess(user.modulesAutorises, user.role, "alertes");
  const { data } = useQuery({ ...requeteAlertes, enabled: autorise && enLigne, staleTime: 60_000 });
  if (!autorise) return null;

  const n = data ? nombreAlertes(data) : null;
  const libelle = n === null ? "Alertes" : `Alertes : ${n} en cours`;
  const actif = sousChemin(pathname, "/alertes");
  return (
    <Link
      to="/alertes"
      aria-label={libelle}
      aria-current={actif ? "page" : undefined}
      title={libelle}
      className={clsx(
        "relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md p-2 text-gray-600 transition-colors hover:bg-gray-100 hover:text-navy xl:min-h-0 xl:min-w-0",
        actif && "bg-gray-100 text-navy",
      )}
    >
      <Bell className="h-5 w-5" aria-hidden="true" />
      {n !== null && n > 0 && (
        <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-[1.25rem] rounded-full bg-danger px-1 text-center text-[11px] font-bold leading-5 text-white">
          {n > 99 ? "99+" : n}
        </span>
      )}
    </Link>
  );
}
