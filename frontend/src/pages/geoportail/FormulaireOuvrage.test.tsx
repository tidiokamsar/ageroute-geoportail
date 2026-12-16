import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ puts: [] as { url: string; corps: unknown }[] }));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async () => ({ data: { id: "o-1", nom: "Pont sur la Fatala", type: "PONT", etat: "NON_EVALUE", pk: 12.5, longueurM: null, remarques: null, derniereInspectionDate: null } })),
    put: vi.fn(async (url: string, corps: unknown) => { h.puts.push({ url, corps }); return { data: {} }; }),
  },
}));
vi.mock("../../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { FormulaireOuvrage, corpsModification, versValeurs } from "./FormulaireOuvrage";

afterEach(cleanup);

/** La fiche d'un ouvrage se modifie depuis la carte (15/12/2026) : seuls les champs changes partent, convertis. */
describe("formulaire d'un ouvrage", () => {
  it("n'envoie que ce qui change, nombres convertis, champ vide ignore", () => {
    const avant = versValeurs({ nom: "A", type: "PONT", etat: "NON_EVALUE", pk: 3 });
    expect(corpsModification(avant, { ...avant, etat: "MAUVAIS", longueurM: "12,5", nbTravees: "2", remarques: "Fissures" }))
      .toEqual({ etat: "MAUVAIS", longueurM: 12.5, nbTravees: 2, remarques: "Fissures" });
    expect(corpsModification(avant, { ...avant })).toEqual({});
  });

  it("modifie l'etat et les observations puis enregistre par PUT /ouvrages/:id", async () => {
    h.puts.length = 0;
    const u = userEvent.setup();
    const fin = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><FormulaireOuvrage id="o-1" onTermine={fin} /></QueryClientProvider>);
    await u.selectOptions(await screen.findByLabelText("État"), "MAUVAIS");
    await u.type(screen.getByLabelText("Observations"), "Garde-corps arraché");
    await u.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(h.puts).toEqual([{ url: "/ouvrages/o-1", corps: { etat: "MAUVAIS", remarques: "Garde-corps arraché" } }]);
    expect(fin).toHaveBeenCalled();
  });
});
