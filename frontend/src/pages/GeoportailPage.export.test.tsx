import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { elementSuperposition } from "../components/terrain/terrain.testutil";

/**
 * Revue F2, M2 : l'export PNG ou PDF de la carte montre l'état OFFICIEL seulement. Un fichier exporté circule hors de l'application :
 * aucun constat non validé ne doit y figurer (contrat, section 1.2). La superposition est masquée pendant la capture, puis restaurée,
 * y compris si la capture échoue.
 *
 * `html2canvas` ne peut pas tourner sous jsdom : il est remplacé par un témoin qui photographie le DOM AU MOMENT de la capture.
 */

const h = vi.hoisted(() => ({
  captures: [] as { texte: string; html: string; classe: string }[],
  echec: false,
  appels: [] as string[],
  role: "GESTIONNAIRE",
  modules: ["inspections"] as string[],
}));

vi.mock("html2canvas", () => ({
  default: vi.fn(async (cible: HTMLElement) => {
    h.captures.push({ texte: cible.textContent ?? "", html: cible.innerHTML, classe: cible.className });
    if (h.echec) throw new Error("capture impossible");
    return { width: 10, height: 10, getContext: () => null, toDataURL: () => "data:image/png;base64,AA==" };
  }),
}));
vi.mock("jspdf", () => ({ jsPDF: class { addImage() {} save() {} } }));
vi.mock("../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      h.appels.push(url);
      if (url === "/troncons/geo") return { data: [{ id: "t-1", code: "GN N0001", nom: "RN1", classe: "RN", etat: "BON", longueurKm: 12.5, region: "Conakry", geometry: JSON.stringify({ type: "LineString", coordinates: [[-13.7, 9.5], [-13.6, 9.6]] }) }] };
      if (url === "/v2/terrain/superposition") return { data: { genereLe: "x", elements: [elementSuperposition()], suivant: null } };
      if (url === "/v2/terrain/carte") return { data: { epingles: [], suivant: null, traces: [], tracesTronquees: false } };
      if (url === "/v2/geo/contour") throw new Error("404");
      if (url === "/dashboard/kpis") return { data: { longueurTotaleKm: 100, tronconsCount: 1, ouvragesCount: 0, chantiersEnCours: 0, pointsNoirsCount: 0 } };
      return { data: [] };
    }),
    post: vi.fn(), put: vi.fn(),
  },
}));
vi.mock("react-leaflet", async (orig) => {
  const mod = await orig<typeof import("react-leaflet")>();
  return { ...mod, GeoJSON: () => null, Polyline: () => null, CircleMarker: () => null, Pane: ({ children }: { children?: React.ReactNode }) => <>{children}</> };
});
vi.mock("../components/RechercheVille", () => ({ RechercheVille: () => null }));
vi.mock("../components/session/PanneauRefusDroits", () => ({ PanneauRefusDroits: () => null }));
vi.mock("../components/terrain/PropositionsLocales", () => ({ PropositionsLocales: () => <div data-testid="locales" /> }));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../lib/auth", async (orig) => {
  const mod = await orig<typeof import("../lib/auth")>();
  return { ...mod, useAuth: () => ({ user: { id: "u", role: h.role, modulesAutorises: h.modules } }) };
});

import { GeoportailPage } from "./GeoportailPage";

const TERRAIN = /non valid|constat non|Liseré violet|Relevés terrain|bdri-pastille-constate|bdri-releve-epingle/i;

function rendre() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/geoportail"]}><GeoportailPage /></MemoryRouter></QueryClientProvider>);
}

async function exporter(format: "Image de la carte (PNG)" | "Image de la carte (JPEG)") {
  const u = userEvent.setup({ delay: null });
  const { container } = rendre();
  await screen.findByText(/1 tronçon et 0 ouvrage portent un constat non validé/);
  await waitFor(() => expect(container.querySelector(".bdri-pastille-constate")).not.toBeNull());
  await u.click(screen.getByRole("button", { name: /Exporter/ }));
  await u.click(screen.getByRole("button", { name: format }));
  await waitFor(() => expect(h.captures.length).toBeGreaterThanOrEqual(1));
  return container;
}

beforeEach(() => { h.captures.length = 0; h.echec = false; h.appels.length = 0; h.role = "GESTIONNAIRE"; h.modules = ["inspections"]; });

describe("Export de la carte : l'état officiel seulement", () => {
  it.each(["Image de la carte (PNG)", "Image de la carte (JPEG)"] as const)("%s : au moment de la capture, ni pastille, ni liseré, ni rubrique, ni légende du constaté", async (format) => {
    await exporter(format);
    for (const c of h.captures) {
      expect(c.texte).not.toMatch(TERRAIN);
      expect(c.html).not.toMatch(TERRAIN);
    }
    // C'est la carte seule qui est capturee (ni le volet ni la page), plus la photo d'ecran entiere d'autrefois.
    expect(h.captures[0].classe).toContain("leaflet-container");
  });
  it("après la capture, tout est restauré", async () => {
    const container = await exporter("Image de la carte (PNG)");
    await waitFor(() => expect(container.querySelector(".bdri-pastille-constate")).not.toBeNull());
    expect(screen.getByLabelText("Légende des relevés de terrain")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Relevés terrain/ })).toBeInTheDocument();
  });
  it("si la capture échoue, tout est restauré aussi", async () => {
    h.echec = true;
    const container = await exporter("Image de la carte (PNG)");
    await waitFor(() => expect(screen.getByRole("button", { name: /Relevés terrain/ })).toBeInTheDocument());
    await waitFor(() => expect(container.querySelector(".bdri-pastille-constate")).not.toBeNull());
    expect(screen.getByLabelText("Légende des relevés de terrain")).toBeInTheDocument();
  });
});

describe("La fiche d'un tronçon constaté, pour un LECTEUR (revue M7)", () => {
  async function attendreCarte() {
    h.role = "LECTEUR";
    const { container } = rendre();
    await waitFor(() => expect(container.querySelector(".bdri-pastille-constate")).not.toBeNull());
    return container;
  }
  async function constatDansLaFiche() {
    const fiche = await screen.findByRole("dialog", { name: /Fiche : / });
    expect(within(fiche).getByRole("region", { name: "Constat non validé" })).toHaveTextContent("(non validé)");
    // D-C1-6 (01/12/2026) : le LECTEUR dote du module lit SON dernier releve (portee « les siens », filtree par le serveur). Avant
    // la decision, ce test exigeait l'inverse et etait devenu perime.
    expect(h.appels.some((u) => u.includes("dernier-releve"))).toBe(true);
  }
  it("depuis la pastille de la carte", async () => {
    const container = await attendreCarte();
    fireEvent.click(container.querySelector(".bdri-pastille-constate")!);
    await constatDansLaFiche();
  });
  it("depuis la liste des constats du panneau (clavier)", async () => {
    await attendreCarte();
    const u = userEvent.setup({ delay: null });
    const liste = screen.getByRole("list", { name: "Constats non validés", hidden: true });
    within(liste).getByRole("button", { hidden: true }).focus();
    await u.keyboard("{Enter}");
    await constatDansLaFiche();
  });
});

describe("Module « inspections » retiré (revue m3)", () => {
  it("la rubrique disparaît, les saisies restées sur l'appareil restent montrées", async () => {
    h.modules = ["troncons"];
    rendre();
    expect(await screen.findByTestId("locales")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Relevés terrain/ })).toBeNull();
  });
});
