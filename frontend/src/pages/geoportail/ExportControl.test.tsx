import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FiltresReseau } from "../../lib/reseauNational";

/**
 * Centre d'export de la carte : ce que ces tests defendent.
 *   - le bouton « Exporter » ouvre deux groupes : la capture de la vue (PNG, PDF : comportement d'origine) et le reseau routier
 *     national (carte PDF, inventaire Excel, CSV, GeoJSON) ;
 *   - les exports serveur partent avec les filtres de la couche, situations cochees comprises ;
 *   - aucune situation cochee : les exports serveur sont desactives (sinon ils rendraient tout le reseau) ;
 *   - « Carte PDF… » ouvre le dialogue ; Echap ferme le panneau et rend le focus au bouton.
 */

const h = vi.hoisted(() => ({ exports: [] as { format: string; filtres: unknown }[], echec: false }));

vi.mock("../../lib/reseauNational", async (orig) => {
  const mod = await orig<typeof import("../../lib/reseauNational")>();
  return {
    ...mod,
    telechargerExport: vi.fn(async (format: string, filtres: unknown) => {
      if (h.echec) throw new Error("500");
      h.exports.push({ format, filtres });
    }),
  };
});
vi.mock("../../lib/api", () => ({ api: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock("html2canvas", () => ({ default: vi.fn(async () => ({ width: 10, height: 10, toDataURL: () => "data:image/png;base64,AA==" })) }));
vi.mock("jspdf", () => ({ jsPDF: class { addImage() {} save() {} } }));
const toast = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../lib/toast", () => toast);

import { ExportControl } from "./ExportControl";

const FILTRES: FiltresReseau = { situation: ["CONSTRUCTION_EN_COURS", "EN_PROJET"], route: "RN1", region: 3 };

function monter(f: FiltresReseau | "aucun" = FILTRES) {
  const filtresReseau = f === "aucun" ? undefined : f;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const cible = document.createElement("div");
  return render(
    <QueryClientProvider client={qc}>
      <ExportControl targetRef={{ current: cible }} filtresReseau={filtresReseau} vueCarte={() => ({ centre: [9.5, -13.7], zoom: 9, largeurPx: 800, hauteurPx: 600 })} />
    </QueryClientProvider>,
  );
}

beforeEach(() => { h.exports.length = 0; h.echec = false; toast.toast.error.mockClear(); });
afterEach(cleanup);

describe("Centre d'export", () => {
  it("le bouton ouvre la capture de la vue et les quatre exports du réseau national", async () => {
    const u = userEvent.setup();
    monter();
    const bouton = screen.getByRole("button", { name: /Exporter/ });
    expect(bouton).toHaveAttribute("aria-expanded", "false");
    await u.click(bouton);
    expect(bouton).toHaveAttribute("aria-expanded", "true");
    // La capture brute de l'ecran (volet compris, sans mise en page) n'existe plus : la carte sort mise en page ou en image seule.
    const carte = screen.getByRole("group", { name: "La carte" });
    expect(within(carte).getAllByRole("button").map((b) => b.firstChild?.textContent?.trim())).toEqual(["Carte PDF mise en page…", "Image de la carte (PNG)", "Image de la carte (JPEG)"]);
    const reseau = screen.getByRole("group", { name: "Données du réseau routier national" });
    expect(within(reseau).getAllByRole("button").map((b) => b.textContent)).toEqual(["Inventaire Excel", "CSV", "GeoJSON"]);
  });

  it.each([
    ["Inventaire Excel", "xlsx"],
    ["CSV", "csv"],
    ["GeoJSON", "geojson"],
  ] as const)("« %s » demande l'export %s au serveur avec les filtres de la couche", async (entree, format) => {
    const u = userEvent.setup();
    monter();
    await u.click(screen.getByRole("button", { name: /Exporter/ }));
    await u.click(screen.getByRole("button", { name: entree }));
    await waitFor(() => expect(h.exports).toEqual([{ format, filtres: FILTRES }]));
    expect(screen.queryByRole("group", { name: "Réseau routier national" })).toBeNull(); // le panneau se ferme
  });

  it("un export refusé par le serveur est signalé", async () => {
    h.echec = true;
    const u = userEvent.setup();
    monter();
    await u.click(screen.getByRole("button", { name: /Exporter/ }));
    await u.click(screen.getByRole("button", { name: "CSV" }));
    await waitFor(() => expect(toast.toast.error).toHaveBeenCalledWith(expect.stringMatching(/n'a pas pu être produit/)));
  });

  it("aucune situation cochée : les exports serveur sont désactivés et le panneau le dit", async () => {
    const u = userEvent.setup();
    monter({ situation: [] });
    await u.click(screen.getByRole("button", { name: /Exporter/ }));
    for (const n of ["Inventaire Excel", "CSV", "GeoJSON"]) expect(screen.getByRole("button", { name: n })).toBeDisabled();
    expect(screen.getByText(/Aucune situation cochée/)).toBeInTheDocument();
  });

  it("sans filtres fournis, les exports partent sans filtre", async () => {
    const u = userEvent.setup();
    monter("aucun");
    await u.click(screen.getByRole("button", { name: /Exporter/ }));
    await u.click(screen.getByRole("button", { name: "GeoJSON" }));
    await waitFor(() => expect(h.exports).toEqual([{ format: "geojson", filtres: {} }]));
  });

  it("« Carte PDF… » ouvre le dialogue de mise en page", async () => {
    const u = userEvent.setup();
    monter();
    await u.click(screen.getByRole("button", { name: /Exporter/ }));
    await u.click(screen.getByRole("button", { name: /Carte PDF mise en page/ }));
    expect(await screen.findByRole("dialog", { name: "Carte PDF mise en page" })).toBeInTheDocument();
  });

  it("clavier : Bas ouvre sur la première entrée, Échap ferme et rend le focus au bouton", async () => {
    const u = userEvent.setup();
    monter();
    const bouton = screen.getByRole("button", { name: /Exporter/ });
    bouton.focus();
    await u.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: /Carte PDF mise en page/ })).toHaveFocus();
    await u.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Image de la carte (PNG)" })).toHaveFocus();
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "La carte" })).toBeNull();
    expect(bouton).toHaveFocus();
  });
});
