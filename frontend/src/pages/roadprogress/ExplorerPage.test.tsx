import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { violationsAccessibilite } from "../../test/accessibilite";

/**
 * Ecran Explorer de RoadProgress (Lot 2). Leaflet ne rend pas sous jsdom : `react-leaflet` est remplace par le double de l'Aide a la decision
 * (decision/carte/leaflet.testutil.tsx), qui garde QUELLES lignes et QUELS marqueurs sont demandes, avec quel style. Donnees SYNTHETIQUES.
 * Ce que ces tests defendent : la carte dessine ce qui est servi (rien pour une section sans geometrie), les etats se lisent sans la couleur,
 * l'etat vit dans l'adresse, les filtres partent au serveur, aucune mention financiere, zero violation axe-core.
 */

vi.mock("react-leaflet", async () => (await import("../../components/decision/carte/leaflet.testutil")).moduleReactLeaflet());

const h = vi.hoisted(() => ({ appels: [] as { url: string; params?: Record<string, string> }[], reponses: {} as Record<string, unknown>, statut: {} as Record<string, number> }));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string, cfg?: { params?: Record<string, string> }) => {
      h.appels.push({ url, params: cfg?.params });
      if (h.statut[url]) throw Object.assign(new Error("refus"), { response: { status: h.statut[url] } });
      if (url.endsWith("/chronologie")) return { data: h.reponses[url] ?? { bornes: { debut: null, fin: null }, evenements: [], sansDate: { activites: 0, photos: 0, missions: 0 }, note: "Aucun événement" } };
      if (url === "/v2/roadprogress/presentations") return { data: { presentations: [] } };
      return { data: h.reponses[url] };
    }),
  },
}));

import { ExplorerPage } from "./ExplorerPage";

const LIGNE = { type: "LineString", coordinates: [[-13.6, 9.64], [-13.59, 9.64]] };
const etats = (v = 0, a = 0, c = 0, r = 0) => ({ VALIDE: v, A_VALIDER: a, A_CORRIGER: c, REJETE: r });
const activite = (id: string, sectionId: string | null, statut: string, debut: string | null) => ({
  id, sectionId, code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3, debutLe: debut, finLe: null, source: "Rapport de mission",
  notes: null, statutValidation: statut, auteur: "Agent synthétique", documenteeLe: "2026-12-01T00:00:00Z",
});
const section = (id: string, extra: Record<string, unknown> = {}) => ({
  id, chantierId: "c1", troncon: { id: "t1", code: "RN1-02", nom: "Coyah - Kindia" }, portionId: null, portionRemplacee: null, debutM: 200, finM: 800,
  methode: "INTERVALLE", methodeLibelle: "Intervalle en mètres depuis l'origine du tracé", geometrie: LIGNE, repere: { type: "Point", coordinates: [-13.595, 9.64] },
  longueurM: 600, longueurTraceM: 1097, bornesAuDelaDuTrace: false, sansGeometrie: null, commentaire: null, creeLe: "2026-12-15T00:00:00Z",
  retireLe: null, motifRetrait: null, activites: [], etats: etats(), activitesDocumentees: 0, ...extra,
});

