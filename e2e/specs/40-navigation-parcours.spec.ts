import { coupureReseau, expect, passerLePin, retablirReseau, seConnecter, test } from "../lib/fixtures";

/**
 * Parcours de navigation (chantier « Simplification de la navigation », docs/ux/PROMPT_MAITRE_SIMPLIFICATION_NAVIGATION.md,
 * section 10). Navigateur reel, API reelle, comptes de TEST (lib/donnees.ts). Ecrits par l'agent du chantier, NON EXECUTES par lui :
 * ils sont lances par l'architecte.
 *
 *   - LECTEUR (decideur, sans module Inspections) : Accueil -> Carte -> Rapports, 5 entrees de menu, pas de mode terrain ;
 *   - GESTIONNAIRE : « À valider » -> « Relevés terrain à valider » ;
 *   - INSPECTEUR : connexion -> /terrain -> « Enregistrer en roulant », sans que la navigation demonte la page de releve.
 */

type Page = import("@playwright/test").Page;

// Revue M2 : Playwright compare les noms en SOUS-CHAINE. Un meme libelle peut figurer dans le menu, dans la barre des pages de
// l'espace et dans le fil d'Ariane (« À valider », « Rapports », « Mode terrain »). Chaque localisateur est donc limite a sa
// zone (menu, pages de l'espace, fil d'Ariane, contenu) et, pour un nom entier, `exact: true`.
const menu = (page: Page) => page.getByRole("navigation", { name: "Menu principal" });
const pagesEspace = (page: Page, espace: string) => page.getByRole("navigation", { name: `Pages de l'espace ${espace}`, exact: true });
const filAriane = (page: Page) => page.getByRole("navigation", { name: "Fil d'Ariane" });
const contenu = (page: Page) => page.getByRole("main");

