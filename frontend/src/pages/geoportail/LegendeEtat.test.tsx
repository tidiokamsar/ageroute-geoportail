import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { LegendeEtat } from "./LegendeEtat";

/** Revue m4 : substitution active, la légende dit que le trait d'un tronçon constaté montre la valeur PROPOSÉE. */
describe("Légende : état constaté à la place de l'officiel", () => {
  const PHRASE = /la couleur et le motif du trait sont ceux de la valeur proposée, non validée/;
  it("dite quand la substitution est active", () => {
    render(<LegendeEtat releves substitution />);
    expect(screen.getByText(PHRASE)).toBeInTheDocument();
  });
  it("absente sinon, et absente sans la couche des relevés (export)", () => {
    const { rerender } = render(<LegendeEtat releves substitution={false} />);
    expect(screen.queryByText(PHRASE)).toBeNull();
    rerender(<LegendeEtat releves={false} substitution />);
    expect(screen.queryByText(PHRASE)).toBeNull();
  });
});
