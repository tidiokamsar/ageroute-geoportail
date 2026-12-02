import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { adresses, rendreA } from "../../test/rendreMenu";

/**
 * Menu : deux acces qui ne vont pas de soi.
 *
 *   - « Validateurs » (/gouvernance) est propose a ADMIN ET a tout compte portant `peutDeleguerValidation` (la Direction
 *     Technique est GESTIONNAIRE), comme le serveur (delegations.controller.ts) et la garde de route (ProtectedRoute.test.tsx).
 *     Il vit dans l'espace Administration, epingle en bas du menu ;
 *   - « Portions à valider » (/portions/validation) : la route est ouverte a tout compte connecte. Le menu y mene pour les
 *     quatre roles, par l'espace « À valider » (regroupe sous « Autres espaces » pour un lecteur ou un agent : a un clic, pas
 *     retire).
 */
const h = vi.hoisted(() => ({ user: { id: "u", role: "GESTIONNAIRE" } as Record<string, unknown> }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../lib/api", () => ({ api: { get: vi.fn(async () => ({ data: {} })), post: vi.fn(async () => ({ data: {} })) } }));

import { Sidebar } from "./Sidebar";

// Rendu sur la carte : un espace principal pour les quatre roles (sur « / », l'Accueil d'un agent est parmi les « autres »
// espaces, et le groupe s'ouvrirait de lui-meme).
function menu(user: Record<string, unknown>, chemin = "/geoportail") {
  h.user = user;
  rendreA(<Sidebar />, chemin);
}

describe("Menu : désignation des validateurs", () => {
  it("un gestionnaire qui porte le droit voit l'Administration, qui le mene a /gouvernance", () => {
    menu({ id: "dt", role: "GESTIONNAIRE", peutDeleguerValidation: true, modulesAutorises: [] });
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/gouvernance");
    // Il n'est pas administrateur : les écrans réservés à ADMIN restent absents.
    expect(adresses()).not.toContain("/utilisateurs");
  });

  it("un gestionnaire sans le droit n'a aucun lien vers /gouvernance", () => {
    menu({ id: "g", role: "GESTIONNAIRE", peutDeleguerValidation: false, modulesAutorises: [] });
    expect(adresses()).not.toContain("/gouvernance");
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/administration/baremes");
  });

  it("un lecteur qui porte le droit n'a que « Validateurs » en administration", () => {
    menu({ id: "l", role: "LECTEUR", peutDeleguerValidation: true, modulesAutorises: [] });
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/gouvernance");
  });

  it("un administrateur voit l'Administration", () => {
    menu({ id: "a", role: "ADMIN", modulesAutorises: [] });
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/utilisateurs");
  });
});

describe("Menu : portions à valider", () => {
  it.each(["LECTEUR", "INSPECTEUR"])("%s atteint « À valider », vers /portions/validation, en ouvrant « Autres espaces »", (role) => {
    menu({ id: "u", role, modulesAutorises: [] });
    expect(screen.queryByRole("link", { name: "À valider" })).toBeNull();
    const autres = screen.getByRole("button", { name: /Autres espaces/ });
    expect(autres).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(autres);
    expect(autres).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "À valider" })).toHaveAttribute("href", "/portions/validation");
  });

  it.each(["GESTIONNAIRE", "ADMIN"])("%s voit « À valider » d'emblee", (role) => {
    menu({ id: "u", role, modulesAutorises: [] });
    expect(screen.getByRole("link", { name: "À valider" })).toBeInTheDocument();
  });
});