test.describe("navigation par espaces", () => {
  test("LECTEUR : Accueil, Carte, Rapports ; menu court, aucun mode terrain", async ({ ouvrirProfil, run }) => {
    const { page } = await ouvrirProfil();
    await seConnecter(page, run.comptes.lecteur);
    await expect(page).toHaveURL(/\/$/);
    // Accueil, Carte, Patrimoine, Rapports (Travaux et budget : aucun module de ce compte). Pas de mode terrain.
    await expect(menu(page).getByRole("link")).toHaveText(["Accueil", "Carte", "Patrimoine", "Rapports"]);
    await expect(page.getByRole("link", { name: "Passer en mode terrain", exact: true })).toHaveCount(0);
    await expect(menu(page).getByRole("link", { name: "Accueil", exact: true })).toHaveAttribute("aria-current", "page");

    await menu(page).getByRole("link", { name: "Carte", exact: true }).click();
    await expect(page).toHaveURL(/\/geoportail$/);
    await expect(menu(page).getByRole("link", { name: "Carte", exact: true })).toHaveAttribute("aria-current", "page");

    await menu(page).getByRole("link", { name: "Rapports", exact: true }).click();
    await expect(page).toHaveURL(/\/rapports$/);
    const pages = pagesEspace(page, "Rapports");
    await expect(pages.getByRole("link", { name: "Rapports", exact: true })).toHaveAttribute("aria-current", "page");
    // Clavier : la fleche deplace le focus sans changer de page, Entree ouvre le lien.
    await pages.getByRole("link", { name: "Rapports", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(pages.getByRole("link", { name: "Rapport bailleur", exact: true })).toBeFocused();
    await expect(page).toHaveURL(/\/rapports$/);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/rapports\/bailleur$/);
    await expect(filAriane(page).getByRole("link", { name: "Rapports", exact: true })).toHaveAttribute("href", "/rapports");
  });

  test("GESTIONNAIRE : À valider puis Relevés terrain à valider", async ({ ouvrirProfil, run }) => {
    const { page } = await ouvrirProfil();
    await seConnecter(page, run.comptes.gestionnaire);
    await expect(page).toHaveURL(/\/$/);
    // Le lien du menu peut porter un compteur (« À valider 3 … ») : le nom commence par « À valider ».
    await menu(page).getByRole("link", { name: /^À valider/ }).click();
    await expect(page).toHaveURL(/\/inspections\/defauts\/validation$/);
    const pages = pagesEspace(page, "À valider");
    await expect(pages.getByRole("link", { name: /^Relevés terrain à valider/ })).toHaveAttribute("aria-current", "page");
    await expect(contenu(page).getByRole("heading", { level: 1, name: "Relevés terrain à valider", exact: true })).toBeVisible();
    // Chaque page de l'espace est a un clic : les portions.
    await pages.getByRole("link", { name: /^Portions à valider/ }).click();
    await expect(page).toHaveURL(/\/portions\/validation$/);
    await expect(menu(page).getByRole("link", { name: /^À valider/ })).toHaveAttribute("aria-current", "page");
    // Le fil d'Ariane ramene a l'entree de l'espace.
    await expect(filAriane(page).getByRole("link", { name: "À valider", exact: true })).toHaveAttribute("href", "/inspections/defauts/validation");
  });

  test("INSPECTEUR : connexion, accueil du mode terrain, Enregistrer en roulant ; ni la coupure du reseau ni le repli du menu ne demontent la page", async ({ ouvrirProfil, run }) => {
    const { page, context } = await ouvrirProfil();
    await seConnecter(page, run.comptes.agentA);
    await expect(page).toHaveURL(/\/terrain$/);
    await expect(contenu(page).getByRole("heading", { level: 1, name: "Mode terrain", exact: true })).toBeVisible();
    for (const tuile of ["Inspecter ici", "Enregistrer en roulant", "Qualifier ma portion", "Mes envois"]) {
      const lien = contenu(page).getByRole("link", { name: new RegExp(`^${tuile}`) });
      await expect(lien).toBeVisible();
      expect((await lien.boundingBox())!.height).toBeGreaterThanOrEqual(96);
    }
    // Ouvrir « / » volontairement reste possible : la redirection ne joue qu'a l'arrivee apres connexion.
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(contenu(page).getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.goto("/terrain");
    // Chargement complet de /terrain (rechargement de l'application) : on attend la page avant d'agir, et l'echec dit ce qui manque.
    await expect(page).toHaveURL(/\/terrain$/);
    await expect(contenu(page).getByRole("heading", { level: 1, name: "Mode terrain", exact: true })).toBeVisible();
    const tuileRoulant = contenu(page).getByRole("link", { name: /^Enregistrer en roulant/ });
    await expect(tuileRoulant).toBeVisible();
    await expect(tuileRoulant).toHaveAttribute("href", "/inspections/releve/enregistrer");

    await tuileRoulant.click();
    await expect(page).toHaveURL(/\/inspections\/releve\/enregistrer$/);
    // Ecran de la file locale : creation (ou saisie) du code PIN, comme a chaque premiere ouverture sur l'appareil.
    await passerLePin(page, run.comptes.agentA);
    const titre = contenu(page).getByRole("heading", { name: "Enregistrer un relevé en roulant", exact: true });
    await expect(titre).toBeVisible();
    // Temoin pose sur le noeud de la page : un demontage le ferait disparaitre (React recree le noeud).
    await titre.evaluate((h) => { (h as HTMLElement).dataset.temoin = "1"; });
    // Revue m3 : le repli du menu seul ne prouvait rien (etat local du menu). On fait aussi ce qui re-rend toute la coquille :
    // coupure du reseau (bandeaux, cloche et compteurs coupes, AppLayout re-rendu), puis retour du reseau.
    await coupureReseau(context, page);
    await expect(page.locator('[data-temoin="1"]')).toHaveCount(1);
    await page.getByRole("button", { name: "Réduire le menu", exact: true }).click();
    await page.getByRole("button", { name: "Déplier le menu", exact: true }).click();
    await retablirReseau(context, page);
    await expect(page.locator('[data-temoin="1"]')).toHaveCount(1);
    // Le fil d'Ariane ramene a l'accueil du mode terrain ; le menu porte « Passer en mode terrain » (noms distincts, zones distinctes).
    await expect(filAriane(page).getByRole("link", { name: "Mode terrain", exact: true })).toHaveAttribute("href", "/terrain");
    await expect(menu(page).getByRole("link", { name: "Passer en mode terrain", exact: true })).toHaveAttribute("aria-current", "page");
  });
});
