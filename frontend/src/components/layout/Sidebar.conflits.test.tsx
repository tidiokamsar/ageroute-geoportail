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
import { MODULES } from "../../lib/modules";

// Le serveur lit une liste vide comme « aucun module » (E2E-EO-3) : ces tests de menu donnent donc tous les modules.
const TOUS_MODULES: string[] = MODULES.map((m) => m.key);

function menu(role: string, modulesAutorises: string[] = TOUS_MODULES) {
  h.user = { id: "u", role, modulesAutorises };
  rendreA(<Sidebar open />);
}

describe("Menu : envois a reconcilier et observations terrain", () => {
  it("un gestionnaire a « À valider » (dont les envois a reconcilier) et le mode terrain", () => {
    menu("GESTIONNAIRE");
    expect(screen.getByRole("link", { name: "À valider" })).toHaveAttribute("href", "/inspections/defauts/validation");
    expect(screen.getByRole("link", { name: "Passer en mode terrain" })).toHaveAttribute("href", "/terrain");
  });

  it("un inspecteur a le mode terrain (ses observations) ; aucun lien vers les conflits ni la validation des releves", () => {
    menu("INSPECTEUR");
    expect(screen.getByRole("link", { name: "Passer en mode terrain" })).toBeInTheDocument();
    expect(adresses()).not.toContain("/inspections/conflits");
    expect(adresses()).not.toContain("/inspections/defauts/validation");
  });

  it("sans acces au module Inspections, ni le mode terrain ni les ecrans de releve ne sont proposes", () => {
    menu("GESTIONNAIRE", ["dashboard"]);
    expect(screen.queryByRole("link", { name: "Passer en mode terrain" })).toBeNull();
    expect(screen.getByRole("link", { name: "À valider" })).toHaveAttribute("href", "/portions/validation");
  });
});
