import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { violationsAccessibilite } from "../../test/accessibilite";
import { rendreA } from "../../test/rendreMenu";

/**
 * Barre d'onglets d'espace et fil d'Ariane (chantier « Simplification de la navigation »). Ce que ces tests defendent :
 *   - un onglet est un lien vers la route existante ; seul l'onglet de la page est selectionne, meme quand une adresse est le
 *     prefixe d'une autre (/veille et /veille/configuration, /programmation et /programmation/moteur) ; une fiche reste sur
 *     l'onglet de sa liste ;
 *   - un onglet refuse n'apparait pas (role ET module, exactement comme la garde de la route) ;
 *   - clavier : fleches, Debut, Fin deplacent le focus sans changer de page ; un seul onglet dans l'ordre de tabulation ;
 *   - le fil d'Ariane dit Espace › Onglet › Fiche ; axe ne releve aucune violation.
 */

const h = vi.hoisted(() => ({ user: { id: "u", role: "ADMIN", modulesAutorises: [] as string[] } as Record<string, unknown> }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));

import { EspaceOnglets } from "./EspaceOnglets";
import { FilAriane } from "./FilAriane";
import { MODULES } from "../../lib/modules";

const TOUS_MODULES = MODULES.map((m) => m.key);
// Barre des pages de l'espace : une navigation (revue m4), ses liens, et celui marque page courante.
const barre = () => screen.queryByRole("navigation", { name: /^Pages de l'espace/ });
const lien = (nom: string) => within(barre()!).getByRole("link", { name: nom });
const onglets = () => (barre() ? within(barre()!).getAllByRole("link").map((t) => t.textContent) : []);
const selectionnes = () => within(barre()!).getAllByRole("link").filter((t) => t.getAttribute("aria-current") === "page").map((t) => t.textContent);

describe("EspaceOnglets : quels onglets, lequel est selectionne", () => {
  it("Travaux et budget pour un ADMIN : les huit pages, dans l'ordre, chacune vers sa route", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<EspaceOnglets />, "/programmation/moteur");
    expect(screen.getByRole("navigation", { name: "Pages de l'espace Travaux et budget" })).toBeInTheDocument();
    // Plus de role « tab » : ces liens changent de page, ce ne sont pas des onglets ARIA (revue m4).
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    // « Évolution des travaux » (RoadProgress, /chantiers/evolution) est entre le 16/12/2026, apres Chantiers.
    expect(onglets()).toEqual(["Chantiers", "Évolution des travaux", "Ordres de travaux", "Marchés", "Programmation", "Priorités d'entretien", "Scénarios budgétaires", "Projets de voirie"]);
    expect(lien("Évolution des travaux")).toHaveAttribute("href", "/chantiers/evolution");
    expect(lien("Scénarios budgétaires")).toHaveAttribute("href", "/programmation/moteur");
    expect(selectionnes()).toEqual(["Scénarios budgétaires"]);
  });

  it.each([
    ["/programmation", "Programmation"],
    ["/veille", "Cellule de veille"],
    ["/veille/configuration", "Configuration de la veille"],
    ["/inspections/releve/envoyes/11111111-2222-4333-8444-555555555555", "Relevés reçus"],
    ["/projets-voirie/abc/echanges", "Projets de voirie"],
    ["/inspections/a-controler", "Tronçons à vérifier"],
    ["/imports", "Imports de données"],
  ])("sur %s, seul « %s » est selectionne", (chemin, onglet) => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<EspaceOnglets />, chemin);
    expect(selectionnes()).toEqual([onglet]);
    expect(lien(onglet)).toHaveAttribute("aria-current", "page");
  });

  it("un GESTIONNAIRE voit les six onglets de « À valider » ; un INSPECTEUR n'y voit que les portions, donc pas de barre", () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: TOUS_MODULES };
    const { unmount } = rendreA(<EspaceOnglets />, "/portions/validation");
    expect(onglets()).toEqual(["Relevés terrain à valider", "Mises à jour à valider", "Portions à valider", "Tronçons à vérifier", "Envois à réconcilier", "Imports de données"]);
    unmount();
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: TOUS_MODULES };
    rendreA(<EspaceOnglets />, "/portions/validation");
    expect(barre()).toBeNull();
    expect(screen.queryByRole("link", { name: "Imports de données" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Mises à jour à valider" })).toBeNull();
  });

  it("un onglet dont le module est refuse n'apparait pas (Images satellite sans le module teledetection)", () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: TOUS_MODULES.filter((m) => m !== "teledetection") };
    rendreA(<EspaceOnglets />, "/veille");
    expect(onglets()).not.toContain("Images satellite");
    expect(onglets()).toContain("Cellule de veille");
  });

  it("pour un agent, la liste des releves envoyes s'appelle « Mes envois »", () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: TOUS_MODULES };
    rendreA(<EspaceOnglets />, "/inspections/releve/envoyes");
    expect(selectionnes()).toEqual(["Mes envois"]);
  });

  it("pas de barre sur la carte plein ecran, sur le mode terrain ni hors d'un espace", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    for (const chemin of ["/geoportail", "/terrain", "/inspections/terrain", "/inspections/releve/enregistrer", "/alertes", "/securite"]) {
      const { unmount } = rendreA(<EspaceOnglets />, chemin);
      expect(barre(), chemin).toBeNull();
      unmount();
    }
  });

  it("chaque onglet porte en infobulle la phrase du glossaire", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<EspaceOnglets />, "/control-tower");
    expect(lien("Synthèse d'exploitation").getAttribute("title")).toMatch(/périmètre/);
  });
});

