import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { violationsAccessibilite } from "../../test/accessibilite";
import { PageEspace, BadgeEtat } from "./PageEspace";

/**
 * Gabarit de page (section 7.2) : titre h1, une phrase (celle du glossaire par defaut), une action principale, les actions
 * secondaires dans « ⋯ », les badges d'etat, le contenu. Il range, il ne retire rien.
 */
const rendre = (ui: React.ReactElement, chemin = "/control-tower") => render(<MemoryRouter initialEntries={[chemin]}>{ui}</MemoryRouter>);

describe("PageEspace", () => {
  it("titre h1 et phrase du glossaire de l'ecran", () => {
    rendre(<PageEspace titre="Synthèse d'exploitation" chemin="/control-tower"><p>contenu</p></PageEspace>);
    expect(screen.getByRole("heading", { level: 1, name: "Synthèse d'exploitation" })).toBeInTheDocument();
    expect(screen.getByText(/Ce qui est à traiter dans chaque module/)).toBeInTheDocument();
    expect(screen.getByText("contenu")).toBeInTheDocument();
  });

  it("une action principale visible, les secondaires dans le menu « Autres actions »", () => {
    const imprimer = vi.fn();
    rendre(
      <PageEspace titre="T" description="d" actionPrincipale={<button type="button">Exporter</button>} actionsSecondaires={[{ libelle: "Imprimer", onSelect: imprimer }]} badges={<BadgeEtat>Provisoire</BadgeEtat>}>
        <p>c</p>
      </PageEspace>,
    );
    expect(screen.getByRole("button", { name: "Exporter" })).toBeInTheDocument();
    expect(screen.getByText("Provisoire")).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Imprimer" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "Autres actions" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Imprimer" }));
    expect(imprimer).toHaveBeenCalledTimes(1);
  });

  it("passe axe", async () => {
    const { container } = rendre(<PageEspace titre="T" actionPrincipale={<button type="button">A</button>} actionsSecondaires={[{ libelle: "B", onSelect: () => {} }]}><p>c</p></PageEspace>);
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});
