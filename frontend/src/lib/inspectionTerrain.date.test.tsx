import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EntityForm } from "../components/EntityForm";
import { inspectionFields } from "./fieldConfigs";
import { AIDE_DATE_INSPECTION, dateMaxInspection } from "./inspectionTerrain";
import { violationsAccessibilite } from "../test/accessibilite";

/** `POST /api/inspections` refuse une date au-delà de demain : la saisie l'annonce avant que le serveur ne la refuse. */

vi.mock("./api", () => ({ api: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock("../components/TronconPicker", () => ({ TronconPicker: () => <input aria-label="Tronçon inspecté" /> }));
vi.mock("../components/OuvragePicker", () => ({ OuvragePicker: () => <input aria-label="Ouvrage inspecté" /> }));

describe("Date d'inspection", () => {
  it("la dernière date acceptée est demain", () => {
    expect(dateMaxInspection(new Date("2026-11-29T23:30:00.000Z"))).toBe("2026-11-30");
  });
  it("le formulaire annonce la règle, la relie au champ et borne le sélecteur", async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}><EntityForm fields={inspectionFields} onSubmit={async () => {}} /></QueryClientProvider>,
    );
    const champ = screen.getByLabelText("Date d'inspection");
    expect(champ).toHaveAttribute("max", dateMaxInspection());
    expect(champ).toHaveAccessibleDescription(AIDE_DATE_INSPECTION);
    expect(screen.getByText(AIDE_DATE_INSPECTION)).toBeInTheDocument();
    expect(await violationsAccessibilite(container.querySelector("form")!)).toEqual([]);
  });
});
