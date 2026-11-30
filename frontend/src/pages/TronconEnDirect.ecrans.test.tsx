import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { construireIndex } from "../terrainDirect/indexPack";
import { encoderPolyligne } from "../terrainDirect/polyligne";

/**
 * Le bandeau « Vous êtes sur... » DANS deux écrans de terrain, avec un vrai pack indexé et un faux GPS :
 *   - Inspection terrain : le tronçon désigné n'est JAMAIS repris d'office (une inspection écrit l'état officiel) ; l'agent le reprend
 *     d'un geste, avec la position qui l'a désigné ; aucune saisie directe n'y est offerte.
 *   - Portions terrain : l'identification locale est CONFRONTÉE au tronçon que le serveur désigne, et l'écart est dit.
 * Les autres écrans ont leurs tests : DefautTerrainPage.test.tsx (pré-remplissage), EnregistrementRoulagePage.test.tsx (carte, observation
 * rapide), ObservationsTerrainPage.test.tsx.
 */

const h = vi.hoisted(() => ({
  pack: null as unknown,
  get: vi.fn(),
  post: vi.fn(),
  inspections: [] as unknown[],
}));

vi.mock("../lib/packTroncons", async (importOriginal) => {
  const reel = await importOriginal<typeof import("../lib/packTroncons")>();
  return { ...reel, chargerIndexPack: vi.fn(async () => h.pack), etatPack: vi.fn(async () => reel.RESUME_ABSENT), verifierFraicheurPack: vi.fn(async () => reel.RESUME_ABSENT) };
});
vi.mock("../lib/api", () => ({ api: h }));
vi.mock("../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: { id: "agent-1", role: "INSPECTEUR" } }) }));
vi.mock("../hooks/useOfflineSync", () => ({ useOfflineSync: () => ({ online: true, syncing: false, pendingCount: 0, refusDroitsCount: 0 }) }));
vi.mock("../lib/offlineDb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/offlineDb")>()),
  addPendingInspection: vi.fn(async (i: unknown) => { h.inspections.push(i); }),
  getAllPending: vi.fn(async () => []),
  getAllPendingMisesAJour: vi.fn(async () => []),
  addPendingPortion: vi.fn(async () => undefined),
}));
vi.mock("../lib/offlineSync", () => ({ refreshPendingCount: vi.fn(async () => undefined), syncPendingOfflineData: vi.fn(async () => undefined) }));
vi.mock("../lib/terrainApi", () => ({ chargerDernierReleve: vi.fn(async () => { throw new Error("404"); }) }));
vi.mock("../components/session/PanneauRefusDroits", () => ({ PanneauRefusDroits: () => null }));

import { InspectionTerrainPage } from "./InspectionTerrainPage";
import { TerrainPortionsPage } from "./TerrainPortionsPage";

// Deux tronçons du pack : A (9,50000, est-ouest) et C, parallèle 300 m plus au nord.
const troncon = (id: string, lat: number) => ({
  id, code: `GN ${id}`, nom: `Route ${id}`, classe: "RN", revetement: "BITUME", etat: "BON", etatDeclare: false, longueurM: 2193, longueurKm: 2.2,
  regionId: 1, pkDebut: 0, pkFin: 0, evalueLe: null, trace: encoderPolyligne([[lat, -13.51], [lat, -13.49]]),
});
function poserPack() {
  const index = construireIndex({ version: 1, empreinte: "e1" }, [troncon("t-a", 9.5), troncon("t-c", 9.5027)], []);
  h.pack = { index, resume: { etat: "COMPLET", troncons: 2, tronconsAttendus: 2, ouvrages: 0, octets: 1024, telechargeLe: new Date().toISOString(), empreinte: "e1", regions: ["Essai"], mission: null, reseau: "reference", motifPerime: null, demande: {} } };
}

let succes: ((p: unknown) => void) | null = null;
// Heure REELLE, relue a chaque test : une date fixe rend « ancienne » toute position des que l'heure reelle la depasse
// (voir `BandeauTronconEnDirect.test.tsx`).
let horloge = Date.now();
async function position(lat: number, lon: number, precision = 8) {
  horloge += 2000;
  await act(async () => {
    succes?.({ timestamp: horloge, coords: { latitude: lat, longitude: lon, accuracy: precision, heading: 90, speed: 10, altitude: null } });
    await Promise.resolve();
  });
}

beforeEach(() => {
  horloge = Date.now();
  h.pack = null; h.inspections = []; h.get.mockReset(); h.post.mockReset(); succes = null;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { watchPosition: vi.fn((s: (p: unknown) => void) => { succes = s; return 1; }), clearWatch: vi.fn(), getCurrentPosition: vi.fn() },
  });
});
afterEach(cleanup);

