import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { dernierReleve, rendre } from "./terrain/terrain.testutil";

/**
 * Fiche du tronçon, lot F2 : le bloc « Dernier relevé » est EN TÊTE de l'onglet Infos, pour un compte autorisé seulement,
 * avec l'état officiel et l'état constaté côte à côte.
 */

const h = vi.hoisted(() => ({ user: { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] } as { id: string; role: string; modulesAutorises: string[] }, appels: [] as string[] }));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: h.user }), canWrite: () => true }));
vi.mock("../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      h.appels.push(url);
      if (url === "/troncons/t-1/fiche") {
        return { data: { troncon: { id: "t-1", code: "GN N0001", nom: "RN1", classe: "RN", region: { nom: "Conakry" }, longueurKm: 12, revetement: "BITUME", pkDebut: 1, pkFin: 13, traficMoyenJma: null, etat: "BON" }, longueurGeometriqueM: 12000, ouvrages: [], pointsNoirs: [], postes: [], chantiers: [], inspections: [], portions: [], defauts: [], missions: [], couverture: null, repartitions: null, chevauchements: [] } };
      }
      if (url === "/qualite/Troncon/t-1") return { data: { champs: [] } };
      if (url === "/v2/terrain/troncons/t-1/dernier-releve") return { data: dernierReleve() };
      throw new Error(`URL inattendue ${url}`);
    }),
  },
}));

import { TronconFicheModal } from "./TronconFicheModal";

beforeEach(() => { h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] }; h.appels.length = 0; });

describe("Fiche tronçon : Dernier relevé", () => {
  it("en tête de l'onglet Infos, avant la ligne « Code », avec l'état constaté non validé", async () => {
    rendre(<TronconFicheModal open onClose={() => {}} tronconId="t-1" />);
    const bloc = await screen.findByRole("region", { name: "Dernier relevé de terrain" });
    await screen.findByText("Relevé le plus récent du tronçon");
    const code = screen.getByText("Code");
    expect(bloc.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("État constaté")).toBeInTheDocument();
    expect(screen.getByText("Constaté, non validé")).toBeInTheDocument();
  });
  it("sans le module `inspections` : pas de bloc, aucune requête de terrain, la fiche reste intacte", async () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["troncons"] };
    rendre(<TronconFicheModal open onClose={() => {}} tronconId="t-1" />);
    await screen.findByText("Code");
    expect(screen.queryByRole("region", { name: "Dernier relevé de terrain" })).toBeNull();
    expect(h.appels.some((u) => u.startsWith("/v2/terrain"))).toBe(false);
  });
});
