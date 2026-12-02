import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { adresses, rendreA } from "../../test/rendreMenu";

/**
 * Le menu : « Envois à réconcilier » (ex-« Conflits de synchronisation ») est reserve aux responsables (ADMIN, GESTIONNAIRE),
 * « Observations terrain » est ouvert a tout agent du module Inspections (par le mode terrain). Le serveur impose le meme partage
 * (la liste des conflits rend 403 a un agent) ; le menu ne fait que ne pas proposer ce qui serait refuse. Le detail par onglet
 * est garde par src/lib/navigation.test.ts et EspaceOnglets.test.tsx.
 */

const h = vi.hoisted(() => ({ user: { id: "u", role: "GESTIONNAIRE", modulesAutorises: [] as string[] } }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../lib/api", () => ({ api: { get: vi.fn(async () => ({ data: {} })), post: vi.fn(async () => ({ data: {} })) } }));

import { Sidebar } from "./Sidebar";
import { EspaceOnglets } from "./EspaceOnglets";
import { MODULES } from "../../lib/modules";

// Le serveur lit une liste vide comme « aucun module » (E2E-EO-3) : ces tests de menu donnent donc tous les modules.
const TOUS_MODULES: string[] = MODULES.map((m) => m.key);

function menu(role: string, modulesAutorises: string[] = TOUS_MODULES) {
  h.user = { id: "u", role, modulesAutorises };
  rendreA(<Sidebar open />);
}

/** Menu ET pages de l'espace « À valider », ouvert sur « Portions à valider » (route ouverte aux quatre roles) : c'est la que
 *  « Envois à réconcilier » apparaitrait s'il etait propose. */
function espaceAValider(role: string, modulesAutorises: string[] = TOUS_MODULES) {
  h.user = { id: "u", role, modulesAutorises };
  rendreA(<><Sidebar open /><EspaceOnglets /></>, "/portions/validation");
}

describe("Menu : envois a reconcilier et observations terrain", () => {
  it("un gestionnaire a « À valider » (dont les envois a reconcilier) et le mode terrain", () => {
    menu("GESTIONNAIRE");
    expect(screen.getByRole("link", { name: "À valider" })).toHaveAttribute("href", "/inspections/defauts/validation");
    expect(screen.getByRole("link", { name: "Passer en mode terrain" })).toHaveAttribute("href", "/terrain");
  });

  it("un administrateur atteint les conflits : lien « Envois à réconcilier » dans les pages de « À valider »", () => {
    espaceAValider("ADMIN", []);
    expect(screen.getByRole("link", { name: "Envois à réconcilier" })).toHaveAttribute("href", "/inspections/conflits");
  });

  it("un gestionnaire aussi", () => {
    espaceAValider("GESTIONNAIRE");
    expect(screen.getByRole("link", { name: "Envois à réconcilier" })).toHaveAttribute("href", "/inspections/conflits");
  });

  it("un inspecteur a le mode terrain ; dans l'espace « À valider » ou il se trouve, aucun lien vers les conflits ni la validation", () => {
    // Revue m3 : l'assertion porte sur l'espace ou le lien apparaitrait (pages de « À valider »), pas sur le seul menu, qui ne
    // mene jamais directement aux conflits. Si le filtre de role cassait, la barre des pages apparaitrait avec ce lien.
    espaceAValider("INSPECTEUR");
    expect(screen.getByRole("link", { name: "Passer en mode terrain" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "À valider" })).toHaveAttribute("aria-current", "page");
    expect(adresses()).not.toContain("/inspections/conflits");
    expect(adresses()).not.toContain("/inspections/defauts/validation");
    expect(screen.queryByRole("link", { name: "Envois à réconcilier" })).toBeNull();
  });

  it("sans acces au module Inspections, ni le mode terrain ni les ecrans de releve ne sont proposes", () => {
    menu("GESTIONNAIRE", ["dashboard"]);
    expect(screen.queryByRole("link", { name: "Passer en mode terrain" })).toBeNull();
    expect(screen.getByRole("link", { name: "À valider" })).toHaveAttribute("href", "/portions/validation");
  });
});
