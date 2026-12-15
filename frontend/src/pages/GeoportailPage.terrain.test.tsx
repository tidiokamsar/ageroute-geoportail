import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { violationsAccessibilite } from "../test/accessibilite";
import { elementSuperposition } from "../components/terrain/terrain.testutil";

/**
 * Carte principale, lot F2 : ce que ces tests défendent.
 *
 *   - la rubrique « Relevés terrain » n'existe que pour un compte qui a le module `inspections` ; sans lui, RIEN de terrain n'est demandé au serveur ;
 *   - le constaté vient de `/v2/terrain/superposition` ; `/troncons/geo` est lu SANS paramètre de terrain ;
 *   - l'état constaté remplace l'état officiel par défaut pour les comptes internes (arbitrage), l'interrupteur se coupe, le marquage reste ;
 *   - un LECTEUR (superposition seule) ne reçoit ni relevés ni traces ;
 *   - la légende explique le marquage ; la rubrique n'a aucune violation axe.
 */

const h = vi.hoisted(() => ({
  role: "GESTIONNAIRE",
  modules: ["inspections"] as string[],
  appels: [] as { url: string; params?: Record<string, unknown> }[],
  elements: [] as unknown[],
  troncons: [] as unknown[],
}));

vi.mock("../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string, cfg?: { params?: Record<string, unknown> }) => {
      h.appels.push({ url, params: cfg?.params });
      if (url === "/troncons/geo") return { data: h.troncons };
      if (url === "/v2/terrain/superposition") return { data: { genereLe: "x", elements: h.elements, suivant: null } };
      if (url === "/v2/terrain/carte") return { data: { epingles: [], suivant: null, traces: [], tracesTronquees: false } };
      if (url === "/v2/geo/contour") throw new Error("404");
      if (url === "/dashboard/kpis") return { data: { longueurTotaleKm: 100, tronconsCount: 1, ouvragesCount: 0, chantiersEnCours: 0, pointsNoirsCount: 0 } };
      if (url.includes("/fiche")) return { data: null };
      if (url.startsWith("/audit") || url.startsWith("/documents")) return { data: { data: [] } };
      return { data: [] };
    }),
    post: vi.fn(async () => ({ data: {} })),
    put: vi.fn(async () => ({ data: {} })),
  },
}));
vi.mock("axios", async (orig) => {
  const mod = await orig<typeof import("axios")>();
  return { ...mod, default: { ...mod.default, get: vi.fn(async () => ({ data: { type: "FeatureCollection", features: [] } })) } };
});
vi.mock("react-leaflet", async (orig) => {
  const mod = await orig<typeof import("react-leaflet")>();
  return { ...mod, GeoJSON: () => null, Polyline: () => null, CircleMarker: () => null, Pane: () => null };
});
vi.mock("../components/RechercheVille", () => ({ RechercheVille: () => null }));
vi.mock("../components/session/PanneauRefusDroits", () => ({ PanneauRefusDroits: () => null }));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../lib/auth", async (orig) => {
  const mod = await orig<typeof import("../lib/auth")>();
  return { ...mod, useAuth: () => ({ user: { id: "u", role: h.role, modulesAutorises: h.modules } }) };
});

import { GeoportailPage } from "./GeoportailPage";

const TRONCON = {
  id: "t-1", code: "GN N0001", nom: "RN1", classe: "RN", etat: "BON", longueurKm: 12.5, region: "Conakry", revetement: "BITUME", pkDebut: 0, pkFin: 12.5,
  geometry: JSON.stringify({ type: "LineString", coordinates: [[-13.7, 9.5], [-13.6, 9.6]] }),
};

function rendre(url = "/geoportail") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><GeoportailPage /></MemoryRouter></QueryClientProvider>);
}
const terrain = () => h.appels.filter((a) => a.url.startsWith("/v2/terrain"));

