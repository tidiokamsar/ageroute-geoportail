import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { useEffect } from "react";

/**
 * Coquille applicative : arrivee apres connexion (cahier, section 6 ; revue m1).
 *   - un INSPECTEUR qui a les ecrans de terrain arrive sur /terrain, et le tableau de bord n'est JAMAIS monte (aucune de ses
 *     requetes ne part) ;
 *   - ouvrir « / » volontairement (sans la marque d'arrivee) affiche le tableau de bord ;
 *   - un GESTIONNAIRE reste sur « / ».
 */
const h = vi.hoisted(() => ({ user: { id: "u", role: "INSPECTEUR", modulesAutorises: ["inspections", "dashboard"] } as Record<string, unknown>, montages: 0 }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("./Sidebar", () => ({ Sidebar: () => <nav aria-label="menu" /> }));
vi.mock("./Header", () => ({ Header: () => <header /> }));
vi.mock("./useCompteursAValider", () => ({ useCompteursAValider: () => ({ espace: null, onglets: {} }) }));
vi.mock("../session/BandeauSession", () => ({ BandeauSession: () => null }));
vi.mock("../session/BandeauSynchronisation", () => ({ BandeauSynchronisation: () => null }));
vi.mock("../../lib/offlineSync", () => ({ configurerUtilisateurSync: vi.fn(), refreshPendingCount: vi.fn(async () => 0), syncPendingOfflineData: vi.fn() }));

import { AppLayout } from "./AppLayout";

// Le routeur de donnees cree une `Request` a chaque navigation ; sous jsdom, son AbortSignal n'est pas celui qu'attend la
// `Request` de Node (« Expected signal to be an instance of AbortSignal »). Limite a ce fichier : une Request sans signal.
const RequestOrigine = globalThis.Request;
beforeAll(() => {
  globalThis.Request = class extends RequestOrigine {
    constructor(entree: RequestInfo | URL, init?: RequestInit) { super(entree, { ...init, signal: undefined }); }
  } as typeof Request;
});
afterAll(() => { globalThis.Request = RequestOrigine; });

function Tableau() {
  useEffect(() => { h.montages += 1; }, []);
  return <p>TABLEAU</p>;
}

function rendre(entree: { pathname: string; state?: unknown }) {
  h.montages = 0;
  const routeur = createMemoryRouter([
    { element: <AppLayout />, children: [{ index: true, element: <Tableau /> }, { path: "terrain", element: <p>TERRAIN</p> }] },
  ], { initialEntries: [entree] });
  render(<RouterProvider router={routeur} />);
  return routeur;
}

describe("AppLayout : arrivee apres connexion", () => {
  it("INSPECTEUR : conduit a /terrain sans monter le tableau de bord", async () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: ["inspections", "dashboard"] };
    const routeur = rendre({ pathname: "/", state: { apresConnexion: true } });
    expect(await screen.findByText("TERRAIN")).toBeInTheDocument();
    expect(routeur.state.location.pathname).toBe("/terrain");
    expect(h.montages).toBe(0);
  });

  it("INSPECTEUR qui ouvre « / » volontairement : le tableau de bord s'affiche", async () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: ["inspections", "dashboard"] };
    rendre({ pathname: "/" });
    expect(await screen.findByText("TABLEAU")).toBeInTheDocument();
  });

  it("GESTIONNAIRE : reste sur « / » apres la connexion", async () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["inspections", "dashboard"] };
    const routeur = rendre({ pathname: "/", state: { apresConnexion: true } });
    expect(await screen.findByText("TABLEAU")).toBeInTheDocument();
    await waitFor(() => expect(routeur.state.location.pathname).toBe("/"));
  });
});
