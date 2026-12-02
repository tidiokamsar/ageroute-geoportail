import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { violationsAccessibilite } from "../../test/accessibilite";
import { liensActifs, rendreA } from "../../test/rendreMenu";

/**
 * Menu lateral (chantier « Simplification de la navigation »). Ce que ces tests defendent :
 *   - une seule entree est active a la fois : l'ESPACE de la page, meme quand l'adresse d'une page est le prefixe de celle
 *     d'une autre (/veille et /veille/configuration, /programmation et /programmation/moteur, /inspections/releve et
 *     /inspections/releve/envoyes) ou que la page appartient a un autre espace que son prefixe (/inspections/a-controler) ;
 *   - le menu tient en 7 espaces + le mode terrain + l'administration, avec icone et libelle ;
 *   - repliable en barre d'icones, preference memorisee, libelle toujours present pour les lecteurs d'ecran ;
 *   - Echap ferme le tiroir mobile ; axe ne releve aucune violation.
 */

vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: { id: "u", role: "ADMIN", modulesAutorises: [] } }) }));

import { Sidebar } from "./Sidebar";

beforeEach(() => { try { window.localStorage.clear(); } catch { /* sans stockage */ } });

describe("Sidebar : une seule entree active, l'espace de la page", () => {
  it.each([
    ["/veille/configuration", "Administration"],
    ["/veille", "Surveillance"],
    ["/programmation/moteur", "Travaux et budget"],
    ["/programmation", "Travaux et budget"],
    ["/control-tower", "Accueil"],
    ["/", "Accueil"],
    ["/inspections/a-controler", "À valider"],
    ["/inspections/defauts/validation", "À valider"],
    ["/inspections", "Surveillance"],
    ["/inspections/terrain/defauts", "Passer en mode terrain"],
    ["/inspections/releve", "Passer en mode terrain"],
    ["/terrain", "Passer en mode terrain"],
    ["/geoportail", "Carte"],
    ["/troncons/audit", "Patrimoine"],
    ["/documents", "Rapports"],
  ])("sur %s, seule « %s » est active", (chemin, espace) => {
    rendreA(<Sidebar open />, chemin);
    expect(liensActifs()).toEqual([espace]);
  });

  it("sur /alertes (cloche de l'en-tete) ou /securite (menu du compte), aucune entree du menu n'est active", () => {
    const { unmount } = rendreA(<Sidebar open />, "/alertes");
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(0);
    unmount();
    rendreA(<Sidebar open />, "/securite");
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(0);
  });
});

describe("Sidebar : les espaces", () => {
  it("ADMIN : mode terrain en tete, les 7 espaces dans l'ordre, l'administration en bas ; plus d'entree « Alertes »", () => {
    rendreA(<Sidebar open />);
    const nav = screen.getByRole("navigation", { name: "Menu principal" });
    const liens = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
    expect(liens).toEqual(["Passer en mode terrain", "Accueil", "Carte", "Patrimoine", "Travaux et budget", "Surveillance", "À valider", "Rapports"]);
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/utilisateurs");
    expect(screen.queryByRole("link", { name: "Alertes" })).toBeNull();
    expect(screen.getByRole("link", { name: "Passer en mode terrain" })).toHaveAttribute("href", "/terrain");
  });

  it("chaque espace mene a son premier onglet, une route existante", () => {
    rendreA(<Sidebar open />);
    expect(screen.getByRole("link", { name: "Accueil" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Carte" })).toHaveAttribute("href", "/geoportail");
    expect(screen.getByRole("link", { name: "Patrimoine" })).toHaveAttribute("href", "/troncons");
    expect(screen.getByRole("link", { name: "Travaux et budget" })).toHaveAttribute("href", "/chantiers");
    expect(screen.getByRole("link", { name: "Surveillance" })).toHaveAttribute("href", "/inspections");
    expect(screen.getByRole("link", { name: "À valider" })).toHaveAttribute("href", "/inspections/defauts/validation");
    expect(screen.getByRole("link", { name: "Rapports" })).toHaveAttribute("href", "/rapports");
  });

  it("chaque entree porte une icone decorative (aria-hidden) et un libelle texte", () => {
    rendreA(<Sidebar open />);
    for (const lien of screen.getByRole("navigation", { name: "Menu principal" }).querySelectorAll("a")) {
      expect(lien.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
      expect(lien.textContent?.trim()).not.toBe("");
    }
  });

  it("le compteur d'un espace est annonce avec son sens, pas comme un chiffre nu", () => {
    rendreA(<Sidebar open compteurs={{ "a-valider": { texte: "12", description: "12 éléments en attente" } }} />);
    expect(screen.getByRole("link", { name: /À valider/ })).toHaveTextContent("12 12 éléments en attente");
  });
});

describe("Sidebar : repli en barre d'icones", () => {
  it("se replie, garde un libelle accessible et une infobulle, et memorise la preference", () => {
    const { unmount } = rendreA(<Sidebar />);
    fireEvent.click(screen.getByRole("button", { name: "Réduire le menu" }));
    expect(window.localStorage.getItem("bdri.menu.replie")).toBe("1");
    const patrimoine = screen.getByRole("link", { name: "Patrimoine" });
    expect(patrimoine).toHaveAttribute("title", "Patrimoine : Qu'est-ce qu'on possède ?");
    expect(patrimoine.querySelector("span")?.className).toMatch(/md:sr-only/);
    expect(screen.getByRole("complementary").className).toMatch(/md:w-16/);
    unmount();
    rendreA(<Sidebar />);
    expect(screen.getByRole("button", { name: "Déplier le menu" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "Déplier le menu" }));
    expect(window.localStorage.getItem("bdri.menu.replie")).toBe("0");
  });

  it("sans stockage (navigation privee, stockage bloque), le menu s'ouvre deplie et rien ne casse", () => {
    const lire = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloque"); });
    const ecrire = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloque"); });
    rendreA(<Sidebar />);
    fireEvent.click(screen.getByRole("button", { name: "Réduire le menu" }));
    expect(screen.getByRole("button", { name: "Déplier le menu" })).toBeInTheDocument();
    lire.mockRestore();
    ecrire.mockRestore();
  });
});

describe("Sidebar : tiroir mobile et accessibilite", () => {
  it("Echap ferme le tiroir", () => {
    const fermer = vi.fn();
    rendreA(<Sidebar open onClose={fermer} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(fermer).toHaveBeenCalledTimes(1);
  });

  it("passe axe (deplie et replie)", async () => {
    const { container } = rendreA(<Sidebar open />, "/veille");
    expect(await violationsAccessibilite(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Réduire le menu" }));
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});