beforeEach(() => {
  h.role = "GESTIONNAIRE"; h.modules = ["inspections"]; h.appels.length = 0; h.troncons = [TRONCON]; h.elements = [elementSuperposition()];
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

describe("Qui voit la rubrique « Relevés terrain »", () => {
  it("un gestionnaire avec le module : rubrique, période, substitution ACTIVE par défaut, et le décompte des constats", async () => {
    rendre();
    expect(await screen.findByRole("button", { name: /Relevés terrain/ })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Période des relevés affichés" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Afficher l'état constaté à la place de l'état officiel/ })).toBeChecked();
    expect(await screen.findByText(/1 tronçon et 0 ouvrage portent un constat non validé/)).toBeInTheDocument();
  });
  it("sans le module `inspections` : aucune rubrique et AUCUNE requête de terrain ; l'ADMIN (exempté) l'a : contre-épreuve", async () => {
    h.modules = ["troncons"];
    const { unmount } = rendre();
    await screen.findByRole("button", { name: /Réseau routier/ });
    expect(screen.queryByRole("button", { name: /Relevés terrain/ })).toBeNull();
    expect(terrain()).toEqual([]);
    unmount();
    h.role = "ADMIN"; h.modules = [];
    rendre();
    expect(await screen.findByRole("button", { name: /Relevés terrain/ })).toBeInTheDocument();
    await waitFor(() => expect(terrain().length).toBeGreaterThan(0));
  });
  // Decision D-C1-6 du 01/12/2026 (CONTROLE-ACCES.md ; CONTRAT-CAPTURE-TERRAIN.md 14.1) : le LECTEUR dote du module lit SES releves
  // (portee « les siens et ceux de ses missions », filtree par le serveur). Avant elle, il n'avait que la superposition : ce test le
  // verifiait et etait devenu perime.
  it("un LECTEUR avec le module (D-C1-6) : rubrique « Relevés terrain » complète (période, substitution) et superposition demandée", async () => {
    h.role = "LECTEUR";
    rendre();
    expect(await screen.findByRole("button", { name: /Relevés terrain/ })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Période des relevés affichés" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Afficher l'état constaté à la place de l'état officiel/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Constaté, non validé/ })).toBeNull();
    await waitFor(() => expect(terrain().map((a) => a.url)).toContain("/v2/terrain/superposition"));
  });
});

describe("D'où vient le constaté", () => {
  it("/v2/terrain/superposition est lue, et /troncons/geo reste lue SANS aucun paramètre de terrain", async () => {
    rendre();
    await waitFor(() => expect(terrain().map((a) => a.url)).toContain("/v2/terrain/superposition"));
    const geo = h.appels.filter((a) => a.url === "/troncons/geo");
    expect(geo.length).toBeGreaterThan(0);
    for (const g of geo) expect(g.params).toBeUndefined();
  });
  it("couper la couche arrête les requêtes de constat et retire l'explication de la légende", async () => {
    const u = userEvent.setup({ delay: null });
    rendre();
    expect(await screen.findByLabelText("Légende des relevés de terrain")).toBeInTheDocument();
    await waitFor(() => expect(terrain().map((a) => a.url)).toContain("/v2/terrain/superposition"));
    await u.click(screen.getByRole("checkbox", { name: /^Relevés terrain/ }));
    await waitFor(() => expect(screen.queryByLabelText("Légende des relevés de terrain")).toBeNull());
    expect(screen.queryByRole("radiogroup", { name: "Période des relevés affichés" })).toBeNull();
  });
  it("le mode « un seul élément » (lien externe) ne dessine ni ne demande rien de terrain", async () => {
    rendre("/geoportail?select=troncon&id=t-1");
    await screen.findByRole("dialog", { name: /Fiche : / });
    expect(terrain().map((a) => a.url)).not.toContain("/v2/terrain/superposition");
    expect(terrain().map((a) => a.url)).not.toContain("/v2/terrain/carte");
  });
});

describe("Légende et fiche", () => {
  it("la légende explique le liseré, la pastille, les formes des épingles, le contour piqué et les traces", async () => {
    rendre();
    const legende = await screen.findByLabelText("Légende des relevés de terrain");
    expect(legende).toHaveTextContent("Liseré violet et pastille « Constaté, non validé »");
    expect(legende).toHaveTextContent("Observation (rond)");
    expect(legende).toHaveTextContent("Défaut (losange)");
    expect(legende).toHaveTextContent("Inspection (carré)");
    expect(legende).toHaveTextContent("Contour piqué : relevé à valider");
    expect(legende).toHaveTextContent("Trace de roulage");
    // L'état déclaré garde SA légende, distincte.
    expect(screen.getByText(/Trait pointillé : état déclaré, non constaté sur le terrain/)).toBeInTheDocument();
  });
  it("la fiche d'un tronçon porte le bloc « Dernier relevé » en tête pour un compte autorisé, et pas pour les autres", async () => {
    const { unmount } = rendre("/geoportail?select=troncon&id=t-1");
    expect(await screen.findByRole("region", { name: "Dernier relevé de terrain" })).toBeInTheDocument();
    unmount();
    h.modules = [];
    rendre("/geoportail?select=troncon&id=t-1");
    await screen.findByRole("dialog", { name: /Fiche : / });
    expect(screen.queryByRole("region", { name: "Dernier relevé de terrain" })).toBeNull();
  });
});

describe("Accessibilité", () => {
  it("la rubrique « Relevés terrain » et la légende n'ont aucune violation axe", async () => {
    rendre();
    const rubrique = (await screen.findByRole("button", { name: /Relevés terrain/ })).closest("div")!;
    expect(await violationsAccessibilite(rubrique)).toEqual([]);
    expect(await violationsAccessibilite(await screen.findByLabelText("Légende des relevés de terrain"))).toEqual([]);
    expect(within(rubrique).getAllByRole("checkbox").length).toBeGreaterThanOrEqual(2);
  });
});