function donnees() {
  h.reponses = {
    "/v2/roadprogress/catalogue-activites": { activites: [{ code: "TERRASSEMENT", libelle: "Terrassement", description: null, ordre: 3, actif: true }] },
    "/regions": [{ id: 3, nom: "Kindia" }],
    "/v2/roadprogress/carte/projets": {
      projets: [
        { id: "c1", intitule: "Reconstruction de la RN1 Coyah - Kindia (section 2)", statut: "EN_COURS", regionId: 3, region: "Kindia", referenceReseauNational: "RN1#2", pkDebut: 10, pkFin: 25, methodeEmprise: "SECTIONS", geometrie: LIGNE, sectionsEnVigueur: 2, etatsActivites: etats(1, 1) },
        { id: "c2", intitule: "Chantier sans emprise", statut: "PLANIFIE", regionId: 3, region: "Kindia", referenceReseauNational: null, pkDebut: null, pkFin: null, methodeEmprise: null, geometrie: null, sectionsEnVigueur: 0, etatsActivites: etats() },
      ],
      total: 2, nonLocalises: 1, tronque: false, limite: 300, note: "",
    },
    "/v2/roadprogress/carte/projets/c1": {
      projet: { id: "c1", intitule: "Reconstruction de la RN1 Coyah - Kindia (section 2)", regionId: 3, tronconId: "t1", pkDebut: 10, pkFin: 25, avancementSaisi: 40, statut: "EN_COURS", statutLocalisation: "NONE", statutValidation: null, dateDebutPrevue: null, dateFinPrevue: null, dateDebutReelle: "2026-02-01T00:00:00Z", dateFinReelle: null, referenceReseauNational: "RN1#2", region: { id: 3, nom: "Kindia" }, updatedAt: "2026-12-10T00:00:00Z" },
      provenance: { systeme: "Inventaire du réseau routier national (module Chantiers)", inventaire: { reference: "RN1#2", sectionId: "x", situation: "RECONSTRUCTION_EN_COURS", situationMotif: null, mention: "Travaux en cours", dateReference: "2026-12-01T00:00:00Z", source: "RESEAU ROUTIER NATIONAL.xls" } },
      emprise: null,
      sections: [
        section("s1", { activites: [activite("a1", "s1", "VALIDE", "2026-03-05T00:00:00Z"), activite("a2", "s1", "A_VALIDER", null)], etats: etats(1, 1), activitesDocumentees: 2 }),
        section("s2", { troncon: { id: "t2", code: "RN1-03", nom: "Sans tracé" }, methode: "TRONCON_ENTIER", methodeLibelle: "Tronçon entier", debutM: null, finM: null, geometrie: null, repere: null, longueurM: null, sansGeometrie: "Localisation non disponible : le tronçon n'a pas de tracé." }),
      ],
      sectionsRetirees: [section("s9", { troncon: { id: "t9", code: "RN1-09", nom: "Section fusionnée" }, geometrie: null, repere: null, longueurM: null, retireLe: "2026-11-30T00:00:00Z", motifRetrait: "Section fusionnée avec la section suivante" })],
      activitesHorsSection: [activite("a3", null, "A_CORRIGER", "2026-04-01T00:00:00Z")],
      comptes: { sections: 2, sectionsRetirees: 1, sectionsSansGeometrie: 1, activitesDocumentees: 3, activitesRetenues: 3, activitesNonDateesEcartees: 0 },
      tronque: { sections: false, sectionsRetirees: false, activites: false },
    },
    "/v2/roadprogress/carte/projets/c1/ouvrages": {
      methode: "Ouvrages du référentiel rattachés au tronçon principal du chantier ou au tronçon d'une de ses sections en vigueur. Ce rattachement ne dit pas que l'ouvrage est dans l'emprise des travaux.",
      ouvrages: [{ id: "o1", nom: "Pont de Kolente", type: "PONT", etat: "BON", pk: 12.4, code: "OA-1", tronconId: "t1", tronconCode: "RN1-02", lat: 9.64, lon: -13.59, ligne: null, repris: false, derniereInspectionDate: null, localise: true }],
      tronque: false,
    },
    "/v2/roadprogress/sections/s1": {
      section: section("s1"), chantier: { id: "c1", intitule: "Reconstruction de la RN1 Coyah - Kindia (section 2)", statut: "EN_COURS", region: "Kindia", referenceReseauNational: "RN1#2" },
      portion: { id: "p1", debutM: 200, finM: 800, revetement: "Bitume", etat: "MOYEN", praticabilite: null, observeeLe: "2026-10-01T00:00:00Z", statutValidation: "VALIDE", remplaceeLe: null, source: "Terrain" },
      activites: [activite("a1", "s1", "VALIDE", "2026-03-05T00:00:00Z"), activite("a2", "s1", "A_VALIDER", null)], etats: etats(1, 1), inventaire: null,
    },
    "/v2/roadprogress/carte/referentiel": {
      provenance: "Référentiel routier (module Tronçons) : lecture du patrimoine ouverte aux comptes connectés, périmètre régional appliqué.",
      dateReference: "2026-12-10T00:00:00Z",
      troncons: [
        { id: "t1", code: "RN1-01", nom: "Kolenté - Coyah", classe: "RN", regionId: 3, region: "Kindia", prefecture: "Coyah", longueurKm: 42, sourceType: "IMPORT_CODE_PATTERN", sourceDetectedAt: "2026-09-01T00:00:00Z", geometrie: null },
      ],
      total: 2, sansTrace: 1, tronque: false, limite: 1000, prefectures: ["Coyah", "Kindia"],
    },
    "/v2/roadprogress/carte/ouvrages": {
      provenance: "Référentiel des ouvrages : lecture du patrimoine ouverte aux comptes connectés, périmètre régional appliqué.",
      dateReference: null,
      ouvrages: [{ id: "or1", nom: "Pont référentiel", type: "PONT", etat: "BON", pk: 3, code: null, tronconId: "t1", tronconCode: "RN1-01", lat: 9.6, lon: -13.6, ligne: null, repris: false, derniereInspectionDate: null, localise: true }],
      total: 1, sansLocalisation: 0, tronque: false, limite: 500,
    },
    // Dossiers 360 : lectures du module source pour la fiche ouvrage, fiche activite et detail d'observation.
    "/inspections": { data: [{ id: "i1", dateInspection: "2026-11-05T00:00:00Z", type: "GENERALE", etatObserve: "MOYEN", defautsConstates: "Fissure transversale sur le tablier", recommandations: "Surveiller l'évolution et colmater", constatDefauts: "DEFAUTS_RELEVES", methodeObservation: "VISUELLE_A_PIED", statutValidation: "VALIDE", lat: 9.64, lon: -13.59, precisionM: 5, photos: ["a.jpg"], inspecteur: { nomComplet: "Inspecteur synthétique" }, missionId: null }], total: 1 },
    "/v2/roadprogress/ouvrages/o1/ordres-travaux": {
      ouvrage: { id: "o1", nom: "Pont de Kolente" },
      ordres: [{ id: "ot1", numero: "OT-2026-001", titre: "Réfection du tablier", typeIntervention: "REHABILITATION", statut: "EN_COURS", priorite: "HAUTE", dateEcheance: "2026-06-01T00:00:00Z", dateDebutReel: "2026-03-01T00:00:00Z", dateFinReelle: null, createdAt: "2026-02-20T00:00:00Z" }],
      tronque: false,
    },
    "/v2/roadprogress/activites/a3": {
      activite: { id: "a3", sectionId: null, code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3, debutLe: "2026-04-01T00:00:00Z", finLe: null, source: "Rapport de mission", notes: null, statutValidation: "A_CORRIGER", auteur: "Agent synthétique", documenteeLe: "2026-12-01T00:00:00Z", version: 2 },
      chantier: { id: "c1", intitule: "Reconstruction de la RN1 Coyah - Kindia (section 2)", statut: "EN_COURS", regionId: 3 },
      section: null,
      validations: [
        { id: "v1", statutAvant: "VALIDE", statutApres: "A_CORRIGER", decideA: "2026-04-02T00:00:00Z", decidePar: "Validateur synthétique", commentaire: "Préciser les bornes", source: "roadprogress:gouvernance" },
      ],
      pieces: { disponible: false, raison: "Aucune pièce rattachée : le schéma ne porte pas de lien média-activité (rattachement prévu par un lot ultérieur)." },
    },
    "/v2/observations/obs-1": {
      id: "obs-1", type: "DEGRADATION", statut: "VALIDEE", gravite: "MOYENNE", description: "Nid-de-poule au PK 12", observeA: "2026-04-03T00:00:00Z",
      valideeA: "2026-04-04T00:00:00Z", motifRejet: null, lat: 9.64, lon: -13.59, precisionM: 8, pk: 12.4, rattachementOrigine: "CHOISI_PAR_L_AGENT",
      mission: { id: "m1", code: "M-2026-04", intitule: "Tournée Kindia" }, agent: { nomComplet: "Agent synthétique" },
      medias: [{ id: "md1", type: "PHOTO" }],
      validations: [{ id: "vo1", statutAvant: "PROPOSEE", statutApres: "VALIDEE", decideA: "2026-04-04T00:00:00Z", commentaire: null, decidePar: { nomComplet: "Validateur synthétique" } }],
    },
  };
}

