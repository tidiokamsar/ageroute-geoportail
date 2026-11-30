import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { constat, elementSuperposition, rendre } from "../../components/terrain/terrain.testutil";

/** Fiche d'un ouvrage, lot F2 : le constat non validé est dit AVEC l'état officiel, jamais à sa place. */

vi.mock("../../lib/api", () => ({ api: { get: vi.fn(async () => ({ data: { data: [] } })), put: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
vi.mock("../../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { DetailPanel } from "./DetailPanel";
import type { OuvrageGeoPoint } from "./types";

const OUVRAGE = { id: "o-1", nom: "Pont exemple", type: "PONT", etat: "MOYEN", region: "Conakry", lat: 9.5, lon: -13.7 } as OuvrageGeoPoint;
const CONSTAT = elementSuperposition({ entite: "OUVRAGE", id: "o-1", code: null, nom: "Pont exemple", etatOfficiel: "MOYEN", etatConstate: "CRITIQUE", champs: { etat: constat({ valeurOfficielle: "MOYEN", valeurConstatee: "CRITIQUE" }) } });

describe("DetailPanel : ouvrage constaté", () => {
  it("dit « État officiel : Moyen ; constaté le 03/11 par … : Critique (non validé) » et qu'un autre responsable doit valider", () => {
    rendre(<DetailPanel feature={{ kind: "ouvrage", data: OUVRAGE }} onClose={() => {}} constatTerrain={CONSTAT} />);
    const bloc = screen.getByRole("region", { name: "Constat non validé" });
    expect(bloc).toHaveTextContent("État officiel : Moyen ; constaté le 03/11 par Agent Exemple : Critique (non validé)");
    expect(bloc).toHaveTextContent("Constaté, non validé");
    expect(bloc).toHaveTextContent("Un autre responsable doit valider");
  });
  it("sans constat : aucun bloc", () => {
    rendre(<DetailPanel feature={{ kind: "ouvrage", data: OUVRAGE }} onClose={() => {}} />);
    expect(screen.queryByRole("region", { name: "Constat non validé" })).toBeNull();
  });
});

describe("DetailPanel : onglet État d'un ouvrage (revue M7)", () => {
  const ouvrir = () => fireEvent.click(screen.getByRole("button", { name: /^État$/ }));
  it("« État officiel » ; ni « observé » ni « constaté » sans provenance", () => {
    rendre(<DetailPanel feature={{ kind: "ouvrage", data: OUVRAGE }} onClose={() => {}} />);
    ouvrir();
    expect(screen.getByText("État officiel")).toBeInTheDocument();
    expect(screen.queryByText(/observé/i)).toBeNull();
    expect(screen.queryByText(/constaté/i)).toBeNull();
  });
  it("avec une provenance d'inspection portant sur la valeur affichée : « constaté » et « non validé par un tiers »", () => {
    const element = { ...CONSTAT, etatOfficielProvenance: { source: "INSPECTION_TERRAIN", observeLe: "2026-11-01T00:00:00.000Z", valideParUnTiers: false } };
    rendre(<DetailPanel feature={{ kind: "ouvrage", data: OUVRAGE }} onClose={() => {}} constatTerrain={element} />);
    ouvrir();
    expect(screen.getByText("Constaté le 01/11/2026, auteur non communiqué.")).toBeInTheDocument();
    expect(screen.getByText("Écrit directement par une inspection, non validé par un tiers")).toBeInTheDocument();
  });
});
