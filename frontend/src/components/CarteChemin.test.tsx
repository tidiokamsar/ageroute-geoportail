import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CarteChemin } from "./CarteChemin";
import type { CheminEntreVilles } from "../lib/cheminVilles";

vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));
vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TileLayer: () => null,
  Polyline: ({ positions }: { positions: [number, number][] }) => <div data-testid="segment-route" data-points={positions.length} />,
  CircleMarker: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  useMap: () => ({ fitBounds: vi.fn() }),
}));

const chemin = {
  troncons: [
    { id: "a", trace: [[-13, 10], [-12.9, 10]] },
    { id: "b", trace: [[-12.8, 10], [-12.7, 10]] },
  ],
} as unknown as CheminEntreVilles;

describe("CarteChemin", () => {
  it("dessine chaque géométrie de tronçon séparément et conserve les extrémités du trou", () => {
    render(<CarteChemin chemin={chemin} localites={[]} nomDepart="Yembering" nomArrivee="Tougué" />);
    const segments = screen.getAllByTestId("segment-route");
    expect(segments).toHaveLength(2);
    expect(segments.map((segment) => segment.getAttribute("data-points"))).toEqual(["2", "2"]);
    expect(screen.getByText(/intervalle visible signale une discontinuité/)).toBeInTheDocument();
  });

  it("signale si l'API ne fournit aucune géométrie", () => {
    render(<CarteChemin chemin={{ troncons: [] } as unknown as CheminEntreVilles} localites={[]} nomDepart="A" nomArrivee="B" />);
    expect(screen.getByRole("status")).toHaveTextContent(/n’a pas fourni les géométries/);
  });
});