let adresse = "";
function Espion() { const l = useLocation(); adresse = l.pathname + l.search; return null; }

function rendre(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={qc}>
        <Routes><Route path="/chantiers/evolution" element={<><ExplorerPage /><Espion /></>} /></Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => { h.appels = []; h.statut = {}; donnees(); });

describe("vue nationale", () => {
  it("restreint les interventions à un axe et à ses PK déclarés", async () => {
    rendre("/chantiers/evolution?axe=RN1&pk=12%2C4");
    const liste = await screen.findByRole("list", { name: "Chantiers" });
    expect(within(liste).getAllByRole("button")).toHaveLength(1);
    expect(within(liste).getByRole("button")).toHaveTextContent("Reconstruction de la RN1");
    const champ = screen.getByLabelText("PK déclaré (km)");
    await userEvent.clear(champ);
    await userEvent.type(champ, "40");
    expect(await screen.findByText("Aucun chantier avec ces critères.")).toBeVisible();
    expect(adresse).toContain("pk=40");
  });

  it("dessine les chantiers localises, liste aussi le non localise sans le placer", async () => {
    rendre("/chantiers/evolution");
    const liste = await screen.findByRole("list", { name: "Chantiers" });
    expect(within(liste).getAllByRole("button")).toHaveLength(2);
    expect(within(liste).getByText(/non localisé/)).toBeInTheDocument();
    expect(screen.getAllByTestId("ligne")).toHaveLength(1);
    expect(screen.getByText(/1 non localisé/)).toBeInTheDocument();
  });

  it("les filtres partent au serveur et vivent dans l'adresse", async () => {
    rendre("/chantiers/evolution");
    await screen.findByRole("list", { name: "Chantiers" });
    await userEvent.click(screen.getByRole("checkbox", { name: /Validée/ }));
    await waitFor(() => expect(adresse).toContain("etat=VALIDE"));
    await waitFor(() => expect(h.appels.some((a) => a.url === "/v2/roadprogress/carte/projets" && a.params?.statutValidation === "VALIDE")).toBe(true));
  });

  it("un refus de droit est dit, jamais rendu comme une carte vide", async () => {
    h.statut["/v2/roadprogress/carte/projets"] = 403;
    rendre("/chantiers/evolution");
    expect(await screen.findByRole("alert")).toHaveTextContent(/module Chantiers/);
  });
});

