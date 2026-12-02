import { useState } from "react";
import { Outlet, useMatches, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { EspaceOnglets } from "./EspaceOnglets";
import { FilAriane } from "./FilAriane";
import { useCompteursAValider } from "./useCompteursAValider";
import { modeTerrainDisponible } from "../../lib/navigation";
import { useAuth } from "../../lib/auth";
import { routeDisponibleHorsLigne, useSessionLocaleOptionnelle } from "../../session/useSessionLocale";
import { BandeauSession } from "../session/BandeauSession";
import { BandeauSynchronisation } from "../session/BandeauSynchronisation";
import { IndisponibleHorsLigne } from "../session/IndisponibleHorsLigne";
import { configurerUtilisateurSync, refreshPendingCount, syncPendingOfflineData } from "../../lib/offlineSync";

export function AppLayout() {
  const matches = useMatches();
  const current = matches[matches.length - 1] as { handle?: { title?: string } } | undefined;
  const title = current?.handle?.title ?? "BDRI";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const { user } = useAuth();
  // Hors ligne, seules les routes qui utilisent la file locale fonctionnent : les autres disent qu il faut le reseau.
  const horsLigne = useSessionLocaleOptionnelle()?.session.horsLigne === true;
  const indisponible = horsLigne && !routeDisponibleHorsLigne(location.pathname);

  const navigate = useNavigate();
  const compteurs = useCompteursAValider();

  // Arrivee apres connexion (section 6 du cahier) : un INSPECTEUR qui a les ecrans de terrain arrive sur l'accueil du mode terrain.
  // La redirection ne joue QUE sur l'arrivee marquee par la page de connexion (`apresConnexion`) : ouvrir « / » volontairement
  // (logo, lien, rechargement) reste toujours possible. `replace` : le retour arriere ne ramene pas sur « / ».
  // Tant que la redirection est en attente, la page « / » n'est PAS rendue (revue m1) : le tableau de bord ne se monte pas et ne
  // lance pas ses requetes pour rien. Ce cas n'existe qu'a l'arrivee sur « / » : aucun releve ne peut etre en cours.
  const apresConnexion = (location.state as { apresConnexion?: boolean } | null)?.apresConnexion === true;
  const arriveeTerrain = apresConnexion && location.pathname === "/" && user?.role === "INSPECTEUR" && modeTerrainDisponible(user);
  useEffect(() => {
    if (arriveeTerrain) navigate("/terrain", { replace: true });
  }, [arriveeTerrain, navigate]);

  // Ferme le tiroir mobile a chaque changement de page (l'utilisateur a navigue).
  useEffect(() => setSidebarOpen(false), [location.pathname]);

  useEffect(() => {
    configurerUtilisateurSync(user?.id ?? null);
    if (user) void refreshPendingCount().then(() => syncPendingOfflineData());
    return () => configurerUtilisateurSync(null);
  }, [user?.id]);

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} compteurs={{ "a-valider": compteurs.espace }} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header title={title} onMenuClick={() => setSidebarOpen(true)} />
        <BandeauSession />
        <BandeauSynchronisation />
        <main className="flex-1 overflow-y-auto bg-gray-50 p-4 md:p-6">
          {/* Fil d'Ariane et onglets de l'espace : FRERES de la page, au-dessus d'elle, jamais un conteneur conditionnel autour.
              La position de <Outlet /> ne depend ni de l'espace ni du repli du menu : changer d'onglet ou replier le menu ne
              demonte jamais la page (un releve de roulage en cours continue). */}
          <FilAriane titrePage={title} />
          <EspaceOnglets compteurs={compteurs.onglets} />
          {indisponible ? <IndisponibleHorsLigne /> : arriveeTerrain ? null : <Outlet />}
        </main>
      </div>
    </div>
  );
}
