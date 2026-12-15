import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ETAT_INITIAL_COUCHE_RESEAU, SITUATIONS, type EtatCoucheReseau, type SectionReseau, type SyntheseReseau } from "../../lib/reseauNational";

/**
 * Rubrique « Situation des routes et travaux » : ce que ces tests defendent.
 *   - une case par situation, cochee selon l'etat, avec le nombre de sections de l'import actif ;
 *   - si des filtres sont poses, le nombre qui y repond ;
 *   - la recherche par numero de route est normalisee (« 1 » donne RN1) ; une saisie sans chiffre est signalee et ignoree ;
 *   - la mention « d'après le fichier source, non vérifié sur le terrain » est dite.
 */

const SYNTHESE: SyntheseReseau = {
  importActif: { id: "i-1", source: "RESEAU ROUTIER NATIONAL.xls", dateReference: "2026-12-14", createdAt: "2026-12-14T10:00:00Z", nbSections: 88 },
  parSituation: [
    { situation: "CONSTRUCTION_EN_COURS", sections: 12, distanceSourceKm: 900, lineaireFiableKm: 850.5, sectionsLineaireNonFiable: 1 },
    { situation: "EN_PROJET", sections: 7, distanceSourceKm: 600, lineaireFiableKm: 600, sectionsLineaireNonFiable: 0 },
    { situation: "SANS_INFORMATION", sections: 30, distanceSourceKm: 2000, lineaireFiableKm: 1900, sectionsLineaireNonFiable: 2 },
  ],
  parCorrespondance: [],
  routes: 41,
};

vi.mock("../../lib/api", () => ({
  api: { get: vi.fn(async (url: string) => (url === "/v2/reseau-national/synthese" ? { data: SYNTHESE } : { data: [] })) },
}));

import { RubriqueReseauNational } from "./RubriqueReseauNational";

const section = (situation: SectionReseau["situation"]): SectionReseau => ({
  id: `s-${situation}`, route: "RN1", rang: 1, origine: "A", extremite: "B", revetementSource: "RB", distanceKm: 10, mention: null, situation,
  situationMotif: null, correspondance: "EXACTE", confiance: 1, longueurTronconsKm: 10, criteres: {}, ligneSource: 2, tronconIds: [], regions: [],
  source: "x", dateReference: "2026-12-14", geometrie: null,
});

function monter(etat: EtatCoucheReseau = ETAT_INITIAL_COUCHE_RESEAU, sections?: SectionReseau[]) {
  const onChange = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <RubriqueReseauNational etat={etat} onChange={onChange} regions={[{ id: 3, nom: "Kindia" }] as never} sections={sections} chargement={false} erreur={false} />
    </QueryClientProvider>,
  );
  return { onChange };
}

afterEach(cleanup);

describe("Cases des situations", () => {
  it("une case par situation, cochée selon l'état, avec le nombre de sections de l'import actif", async () => {
    monter();
    const liste = screen.getByRole("list", { name: "Situations affichées" });
    const cases = within(liste).getAllByRole("checkbox");
    expect(cases).toHaveLength(SITUATIONS.length);
    expect(within(liste).getByRole("checkbox", { name: /Construction en cours/ })).toBeChecked();
    expect(within(liste).getByRole("checkbox", { name: /Sans information/ })).not.toBeChecked();
    await waitFor(() => expect(within(liste).getByRole("checkbox", { name: /Construction en cours · 12/ })).toBeInTheDocument());
    expect(within(liste).getByRole("checkbox", { name: /En projet · 7/ })).toBeInTheDocument();
  });

  it("décocher une situation la retire de l'état, dans l'ordre de la charte", async () => {
    const u = userEvent.setup();
    const { onChange } = monter();
    await u.click(screen.getByRole("checkbox", { name: /Construction en cours/ }));
    const etat = onChange.mock.calls[0][0] as EtatCoucheReseau;
    expect(etat.situations).not.toContain("CONSTRUCTION_EN_COURS");
    expect(etat.situations).toEqual(SITUATIONS.filter((s) => s !== "CONSTRUCTION_EN_COURS" && s !== "SANS_INFORMATION"));
  });

  it("filtres posés : le nombre de sections qui y répondent est donné à côté du total", async () => {
    const etat: EtatCoucheReseau = { ...ETAT_INITIAL_COUCHE_RESEAU, filtres: { route: "RN1" } };
    monter(etat, [section("CONSTRUCTION_EN_COURS"), section("CONSTRUCTION_EN_COURS"), section("EN_PROJET")]);
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /Construction en cours · 12 \(dont 2 selon les filtres\)/ })).toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: /En projet · 7 \(dont 1 selon les filtres\)/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("3 sections affichées, dont 3 sans tracé");
  });

  it("la mention « non vérifié sur le terrain » accompagne les situations", () => {
    monter();
    expect(screen.getByText(/d'après le fichier source, non vérifié sur le terrain/)).toBeInTheDocument();
  });
});

describe("Recherche par route", () => {
  it("« 1 » est normalisé en RN1 et appliqué après un court délai", async () => {
    const u = userEvent.setup();
    const { onChange } = monter();
    await u.type(screen.getByLabelText("Numéro de route"), "1");
    await waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 2000 });
    const etat = onChange.mock.calls.at(-1)![0] as EtatCoucheReseau;
    expect(etat.filtres.route).toBe("RN1");
  });

  it("une saisie sans numéro est signalée et n'envoie aucun filtre", async () => {
    const u = userEvent.setup();
    const { onChange } = monter();
    await u.type(screen.getByLabelText("Numéro de route"), "abc");
    expect(screen.getByText(/Saisissez un numéro/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 600));
    expect(onChange).not.toHaveBeenCalled();
  });
});