describe("EspaceOnglets : clavier", () => {
  it("chaque lien est atteignable par Tab ; fleches, Debut et Fin deplacent le focus sans changer de page", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<EspaceOnglets />, "/marches");
    const liens = within(barre()!).getAllByRole("link");
    // Chaque lien est dans l'ordre de tabulation (motif navigation, pas d'index mobile).
    expect(liens.every((t) => t.tabIndex === 0)).toBe(true);
    const marches = lien("Marchés");
    marches.focus();
    fireEvent.keyDown(marches, { key: "ArrowRight" });
    expect(document.activeElement).toHaveTextContent("Programmation");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toHaveTextContent("Marchés");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toHaveTextContent("Projets de voirie");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toHaveTextContent("Chantiers");
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toHaveTextContent("Chantiers");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toHaveTextContent("Projets de voirie");
    // Le focus a bouge, la selection non : aucune navigation.
    expect(selectionnes()).toEqual(["Marchés"]);
  });

  it("l'anneau de focus n'est pas rogne par le defilement horizontal : marge interieure autour des liens", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<EspaceOnglets />, "/marches");
    const liste = within(barre()!).getByRole("list");
    expect(liste.className).toMatch(/overflow-x-auto/);
    // 4 px en haut, a gauche, a droite (p-1) ; en bas, chaque element porte pb-1 : l'anneau (2 px + decalage 2 px) tient dedans.
    expect(liste.className).toMatch(/(^|\s)p-1(\s|$)/);
    for (const li of within(liste).getAllByRole("listitem")) expect(li.className).toMatch(/pb-1/);
  });

  it("passe axe", async () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    const { container } = rendreA(<><FilAriane titrePage="Relevé envoyé" /><EspaceOnglets /></>, "/inspections/releve/envoyes/abc");
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});

describe("FilAriane : Espace › Onglet › Fiche", () => {
  const niveaux = () => Array.from(screen.getByRole("navigation", { name: "Fil d'Ariane" }).querySelectorAll("li")).map((l) => l.textContent);

  it("sur une fiche : l'espace et l'onglet sont des liens, la fiche est la page courante", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<FilAriane titrePage="Relevé envoyé" />, "/inspections/releve/envoyes/abc");
    expect(niveaux()).toEqual(["Surveillance", "Relevés reçus", "Relevé envoyé"]);
    expect(screen.getByRole("link", { name: "Surveillance" })).toHaveAttribute("href", "/inspections");
    expect(screen.getByRole("link", { name: "Relevés reçus" })).toHaveAttribute("href", "/inspections/releve/envoyes");
    expect(screen.getByText("Relevé envoyé")).toHaveAttribute("aria-current", "page");
  });

  it("sur un onglet : Espace › Onglet ; un niveau qui repete le precedent est omis", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    const { unmount } = rendreA(<FilAriane titrePage="Scénarios budgétaires" />, "/programmation/moteur");
    expect(niveaux()).toEqual(["Travaux et budget", "Scénarios budgétaires"]);
    unmount();
    const r = rendreA(<FilAriane titrePage="Rapport bailleur" />, "/rapports/bailleur");
    expect(niveaux()).toEqual(["Rapports", "Rapport bailleur"]);
    r.unmount();
    rendreA(<FilAriane titrePage="Alertes" />, "/alertes");
    expect(screen.queryByRole("navigation", { name: "Fil d'Ariane" })).toBeNull();
  });

  it("mode terrain : un lien de retour vers l'accueil du mode terrain", () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: TOUS_MODULES };
    rendreA(<FilAriane titrePage="Défauts terrain" />, "/inspections/terrain/defauts");
    expect(niveaux()).toEqual(["Mode terrain", "Défauts terrain"]);
    expect(screen.getByRole("link", { name: "Mode terrain" })).toHaveAttribute("href", "/terrain");
  });

  it("rien sur la carte plein ecran", () => {
    h.user = { id: "u", role: "ADMIN", modulesAutorises: [] };
    rendreA(<FilAriane titrePage="Géoportail" />, "/geoportail");
    expect(screen.queryByRole("navigation", { name: "Fil d'Ariane" })).toBeNull();
  });
});
