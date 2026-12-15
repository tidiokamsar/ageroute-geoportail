import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SectionReseau } from "../../lib/reseauNational";
import { FicheSectionReseau } from "./FicheSectionReseau";

/**
 * Fiche d'une section du reseau national : ce que ces tests defendent.
 *   - la situation est toujours accompagnee de « d'après le fichier source, non vérifié sur le terrain » ;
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
  it("dialogue nommé ; la situation porte la mention « non vérifié sur le terrain »", () => {
    render(<FicheSectionReseau section={base} onClose={vi.fn()} />);
    const d = screen.getByRole("dialog", { name: "Section du réseau national : RN1, section 3" });
    const situation = within(d).getByRole("region", { name: "Situation" });
    expect(situation).toHaveTextContent("Construction en cours");
    expect(within(situation).getByRole("note")).toHaveTextContent("Situation d'après le fichier source, non vérifié sur le terrain.");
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
    const corr = screen.getByRole("region", { name: "Correspondance avec les tronçons" });
    expect(within(corr).getByRole("note")).toHaveTextContent(/Rapprochement partielle : le tracé affiché peut ne pas correspondre/);
    unmount();
    render(<FicheSectionReseau section={base} onClose={vi.fn()} />);
    expect(within(screen.getByRole("region", { name: "Correspondance avec les tronçons" })).queryByRole("note")).toBeNull();
  });

  it("les tronçons sont nommés par leur code quand la page le connaît", () => {
    render(<FicheSectionReseau section={base} onClose={vi.fn()} libelleTroncon={(id) => (id === "t-1" ? "GN N0001 0-0003" : undefined)} />);
    expect(screen.getByText("GN N0001 0-0003, t-2")).toBeInTheDocument();
  });

  it("Échap ferme la fiche", async () => {
    const onClose = vi.fn();
    render(<FicheSectionReseau section={base} onClose={onClose} />);
    await userEvent.setup().keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});
