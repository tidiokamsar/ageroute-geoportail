import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { violationsAccessibilite } from "../../test/accessibilite";
import { dernierReleve, elementSuperposition } from "../../components/terrain/terrain.testutil";
import type { ProvenanceOfficielle } from "../../lib/terrain";

const h = vi.hoisted(() => ({ fiche: null as unknown, dernier: null as unknown }));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url.includes("/fiche")) return { data: h.fiche };
      if (url.includes("dernier-releve") && h.dernier) return { data: h.dernier };
      if (url.startsWith("/documents")) return { data: { data: [] } };
      return { data: { data: [] } };
    }),
    put: vi.fn(async () => ({ data: {} })),
    patch: vi.fn(async () => ({ data: {} })),
    post: vi.fn(async () => ({ data: {} })),
  },
}));
vi.mock("../../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Le bloc « Dernier relevé » (monté quand la fiche le montre) lit le compte courant.
vi.mock("../../lib/auth", async (orig) => ({
  ...(await orig<typeof import("../../lib/auth")>()),
  useAuth: () => ({ user: { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] } }),
}));

import { DetailPanel } from "./DetailPanel";
import type { SelectedFeature, TronconGeoFeature } from "./types";

/**
 * Fiche latérale de la carte interne : ce que ces tests défendent.
 *
 *   - Echap ferme la fiche ; avec une saisie non enregistrée, il demande d'abord confirmation
 *     (et un Echap destiné à cette confirmation ne ferme pas la fiche derrière elle) ;
 *   - la fiche est un dialogue nommé, ses boutons icône ont un nom accessible ;
 *   - l'état officiel n'est dit « constaté » (qui, quand, validé ou non) que si sa provenance le prouve ; un état déclaré jamais ;
 *   - un constat non validé est dit au-dessus des onglets, y compris à un compte qui ne lit pas les relevés ;
 *   - largeur : pleine largeur sous `md`, 520 px au-delà.
 */
const TRONCON: TronconGeoFeature = {
  id: "t-1", code: "RN1-01", nom: "RN1 Conakry - Coyah", classe: "RN", etat: "MOYEN",
  longueurKm: 12.5, region: "Conakry", revetement: "BITUME", pkDebut: 0, pkFin: 12.5,
  geometry: JSON.stringify({ type: "LineString", coordinates: [[-13.7, 9.5], [-13.6, 9.6]] }),
};

beforeEach(() => {
  h.dernier = null;
  h.fiche = {
    troncon: {
      id: "t-1", code: "RN1-01", nom: "RN1 Conakry - Coyah", classe: "RN", etat: "MOYEN", longueurKm: 12.5,
      revetement: "BITUME", pkDebut: 0, pkFin: 12.5, createdAt: "2026-01-01", updatedAt: "2026-01-01", region: { nom: "Conakry" },
    },
    ouvrages: [], pointsNoirs: [], postes: [], chantiers: [], inspections: [],
  };
});

function rendre(troncon: TronconGeoFeature = TRONCON, props: Partial<React.ComponentProps<typeof DetailPanel>> = {}) {
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const feature: SelectedFeature = { kind: "troncon", data: troncon };
  const vue = render(
    <QueryClientProvider client={qc}>
      <DetailPanel feature={feature} onClose={onClose} onZoomTo={() => {}} {...props} />
    </QueryClientProvider>,
  );
  return { onClose, ...vue };
}

