import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EvenementRp } from "../../lib/roadprogressApi";
import { GalerieChronologie } from "./GalerieChronologie";

const { lire, get } = vi.hoisted(() => ({ lire: vi.fn(), get: vi.fn() }));
vi.mock("../../lib/roadprogressApi", () => ({ lireChronologie: lire }));
vi.mock("../../lib/api", () => ({ api: { get } }));

function ouvrir(evenements: EvenementRp[]) {
  lire.mockResolvedValue({
    evenements, bornes: { debut: null, fin: null },
    sansDate: { activites: 0, photos: 1, missions: 0 },
  });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <GalerieChronologie projetId="chantier-1" />
  </QueryClientProvider>);
}

const photo = (mediaId: string, date: string | null): EvenementRp => ({
  type: "PHOTO", mediaId, date, fichier: `${mediaId}.jpg`, observationId: "observation-1",
});

beforeEach(() => {
  get.mockReset().mockRejectedValue(new Error("Fichier absent de la fixture"));
});

describe("galerie et chronologie de projet", () => {
  it("compare uniquement des photos datées dans l’ordre et borne le chargement des fichiers", async () => {
    get.mockImplementation(() => new Promise<never>(() => undefined));
    ouvrir([
      photo("sans-date", null), photo("recente", "2026-12-15T12:30:00Z"),
      ...Array.from({ length: 13 }, (_, i) => photo(`photo-${i}`, "2026-12-12T12:30:00Z")),
      photo("ancienne", "2026-12-01T12:30:00Z"),
    ]);
    const comparaison = await screen.findByLabelText("Photos avant et après");
    const vues = within(comparaison).getAllByRole("figure");
    expect(vues[0]).toHaveTextContent("1 déc. 2026");
    expect(vues[1]).toHaveTextContent("15 déc. 2026");
    expect(get).toHaveBeenCalledTimes(14);
    fireEvent.click(screen.getByRole("button", { name: "Photos suivantes" }));
    expect(screen.getByText("Page 2 sur 2")).toBeVisible();
    expect(get).toHaveBeenCalledTimes(18);
    fireEvent.change(screen.getByRole("combobox", { name: /^Photo antérieure/ }), { target: { value: "photo-0" } });
    expect(within(comparaison).getAllByRole("figure")[0]).toHaveTextContent("12 déc. 2026");
  });

  it("affiche la transition source et ne télécharge les notes audio qu’à la demande", async () => {
    ouvrir([
      { type: "TRANSITION_OT", date: "2026-12-15T12:30:00Z", otId: "ot-1", action: "CHANGER_STATUT", de: null, vers: "EN_COURS" },
      { type: "AUDIO", date: null, deposeLe: "2026-12-15T12:31:00Z", mediaId: "audio", fichier: "audio.ogg", mimeType: "audio/ogg", observationId: "observation-1" },
    ]);
    expect(await screen.findByText(/État initial non renseigné → EN COURS/)).toBeVisible();
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir la note audio" }));
    expect(get).toHaveBeenCalledWith("/photos/audio.ogg", expect.objectContaining({ responseType: "blob" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Note audio inaccessible");
  });
});
