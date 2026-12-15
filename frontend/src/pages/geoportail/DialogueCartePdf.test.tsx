import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FiltresReseau, SectionReseau } from "../../lib/reseauNational";

/**
 * Dialogue « Carte PDF » : ce que ces tests defendent.
 *   - aperçu PUIS telechargement : le bouton de telechargement est inactif tant qu'aucun apercu n'a ete prepare ;
 *   - les sections sont lues avec les filtres du mode choisi (filtres de la couche en mode « nationale », region du modele « par
 *     region ») et avec leur geometrie ; le fond vient de /troncons/geo ;
 *   - le modele « Par région » exige une region ;
 *   - Echap ferme le dialogue.
 * Le canvas et l'ecriture du PDF ne tournent pas sous jsdom : `rendreApercu`, `rendrePdf` et `chargerLogo` sont simules, la mise en
 * page (`composerPage`) est la vraie.
 */

const h = vi.hoisted(() => ({ appels: [] as { url: string; params?: Record<string, string> }[], sauve: [] as string[] }));

const SECTION: SectionReseau = {
  id: "s-1", route: "RN1", rang: 1, origine: "Conakry", extremite: "Coyah", revetementSource: "RB", distanceKm: 50, mention: "En cours",
  situation: "CONSTRUCTION_EN_COURS", situationMotif: null, correspondance: "EXACTE", confiance: 0.95, longueurTronconsKm: 49.8,
  criteres: {}, ligneSource: 4, tronconIds: ["t-1"], regions: ["Kindia"], source: "RESEAU ROUTIER NATIONAL.xls", dateReference: "2026-12-14",
  geometrie: { type: "MultiLineString", coordinates: [[[-13.7, 9.5], [-13.4, 9.7]]] },
};

vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string, cfg?: { params?: Record<string, string> }) => {
      h.appels.push({ url, params: cfg?.params });
      if (url === "/regions") return { data: [{ id: 3, nom: "Kindia" }, { id: 4, nom: "Labé" }] };
      if (url === "/troncons/geo") return { data: [{ id: "t-1", code: "GN N0001", nom: "RN1", classe: "RN", etat: "BON", longueurKm: 50, region: "Kindia", geometry: JSON.stringify({ type: "LineString", coordinates: [[-13.7, 9.5], [-13.4, 9.7]] }) }] };
      if (url === "/v2/reseau-national/sections") return { data: { sections: [SECTION] } };
      return { data: [] };
    }),
  },
}));
vi.mock("../../lib/exportCartePdf", async (orig) => {
  const mod = await orig<typeof import("../../lib/exportCartePdf")>();
  return {
    ...mod,
    chargerLogo: vi.fn(async () => null),
    rendreApercu: vi.fn(async () => "data:image/png;base64,AA=="),
    rendrePdf: vi.fn(() => ({ save: (nom: string) => { h.sauve.push(nom); } })),
  };
});

import { DialogueCartePdf } from "./DialogueCartePdf";

const sections = () => h.appels.filter((a) => a.url === "/v2/reseau-national/sections");

function monter(filtresCourants: FiltresReseau = { situation: ["CONSTRUCTION_EN_COURS"], route: "RN1" }) {
  const onFermer = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <DialogueCartePdf ouvert onFermer={onFermer} filtresCourants={filtresCourants} vueCarte={() => ({ centre: [9.6, -13.6], zoom: 10, largeurPx: 800, hauteurPx: 600 })} />
    </QueryClientProvider>,
  );
  return { onFermer };
}

beforeEach(() => { h.appels.length = 0; h.sauve.length = 0; });
afterEach(cleanup);

describe("Dialogue Carte PDF", () => {
  it("est un dialogue nommé dont les réglages sont des champs nommés", async () => {
    monter();
    const d = await screen.findByRole("dialog", { name: "Carte PDF du réseau routier national" });
    expect(d).toBeInTheDocument();
    for (const n of ["Carte actuelle", "Carte nationale", "Personnalisée"]) expect(screen.getByRole("radio", { name: new RegExp(n) })).toBeInTheDocument();
    for (const n of ["Titre", "Sous-titre", "Format", "Résolution"]) expect(screen.getByLabelText(n)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Télécharger le PDF" })).toBeDisabled();
  });

  it("aperçu puis téléchargement, avec les filtres de la couche et la géométrie", async () => {
    const u = userEvent.setup();
    monter();
    await screen.findByRole("dialog");
    await u.click(screen.getByRole("button", { name: "Aperçu" }));
    expect(await screen.findByRole("img", { name: /Aperçu de la page : Réseau routier national de la Guinée/ })).toBeInTheDocument();
    expect(screen.getByText(/1 section dessinée/)).toBeInTheDocument();
    expect(sections()).toHaveLength(1);
    expect(sections()[0].params).toEqual({ situation: "CONSTRUCTION_EN_COURS", route: "RN1" }); // pas de geometrie=0
    expect(h.appels.some((a) => a.url === "/troncons/geo")).toBe(true);
    const telecharger = screen.getByRole("button", { name: "Télécharger le PDF" });
    expect(telecharger).toBeEnabled();
    await u.click(telecharger);
    expect(h.sauve).toHaveLength(1);
    expect(h.sauve[0]).toMatch(/^carte-reseau-routier-national-de-la-guinee-\d{8}\.pdf$/);
  });

  it("changer un réglage rend l'aperçu caduc : il faut le refaire avant de télécharger", async () => {
    const u = userEvent.setup();
    monter();
    await screen.findByRole("dialog");
    await u.click(screen.getByRole("button", { name: "Aperçu" }));
    await screen.findByRole("img", { name: /Aperçu de la page/ });
    await u.selectOptions(screen.getByLabelText("Format"), "A3_PAYSAGE");
    expect(screen.queryByRole("img", { name: /Aperçu de la page/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Télécharger le PDF" })).toBeDisabled();
  });

  it("le modèle « Par région » exige une région, puis cadre sur ses sections", async () => {
    const u = userEvent.setup();
    monter();
    await screen.findByRole("dialog");
    await u.click(screen.getByRole("radio", { name: /Personnalisée/ }));
    await u.selectOptions(screen.getByLabelText("Modèle"), "REGION");
    expect(screen.getByRole("alert")).toHaveTextContent(/Choisissez une région/);
    expect(screen.getByRole("button", { name: "Aperçu" })).toBeDisabled();
    const region = screen.getByLabelText("Région");
    await waitFor(() => expect(region.querySelectorAll("option")).toHaveLength(3));
    await u.selectOptions(region, "3");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("Titre")).toHaveValue("Réseau routier national : région de Kindia");
    await u.click(screen.getByRole("button", { name: "Aperçu" }));
    await screen.findByRole("img", { name: /Aperçu de la page/ });
    expect(sections()[0].params).toEqual({ region: "3" }); // les filtres de la couche ne s'appliquent pas a un modele
  });

  it("aucune situation cochée dans la couche : la carte nationale ne se prépare pas, et le dialogue le dit", async () => {
    monter({ situation: [] });
    await screen.findByRole("dialog");
    expect(screen.getByRole("alert")).toHaveTextContent(/Aucune situation n'est cochée/);
    expect(screen.getByRole("button", { name: "Aperçu" })).toBeDisabled();
  });

  it("Échap ferme le dialogue", async () => {
    const u = userEvent.setup();
    const { onFermer } = monter();
    await screen.findByRole("dialog");
    await u.keyboard("{Escape}");
    expect(onFermer).toHaveBeenCalled();
  });
});