describe("DetailPanel : clavier et accessibilité", () => {
  it("est un dialogue nommé par le tronçon, avec des boutons icône nommés", () => {
    rendre();
    expect(screen.getByRole("dialog", { name: "Fiche : RN1 Conakry - Coyah" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fermer la fiche" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Réduire la fiche" }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "Zoomer sur le tronçon" })).toBeInTheDocument();
  });

  it("Echap ferme la fiche quand rien n'a été saisi", async () => {
    const u = userEvent.setup({ delay: null });
    const { onClose } = rendre();
    await u.keyboard("{Escape}");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("la croix ferme aussi la fiche", async () => {
    const u = userEvent.setup({ delay: null });
    const { onClose } = rendre();
    await u.click(screen.getByRole("button", { name: "Fermer la fiche" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("avec un brouillon d'édition, Echap demande confirmation avant de fermer", async () => {
    const u = userEvent.setup({ delay: null });
    const { onClose } = rendre(TRONCON, { canEdit: true });
    await u.click(await screen.findByRole("button", { name: /Modifier/ }));
    const nom = await screen.findByLabelText("Nom");
    await u.type(nom, " (bis)");

    await u.keyboard("{Escape}");
    expect(await screen.findByText(/Des modifications n'ont pas été enregistrées/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Un Echap destiné à la confirmation la ferme, mais ne ferme pas la fiche derrière.
    await u.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText(/Des modifications n'ont pas été enregistrées/)).not.toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nom")).toHaveValue("RN1 Conakry - Coyah (bis)");

    // Confirmer abandonne la saisie et ferme.
    await u.keyboard("{Escape}");
    await u.click(await screen.findByRole("button", { name: "Confirmer" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("en édition sans aucune modification, Echap ferme sans confirmation", async () => {
    const u = userEvent.setup({ delay: null });
    const { onClose } = rendre(TRONCON, { canEdit: true });
    await u.click(await screen.findByRole("button", { name: /Modifier/ }));
    await screen.findByLabelText("Nom");
    await u.keyboard("{Escape}");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("largeur : pleine largeur sur téléphone, 520 px dès le breakpoint md", () => {
    rendre();
    const classes = screen.getByRole("dialog", { name: /Fiche : / }).className;
    expect(classes).toContain("w-full");
    expect(classes).toContain("md:w-[520px]");
    expect(classes).not.toMatch(/(^|\s)w-\[520px\]/);
  });

  it("n'a pas de violation d'accessibilité détectable", async () => {
    const { container } = rendre();
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});

describe("DetailPanel : état officiel, « constaté » seulement quand la provenance le prouve (revue M7)", () => {
  const MENTION = "Écrit directement par une inspection, non validé par un tiers";
  const provenance = (over: Partial<ProvenanceOfficielle> = {}): ProvenanceOfficielle => ({
    source: "INSPECTION_TERRAIN", methode: "RELEVE_TERRAIN", observeLe: "2026-11-03T00:00:00.000Z", observePar: "u-insp",
    inspectionId: "insp-1", validationInspection: null, valideParUnTiers: false, mention: MENTION, ...over,
  });
  const avecInspection = () => {
    (h.fiche as { inspections: unknown[] }).inspections = [
      { id: "insp-1", tronconId: "t-1", inspecteurId: "u-insp", inspecteur: { nomComplet: "Mariama Exemple" }, dateInspection: "2026-11-03", etatObserve: "MOYEN" },
    ];
  };
  const constatDe = (p: ProvenanceOfficielle | null, officiel: "MOYEN" | "BON" = "MOYEN") =>
    elementSuperposition({ id: "t-1", etatOfficiel: officiel, etatOfficielProvenance: p });

  async function ongletEtat(props: Partial<React.ComponentProps<typeof DetailPanel>> = {}, troncon: TronconGeoFeature = TRONCON) {
    const vue = rendre(troncon, props);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /^État$/ }));
    return vue;
  }
  const preuve = () => screen.queryByText(/^Constaté le /);

  it("sans provenance : « État officiel », rien ne dit « constaté » ni « observé »", async () => {
    await ongletEtat();
    expect(await screen.findAllByText("État officiel")).not.toHaveLength(0);
    expect(screen.queryByText(/constaté/i)).toBeNull();
    expect(screen.queryByText(/observé/i)).toBeNull();
  });

  it("un état déclaré est dit déclaré dans l'en-tête et dans l'onglet État, jamais « constaté »", async () => {
    await ongletEtat({ constatTerrain: constatDe(provenance()) }, { ...TRONCON, etatDeclare: true });
    expect(screen.getByText(/\(déclaré\)/)).toBeInTheDocument();
    expect(await screen.findByText("Déclaré, non constaté sur le terrain")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("n'a pas fait l'objet d'un relevé de terrain");
    expect(preuve()).toBeNull();
  });

  it("écrit par une inspection : « constaté » avec la date, la personne et « non validé par un tiers »", async () => {
    avecInspection();
    await ongletEtat({ constatTerrain: constatDe(provenance()) });
    expect(await screen.findByText("Constaté le 03/11/2026 par Mariama Exemple.")).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(MENTION)).length).toBeGreaterThan(0);
  });

  it("relevé validé : « constaté » sans la mention de non-validation ; personne inconnue : dit comme tel", async () => {
    await ongletEtat({ constatTerrain: constatDe(provenance({ source: "RELEVE_TERRAIN_VALIDE", inspectionId: null, valideParUnTiers: true, mention: null })) });
    expect(await screen.findByText("Constaté le 03/11/2026, auteur non communiqué.")).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(MENTION))).toBeNull();
  });

  it.each([
    ["une décision de corridor", provenance({ source: "BULK_ETAT_CORRIDOR", mention: null, valideParUnTiers: null })],
    ["une saisie au bureau", provenance({ source: "SAISIE_APPLICATIVE", mention: null, valideParUnTiers: null })],
    ["une source sans date", provenance({ observeLe: null, mention: null, valideParUnTiers: null })],
  ])("%s ne prouve aucun constat", async (_n, p) => {
    await ongletEtat({ constatTerrain: constatDe(p) });
    expect(preuve()).toBeNull();
  });

  it("une provenance qui porte sur une autre valeur officielle que celle de la fiche est ignorée", async () => {
    await ongletEtat({ constatTerrain: constatDe(provenance(), "BON") });
    expect(preuve()).toBeNull();
  });

  it("sans constat en attente, la provenance vient du dernier relevé, pour les comptes qui le lisent", async () => {
    avecInspection();
    h.dernier = dernierReleve({ troncon: { id: "t-1", code: "RN1-01", nom: "RN1", regionId: 3, etatOfficiel: "MOYEN", revetementOfficiel: "BITUME", dateDerniereEvaluation: null, etatProvenance: provenance() } });
    await ongletEtat({ afficherDernierReleve: true });
    expect(await screen.findByText("Constaté le 03/11/2026 par Mariama Exemple.")).toBeInTheDocument();
  });

  it("tronçon constaté : le constat non validé est dit au-dessus des onglets, quel que soit l'onglet, et hors impression", async () => {
    rendre(TRONCON, { constatTerrain: constatDe(null) });
    const bloc = screen.getByRole("region", { name: "Constat non validé" });
    expect(bloc).toHaveTextContent("Constaté, non validé");
    expect(bloc).toHaveTextContent("(non validé)");
    expect(bloc.className).toContain("print:hidden");
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: /^Technique$/ }));
    expect(screen.getByRole("region", { name: "Constat non validé" })).toBeInTheDocument();
  });
  it("sans constat : aucun bloc", () => {
    rendre();
    expect(screen.queryByRole("region", { name: "Constat non validé" })).toBeNull();
  });
});
