// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axios from "axios";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicCartePage } from "./PublicCartePage";

const { zoom, flyToBounds } = vi.hoisted(() => ({ zoom: vi.fn(() => 7), flyToBounds: vi.fn() }));
vi.mock("react-leaflet", async () => {
  const { latLngBounds } = await import("leaflet");
  const map = {
    getZoom: zoom,
    getBounds: () => latLngBounds([[7, -16], [13, -8]]),
    flyToBounds,
  };
  return {
    MapContainer: ({ children }: { children: ReactNode }) => <div data-testid="carte">{children}</div>,
    Polyline: ({ children, positions }: { children: ReactNode; positions: [number, number][] }) =>
      <div data-testid="trace" data-coordonnees={JSON.stringify(positions)}>{children}</div>,
    Tooltip: ({ children }: { children: ReactNode }) => children,
    TileLayer: () => null, CircleMarker: () => null, Marker: () => null, GeoJSON: () => null,
    useMap: () => map, useMapEvents: () => map,
  };
});
vi.mock("../components/RechercheVille", () => ({
  RechercheVille: ({ onAppliquer }: { onAppliquer: (v: unknown) => void }) =>
    <button type="button" onClick={() => onAppliquer({
      a: { nom: "Labé", lat: 11.32, lon: -12.28 },
      b: { nom: "Siguiri", lat: 11.42, lon: -9.17 },
    })}>Chercher Labé vers Siguiri</button>,
}));

const fonds = {
  troncons: [{ id: "hors-chemin", nom: "Route de fond", classe: "RN", etat: "BON", longueurM: 12_000,
    geometry: JSON.stringify({ type: "LineString", coordinates: [[-12.28, 11.32], [-11.92, 11.35]] }) }],
  ouvrages: [], chantiers: [], pointsNoirs: [],
};

function ouvrirCarte() {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><PublicCartePage /></QueryClientProvider></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("itinéraire de la carte publique", () => {
  it("affiche les traces parcourues dans l’ordre, y compris la voirie locale absente du fond", async () => {
    const lire = vi.spyOn(axios, "get").mockImplementation(async (url) => ({
      data: url.endsWith("/chemin") ? {
        longueurM: 323_000,
        troncons: [
          { id: "axe", ordre: 1, code: "RN-8", nom: "RN8", classe: "RN", etat: "BON",
            longueurM: 40_000, partiel: true, trace: [[-12.28, 11.32], [-11.92, 11.35]],
            traceEntiere: [[-12.4, 11.28], [-12.35, 11.3], [-12.28, 11.32], [-11.92, 11.35]] },
          { id: "locale", ordre: 2, code: "ACC-5", nom: "Accès local", classe: "NON_CLASSEE", etat: "INCONNU",
            longueurM: 2_300, partiel: false, trace: [[-11.92, 11.35], [-9.17, 11.42]] },
        ],
        avertissements: [],
      } : fonds,
    }));
    ouvrirCarte();
    await screen.findByText("Route de fond");
    fireEvent.click(screen.getByRole("button", { name: "Chercher Labé vers Siguiri" }));
    expect(await screen.findByText(/323 km/)).toBeInTheDocument();
    expect(lire).toHaveBeenCalledWith("/api/public/carte/chemin", expect.objectContaining({
      params: { deLat: 11.32, deLon: -12.28, versLat: 11.42, versLon: -9.17 },
    }));
    const carte = within(screen.getByTestId("carte"));
    expect(carte.queryByText("Route de fond")).toBeNull();
    expect(carte.getAllByTestId("trace").map((trace) => trace.dataset.coordonnees)).toEqual([
      "[[11.32,-12.28],[11.35,-11.92]]",
      "[[11.35,-11.92],[11.42,-9.17]]",
    ]);
    expect(flyToBounds).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Tronçons du trajet (2)"));
    fireEvent.click(screen.getByRole("button", { name: "RN8 · RN-8" }));
    expect(within(screen.getByRole("dialog", { name: "Route" })).getByText("RN-8")).toBeInTheDocument();
    expect(carte.getAllByTestId("trace").map((trace) => trace.dataset.coordonnees)).toContain(
      "[[11.28,-12.4],[11.3,-12.35],[11.32,-12.28],[11.35,-11.92]]",
    );
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    fireEvent.click(screen.getByRole("button", { name: "Accès local · ACC-5" }));
    expect(within(screen.getByRole("dialog", { name: "Route" })).getByText("ACC-5")).toBeInTheDocument();
  });

  it("explique un refus du graphe et laisse la carte sans trajet approximatif", async () => {
    vi.spyOn(axios, "get").mockImplementation(async (url) => {
      if (url.endsWith("/chemin")) throw { isAxiosError: true, response: { data: { error: "Réseau non raccordé." } } };
      return { data: fonds };
    });
    ouvrirCarte();
    await screen.findByText("Route de fond");
    fireEvent.click(screen.getByRole("button", { name: "Chercher Labé vers Siguiri" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Réseau non raccordé.");
    expect(screen.queryAllByTestId("trace")).toHaveLength(0);
  });
});
