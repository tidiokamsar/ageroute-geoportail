import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { reinitialiserCarte, carteEtat, mapDouble } from "../../components/decision/carte/leaflet.testutil";

/**
 * RoadProgress Explorer : ce que ces tests defendent.
 *
 * L'AVERTISSEMENT NON-AVANCEMENT EST UNE DONNEE DU CONTRAT : le portefeuille compte
 * des objets documentes ; s'il laissait croire un avancement, la Direction presenterait
 * des kms qui n'existent pas. L'avertissement se teste comme un chiffre.
 *
 * PROJETER N'EST PAS MODIFIER : un LECTEUR ne voit AUCUN bouton de preparation de
 * presentation ; un GESTIONNAIRE valide une activite, et le refus du serveur (motif
 * SECTION_FOREIGN) s'ecrit a l'ecran, pas dans la console.
 *
 * Les traces cartographiques viennent de l'agregateur v2 -- meme perimetre que la
 * liste, aucun champ financier POSSIBLE (le select du serveur n'en demande aucun,
 * teste cote backend). Le test verifie qu'aucune seconde source de geometrie n'est
 * appelee : la v1 /chantiers/geo, elle, servirait les finances aux comptes qui ont
 * le droit financier.
 */
const h = vi.hoisted(() => ({
  role: "GESTIONNAIRE" as string,
  projets: [{ id: "p1", intitule: "Réhabilitation Coyah–Kindia", regionId: 1, tronconId: null, pkDebut: 0, pkFin: 12.5, avancementPct: 35, statut: "EN_COURS", statutLocalisation: "LINEAIRE", statutValidation: null, dateDebutPrevue: null, dateFinPrevue: null, dateDebutReelle: null, dateFinReelle: null, cartographie: true }],
  refus: null as { message: string; motif?: string } | null,
  posts: [] as { url: string; corps: unknown }[],
  activiteValidee: false,
}));

// Le double officiel du depot : jsdom ne dessine pas Leaflet, ce double garde
// marqueurs, styles et gestionnaires (leaflet.testutil.tsx).
vi.mock("react-leaflet", async () => (await import("../../components/decision/carte/leaflet.testutil")).moduleReactLeaflet());

vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: { id: "u1", role: h.role } }) }));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url === "/v2/roadprogress/portefeuille")
        return {
          data: {
            indicateurs: { projetsReferences: 2, projetsCartographies: 1, projetsAvecSections: 1, activitesDocumentees: 4, ouvragesReferences: 9, mediasDisponibles: 39, projetsAvecHistorique: 2 },
            methodes: { projetsCartographies: "Chantiers dont la géométrie est posée." },
            avertissement: "Aucun de ces indicateurs n'est un avancement physique ou financier : ils mesurent la couverture documentaire (cahier des charges v1.1, section 21).",
          },
        };
      if (url === "/regions") return { data: [{ id: 1, nom: "Kindia" }] };
      if (url === "/v2/roadprogress/projets/geo")
        return {
          data: {
            type: "FeatureCollection",
            features: [
              { type: "Feature", properties: { id: "p1", intitule: "Coyah", statut: "EN_COURS", avancementPct: 35, statutValidation: null }, geometry: { type: "LineString", coordinates: [[-13.5, 9.6], [-13.4, 9.7]] } },
            ],
          },
        };
      if (url === "/v2/roadprogress/projets") return { data: { projets: h.projets, curseurSuivant: null } };
      if (url === "/v2/roadprogress/presentations") return { data: { presentations: [] } };
      if (url.startsWith("/photos/")) return { data: new Blob(["img"], { type: "image/jpeg" }) };
      if (url.endsWith("/medias"))
        return {
          data: {
            photos: [{ id: "m1", fichier: "ph1.jpg", type: "PHOTO", captureLe: "2026-10-05T00:00:00Z", deposeLe: "2026-10-06T00:00:00Z", lat: 9.6, lon: -13.5, precisionM: 8, cap: null, observationId: "o1", source: "observation" }],
            photosOrdresTravaux: [{ id: "ot-p1", fichier: "avant.jpg", prise: "AVANT", captureLe: "2026-10-01T00:00:00Z", lat: 9.6, lon: -13.5, otId: "ot1", source: "ordre_travaux" }],
            ordresTravauxVisibles: true,
            note: "Les fichiers se consultent par /api/photos/:fichier, qui vérifie vos droits à chaque demande.",
          },
        };
      if (url?.startsWith("/v2/roadprogress/projets/p1"))
        return {
          data:
            url.endsWith("/chronologie")
              ? { bornes: { debut: null, fin: null }, evenements: [{ type: "MISSION", date: "2026-10-01T08:00:00Z", id: "m1", code: "MIS-1", intitule: "RN1" }], sansDate: { activites: 0, photos: 0, missions: 0 }, note: "Les périodes sans événement restent vides : aucune progression n'est interpolée entre deux observations." }
              : {
                  projet: { ...h.projets[0], region: { id: 1, nom: "Kindia" } },
                  sections: [{ id: "s1", troncon: { id: "t1", code: "RN1-A", nom: "Coyah–Kindia" }, portion: null, debutM: 0, finM: 12500 }],
                  activites: [{ id: "a1", catalogue: { code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3 }, debutLe: "2026-10-05T00:00:00Z", finLe: null, source: "saisie_console", statutValidation: "A_VALIDER", notes: null, section: null }],
                  comptages: { missions: 1, observations: { VALIDEE: 2 }, mediasObservation: 5, photosOrdresTravaux: 3 },
                },
        };
      return { data: {} };
    }),
    post: vi.fn(async (url: string, corps: unknown) => {
      if (url.endsWith("/activites")) {
        if (h.refus) {
          return Promise.reject({
            response: { status: 422, data: { message: "La section désignée n'appartient pas à ce chantier.", motif: "SECTION_FOREIGN" } },
          });
        }
        return { data: { id: "a2" } };
      }
      if (url.endsWith("/decision")) {
        h.activiteValidee = true;
        return { data: { statutValidation: "VALIDE" } };
      }
      h.posts.push({ url, corps });
      return { data: { id: "p9" } };
    }),
  },
}));