describe("Inspection terrain", () => {
  beforeEach(() => {
    h.get.mockImplementation(async (url: string) => {
      if (url === "/troncons") return { data: { data: [{ id: "t-a", code: "GN t-a", nom: "Route t-a" }, { id: "t-x", code: "GN t-x", nom: "Autre route" }], total: 2 } };
      return { data: { data: [] } };
    });
  });

  it("le tronçon désigné n'est PAS repris d'office ; « Inspecter ce tronçon » le reprend avec la position, et aucune saisie directe n'est offerte", async () => {
    poserPack();
    render(<MemoryRouter><InspectionTerrainPage /></MemoryRouter>);
    await screen.findByRole("option", { name: /GN t-a/ });
    await position(9.50002, -13.505);
    expect(await screen.findByTestId("troncon-en-direct-nom")).toHaveTextContent("GN t-a · Route t-a");

    const choix = screen.getByLabelText("Tronçon inspecté") as HTMLSelectElement;
    // Rien n'a été choisi à la place de l'agent : une inspection écrit l'état officiel sans validation par un tiers.
    expect(choix.value).toBe("");
    // Sur cet écran, l'état se saisit dans l'inspection : pas de boutons « État », « Photo », « Constat », « Défaut » dans le bandeau.
    expect(screen.queryByRole("group", { name: "Saisie directe" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Inspecter ce tronçon (GN t-a)" }));
    expect(choix.value).toBe("t-a");
    // La position qui a désigné le tronçon est reprise avec lui, avec SA précision.
    expect(await screen.findByRole("button", { name: /Position capturée — ± 8 m/ })).toBeInTheDocument();
    // Le geste fait, le bouton disparaît : rien à reprendre deux fois.
    expect(screen.queryByRole("button", { name: /Inspecter ce tronçon/ })).not.toBeInTheDocument();
  });

  it("sans tronçon désigné (route non référencée) : aucun bouton de reprise, l'écran reste celui d'avant", async () => {
    poserPack();
    render(<MemoryRouter><InspectionTerrainPage /></MemoryRouter>);
    await screen.findByRole("option", { name: /GN t-a/ });
    await position(9.6, -13.505);
    expect(await screen.findByText(/Route non référencée/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Inspecter ce tronçon/ })).not.toBeInTheDocument();
  });
});

describe("Portions terrain", () => {
  const contexte = (tronconId: string, code: string) => ({
    troncon: { tronconId, code, nom: "x", classe: "RN", abscisseM: 500, pk: null, pkMotif: "TRONCON_SANS_PK", confiance: 0.9, distanceM: 3 },
    motifSansTroncon: null, portion: null, motifSansPortion: "TRONCON_NON_QUALIFIE",
    couverture: { longueurTronconM: 2000, qualifieM: 0, part: 0, trous: [] }, actifsProches: [], ambigu: false,
  });
  const refs = { revetements: [], etats: [], praticabilites: [], praticabiliteNonDefinie: true };

  async function ouvrir(serveur: { id: string; code: string }) {
    h.get.mockImplementation(async (url: string) => (url.includes("/v2/referentiels") ? { data: refs } : { data: contexte(serveur.id, serveur.code) }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<MemoryRouter><TerrainPortionsPage /></MemoryRouter>);
    await position(9.50002, -13.505);
    await act(async () => { await vi.advanceTimersByTimeAsync(2_500); });
    await waitFor(() => expect(h.get.mock.calls.some((c) => String(c[0]).includes("current-context"))).toBe(true));
  }
  afterEach(() => { vi.useRealTimers(); });

  it("le serveur désigne un AUTRE tronçon que l'identification locale : l'écart est dit, et le serveur fait foi", async () => {
    poserPack();
    await ouvrir({ id: "t-c", code: "GN t-c" });
    expect(await screen.findByTestId("troncon-en-direct-nom")).toHaveTextContent("GN t-a");
    const alerte = await screen.findByText(/Le serveur fait foi/);
    expect(alerte.closest("[role=alert]")).toHaveTextContent("Le serveur désigne GN t-c, l'identification faite sur ce téléphone GN t-a.");
    expect(alerte.closest("[role=alert]")).toHaveTextContent("la portion sera proposée sur GN t-c");
  });

  it("le serveur désigne le MÊME tronçon : aucun écart n'est annoncé", async () => {
    poserPack();
    await ouvrir({ id: "t-a", code: "GN t-a" });
    expect(await screen.findByTestId("troncon-en-direct-nom")).toHaveTextContent("GN t-a");
    expect(screen.queryByText(/Le serveur fait foi/)).not.toBeInTheDocument();
  });

  it("« Arrêter le suivi » : le bandeau ne désigne plus rien et le dit, au lieu d'annoncer une recherche sans fin", async () => {
    poserPack();
    await ouvrir({ id: "t-a", code: "GN t-a" });
    await screen.findByTestId("troncon-en-direct-nom");
    fireEvent.click(screen.getByRole("button", { name: /Arrêter le suivi/ }));
    const bandeau = screen.getByRole("region", { name: "Vous êtes sur" });
    expect(within(bandeau).getByText(/Suivi GPS arrêté sur cet écran/)).toBeInTheDocument();
    expect(screen.queryByTestId("troncon-en-direct-nom")).not.toBeInTheDocument();
    expect(within(bandeau).queryByRole("group", { name: "Saisie directe" })).not.toBeInTheDocument();
  });
});
