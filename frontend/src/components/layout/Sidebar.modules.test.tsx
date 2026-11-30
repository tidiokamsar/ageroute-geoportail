import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { adresses, rendreA } from "../../test/rendreMenu";

/**
 * Menu lateral et modules (E2E-EO-3). Le serveur lit une liste de modules VIDE comme « aucun module » : le menu ne doit pas promettre
 * « Images satellite » (ni aucun autre module) a un compte dont personne n'a encore choisi les modules. Le menu montre des espaces ;
 * chacun mene a son premier onglet AUTORISE, jamais a un ecran de module refuse.
 */
const h = vi.hoisted(() => ({ user: { id: "u", role: "GESTIONNAIRE", modulesAutorises: [] as string[] | undefined } }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));

import { Sidebar } from "./Sidebar";

describe("Sidebar : modules autorises", () => {
  it("liste vide : aucune entree ne mene a un ecran de module (ni Images satellite, ni Routes, ni Géoportail) ; « Carte » disparait", () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: [] };
    rendreA(<Sidebar open />);
    for (const refuse of ["/teledetection", "/troncons", "/geoportail", "/ouvrages", "/inspections", "/chantiers", "/rapports"]) {
      expect(adresses(), refuse).not.toContain(refuse);
    }
    expect(screen.queryByRole("link", { name: "Carte" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Passer en mode terrain" })).toBeNull();
    // Les espaces dont une route est hors module restent : Patrimoine (gestion des portions), Accueil (synthese d'exploitation).
    expect(screen.getByRole("link", { name: "Patrimoine" })).toHaveAttribute("href", "/portions/gestion");
    expect(screen.getByRole("link", { name: "Accueil" })).toHaveAttribute("href", "/control-tower");
  });

  it("liste renseignee : seules les entrees des modules listes menent a un ecran de module", () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["teledetection"] };
    rendreA(<Sidebar open />);
    expect(adresses()).not.toContain("/troncons");
    expect(screen.queryByRole("link", { name: "Carte" })).toBeNull();
    expect(screen.getByRole("link", { name: "Surveillance" })).toBeInTheDocument();
  });

  it("ADMIN : toutes les entrees, meme avec une liste vide", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<Sidebar open />);
    expect(screen.getByRole("link", { name: "Carte" })).toHaveAttribute("href", "/geoportail");
    expect(screen.getByRole("link", { name: "Patrimoine" })).toHaveAttribute("href", "/troncons");
    expect(screen.getByRole("link", { name: "Passer en mode terrain" })).toBeInTheDocument();
  });
});
