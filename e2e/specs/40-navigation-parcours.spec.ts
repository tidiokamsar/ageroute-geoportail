import { expect, passerLePin, seConnecter, test } from "../lib/fixtures";

/**
 * Parcours de navigation (chantier « Simplification de la navigation », docs/ux/PROMPT_MAITRE_SIMPLIFICATION_NAVIGATION.md,
 * section 10). Navigateur reel, API reelle, comptes de TEST (lib/donnees.ts). Ecrits par l'agent du chantier, NON EXECUTES par lui :
 * ils sont lances par l'architecte.
 *
 *   - LECTEUR (decideur, sans module Inspections) : Accueil -> Carte -> Rapports, 5 entrees de menu, pas de mode terrain ;
 *   - GESTIONNAIRE : « À valider » -> « Relevés terrain à valider » ;
 *   - INSPECTEUR : connexion -> /terrain -> « Enregistrer en roulant », sans que la navigation demonte la page de releve.
 */

const menu = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Menu principal" });

test.describe("navigation par espaces", () => {
  test("LECTEUR : Accueil, Carte, Rapports ; menu court, aucun mode terrain", async ({ ouvrirProfil, run }) => {
    const { page } = await ouvrirProfil();
    await seConnecter(page, run.comptes.lecteur);
    await expect(page).toHaveURL(/\/$/);
    // Accueil, Carte, Patrimoine, Rapports (Travaux et budget : aucun module de ce compte). Pas de mode terrain.
    await expect(menu(page).getByRole("link")).toHaveText(["Accueil", "Carte", "Patrimoine", "Rapports"]);
    await expect(page.getByRole("link", { name: "Passer en mode terrain" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Accueil" })).toHaveAttribute("aria-current", "page");

    await menu(page).getByRole("link", { name: "Carte" }).click();
    await expect(page).toHaveURL(/\/geoportail$/);
    await expect(page.getByRole("link", { name: "Carte" })).toHaveAttribute("aria-current", "page");

    await menu(page).getByRole("link", { name: "Rapports" }).click();
    await expect(page).toHaveURL(/\/rapports$/);
    const onglets = page.getByRole("tablist", { name: "Pages de l'espace Rapports" });
    await expect(onglets.getByRole("tab", { name: "Rapports" })).toHaveAttribute("aria-selected", "true");
    // Clavier : la fleche deplace le focus, Entree ouvre l'onglet.
    await onglets.getByRole("tab", { name: "Rapports" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(onglets.getByRole("tab", { name: "Rapport bailleur" })).toBeFocused();
    await expect(page).toHaveURL(/\/rapports$/);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/rapports\/bailleur$/);
  });

  test("GESTIONNAIRE : À valider puis Relevés terrain à valider", async ({ ouvrirProfil, run }) => {
    const { page } = await ouvrirProfil();
    await seConnecter(page, run.comptes.gestionnaire);
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("link", { name: /^À valider/ }).click();
    await expect(page).toHaveURL(/\/inspections\/defauts\/validation$/);
    await expect(page.getByRole("tab", { name: /^Relevés terrain à valider/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { level: 1, name: "Relevés terrain à valider" })).toBeVisible();
    // Chaque onglet de l'espace est a un clic : les portions, puis retour.
    await page.getByRole("tab", { name: /^Portions à valider/ }).click();
    await expect(page).toHaveURL(/\/portions\/validation$/);
    await expect(page.getByRole("link", { name: /^À valider/ })).toHaveAttribute("aria-current", "page");
  });

  test("INSPECTEUR : connexion, accueil du mode terrain, Enregistrer en roulant ; replier le menu ne demonte pas la page", async ({ ouvrirProfil, run }) => {
    const { page } = await ouvrirProfil();
    await seConnecter(page, run.comptes.agentA);
    await expect(page).toHaveURL(/\/terrain$/);
    await expect(page.getByRole("heading", { level: 1, name: "Mode terrain" })).toBeVisible();
    for (const tuile of ["Inspecter ici", "Enregistrer en roulant", "Qualifier ma portion", "Mes envois"]) {
      const lien = page.getByRole("link", { name: new RegExp(`^${tuile}`) });
      await expect(lien).toBeVisible();
      expect((await lien.boundingBox())!.height).toBeGreaterThanOrEqual(96);
    }
    // Ouvrir « / » volontairement reste possible : la redirection ne joue qu'a l'arrivee apres connexion.
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/terrain");

    await page.getByRole("link", { name: /^Enregistrer en roulant/ }).click();
    await expect(page).toHaveURL(/\/inspections\/releve\/enregistrer$/);
    // Ecran de la file locale : creation (ou saisie) du code PIN, comme a chaque premiere ouverture sur l'appareil.
    await passerLePin(page, run.comptes.agentA);
    await expect(page.getByRole("heading", { name: "Enregistrer un relevé en roulant" })).toBeVisible();
    // Marqueur pose sur le noeud de la page : s'il survit au repli du menu, la page n'a pas ete demontee.
    await page.getByRole("heading", { name: "Enregistrer un relevé en roulant" }).evaluate((h) => { (h as HTMLElement).dataset.temoin = "1"; });
    await page.getByRole("button", { name: "Réduire le menu" }).click();
    await page.getByRole("button", { name: "Déplier le menu" }).click();
    await expect(page.locator('[data-temoin="1"]')).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Mode terrain" })).toHaveAttribute("href", "/terrain");
  });
});
