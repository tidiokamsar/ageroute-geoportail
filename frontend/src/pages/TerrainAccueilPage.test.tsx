import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { violationsAccessibilite } from "../test/accessibilite";
import { rendreA } from "../test/rendreMenu";

/**
 * Accueil du mode terrain (`/terrain`). Ce que ces tests defendent :
 *   - quatre grosses tuiles (96 px au moins), chacune vers une route EXISTANTE, avec les acces secondaires visibles ;
 *   - « Importer une trace GPS » est l'action secondaire de « Mes envois » ; l'etat de la file locale est affiche ;
 *   - la page ne demande RIEN au serveur (elle doit fonctionner hors ligne) ;
 *   - un compte sans le module Inspections n'a aucune tuile, et le dit ; axe ne releve aucune violation.
 */
const h = vi.hoisted(() => ({ user: { id: "u", role: "INSPECTEUR", modulesAutorises: ["inspections", "dashboard"] } as Record<string, unknown> }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../lib/api", () => ({ api }));
vi.mock("../components/layout/SyncStatusBadge", () => ({ SyncStatusBadge: () => <span>2 à synchroniser</span> }));

import { TerrainAccueilPage } from "./TerrainAccueilPage";

describe("TerrainAccueilPage", () => {
  it("quatre tuiles d'au moins 96 px, vers les routes existantes, avec leurs acces secondaires", () => {
    rendreA(<TerrainAccueilPage />, "/terrain");
    expect(screen.getByRole("heading", { level: 1, name: "Mode terrain" })).toBeInTheDocument();
    const tuiles: [RegExp, string][] = [
      [/^Inspecter ici/, "/inspections/terrain"],
      [/^Enregistrer en roulant/, "/inspections/releve/enregistrer"],
      [/^Qualifier ma portion/, "/inspections/terrain/portions"],
      [/^Mes envois/, "/inspections/releve/envoyes"],
    ];
    for (const [nom, to] of tuiles) {
      const lien = screen.getByRole("link", { name: nom });
      expect(lien).toHaveAttribute("href", to);
      expect(lien.className).toContain("min-h-[96px]");
    }
    expect(screen.getByRole("link", { name: /^Relever un défaut/ })).toHaveAttribute("href", "/inspections/terrain/defauts");
    expect(screen.getByRole("link", { name: /^Noter une observation/ })).toHaveAttribute("href", "/inspections/terrain/observations");
    expect(screen.getByRole("link", { name: /^Importer une trace GPS/ })).toHaveAttribute("href", "/inspections/releve");
    expect(screen.getByText("2 à synchroniser")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ouvrir la vue d'ensemble du réseau" })).toHaveAttribute("href", "/");
  });

  // Revue m2 : la page ne promet pas plus que ce qu'elle tient hors ligne. Les ecrans de saisie marchent sans reseau ; la liste des
  // envois et l'import d'une trace GPS exigent le reseau, et la page le dit sur ces deux liens.
  it("dit exactement ce qui marche sans reseau et ce qui exige le reseau", () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: ["inspections", "dashboard"] };
    rendreA(<TerrainAccueilPage />, "/terrain");
    expect(screen.getByText(/exigent le réseau/)).toBeInTheDocument();
    expect(screen.queryByText(/utilisables sans réseau\./)).toBeNull();
    expect(screen.getByRole("link", { name: /^Mes envois/ })).toHaveTextContent("En ligne seulement");
    expect(screen.getByRole("link", { name: /^Importer une trace GPS/ })).toHaveTextContent("En ligne seulement");
    for (const nom of [/^Inspecter ici/, /^Enregistrer en roulant/, /^Qualifier ma portion/, /^Relever un défaut/, /^Noter une observation/]) {
      expect(screen.getByRole("link", { name: nom })).not.toHaveTextContent("En ligne seulement");
    }
  });

  it("ne demande rien au serveur (utilisable hors ligne)", () => {
    rendreA(<TerrainAccueilPage />, "/terrain");
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("sans le module Inspections : aucune tuile, et l'ecran le dit", () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["dashboard"] };
    rendreA(<TerrainAccueilPage />, "/terrain");
    expect(screen.queryByRole("link", { name: /^Inspecter ici/ })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("n'a pas accès aux écrans de terrain");
  });

  it("passe axe", async () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: ["inspections"] };
    const { container } = rendreA(<TerrainAccueilPage />, "/terrain");
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});