describe("vue d'un projet", () => {
  it("la synthese s'affiche par defaut : provenance, avancement qualifie, dernier constat et fraicheur ; la carte dessine les sections", async () => {
    rendre("/chantiers/evolution?projet=c1");
    expect(await screen.findByRole("heading", { name: /Reconstruction de la RN1/ })).toBeInTheDocument();
    // s2 n'a pas de geometrie : une seule ligne de section, un seul repere de section.
    await waitFor(() => expect(screen.getAllByTestId("ligne")).toHaveLength(1));
    const reperes = screen.getAllByTestId("marqueur").filter((m) => m.dataset.classe === "rp-repere-section");
    expect(reperes).toHaveLength(1);
    expect(within(reperes[0]).getByRole("img")).toHaveAccessibleName("Section : 1 déclarée, à valider, 1 validée");
    expect(screen.getByText(/saisi à la main dans le module Chantiers/)).toBeInTheDocument();
    expect(screen.getByText(/RN1#2 : Reconstruction en cours/)).toBeInTheDocument();
    expect(screen.getByText(/date métier la plus récente des activités documentées/)).toBeInTheDocument();
    expect(screen.getByText(/mise à jour du module, date système/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Synthèse" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: /Présenter ce projet/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Exporter le rapport du projet/ })).toBeInTheDocument();
    // La fiche ne montre aucun champ financier (l'en-tete de page, lui, dit qu'aucun montant n'est montre).
    expect(screen.getByRole("complementary", { name: "Fiche" }).textContent).not.toMatch(/entreprise|bailleur|montant|GNF|contrat/i);
  });

  it("l'onglet Carte et sections liste les sections en vigueur et les retirees avec leur motif, dans l'adresse", async () => {
    rendre("/chantiers/evolution?projet=c1");
    await screen.findByRole("heading", { name: /Reconstruction de la RN1/ });
    await userEvent.click(screen.getByRole("tab", { name: "Carte et sections" }));
    await waitFor(() => expect(adresse).toContain("onglet=sections"));
    expect(await screen.findByRole("button", { name: /RN1-02 · de 200 m à 800 m/ })).toBeInTheDocument();
    expect(screen.getByText(/Localisation non disponible : le tronçon n'a pas de tracé/)).toBeInTheDocument();
    expect(screen.getByText(/Sections retirées \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Retirée le 30\/11\/2026 : Section fusionnée avec la section suivante/)).toBeInTheDocument();
    // Synthese : l'onglet par defaut ne s'ecrit pas dans l'adresse.
    await userEvent.click(screen.getByRole("tab", { name: "Synthèse" }));
    await waitFor(() => expect(adresse).not.toContain("onglet="));
  });

  it("une section choisie ouvre sa fiche de consultation et l'adresse le garde", async () => {
    rendre("/chantiers/evolution?projet=c1&onglet=sections");
    await userEvent.click(await screen.findByRole("button", { name: /RN1-02 · de 200 m à 800 m/ }));
    expect(await screen.findByRole("heading", { name: /Section RN1-02/ })).toBeInTheDocument();
    expect(adresse).toContain("section=s1");
    expect(screen.getByText("Dates non renseignées")).toBeInTheDocument();
    expect(screen.getByText(/Historique de la section/)).toBeInTheDocument();
    expect(screen.getByText(/l'ÉTAT DE LA ROUTE/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /fiche du tronçon/ })).toHaveAttribute("href", "/geoportail?select=troncon&id=t1");
  });

  it("un ouvrage renvoie a la fiche source du geoportail, sans la refaire, et porte inspections et interventions de ses modules sources", async () => {
    rendre("/chantiers/evolution?projet=c1&onglet=ouvrages");
    await screen.findByRole("heading", { name: /Reconstruction de la RN1/ });
    expect(screen.getByText(/ne dit pas que l'ouvrage est dans l'emprise/)).toBeInTheDocument();
    expect(screen.getByText(/jamais présentée comme une association confirmée/)).toBeInTheDocument();
    await userEvent.click(await within(screen.getByRole("complementary", { name: "Fiche" })).findByRole("button", { name: /Pont : Pont de Kolente/ }));
    expect(await screen.findByRole("link", { name: /fiche de l'ouvrage/ })).toHaveAttribute("href", "/geoportail?select=ouvrage&id=o1");
    expect(screen.getByText(/aucune phase d'ouvrage n'est configurée/)).toBeInTheDocument();
    // Inspections du module source : date, inspecteur, etat observe, defauts, recommandations.
    expect(screen.getByText(/Historique des inspections \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Inspecteur synthétique/)).toBeInTheDocument();
    expect(screen.getByText(/Fissure transversale sur le tablier/)).toBeInTheDocument();
    expect(screen.getByText(/Surveiller l'évolution et colmater/)).toBeInTheDocument();
    expect(screen.getByText(/précision déclarée 5 m/)).toBeInTheDocument();
    // Interventions associees par la cle metier ouvrageId.
    expect(screen.getByText(/Interventions associées \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/OT-2026-001/)).toBeInTheDocument();
    expect(screen.getByText(/par sa clé métier/)).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Fiche" }).textContent).not.toMatch(/entreprise|bailleur|montant|GNF/i);
  });

  it("sans le module Inspections, l'historique des inspections est refuse et dit le module manquant", async () => {
    h.statut["/inspections"] = 403;
    rendre("/chantiers/evolution?projet=c1&onglet=ouvrages");
    await userEvent.click(await within(screen.getByRole("complementary", { name: "Fiche" })).findByRole("button", { name: /Pont : Pont de Kolente/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/module Inspections, absent de vos modules/);
  });

  it("recherche PK sur les PK declares seulement (onglet Ouvrages)", async () => {
    rendre("/chantiers/evolution?projet=c1&onglet=ouvrages");
    await userEvent.type(await screen.findByLabelText("PK en kilomètres"), "12");
    await userEvent.click(screen.getByRole("button", { name: "Chercher" }));
    expect(await screen.findByText(/est dans l'intervalle déclaré du chantier/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pont de Kolente \(PK 12,4\)/ })).toBeInTheDocument();
  });

  it("filtre la chronologie sur une période et transmet les bornes au serveur (onglet Médias)", async () => {
    const url = "/v2/roadprogress/projets/c1/chronologie";
    h.reponses[url] = { bornes: { debut: "2026-04-01T00:00:00.000Z", fin: "2026-04-01T23:59:59.999Z" }, evenements: [{ type: "ACTIVITE", date: "2026-04-01T12:00:00.000Z", id: "a1", activite: "Terrassement", code: "TERRASSEMENT", sectionId: "s1" }], sansDate: { activites: 0, photos: 0, missions: 0 }, note: "Événements documentés." };
    rendre("/chantiers/evolution?projet=c1");
    await screen.findByRole("heading", { name: /Reconstruction de la RN1/ });
    await userEvent.click(screen.getByRole("tab", { name: "Médias" }));
    await screen.findByRole("heading", { name: /Médias et chronologie documentée/ });
    fireEvent.change(await screen.findByLabelText("Chronologie — du"), { target: { value: "2026-04-01" } });
    fireEvent.change(await screen.findByLabelText("Chronologie — au"), { target: { value: "2026-04-01" } });
    await waitFor(() => expect(h.appels.some((a) => a.url === url && a.params?.debut === "2026-04-01T00:00:00.000Z" && a.params?.fin === "2026-04-01T23:59:59.999Z")).toBe(true));
    expect(await screen.findByText(/Événement 1\/1 · ACTIVITE/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Localiser sur la carte" }));
    expect(adresse).toContain("section=s1");
  });

  it("projet hors perimetre : message, retour possible", async () => {
    h.statut["/v2/roadprogress/carte/projets/c1"] = 404;
    rendre("/chantiers/evolution?projet=c1");
    expect(await screen.findByRole("alert")).toHaveTextContent(/pas dans votre périmètre/);
  });
});

// ============================ Lot 2 IQ : dossiers 360 (onglets, qualite, activite, terrain) ============================

describe("dossiers 360 (Lot 2 IQ)", () => {
  it("la fiche d'une activite se lit en lecture seule avec son historique de validation, l'adresse conserve l'onglet", async () => {
    rendre("/chantiers/evolution?projet=c1&onglet=activites");
    await userEvent.click(await screen.findByRole("button", { name: /Terrassement, début le 01\/04\/2026.*ouvrir la fiche de l'activité/ }));
    expect(await screen.findByRole("heading", { name: /Activité : Terrassement/ })).toBeInTheDocument();
    expect(adresse).toContain("activite=a3");
    expect(adresse).toContain("onglet=activites");
    expect(screen.getByText(/Validée → Renvoyée en correction par Validateur synthétique/)).toBeInTheDocument();
    expect(screen.getByText(/« Préciser les bornes »/)).toBeInTheDocument();
    expect(screen.getByText(/version 2/)).toBeInTheDocument();
    expect(screen.getByText(/Aucune pièce rattachée/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ouvrir le module Chantiers \(saisie et validation\)/ })).toHaveAttribute("href", "/chantiers");
    // Retour : l'activite disparait de l'adresse, l'onglet reste.
    await userEvent.click(screen.getByRole("button", { name: "Retour à la fiche" }));
    await waitFor(() => expect(adresse).not.toContain("activite="));
    expect(adresse).toContain("onglet=activites");
    expect(screen.getByRole("tab", { name: "Activités" })).toHaveAttribute("aria-selected", "true");
  });

  it("le bloc Qualite enonce completude, fraicheur, conflits, localisation incertaine et donnees sans date, sans score", async () => {
    rendre("/chantiers/evolution?projet=c1&onglet=qualite");
    await screen.findByText(/Fraîcheur : dernière date connue par type de donnée/);
    expect(screen.getByText(/Constats calculés à l'affichage/)).toBeInTheDocument();
    expect(screen.getByText(/Aucun score ni pourcentage/)).toBeInTheDocument();
    expect(screen.getByText(/1 section\(s\) sur 2 sans localisation/)).toBeInTheDocument();
    expect(screen.getByText(/10\/12\/2026 \(mise à jour du module Chantiers, date système\)/)).toBeInTheDocument();
    expect(screen.getByText(/Localisation incertaine/)).toBeInTheDocument();
    expect(screen.getByText(/pas de géométrie propre : le projet se dessine par ses sections en vigueur/)).toBeInTheDocument();
    expect(screen.getByText(/1 section\(s\) retirée\(s\) du chantier/)).toBeInTheDocument();
    expect(screen.getByText(/2 activité\(s\) sans date|1 activité\(s\) sans aucune date/)).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Fiche" }).textContent).not.toMatch(/avancement global|score de/i);
  });

  it("l'onglet Inspections et observations liste observations et missions avec mission, auteur et detail du module source", async () => {
    const url = "/v2/roadprogress/projets/c1/chronologie";
    h.reponses[url] = {
      bornes: { debut: null, fin: null },
      evenements: [
        { type: "OBSERVATION", date: "2026-04-03T00:00:00.000Z", id: "obs-1", statut: "VALIDEE", nature: "DEGRADATION", missionId: "m1", missionCode: "M-2026-04", missionIntitule: "Tournée Kindia", agent: "Agent synthétique" },
        { type: "MISSION", date: "2026-04-01T00:00:00.000Z", id: "m1", code: "M-2026-04", intitule: "Tournée Kindia" },
      ],
      sansDate: { activites: 0, photos: 0, missions: 0 },
      note: "Événements documentés.",
    };
    rendre("/chantiers/evolution?projet=c1&onglet=terrain");
    await screen.findByText(/Observations \(1\)/);
    expect(screen.getByText(/par Agent synthétique/)).toBeInTheDocument();
    expect(screen.getByText(/M-2026-04 \(Tournée Kindia\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Afficher le détail" }));
    expect(await screen.findByText(/Nid-de-poule au PK 12/)).toBeInTheDocument();
    expect(screen.getByText(/précision déclarée 8 m/)).toBeInTheDocument();
    expect(screen.getByText(/CHOISI PAR L AGENT|tronçon choisi par l'agent/i)).toBeInTheDocument();
    expect(screen.getByText(/M-2026-04 · Tournée Kindia/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ouvrir dans le module Inspections \(terrain\)/ })).toHaveAttribute("href", "/inspections/terrain/observations");
    expect(screen.getByText(/les défauts du module Défauts ne sont rattachés ni au chantier ni à une section/)).toBeInTheDocument();
  });

  it("les onglets se pilotent au clavier (fleches) et l'onglet Mesures reste non disponible avec sa raison", async () => {
    rendre("/chantiers/evolution?projet=c1");
    await screen.findByRole("tab", { name: "Synthèse" });
    const mesures = screen.getByRole("tab", { name: "Mesures" });
    fireEvent.keyDown(screen.getByRole("tab", { name: "Synthèse" }), { key: "End" });
    expect(screen.getByRole("tab", { name: "Qualité des données" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(screen.getByRole("tab", { name: "Qualité des données" }), { key: "Home" });
    expect(screen.getByRole("tab", { name: "Synthèse" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(screen.getByRole("tab", { name: "Synthèse" }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Carte et sections" })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(mesures);
    expect(screen.getByText(/Mesures non disponible/)).toBeInTheDocument();
    expect(screen.getByText(/prévu au Lot 5 du cahier des charges/)).toBeInTheDocument();
  });

  it("l'onglet Chronologie liste les evenements dates et groupe a part ceux sans date", async () => {
    const url = "/v2/roadprogress/projets/c1/chronologie";
    h.reponses[url] = {
      bornes: { debut: null, fin: null },
      evenements: [
        { type: "ACTIVITE", date: "2026-03-05T00:00:00.000Z", id: "a1", activite: "Terrassement", code: "TERRASSEMENT", sectionId: "s1" },
        { type: "PHOTO", date: null, mediaId: "md1", fichier: "p.jpg", observationId: "obs-1" },
      ],
      sansDate: { activites: 0, photos: 1, missions: 0 },
      note: "Les événements portent leur date métier.",
    };
    rendre("/chantiers/evolution?projet=c1&onglet=chronologie");
    expect(await screen.findByText(/Les événements portent leur date métier\./)).toBeInTheDocument();
    expect(screen.getByText(/1 événement\(s\) daté\(s\), 1 sans date groupé\(s\) à part/)).toBeInTheDocument();
    expect(screen.getByText(/Événements sans date \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/aucune date ne leur est attribuée/)).toBeInTheDocument();
  });
});

// ============================ Lot 1 : couches, categories et navigation ============================

const LIGNE_REF = { type: "LineString", coordinates: [[-13.7, 9.7], [-13.69, 9.7]] };

describe("couches, categories et navigation (Lot 1)", () => {
  it("le panneau porte provenance et date de reference de chaque couche, ou dit leur absence ; aucune couche de reseaux ni de conflits n'est proposee", async () => {
    rendre("/chantiers/evolution");
    expect(await screen.findByText(/Module Tronçons : lecture du patrimoine/)).toBeInTheDocument();
    expect(await screen.findByText(/Date de référence : 10\/12\/2026/)).toBeInTheDocument();
    expect(screen.getAllByText(/Date de référence non disponible/).length).toBeGreaterThanOrEqual(2); // ouvrages (null servi) et travaux (aucune date de couche)
    expect(screen.queryByText(/concessionnaire/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/conflit d'emprise/i)).not.toBeInTheDocument();
  });

  it("activer, desactiver et regler la transparence d'une couche vivent dans l'adresse", async () => {
    rendre("/chantiers/evolution");
    await screen.findByRole("list", { name: "Chantiers" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Référentiel routier (tronçons)" }));
    await waitFor(() => expect(adresse).toContain("couches="));
    expect(adresse).not.toContain("referentiel");
    await userEvent.click(screen.getByRole("checkbox", { name: "Voirie locale (RU, source externe)" }));
    await waitFor(() => expect(adresse).toContain("voirie"));
    const panneau = within(screen.getByRole("region", { name: "Couches" }));
    const curseur = panneau.getAllByLabelText("Transparence (0 %)").find((i) => i.id.includes("opacite-travaux"))!;
    fireEvent.change(curseur, { target: { value: "30" } });
    await waitFor(() => expect(adresse).toContain("opacite=travaux%3A30"));
  });

  it("dessine la couche referentiel et ses ouvrages actives ; l'ouvrage ouvre sa fiche depuis la vue nationale", async () => {
    h.reponses["/v2/roadprogress/carte/referentiel"] = {
      ...(h.reponses["/v2/roadprogress/carte/referentiel"] as Record<string, unknown>),
      troncons: [{ id: "t1", code: "RN1-01", nom: "Kolenté - Coyah", classe: "RN", regionId: 3, region: "Kindia", prefecture: "Coyah", longueurKm: 42, sourceType: null, sourceDetectedAt: null, geometrie: LIGNE_REF }],
    };
    rendre("/chantiers/evolution");
    await screen.findByRole("list", { name: "Chantiers" });
    // 1 ligne de chantier + 1 ligne de troncon du referentiel.
    await waitFor(() => expect(screen.getAllByTestId("ligne")).toHaveLength(2));
    const marqueur = screen.getAllByTestId("marqueur").find((m) => within(m).getByText(/Pont référentiel/));
    expect(marqueur).toBeDefined();
    await userEvent.click(marqueur!);
    expect(await screen.findByRole("heading", { name: /Pont : Pont référentiel/ })).toBeInTheDocument();
    expect(adresse).toContain("ouvrage=or1");
    expect(screen.getByRole("button", { name: "Retour à la carte nationale" })).toBeInTheDocument();
  });

  it("le filtre de categorie part aux chantiers ET au referentiel, et vit dans l'adresse", async () => {
    rendre("/chantiers/evolution");
    await screen.findByRole("list", { name: "Chantiers" });
    await userEvent.click(screen.getByRole("checkbox", { name: "RN · Route nationale" }));
    await waitFor(() => expect(adresse).toContain("classe=RN"));
    await waitFor(() => expect(h.appels.some((a) => a.url === "/v2/roadprogress/carte/projets" && a.params?.classe === "RN")).toBe(true));
    await waitFor(() => expect(h.appels.some((a) => a.url === "/v2/roadprogress/carte/referentiel" && a.params?.classe === "RN")).toBe(true));
  });

  it("la prefecture ne part qu'a la couche referentiel ; le troncon ne part qu'aux chantiers", async () => {
    rendre("/chantiers/evolution");
    await screen.findByRole("list", { name: "Chantiers" });
    await userEvent.selectOptions(screen.getByLabelText("Préfecture (référentiel seulement)"), "Coyah");
    await waitFor(() => expect(adresse).toContain("prefecture=Coyah"));
    await waitFor(() => expect(h.appels.some((a) => a.url === "/v2/roadprogress/carte/referentiel" && a.params?.prefecture === "Coyah")).toBe(true));
    expect(h.appels.some((a) => a.url === "/v2/roadprogress/carte/projets" && a.params && "prefecture" in a.params)).toBe(false);

    await userEvent.selectOptions(screen.getByLabelText("Tronçon"), "t1");
    await waitFor(() => expect(adresse).toContain("troncon=t1"));
    await waitFor(() => expect(h.appels.some((a) => a.url === "/v2/roadprogress/carte/projets" && a.params?.troncon === "t1")).toBe(true));
    expect(h.appels.some((a) => a.url === "/v2/roadprogress/carte/referentiel" && a.params && "troncon" in a.params)).toBe(false);
  });

  it("le fil d'Ariane suit national > region > projet et remonte sans perdre les filtres", async () => {
    rendre("/chantiers/evolution?region=3");
    const liste = await screen.findByRole("list", { name: "Chantiers" });
    const fil = screen.getByRole("navigation", { name: "Fil d'Ariane" });
    expect(fil).toHaveTextContent("National");
    expect(fil).toHaveTextContent("Kindia");
    await userEvent.click(within(liste).getByRole("button", { name: /Reconstruction de la RN1/ }));
    await waitFor(() => expect(adresse).toContain("projet=c1"));
    expect(screen.getByRole("navigation", { name: "Fil d'Ariane" })).toHaveTextContent(/Reconstruction de la RN1/);
    await userEvent.click(within(fil).getByRole("button", { name: "Kindia" }));
    await waitFor(() => expect(adresse).not.toContain("projet=c1"));
    expect(adresse).toContain("region=3");
    await userEvent.click(within(fil).getByRole("button", { name: "National" }));
    await waitFor(() => expect(adresse).not.toContain("region=3"));
  });
});

describe("accessibilite (axe-core, WCAG 2.1 A et AA, contraste mesure a part)", () => {
  it("vue nationale : zero violation", async () => {
    const { container } = rendre("/chantiers/evolution");
    await screen.findByRole("list", { name: "Chantiers" });
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
  it("vue projet et fiche de section : zero violation", async () => {
    const { container } = rendre("/chantiers/evolution?projet=c1&section=s1");
    await screen.findByRole("heading", { name: /Section RN1-02/ });
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});
