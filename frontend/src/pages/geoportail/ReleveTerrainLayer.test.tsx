import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { epingle, erreurHttp } from "../../components/terrain/terrain.testutil";
import type { EtatCoucheReleves } from "./ReleveTerrainLayer";

/**
 * La couche « Relevés terrain » : ce que ces tests défendent.
 *
 *   - RIEN ne se charge sous le zoom minimal ni sur une emprise trop large ;
 *   - la requête porte l'emprise et la fenêtre choisie (7, 30, 90 jours) ;
 *   - chaque déplacement ANNULE la requête en cours : une vue abandonnée n'écrase pas la vue courante ;
 *   - une épingle porte un titre qui la nomme (atteignable au clavier) ; une trace est dessinée ligne par ligne, un trou n'est jamais relié ;
 *   - une erreur est dite, et les épingles déjà affichées restent.
 */

const h = vi.hoisted(() => ({
  zoom: 12,
  bounds: { w: -13.8, s: 9.5, e: -13.5, n: 9.8 },
  handlers: {} as Record<string, () => void>,
  appels: [] as { params: Record<string, unknown>; signal: AbortSignal }[],
  reponses: [] as (() => Promise<unknown>)[],
  marqueurs: [] as { title: string; alt: string; keyboard: boolean; position: [number, number]; onClick: () => void }[],
  lignes: [] as { positions: [number, number][] }[],
}));

vi.mock("react-router-dom", async (orig) => ({ ...(await orig<typeof import("react-router-dom")>()), useNavigate: () => vi.fn() }));
vi.mock("react-leaflet", () => ({
  useMapEvents: (hd: Record<string, () => void>) => {
    h.handlers = hd;
    return {
      getZoom: () => h.zoom,
      getBounds: () => ({ getWest: () => h.bounds.w, getSouth: () => h.bounds.s, getEast: () => h.bounds.e, getNorth: () => h.bounds.n }),
    };
  },
  Marker: ({ title, alt, keyboard, position, eventHandlers, children }: { title: string; alt: string; keyboard: boolean; position: [number, number]; eventHandlers: { click: () => void }; children?: React.ReactNode }) => {
    h.marqueurs.push({ title, alt, keyboard, position, onClick: eventHandlers.click });
    return <div data-testid="epingle" title={title}>{children}</div>;
  },
  Polyline: ({ positions, children }: { positions: [number, number][]; children?: React.ReactNode }) => {
    h.lignes.push({ positions });
    return <div data-testid="trace">{children}</div>;
  },
  Tooltip: ({ children }: { children: React.ReactNode }) => <span data-testid="infobulle">{children}</span>,
}));
vi.mock("../../components/terrain/commun", () => ({
  // La vignette réelle lit la photo par l'API des médias : ici on ne vérifie que sa présence dans l'infobulle.
  MiniaturePhoto: ({ fichier }: { fichier: string }) => <span data-testid="vignette">{fichier}</span>,
}));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (_url: string, o: { params: Record<string, unknown>; signal: AbortSignal }) => {
      h.appels.push({ params: o.params, signal: o.signal });
      const r = h.reponses.shift();
      return r ? r() : { data: { epingles: [], suivant: null, traces: [], tracesTronquees: false } };
    }),
  },
}));

import { ReleveTerrainLayer } from "./ReleveTerrainLayer";

const reponse = (epingles = [epingle()], traces: unknown[] = []) => () => Promise.resolve({ data: { epingles, suivant: null, traces, tracesTronquees: false } });

function monter(props: Partial<React.ComponentProps<typeof ReleveTerrainLayer>> = {}) {
  const etats: EtatCoucheReleves[] = [];
  const onSelectionner = vi.fn();
  const vue = render(<ReleveTerrainLayer fenetreJours={30} onEtat={(e) => etats.push(e)} onSelectionner={onSelectionner} {...props} />);
  return { etats, onSelectionner, ...vue, dernier: () => etats[etats.length - 1] };
}

beforeEach(() => {
  h.zoom = 12; h.bounds = { w: -13.8, s: 9.5, e: -13.5, n: 9.8 };
  h.appels.length = 0; h.reponses.length = 0; h.marqueurs.length = 0; h.lignes.length = 0;
});

describe("Quand la couche charge", () => {
  it("sous le zoom minimal : aucune requête, aucune épingle, l'état dit « zoom insuffisant »", async () => {
    h.zoom = 6;
    const { dernier } = monter();
    await waitFor(() => expect(dernier()?.zoomSuffisant).toBe(false));
    expect(h.appels).toHaveLength(0);
    expect(screen.queryAllByTestId("epingle")).toHaveLength(0);
  });
  it("emprise de plus de 12 degrés : aucune requête, même à fort zoom", async () => {
    h.bounds = { w: -20, s: 4, e: -5, n: 14 };
    monter();
    await act(async () => { await Promise.resolve(); });
    expect(h.appels).toHaveLength(0);
  });
  it("au zoom suffisant : une requête avec l'emprise et la fenêtre de 30 jours", async () => {
    h.reponses.push(reponse());
    monter();
    await waitFor(() => expect(h.appels).toHaveLength(1));
    expect(h.appels[0].params.bbox).toBe("-13.8000,9.5000,-13.5000,9.8000");
    const depuis = new Date(String(h.appels[0].params.depuis)).getTime();
    expect(Date.now() - depuis).toBeGreaterThan(29.9 * 86_400_000);
    expect(Date.now() - depuis).toBeLessThan(30.1 * 86_400_000);
  });
  it.each([7, 90])("la fenêtre de %s jours est celle de la requête", async (jours) => {
    h.reponses.push(reponse());
    monter({ fenetreJours: jours });
    await waitFor(() => expect(h.appels).toHaveLength(1));
    const ecart = (Date.now() - new Date(String(h.appels[0].params.depuis)).getTime()) / 86_400_000;
    expect(ecart).toBeGreaterThan(jours - 0.1);
    expect(ecart).toBeLessThan(jours + 0.1);
  });
});

