import { Suspense, lazy } from "react";
import { createBrowserRouter, createRoutesFromElements, Route, RouterProvider } from "react-router-dom";
import { AppLayout } from "./components/layout/AppLayout";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LoginPage } from "./pages/LoginPage";
import { Toaster } from "./components/ui/Toaster";

// Chargement paresseux : chaque page devient son propre chunk JS, telecharge uniquement
// a la premiere navigation vers cette route. Evite d'embarquer recharts/leaflet/jspdf
// (utilises seulement par quelques pages) dans le bundle initial charge au login.
const DashboardPage = lazy(() => import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const GeoportailPage = lazy(() => import("./pages/GeoportailPage").then((m) => ({ default: m.GeoportailPage })));
const EmbedCartePage = lazy(() => import("./pages/EmbedCartePage").then((m) => ({ default: m.EmbedCartePage })));
const PublicCartePage = lazy(() => import("./pages/PublicCartePage").then((m) => ({ default: m.PublicCartePage })));
const TronconsPage = lazy(() => import("./pages/TronconsPage").then((m) => ({ default: m.TronconsPage })));
const OuvragesPage = lazy(() => import("./pages/OuvragesPage").then((m) => ({ default: m.OuvragesPage })));
const PointsNoirsPage = lazy(() => import("./pages/PointsNoirsPage").then((m) => ({ default: m.PointsNoirsPage })));
const PostesPage = lazy(() => import("./pages/PostesPage").then((m) => ({ default: m.PostesPage })));
const ChantiersPage = lazy(() => import("./pages/ChantiersPage").then((m) => ({ default: m.ChantiersPage })));
const InspectionsPage = lazy(() => import("./pages/InspectionsPage").then((m) => ({ default: m.InspectionsPage })));
const DocumentsPage = lazy(() => import("./pages/DocumentsPage").then((m) => ({ default: m.DocumentsPage })));
const AlertesPage = lazy(() => import("./pages/AlertesPage").then((m) => ({ default: m.AlertesPage })));
const RapportsPage = lazy(() => import("./pages/RapportsPage").then((m) => ({ default: m.RapportsPage })));
const ProgrammationPage = lazy(() => import("./pages/ProgrammationPage").then((m) => ({ default: m.ProgrammationPage })));
const DecisionPage = lazy(() => import("./pages/DecisionPage").then((m) => ({ default: m.DecisionPage })));
const QualitePage = lazy(() => import("./pages/QualitePage").then((m) => ({ default: m.QualitePage })));
const MarchesPage = lazy(() => import("./pages/MarchesPage").then((m) => ({ default: m.MarchesPage })));
const InspectionTerrainPage = lazy(() => import("./pages/InspectionTerrainPage").then((m) => ({ default: m.InspectionTerrainPage })));
const DefautTerrainPage = lazy(() => import("./pages/DefautTerrainPage").then((m) => ({ default: m.DefautTerrainPage })));
const EnregistrementRoulagePage = lazy(() => import("./pages/EnregistrementRoulagePage").then((m) => ({ default: m.EnregistrementRoulagePage })));
const ReleveEnvoyesPage = lazy(() => import("./pages/ReleveEnvoyesPage").then((m) => ({ default: m.ReleveEnvoyesPage })));
const ReleveEnvoyeDetailPage = lazy(() => import("./components/roulage/ReleveEnvoyeDetailPage").then((m) => ({ default: m.ReleveEnvoyeDetailPage })));
const ReleveVehiculePage = lazy(() => import("./pages/ReleveVehiculePage").then((m) => ({ default: m.ReleveVehiculePage })));
const TerrainPortionsPage = lazy(() => import("./pages/TerrainPortionsPage").then((m) => ({ default: m.TerrainPortionsPage })));
const MissionsPage = lazy(() => import("./pages/MissionsPage").then((m) => ({ default: m.MissionsPage })));
const AuditReferentielPage = lazy(() => import("./pages/AuditReferentielPage").then((m) => ({ default: m.AuditReferentielPage })));
const PortionsGestionPage = lazy(() => import("./pages/PortionsGestionPage").then((m) => ({ default: m.PortionsGestionPage })));
const ObservationsTerrainPage = lazy(() => import("./pages/ObservationsTerrainPage").then((m) => ({ default: m.ObservationsTerrainPage })));
const ConflitsSyncPage = lazy(() => import("./pages/ConflitsSyncPage").then((m) => ({ default: m.ConflitsSyncPage })));
const PortionsValidationPage = lazy(() => import("./pages/PortionsValidationPage").then((m) => ({ default: m.PortionsValidationPage })));
const DefautsRegistrePage = lazy(() => import("./pages/DefautsRegistrePage").then((m) => ({ default: m.DefautsRegistrePage })));
const AControlerPage = lazy(() => import("./pages/AControlerPage").then((m) => ({ default: m.AControlerPage })));
const DefautsValidationPage = lazy(() => import("./pages/DefautsValidationPage").then((m) => ({ default: m.DefautsValidationPage })));
const MisesAJourTerrainPage = lazy(() => import("./pages/MisesAJourTerrainPage").then((m) => ({ default: m.MisesAJourTerrainPage })));
const CatalogueDefautsPage = lazy(() => import("./pages/CatalogueDefautsPage").then((m) => ({ default: m.CatalogueDefautsPage })));
const RapportBailleurPage = lazy(() => import("./pages/RapportBailleurPage").then((m) => ({ default: m.RapportBailleurPage })));
const UsersPage = lazy(() => import("./pages/UsersPage").then((m) => ({ default: m.UsersPage })));
const ParametresCollectePage = lazy(() => import("./pages/ParametresCollectePage").then((m) => ({ default: m.ParametresCollectePage })));
const SecuritePage = lazy(() => import("./pages/SecuritePage").then((m) => ({ default: m.SecuritePage })));
const AdministrationPage = lazy(() => import("./pages/AdministrationPage").then((m) => ({ default: m.AdministrationPage })));
const GouvernancePage = lazy(() => import("./pages/GouvernancePage").then((m) => ({ default: m.GouvernancePage })));
const OrdresTravauxPage = lazy(() => import("./pages/OrdresTravauxPage").then((m) => ({ default: m.OrdresTravauxPage })));
const ImportsPage = lazy(() => import("./pages/ImportsPage").then((m) => ({ default: m.ImportsPage })));
const CelluleVeillePage = lazy(() => import("./pages/CelluleVeillePage").then((m) => ({ default: m.CelluleVeillePage })));
const PatrouillesPage = lazy(() => import("./pages/PatrouillesPage").then((m) => ({ default: m.PatrouillesPage })));
const InfoRoutePage = lazy(() => import("./pages/InfoRoutePage").then((m) => ({ default: m.InfoRoutePage })));
const MainCourantePage = lazy(() => import("./pages/MainCourantePage").then((m) => ({ default: m.MainCourantePage })));
const VeilleConfigurationPage = lazy(() => import("./pages/VeilleConfigurationPage").then((m) => ({ default: m.VeilleConfigurationPage })));
const MoteurProgrammationPage = lazy(() => import("./pages/MoteurProgrammationPage").then((m) => ({ default: m.MoteurProgrammationPage })));
const BaremesPage = lazy(() => import("./pages/BaremesPage").then((m) => ({ default: m.BaremesPage })));
const TeledetectionPage = lazy(() => import("./pages/TeledetectionPage").then((m) => ({ default: m.TeledetectionPage })));
const ProjetsVoirieListePage = lazy(() => import("./pages/ProjetsVoirieListePage").then((m) => ({ default: m.ProjetsVoirieListePage })));
const ProjetsVoirieParametresPage = lazy(() => import("./pages/ProjetsVoirieParametresPage").then((m) => ({ default: m.ProjetsVoirieParametresPage })));
const ProjetsVoirieTableauBordPage = lazy(() => import("./pages/ProjetsVoirieTableauBordPage").then((m) => ({ default: m.ProjetsVoirieTableauBordPage })));
const ProjetVoirieDetailPage = lazy(() => import("./pages/ProjetVoirieDetailPage").then((m) => ({ default: m.ProjetVoirieDetailPage })));
const ProjetVoirieWorkflowPage = lazy(() => import("./pages/ProjetVoirieWorkflowPage").then((m) => ({ default: m.ProjetVoirieWorkflowPage })));
const ControlTowerPage = lazy(() => import("./pages/ControlTowerPage").then((m) => ({ default: m.ControlTowerPage })));

function PageFallback() {
  return (
    <div className="flex items-center justify-center h-[60vh]">
      <div className="h-8 w-8 rounded-full border-2 border-navy/20 border-t-navy animate-spin" />
    </div>
  );
}

function LazyPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageFallback />}>{children}</Suspense>;
}

