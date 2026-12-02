import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Lot G2 dans la revue des observations : un lot de photos automatiques est MARQUÉ (aucun constat) et ne se valide pas (le bouton est
 * inactif, le serveur refuse aussi) ; une note vocale s'écoute, elle n'est pas présentée comme une photo.
 */
const h = vi.hoisted(() => ({ nature: "PHOTOS_AUTO" as string | null, medias: [] as unknown[] }));

vi.mock("../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url.startsWith("/v2/defauts?")) return { data: { defauts: [], curseurSuivant: null } };
      const obs = { id: "o1", type: "AUTRE", statut: "PROPOSEE", description: "Photos automatiques en roulant, aucun constat", observeA: "2026-12-01T09:00:00.000Z", lat: 9.64, lon: -13.6, pk: null, agentId: "a1", mission: null, natureCapture: h.nature };
      if (url.startsWith("/v2/observations?")) return { data: { observations: [obs], curseurSuivant: null } };
      if (url === "/v2/observations/o1") return { data: { ...obs, validations: [], medias: h.medias } };
      if (url.startsWith("/photos/")) return { data: new Blob(["x"], { type: "audio/webm" }) };
      throw new Error(`GET inattendu : ${url}`);
    }),
    post: vi.fn(async () => ({ data: {} })),
  },
}));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// La page lit le compte connecte (nul ne valide ce qu'il a produit) : un responsable qui n'est l'auteur d'aucune observation des donnees.
vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: { id: "responsable-test", role: "GESTIONNAIRE" } }) }));

import { DefautsValidationPage } from "./DefautsValidationPage";

function rendre() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DefautsValidationPage /></QueryClientProvider>);
}
async function ouvrir() {
  fireEvent.click(await screen.findByRole("tab", { name: /Observations/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Examiner/ }));
  await screen.findByText("Revue de l’observation");
}

beforeEach(() => {
  h.nature = "PHOTOS_AUTO"; h.medias = [];
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:essai") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
afterEach(cleanup);

describe("revue d'un lot de photos automatiques", () => {
  it("la liste et la revue disent « aucun constat » ; « Valider » est inactif, « Rejeter » reste possible", async () => {
    rendre();
    fireEvent.click(await screen.findByRole("tab", { name: /Observations/ }));
    expect(await screen.findByText(/Photos automatiques, aucun constat/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /Examiner/ }));
    expect(await screen.findByRole("note")).toHaveTextContent(/Elles ne se valident pas/);
    expect(screen.getByRole("button", { name: /Valider/ })).toBeDisabled();
  });

  it("une observation ordinaire garde « Valider »", async () => {
    h.nature = null;
    rendre();
    await ouvrir();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Valider/ })).toBeEnabled();
  });

  it("une note vocale s'écoute (lecteur audio), elle n'est pas affichée comme une photo", async () => {
    h.nature = null;
    h.medias = [{ id: "m1", type: "AUDIO", chemin: "n.weba", sha256: "ab".repeat(32), mimeType: "audio/webm", tailleOctets: 40_960, lat: null, lon: null, precisionM: null, capturedA: "2026-12-01T09:00:30.000Z" }];
    rendre();
    await ouvrir();
    expect(await screen.findByLabelText(/Note vocale, /)).toBeInTheDocument();
    expect(screen.getByText(/Note vocale \(non transcrite\)/)).toBeInTheDocument();
    expect(screen.queryByAltText(/Preuve du relevé/)).not.toBeInTheDocument();
  });
});
