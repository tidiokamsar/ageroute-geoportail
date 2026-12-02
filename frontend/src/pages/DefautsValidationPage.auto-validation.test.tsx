import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Nul ne valide ce qu'il a produit (le serveur refuse en 403 AUTO_VALIDATION). Constat en production du 02/12/2026 : un ADMIN
 * auteur d'un releve en roulant cliquait « Valider » et lisait « Une erreur est survenue ». La revue le dit desormais AVANT,
 * et desactive « Valider » et « Rejeter » ; le refus du serveur, s'il arrive quand meme, est affiche avec son explication.
 */
const h = vi.hoisted(() => ({ compte: "a1", postErreur: null as unknown }));

vi.mock("../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url.startsWith("/v2/defauts?")) return { data: { defauts: [], curseurSuivant: null } };
      const obs = { id: "o1", type: "DEGRADATION", statut: "PROPOSEE", description: "Releve en roulant, session essai", observeA: "2026-12-01T09:00:00.000Z", lat: 9.64, lon: -13.6, pk: null, agentId: "a1", mission: null, natureCapture: null };
      if (url.startsWith("/v2/observations?")) return { data: { observations: [obs], curseurSuivant: null } };
      if (url === "/v2/observations/o1") return { data: { ...obs, validations: [], medias: [] } };
      throw new Error(`GET inattendu : ${url}`);
    }),
    post: vi.fn(async () => { if (h.postErreur) throw h.postErreur; return { data: {} }; }),
  },
}));
const toasts = vi.hoisted(() => ({ erreurs: [] as string[] }));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn((m: string) => { toasts.erreurs.push(m); }) } }));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: { id: h.compte, role: "ADMIN" } }) }));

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

beforeEach(() => { h.compte = "a1"; h.postErreur = null; toasts.erreurs.length = 0; });
afterEach(cleanup);

describe("revue d'une observation par son propre auteur", () => {
  it("l'auteur, meme ADMIN, lit qu'une autre personne doit decider ; « Valider » et « Rejeter » sont inactifs", async () => {
    rendre();
    await ouvrir();
    expect(screen.getByRole("note")).toHaveTextContent(/Vous avez produit cette observation/);
    expect(screen.getByRole("button", { name: /Valider/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Rejeter/ })).toBeDisabled();
  });

  it("une autre personne garde les deux decisions", async () => {
    h.compte = "responsable-2";
    rendre();
    await ouvrir();
    expect(screen.queryByText(/Vous avez produit cette observation/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Valider/ })).toBeEnabled();
  });

  it("un refus du serveur affiche son explication, pas « Une erreur est survenue »", async () => {
    h.compte = "responsable-2";
    h.postErreur = { response: { status: 403, data: { message: "Un objet ne peut pas être validé par la personne qui l'a produit.", motif: "AUTO_VALIDATION" } } };
    rendre();
    await ouvrir();
    fireEvent.click(screen.getByRole("button", { name: /Valider/ }));
    await vi.waitFor(() => expect(toasts.erreurs).toContain("Un objet ne peut pas être validé par la personne qui l'a produit."));
  });
});