// createBrowserRouter (data router) requis par useMatches() utilise dans AppLayout
// pour deriver le titre de page depuis route.handle — <BrowserRouter>+<Routes> classique
// ne suffit pas (useMatches leve "must be used within a data router").
const router = createBrowserRouter(
  createRoutesFromElements(
    <>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/embed/carte" element={<LazyPage><EmbedCartePage /></LazyPage>} />
      {/* Vue publique en lecture seule, hors ProtectedRoute : c'est la page servie a
          tout visiteur non connecte qui ouvre la racine du domaine (cf. ProtectedRoute). */}
      <Route path="/carte" element={<LazyPage><PublicCartePage /></LazyPage>} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<LazyPage><DashboardPage /></LazyPage>} handle={{ title: "Tableau de bord" }} />
          <Route path="geoportail" element={<LazyPage><GeoportailPage /></LazyPage>} handle={{ title: "Géoportail" }} />
          <Route path="alertes" element={<LazyPage><AlertesPage /></LazyPage>} handle={{ title: "Alertes" }} />
          <Route path="rapports" element={<LazyPage><RapportsPage /></LazyPage>} handle={{ title: "Rapports" }} />
          <Route path="rapports/bailleur" element={<LazyPage><RapportBailleurPage /></LazyPage>} handle={{ title: "Rapport bailleur" }} />
          <Route path="troncons" element={<LazyPage><TronconsPage /></LazyPage>} handle={{ title: "Tronçons routiers" }} />
          <Route path="troncons/audit" element={<LazyPage><AuditReferentielPage /></LazyPage>} handle={{ title: "Audit du référentiel des tronçons" }} />
          <Route path="ouvrages" element={<LazyPage><OuvragesPage /></LazyPage>} handle={{ title: "Ouvrages d'art" }} />
          <Route path="points-noirs" element={<LazyPage><PointsNoirsPage /></LazyPage>} handle={{ title: "Points noirs" }} />
          <Route path="postes" element={<LazyPage><PostesPage /></LazyPage>} handle={{ title: "Péages / Pesages" }} />
          <Route path="chantiers" element={<LazyPage><ChantiersPage /></LazyPage>} handle={{ title: "Chantiers" }} />
          <Route path="programmation" element={<LazyPage><ProgrammationPage /></LazyPage>} handle={{ title: "Programmation budgétaire" }} />
          <Route path="marches" element={<LazyPage><MarchesPage /></LazyPage>} handle={{ title: "Marchés" }} />
          <Route path="inspections" element={<LazyPage><InspectionsPage /></LazyPage>} handle={{ title: "Inspections" }} />
          <Route path="inspections/releve/enregistrer" element={<LazyPage><EnregistrementRoulagePage /></LazyPage>} handle={{ title: "Enregistrer en roulant" }} />
          <Route path="inspections/releve/envoyes" element={<LazyPage><ReleveEnvoyesPage /></LazyPage>} handle={{ title: "Relevés envoyés" }} />
          <Route path="inspections/releve/envoyes/:id" element={<LazyPage><ReleveEnvoyeDetailPage /></LazyPage>} handle={{ title: "Relevé envoyé" }} />
          <Route path="inspections/releve" element={<LazyPage><ReleveVehiculePage /></LazyPage>} handle={{ title: "Relevé en véhicule" }} />
          <Route path="inspections/terrain" element={<LazyPage><InspectionTerrainPage /></LazyPage>} handle={{ title: "Inspection terrain" }} />
          <Route path="inspections/terrain/defauts" element={<LazyPage><DefautTerrainPage /></LazyPage>} handle={{ title: "Défauts terrain" }} />
          <Route path="inspections/terrain/portions" element={<LazyPage><TerrainPortionsPage /></LazyPage>} handle={{ title: "Portions terrain" }} />
          <Route path="portions/gestion" element={<LazyPage><PortionsGestionPage /></LazyPage>} handle={{ title: "Gestion des portions" }} />
          <Route path="inspections/terrain/observations" element={<LazyPage><ObservationsTerrainPage /></LazyPage>} handle={{ title: "Observations terrain" }} />
          <Route path="portions/validation" element={<LazyPage><PortionsValidationPage /></LazyPage>} handle={{ title: "Validation des portions" }} />
          <Route path="documents" element={<LazyPage><DocumentsPage /></LazyPage>} handle={{ title: "Base documentaire" }} />
          <Route path="decision" element={<LazyPage><DecisionPage /></LazyPage>} handle={{ title: "Aide à la décision" }} />
          <Route path="qualite" element={<LazyPage><QualitePage /></LazyPage>} handle={{ title: "Qualité des données" }} />
          <Route path="veille" element={<LazyPage><CelluleVeillePage /></LazyPage>} handle={{ title: "Cellule de veille" }} />
          <Route path="exploitation/patrouilles" element={<LazyPage><PatrouillesPage /></LazyPage>} handle={{ title: "Patrouilles programmées" }} />
          <Route path="exploitation/main-courante" element={<LazyPage><MainCourantePage /></LazyPage>} handle={{ title: "Main courante" }} />
          <Route path="exploitation/info-route" element={<LazyPage><InfoRoutePage /></LazyPage>} handle={{ title: "Info Route et bulletin" }} />
          <Route path="teledetection" element={<LazyPage><TeledetectionPage /></LazyPage>} handle={{ title: "Observation de la Terre" }} />
          <Route path="projets-voirie" element={<LazyPage><ProjetsVoirieListePage /></LazyPage>} handle={{ title: "Projets de voirie" }} />
          <Route path="projets-voirie/echanges" element={<LazyPage><ProjetVoirieWorkflowPage /></LazyPage>} handle={{ title: "Échanges avec les concessionnaires" }} />
          <Route path="projets-voirie/parametres" element={<LazyPage><ProjetsVoirieParametresPage /></LazyPage>} handle={{ title: "Paramètres des projets de voirie" }} />
          <Route path="projets-voirie/tableau-de-bord" element={<LazyPage><ProjetsVoirieTableauBordPage /></LazyPage>} handle={{ title: "Tableau de bord des projets de voirie" }} />
          <Route path="projets-voirie/:id" element={<LazyPage><ProjetVoirieDetailPage /></LazyPage>} handle={{ title: "Projet de voirie" }} />
          <Route path="projets-voirie/:id/echanges" element={<LazyPage><ProjetVoirieWorkflowPage /></LazyPage>} handle={{ title: "Échanges avec les concessionnaires" }} />
          <Route path="control-tower" element={<LazyPage><ControlTowerPage /></LazyPage>} handle={{ title: "Control Tower" }} />
          <Route path="ordres-travaux" element={<LazyPage><OrdresTravauxPage /></LazyPage>} handle={{ title: "Ordres de travaux" }} />
          <Route path="securite" element={<LazyPage><SecuritePage /></LazyPage>} handle={{ title: "Sécurité du compte" }} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute roles={["ADMIN"]} />}>
        <Route element={<AppLayout />}>
          <Route path="utilisateurs" element={<LazyPage><UsersPage /></LazyPage>} handle={{ title: "Utilisateurs" }} />
          <Route path="administration" element={<LazyPage><AdministrationPage /></LazyPage>} handle={{ title: "Administration" }} />
          <Route path="administration/parametres-collecte" element={<LazyPage><ParametresCollectePage /></LazyPage>} handle={{ title: "Paramètres de collecte" }} />
        </Route>
      </Route>
      {/* Designation des validateurs : ADMIN ou compte portant `peutDeleguerValidation`,
          comme le serveur (delegations.controller.ts) et comme le lien du menu. */}
      <Route element={<ProtectedRoute roles={["ADMIN"]} ouvertAuxDelegants />}>
        <Route element={<AppLayout />}>
          <Route path="gouvernance" element={<LazyPage><GouvernancePage /></LazyPage>} handle={{ title: "Désignation des validateurs" }} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute roles={["ADMIN", "GESTIONNAIRE"]} />}>
        <Route element={<AppLayout />}>
          <Route path="inspections/missions" element={<LazyPage><MissionsPage /></LazyPage>} handle={{ title: "Missions terrain" }} />
          <Route path="inspections/defauts/registre" element={<LazyPage><DefautsRegistrePage /></LazyPage>} handle={{ title: "Registre des défauts" }} />
          <Route path="inspections/a-controler" element={<LazyPage><AControlerPage /></LazyPage>} handle={{ title: "Points à contrôler" }} />
          <Route path="inspections/mises-a-jour" element={<LazyPage><MisesAJourTerrainPage /></LazyPage>} handle={{ title: "Mises à jour depuis un relevé" }} />
          <Route path="inspections/defauts/validation" element={<LazyPage><DefautsValidationPage /></LazyPage>} handle={{ title: "Validation des relevés terrain" }} />
          <Route path="inspections/conflits" element={<LazyPage><ConflitsSyncPage /></LazyPage>} handle={{ title: "Conflits de synchronisation" }} />
          <Route path="inspections/defauts/catalogue" element={<LazyPage><CatalogueDefautsPage /></LazyPage>} handle={{ title: "Catalogue des défauts" }} />
          <Route path="imports" element={<LazyPage><ImportsPage /></LazyPage>} handle={{ title: "Lots d'import" }} />
          <Route path="veille/configuration" element={<LazyPage><VeilleConfigurationPage /></LazyPage>} handle={{ title: "Configuration de la veille" }} />
          <Route path="administration/baremes" element={<LazyPage><BaremesPage /></LazyPage>} handle={{ title: "Barèmes de coût" }} />
          <Route path="programmation/moteur" element={<LazyPage><MoteurProgrammationPage /></LazyPage>} handle={{ title: "Moteur de programmation" }} />
        </Route>
      </Route>
    </>
  )
);

export function App() {
  return (
    <>
      <RouterProvider router={router} />
      <Toaster />
    </>
  );
}
