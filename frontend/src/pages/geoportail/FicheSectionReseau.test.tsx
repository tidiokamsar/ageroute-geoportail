import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { SectionReseau } from "../../lib/reseauNational";

const h = vi.hoisted(() => ({ role: "LECTEUR", modifications: [] as unknown[] }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: { id: "u", role: h.role } }) }));
vi.mock("../../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../lib/reseauNational", async (orig) => ({
  ...(await orig<typeof import("../../lib/reseauNational")>()),
  modifierSection: vi.fn(async (id: string, champs: Record<string, unknown>) => {
    h.modifications.push({ id, ...champs });
    return { ...base, ...champs, mention: (champs.mention as string) || null, situationMotif: (champs.situationMotif as string) || null };
  }),
}));

import { FicheSectionReseau as FicheBrute } from "./FicheSectionReseau";

function FicheSectionReseau(p: React.ComponentProps<typeof FicheBrute>) {
  return <QueryClientProvider client={new QueryClient()}><FicheBrute {...p} /></QueryClientProvider>;
}

/**
 * Fiche d'une section du reseau national : ce que ces tests defendent.
 *   - la situation est modifiable par un ADMIN ou un GESTIONNAIRE (situation, description, observation), pas par un LECTEUR ;
 *   - la longueur geographique n'est donnee que pour une correspondance exacte ou forte, « non fiable » sinon ;
 *   - un rapprochement partiel ou a verifier est signale ;
 *   - dialogue nomme, Echap ferme.
 */

const base: SectionReseau = {
  id: "s-1", route: "RN1", rang: 3, origine: "Coyah", extremite: "Kindia", revetementSource: "RB", distanceKm: 85.2, mention: "Travaux en cours",
  situation: "CONSTRUCTION_EN_COURS", situationMotif: "Mention « en cours »", correspondance: "EXACTE", confiance: 0.93, longueurTronconsKm: 84.7,
  criteres: {}, ligneSource: 7, tronconIds: ["t-1", "t-2"], regions: ["Kindia"], source: "RESEAU ROUTIER NATIONAL.xls", dateReference: "2026-12-14",
  geometrie: null,
};

const longueur = () => {
  const terme = screen.getByText("Longueur géographique");
  return terme.nextElementSibling as HTMLElement;
};

afterEach(cleanup);

describe("Fiche d'une section", () => {
  it("dialogue nommé ; la situation s'affiche sans avertissement « non vérifié » (demande du 15/12/2026)", () => {
    h.role = "LECTEUR";
    render(<FicheSectionReseau section={base} onClose={vi.fn()} />);
    const d = screen.getByRole("dialog", { name: "Section du réseau national : RN1, section 3" });
    const situation = within(d).getByRole("region", { name: "Situation" });
    expect(situation).toHaveTextContent("Construction en cours");
    expect(situation).not.toHaveTextContent("non vérifié");
    expect(within(situation).queryByRole("button", { name: /Modifier/ })).toBeNull();
  });

  it("un GESTIONNAIRE modifie la situation, la description et l'observation", async () => {
    h.role = "GESTIONNAIRE";
    h.modifications.length = 0;
    const u = userEvent.setup();
    render(<FicheSectionReseau section={base} onClose={vi.fn()} />);
    await u.click(screen.getByRole("button", { name: /Modifier/ }));
    await u.selectOptions(screen.getByRole("combobox", { name: "Situation" }), "RECONSTRUCTION_EN_COURS");
    await u.clear(screen.getByLabelText("Description des travaux"));
    await u.type(screen.getByLabelText("Description des travaux"), "Reprise de la chaussée");
    await u.type(screen.getByLabelText("Observation"), "Constat du 15/12");
    await u.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(h.modifications).toEqual([{ id: "s-1", situation: "RECONSTRUCTION_EN_COURS", mention: "Reprise de la chaussée", situationMotif: "Mention « en cours »Constat du 15/12" }]);
    expect((await screen.findAllByText("Reconstruction en cours")).length).toBeGreaterThan(0);
    h.role = "LECTEUR";
  });

  it.each(["EXACTE", "FORTE"] as const)("correspondance %s : la longueur géographique est donnée", (correspondance) => {
    render(<FicheSectionReseau section={{ ...base, correspondance }} onClose={vi.fn()} />);
    expect(longueur()).toHaveTextContent("84,7 km (tronçons rapprochés)");
  });

  it.each(["PARTIELLE", "A_VERIFIER", "SANS_CORRESPONDANCE"] as const)("correspondance %s : la longueur est dite non fiable", (correspondance) => {
    render(<FicheSectionReseau section={{ ...base, correspondance }} onClose={vi.fn()} />);
    expect(longueur()).toHaveTextContent(/^Non fiable/);
    expect(longueur()).not.toHaveTextContent("84,7");
  });

  it("un rapprochement partiel est signalé comme tracé incertain ; une correspondance exacte ne l'est pas", () => {
    const { unmount } = render(<FicheSectionReseau section={{ ...base, correspondance: "PARTIELLE" }} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Tronçons/ }));
    const corr = screen.getByRole("region", { name: "Correspondance avec les tronçons" });
    expect(within(corr).getByRole("note")).toHaveTextContent(/Rapprochement partielle : le tracé affiché peut ne pas correspondre/);
    unmount();
    render(<FicheSectionReseau section={base} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Tronçons/ }));
    expect(within(screen.getByRole("region", { name: "Correspondance avec les tronçons" })).queryByRole("note")).toBeNull();
  });

  it("les tronçons sont nommés par leur code quand la page le connaît", () => {
    render(<FicheSectionReseau section={base} onClose={vi.fn()} libelleTroncon={(id) => (id === "t-1" ? "GN N0001 0-0003" : undefined)} />);
    fireEvent.click(screen.getByRole("button", { name: /Tronçons/ }));
    expect(screen.getByText("GN N0001 0-0003, t-2")).toBeInTheDocument();
  });

  it("Échap ferme la fiche", async () => {
    const onClose = vi.fn();
    render(<FicheSectionReseau section={base} onClose={onClose} />);
    await userEvent.setup().keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});
