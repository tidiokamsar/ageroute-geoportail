import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { VALEURS_COLLECTE_DEFAUT } from "../capture/parametres";

/** Écran ADMIN des paramètres de collecte (D-C1-4 « collecte », 01/12/2026) : profil RN1, jeu personnalisé, justification obligatoire. */
const h = vi.hoisted(() => ({ puts: [] as unknown[] }));
vi.mock("../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => url.endsWith("/historique")
      ? { data: { historique: [] } }
      : { data: { parametres: { profil: "DEFAUT", version: 0, valeurs: VALEURS_COLLECTE_DEFAUT, approuvePar: null, approuveLe: null, justification: null, lisible: true }, profils: [{ code: "DEFAUT", libelle: "d", valeurs: VALEURS_COLLECTE_DEFAUT }, { code: "EXPERIMENTATION_RN1", libelle: "r", valeurs: VALEURS_COLLECTE_DEFAUT }] } }),
    put: vi.fn(async (_url: string, corps: unknown) => { h.puts.push(corps); return { data: {} }; }),
  },
}));
import { ParametresCollectePage } from "./ParametresCollectePage";

beforeEach(() => { h.puts = []; });

describe("ParametresCollectePage", () => {
  it("affiche les valeurs en vigueur ; sans justification, aucun geste ; avec, le profil RN1 part au serveur", async () => {
    render(<ParametresCollectePage />);
    expect(await screen.findByText(/aucune version posée/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Espacement des photos automatiques/)).toHaveValue(100);
    const rn1 = screen.getByRole("button", { name: /Expérimentation RN1/ });
    expect(rn1).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Justification/), { target: { value: "Lancement de l'essai RN1" } });
    expect(rn1).toBeEnabled();
    fireEvent.click(rn1);
    await waitFor(() => expect(h.puts).toEqual([{ profil: "EXPERIMENTATION_RN1", justification: "Lancement de l'essai RN1" }]));
  });

  it("un jeu incohérent (alerte au-dessus du critique) est signalé et ne part pas", async () => {
    render(<ParametresCollectePage />);
    await screen.findByText(/aucune version posée/);
    fireEvent.change(screen.getByLabelText(/Justification/), { target: { value: "Essai d'un jeu faux" } });
    fireEvent.change(screen.getByLabelText(/Alerte de stockage/), { target: { value: "90" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/incohérent/);
    expect(screen.getByRole("button", { name: /jeu personnalisé/ })).toBeDisabled();
  });
});
