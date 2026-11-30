import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { violationsAccessibilite } from "../test/accessibilite";
import { InfoMethodologie } from "./InfoMethodologie";

/**
 * « À propos de ces chiffres » (etape 4). Ce que ces tests defendent :
 *   - le texte deplace est a un clic, dans un tiroir lateral titre (dialogue) qui se ferme par Echap ;
 *   - tant que le tiroir est ferme, le texte reste dans la page pour l'IMPRESSION seulement (classe `hidden print:block`) :
 *     une page imprimee ne perd aucune reserve ;
 *   - axe ne releve aucune violation, tiroir ferme ou ouvert.
 */
describe("InfoMethodologie", () => {
  it("ouvre un tiroir titre qui porte le texte deplace, et Echap le ferme", async () => {
    render(<InfoMethodologie><p>Le perimetre ne couvre pas les pistes rurales.</p></InfoMethodologie>);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "À propos de ces chiffres" }));
    const tiroir = await screen.findByRole("dialog", { name: "À propos de ces chiffres" });
    expect(within(tiroir).getByText("Le perimetre ne couvre pas les pistes rurales.")).toBeInTheDocument();
    // Ouvert, la copie d'impression disparait : le texte n'est qu'une fois dans la page.
    expect(screen.queryByTestId("info-methodologie-impression")).toBeNull();
    fireEvent.keyDown(tiroir, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ferme, le texte reste imprime : copie masquee a l'ecran, affichee a l'impression", () => {
    render(<InfoMethodologie><p>Poids provisoires.</p></InfoMethodologie>);
    const copie = screen.getByTestId("info-methodologie-impression");
    expect(copie.className).toMatch(/\bhidden\b/);
    expect(copie.className).toMatch(/print:block/);
    expect(copie).toHaveTextContent("Poids provisoires.");
  });

  it("passe axe, ferme puis ouvert", async () => {
    const { container } = render(<InfoMethodologie><p>Texte.</p></InfoMethodologie>);
    expect(await violationsAccessibilite(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "À propos de ces chiffres" }));
    expect(await violationsAccessibilite(await screen.findByRole("dialog"))).toEqual([]);
  });
});
