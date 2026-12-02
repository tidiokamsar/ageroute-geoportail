import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { violationsAccessibilite } from "../../test/accessibilite";

const auth = vi.hoisted(() => ({ logout: vi.fn(), logoutAll: vi.fn() }));
vi.mock("../../lib/auth", () => ({
  useAuth: () => ({ user: { id: "u", nomComplet: "Utilisateur Synthétique", role: "ADMIN", modulesAutorises: [] }, ...auth }),
}));
vi.mock("../../lib/api", () => ({ api: { get: vi.fn(async () => ({ data: { ouvragesCritiques: [], chantiersEnRetard: [], tronconsCritiquesNonInspectes: [], tronconsJamaisInspectes: [] } })) } }));
vi.mock("./GlobalSearch", () => ({ GlobalSearch: () => <div data-testid="recherche" /> }));
vi.mock("./SyncStatusBadge", () => ({ SyncStatusBadge: () => <span>Synchronisé</span> }));

import { Header } from "./Header";

// Le menu du compte s'ouvre au clavier (Entree), comme pour un utilisateur sans souris.
const ouvrirCompte = () => fireEvent.keyDown(screen.getByRole("button", { name: /Mon compte/ }), { key: "Enter" });

// La cloche des alertes interroge le serveur (requete partagee avec la page Alertes) : il lui faut un client de requetes.
const rendre = (title = "Aide à la décision") =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Header title={title} onMenuClick={() => {}} /></MemoryRouter></QueryClientProvider>);

/**
 * Cahier AD paragraphe 4.2 : « Le titre ne doit jamais être tronqué ». Mesure d'origine : « Aide à la dé... » a
 * 1440 px, titre invisible a 768 et 375 px. jsdom ne calcule pas la mise en page : ce test garde les CLASSES qui
 * portent la regle ; la mesure de rendu est faite en navigateur reel (rapport du lot AD-1).
 */
describe("Header : le titre de page n'est jamais tronque", () => {
  it("affiche le titre complet, sans classe de troncature, avec retour a la ligne", () => {
    rendre("Aide à la décision");
    const h = screen.getByRole("heading", { level: 2, name: "Aide à la décision" });
    expect(h.className).not.toMatch(/\btruncate\b|text-ellipsis|line-clamp|overflow-hidden|whitespace-nowrap/);
    expect(h.className).toMatch(/break-words/);
  });

  it("ne fixe pas la hauteur de l'en-tete : elle est un minimum, l'en-tete peut passer a la ligne", () => {
    rendre();
    const entete = screen.getByRole("banner");
    expect(entete.className).toMatch(/min-h-16/);
    expect(entete.className).not.toMatch(/(^|\s)h-16(\s|$)/);
    expect(entete.className).toMatch(/flex-wrap/);
  });

  it("garde un titre long entier", () => {
    const long = "Aide à la décision : priorisation des interventions, simulation budgétaire et suivi contractuel";
    rendre(long);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(long);
  });

  it("la recherche globale reste disponible des md, sur sa propre ligne sous xl (elle ne vole pas la place du titre)", () => {
    rendre();
    const c = screen.getByTestId("recherche").parentElement?.className ?? "";
    expect(c).toMatch(/hidden/);
    expect(c).toMatch(/md:block/);
    expect(c).toMatch(/md:basis-full/);
    expect(c).not.toMatch(/2xl:block/);
  });

  it("les commandes de l'en-tete font 44 px sous xl (cibles tactiles), y compris celles du menu du compte", async () => {
    rendre();
    const compte = screen.getByRole("button", { name: /Mon compte/ });
    expect(compte.className).toContain("min-h-[44px]");
    expect(screen.getByRole("link", { name: "Alertes" }).className).toContain("min-h-[44px]");
    expect(screen.getByRole("button", { name: "Ouvrir le menu" }).className).toContain("min-h-[44px]");
    ouvrirCompte();
    expect(screen.getByRole("menuitem", { name: "Sécurité du compte" }).className).toContain("min-h-[44px]");
    expect(screen.getByRole("menuitem", { name: /Déconnexion/ }).className).toContain("min-h-[44px]");
    expect(screen.getByRole("menuitem", { name: "Déconnecter tous les appareils" }).className).toContain("min-h-[44px]");
  });

  it("passe axe (menu du compte ferme puis ouvert)", async () => {
    const { container } = rendre();
    expect(await violationsAccessibilite(container)).toEqual([]);
    ouvrirCompte();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
  });
});

/**
 * Menu du compte (chantier « Simplification de la navigation », section 7.1) : les commandes de compte de l'en-tete sont
 * regroupees, aucune ne disparait, et les gestes restent les memes.
 */
describe("Header : menu du compte", () => {
  it("clavier : Echap ferme le menu et rend le focus au bouton", () => {
    rendre();
    ouvrirCompte();
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Mon compte/ }));
  });

  it("le role reste visible dans l'en-tete, sans ouvrir le menu", () => {
    rendre();
    expect(screen.getByText("ADMIN", { exact: true })).toBeVisible();
  });

  it("regroupe nom, role, securite du compte, deconnexion et deconnexion de tous les appareils", async () => {
    rendre();
    expect(screen.queryByRole("button", { name: /Déconnexion/ })).toBeNull();
    ouvrirCompte();
    // Nom et role en tete du menu deroulant (hors du role « menu » : ce ne sont pas des elements a choisir).
    const deroulant = screen.getByRole("menu").parentElement!;
    expect(deroulant).toHaveTextContent("Utilisateur Synthétique");
    expect(deroulant).toHaveTextContent("Rôle : ADMIN");
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Sécurité du compte", "Déconnexion", "Déconnecter tous les appareils"]);
  });

  it("sans session locale, « Déconnexion » et « Déconnecter tous les appareils » deconnectent directement, comme avant", async () => {
    rendre();
    ouvrirCompte();
    fireEvent.click(screen.getByRole("menuitem", { name: "Déconnexion" }));
    expect(auth.logout).toHaveBeenCalledTimes(1);
    ouvrirCompte();
    fireEvent.click(screen.getByRole("menuitem", { name: "Déconnecter tous les appareils" }));
    expect(auth.logoutAll).toHaveBeenCalledTimes(1);
  });

  it("la cloche des alertes mene a /alertes et n'invente aucun chiffre (liste vide : pas de pastille)", async () => {
    rendre();
    const cloche = screen.getByRole("link", { name: /Alertes/ });
    expect(cloche).toHaveAttribute("href", "/alertes");
    expect(await screen.findByRole("link", { name: "Alertes : 0 en cours" })).toBeInTheDocument();
    expect(cloche.textContent).toBe("");
  });
});