describe("Annulation au déplacement", () => {
  it("un déplacement annule la requête en cours et la réponse tardive n'écrase pas la vue courante", async () => {
    let liberer: (v: unknown) => void = () => undefined;
    h.reponses.push(() => new Promise((res) => { liberer = res; })); // première vue : lente
    h.reponses.push(reponse([epingle({ id: "courante", nature: "DEFAUT" })]));
    const { dernier } = monter();
    await waitFor(() => expect(h.appels).toHaveLength(1));

    h.bounds = { w: -13.4, s: 9.5, e: -13.1, n: 9.8 };
    await act(async () => { h.handlers.moveend(); });
    await waitFor(() => expect(h.appels).toHaveLength(2));
    expect(h.appels[0].signal.aborted).toBe(true);
    expect(h.appels[1].signal.aborted).toBe(false);

    await waitFor(() => expect(dernier().epingles.map((e) => e.id)).toEqual(["courante"]));
    await act(async () => { liberer({ data: { epingles: [epingle({ id: "tardive" })], suivant: null, traces: [], tracesTronquees: false } }); });
    expect(dernier().epingles.map((e) => e.id)).toEqual(["courante"]);
  });
  it("un déplacement de moins de 11 m ne relance pas la requête", async () => {
    h.reponses.push(reponse());
    monter();
    await waitFor(() => expect(h.appels).toHaveLength(1));
    h.bounds = { ...h.bounds, w: -13.80001 };
    await act(async () => { h.handlers.moveend(); });
    expect(h.appels).toHaveLength(1);
  });
});

describe("Ce que la carte dessine", () => {
  it("une épingle par relevé, nommée (titre et libellé alternatif), atteignable au clavier, qui ouvre le volet au clic", async () => {
    h.reponses.push(reponse([epingle(), epingle({ id: "def-1", nature: "DEFAUT", libelle: "NID_DE_POULE", validation: "VALIDE", nbPhotos: 0 })]));
    const { onSelectionner } = monter();
    await waitFor(() => expect(h.marqueurs).toHaveLength(2));
    const m = h.marqueurs[0];
    expect(m.title).toContain("Observation");
    expect(m.title).toContain("à valider");
    expect(m.alt).toBe(m.title);
    expect(m.keyboard).toBe(true);
    expect(h.marqueurs[1].title).toContain("Défaut");
    m.onClick();
    expect(onSelectionner).toHaveBeenCalledWith(expect.objectContaining({ id: "obs-1" }));
  });
  it("une trace multi-segments donne une ligne par segment : le trou n'est pas relié", async () => {
    const trace = {
      sessionId: "s-1", debutA: "2026-11-02T07:00:00.000Z", finA: "2026-11-02T08:00:00.000Z", agent: { id: "u", nom: "Agent Exemple" }, nbPoints: 12, simplifiee: true,
      geometrie: { type: "MultiLineString", coordinates: [[[-13.7, 9.5], [-13.69, 9.5]], [[-13.6, 9.6], [-13.59, 9.6]]] },
    };
    h.reponses.push(reponse([], [trace]));
    monter();
    await waitFor(() => expect(h.lignes).toHaveLength(2));
    expect(h.lignes[0].positions).toEqual([[9.5, -13.7], [9.5, -13.69]]);
    expect(h.lignes[1].positions).toEqual([[9.6, -13.6], [9.6, -13.59]]);
    expect(screen.getAllByTestId("infobulle")[0]).toHaveTextContent("Trace de roulage du 02/11");
  });
  it("la vignette est portée par l'infobulle (lue au survol, par l'URL des médias) ; la couche elle-même ne charge aucune photo", async () => {
    h.reponses.push(reponse());
    monter();
    await waitFor(() => expect(h.marqueurs).toHaveLength(1));
    expect(screen.getByTestId("vignette")).toHaveTextContent("a1b2c3.jpg");
    expect(h.appels).toHaveLength(1); // un seul appel : /v2/terrain/carte
  });
});

describe("Erreurs", () => {
  it("une erreur du serveur est dite avec sa phrase, la couche ne plante pas", async () => {
    h.reponses.push(() => Promise.reject(erreurHttp(503, { error: "indisponible" })));
    const { dernier } = monter();
    await waitFor(() => expect(dernier().erreur).toContain("momentanément indisponible"));
    expect(dernier().chargement).toBe(false);
  });
  it("après une première vue réussie, une coupure garde les épingles déjà affichées et dit l'erreur", async () => {
    h.reponses.push(reponse());
    h.reponses.push(() => Promise.reject(new Error("Network Error")));
    const { dernier } = monter();
    await waitFor(() => expect(dernier().epingles).toHaveLength(1));
    h.bounds = { w: -13.4, s: 9.5, e: -13.1, n: 9.8 };
    await act(async () => { h.handlers.moveend(); });
    await waitFor(() => expect(dernier().erreur).toContain("Le serveur ne répond pas"));
    expect(dernier().epingles).toHaveLength(1);
  });
  it("« Réessayer » (relance incrémentée) refait la requête", async () => {
    h.reponses.push(() => Promise.reject(new Error("Network Error")));
    h.reponses.push(reponse());
    const { rerender, dernier, onSelectionner } = monter({ relance: 0 });
    await waitFor(() => expect(dernier().erreur).not.toBeNull());
    rerender(<ReleveTerrainLayer fenetreJours={30} relance={1} onEtat={() => undefined} onSelectionner={onSelectionner} />);
    await waitFor(() => expect(h.appels).toHaveLength(2));
  });
});
