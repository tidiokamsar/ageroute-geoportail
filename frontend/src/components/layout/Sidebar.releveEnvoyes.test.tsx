import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { adresses, liensActifs, rendreA } from "../../test/rendreMenu";

/**
 * Menu lateral et liste des releves envoyes (« Relevés reçus », ou « Mes envois » pour un agent). Ce que ces tests defendent.
 *   - la liste est un onglet de l'espace Surveillance : sur la liste comme sur le detail d'un releve, « Surveillance » est la
 *     SEULE entree active (pas le mode terrain, qui porte « Enregistrer en roulant » et « Importer une trace GPS ») ;
 *   - pour un lecteur, Surveillance est regroupe sous « Autres espaces », qui s'ouvre de lui-meme quand la page en fait partie ;
 *   - elle suit le module `inspections` : un compte dont les modules ne l'incluent pas n'a pas de lien vers elle.
 */

const h = vi.hoisted(() => ({ user: { id: "u", role: "LECTEUR", modulesAutorises: [] as string[] } }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));

import { Sidebar } from "./Sidebar";
import { MODULES } from "../../lib/modules";

const TOUS_MODULES: string[] = MODULES.map((m) => m.key);

describe("Sidebar : releves envoyes", () => {
  it("sur la liste, seule « Surveillance » est active, et le groupe « Autres espaces » est ouvert pour la montrer", () => {
    h.user = { id: "u", role: "LECTEUR", modulesAutorises: TOUS_MODULES };
    rendreA(<Sidebar open />, "/inspections/releve/envoyes");
    expect(liensActifs()).toEqual(["Surveillance"]);
    expect(screen.getByRole("button", { name: /Autres espaces/ })).toHaveAttribute("aria-expanded", "true");
  });
  it("sur le detail d'un releve, seule « Surveillance » reste active", () => {
    h.user = { id: "u", role: "LECTEUR", modulesAutorises: TOUS_MODULES };
    rendreA(<Sidebar open />, "/inspections/releve/envoyes/11111111-2222-4333-8444-555555555555");
    expect(liensActifs()).toEqual(["Surveillance"]);
  });
  it("le mode terrain (« Enregistrer en roulant », « Importer une trace GPS ») ne s'active pas sur la liste des releves envoyes", () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: TOUS_MODULES };
    rendreA(<Sidebar open />, "/inspections/releve/envoyes");
    expect(liensActifs()).toEqual(["Surveillance"]);
  });
  it("un compte restreint a d'autres modules que « inspections » n'a ni lien vers la liste, ni le mode terrain", () => {
    h.user = { id: "u", role: "LECTEUR", modulesAutorises: ["alertes"] };
    rendreA(<Sidebar open />, "/inspections/releve/envoyes");
    expect(screen.queryByRole("link", { name: "Passer en mode terrain" })).toBeNull();
    expect(adresses()).not.toContain("/inspections/releve/envoyes");
    expect(adresses()).not.toContain("/inspections");
  });
  it("un compte dont les modules incluent « inspections » y accede (Surveillance commence par les inspections)", () => {
    h.user = { id: "u", role: "LECTEUR", modulesAutorises: ["inspections"] };
    rendreA(<Sidebar open />, "/inspections/releve/envoyes");
    expect(screen.getByRole("link", { name: "Surveillance" })).toHaveAttribute("href", "/inspections");
  });
});