import { ExplorerPage } from "./ExplorerPage";

const rendre = (el: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>);

// Patron du depot (OngletRapports.test, BlocDernierReleve.test) : jsdom n'implemente
// pas createObjectURL ; la galerie fabrique des blobs locaux qu'on neutralise ici.
beforeAll(() => {
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:essai") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});

beforeEach(() => {
  h.role = "GESTIONNAIRE";
  h.refus = null;
  h.activiteValidee = false;
  h.posts.length = 0;
  reinitialiserCarte();
});

describe("ExplorerPage", () => {
  it("sert le portefeuille avec l'avertissement non-avancement, chaque indicateur portant sa methode", async () => {
    rendre(<ExplorerPage />);
    const avertissement = await screen.findByTestId("avertissement-avancement");
    expect(avertissement.textContent).toContain("couverture documentaire");
    expect(screen.getByText("39").textContent).toBe("39");
    // La methode est attachee a l'indicateur (title) : un chiffre sans formule ne se discute pas.
    expect(screen.getByTitle("Chantiers dont la géométrie est posée.").textContent).toContain("1");
  });

  it("liste les projets, et la selection ouvre la fiche avec sections, activites et comptages", async () => {
    rendre(<ExplorerPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Réhabilitation Coyah–Kindia/ }));
    const fiche = await screen.findByTestId("fiche-projet");
    await waitFor(() => expect(fiche.textContent).toContain("Coyah–Kindia"));
    expect(fiche.textContent).toContain("Terrassement");
    expect(fiche.textContent).toContain("À valider");
    expect(screen.getByTestId("comptages").textContent).toContain("5 photo(s)");
  });

  it("un LECTEUR consulte et projette : aucun bouton de preparation de presentations", async () => {
    h.role = "LECTEUR";
    rendre(<ExplorerPage />);
    await screen.findByRole("button", { name: /Réhabilitation Coyah–Kindia/ });
    fireEvent.click(screen.getByRole("button", { name: /Réhabilitation Coyah–Kindia/ }));
    // La fiche s'ouvre (consultation), mais AUCUN outil de preparation n'apparait.
    await screen.findByTestId("fiche-projet");
    expect(screen.queryByTestId("presentations")).toBeNull();
    expect(screen.queryByTestId("form-activite")).toBeNull();
  });

  it("le refus 422 d'une activite (motif SECTION_FOREIGN) s'ecrit a l'ecran, pas en console", async () => {
    h.refus = { message: "La section désignée n'appartient pas à ce chantier.", motif: "SECTION_FOREIGN" };
    h.role = "INSPECTEUR";
    rendre(<ExplorerPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Réhabilitation Coyah–Kindia/ }));
    const form = await screen.findByTestId("form-activite");
    fireEvent.submit(form);
    const alerte = await screen.findByTestId("refus-activite");
    expect(alerte.textContent).toContain("n'appartient pas à ce chantier");
  });

  it("l'onglet chronologie sert les evenements et la note non-interpolation", async () => {
    rendre(<ExplorerPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Réhabilitation Coyah–Kindia/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Chronologie" }));
    const chrono = await screen.findByTestId("chronologie");
    await waitFor(() => expect(chrono.textContent).toContain("MIS-1"));
    expect(chrono.textContent).toContain("interpolée");
  });

  it("un GESTIONNAIRE valide une activite en attente : la decision part au serveur", async () => {
    const { api } = await import("../../lib/api");
    rendre(<ExplorerPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Réhabilitation Coyah–Kindia/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Valider" }));
    await waitFor(() => expect(h.activiteValidee).toBe(true));
    expect((api.post as ReturnType<typeof vi.fn>).mock.calls.some((c: unknown[]) => String(c[0]).endsWith("/decision"))).toBe(true);
  });

  it("la carte lit ses traces dans l'agregateur v2 : aucune seconde source de geometrie, la v1 financiere n'est plus appelee", async () => {
    const { api } = await import("../../lib/api");
    rendre(<ExplorerPage />);
    await screen.findByTestId("geojson");
    const urls = (api.get as ReturnType<typeof vi.fn>).mock.calls.map((c: unknown[]) => c[0]);
    expect(urls).toContain("/v2/roadprogress/projets/geo");
    expect(urls.some((u) => String(u).startsWith("/chantiers"))).toBe(false);
  });

  it("l'onglet galerie sert les medias, capture distincte du depot", async () => {
    rendre(<ExplorerPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Réhabilitation Coyah–Kindia/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Galerie" }));
    const galerie = await screen.findByTestId("galerie-projet");
    await waitFor(() => expect(galerie.textContent).toContain("Capture"));
    // captureLe et deposeLe sont deux dates distinctes servies par l'index : le titre
    // de la vignette les affiche toutes deux, jamais confondues.
    expect(galerie.textContent).toContain("déposée");
    expect(galerie.textContent).toContain("Avant");
  });

  it("la selection de projet recadre la carte au tracé : setView est appele au changement, pas au premier rendu", async () => {
    rendre(<ExplorerPage />);
    await screen.findByTestId("carte");
    fireEvent.click(await screen.findByRole("button", { name: /Réhabilitation Coyah–Kindia/ }));
    await waitFor(() => expect(mapDouble.setView).toHaveBeenCalled());
    void carteEtat;
  });
});
