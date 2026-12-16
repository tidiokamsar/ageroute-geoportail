import { randomUUID } from "node:crypto";
import { requete } from "../lib/base";
import { lireRun } from "../lib/donnees";
import { expect, seConnecter, test } from "../lib/fixtures";

/**
 * RoadProgress Visualizer, Lot 2 (carte et fiches) : docs/roadprogress/CONTRAT-LOT-02.md. Navigateur reel, API reelle, comptes et donnees
 * de TEST (lib/donnees.ts), donnees SYNTHETIQUES semees ici. ECRITE PAR L'AGENT DU LOT, NON EXECUTEE PAR LUI : elle est lancee par
 * l'architecte (harnais e2e).
 *
 *   - ADMIN : Travaux et budget -> Évolution des travaux ; un chantier sans geometrie propre est dessine par sa section ; sa fiche dit la
 *     provenance, l'avancement saisi, les activites par etat ; la fiche de section ; aucun montant ni entreprise ;
 *   - LECTEUR sans le module Chantiers : ni onglet, ni acces direct a l'adresse ; l'API repond 403.
 */

type Page = import("@playwright/test").Page;
const menu = (page: Page) => page.getByRole("navigation", { name: "Menu principal" });

test.describe("RoadProgress : carte et fiches", () => {
  let chantierId = "";
  const intitule = `Chantier RoadProgress E2E ${randomUUID().slice(0, 8)}`;

  // `run` est une fixture de test : beforeAll lit les donnees du run directement (meme source, lib/donnees.ts).
  test.beforeAll(async () => {
    const run = lireRun();
    const troncon = run.troncons[0];
    const [r] = await requete<{ regionId: number }>(`SELECT "regionId" FROM troncons WHERE id = $1`, [troncon.id]);
    chantierId = randomUUID();
    await requete(
      `INSERT INTO chantiers (id, intitule, entreprise, "montantGnf", "regionId", "tronconId", statut, "pkDebut", "pkFin", "avancementPct", "updatedAt")
       VALUES ($1, $2, 'ENTREPRISE E2E CONFIDENTIELLE', 123456789, $3, $4, 'EN_COURS', 1, 3, 40, now())`,
      [chantierId, intitule, r.regionId, troncon.id]);
    const sectionId = randomUUID();
    await requete(`INSERT INTO chantier_sections (id, "chantierId", "tronconId", "debutM", "finM", "creeParId") VALUES ($1, $2, $3, 100, 600, $4)`,
      [sectionId, chantierId, troncon.id, run.comptes.admin.id]);
    await requete(
      `INSERT INTO catalogue_activites_travaux (code, libelle, ordre, "updatedAt") VALUES ('TERRASSEMENT', 'Terrassement', 3, now()) ON CONFLICT (code) DO NOTHING`);
    await requete(
      `INSERT INTO activites_chantier (id, "chantierId", "sectionId", "catalogueId", "debutLe", source, "constateParId", "statutValidation", "updatedAt")
       SELECT $1, $2, $3, id, '2026-03-05', 'Rapport de mission E2E', $4, 'VALIDE', now() FROM catalogue_activites_travaux WHERE code = 'TERRASSEMENT'`,
      [randomUUID(), chantierId, sectionId, run.comptes.admin.id]);
    await requete(
      `INSERT INTO activites_chantier (id, "chantierId", "sectionId", "catalogueId", source, "constateParId", "updatedAt")
       SELECT $1, $2, $3, id, 'Declaration E2E', $4, now() FROM catalogue_activites_travaux WHERE code = 'TERRASSEMENT'`,
      [randomUUID(), chantierId, sectionId, run.comptes.admin.id]);
  });

  test("ADMIN : explorer un chantier, sa section et ses activites par etat, sans donnee financiere", async ({ ouvrirProfil, run }) => {
    const { page } = await ouvrirProfil();
    await seConnecter(page, run.comptes.admin);
    await menu(page).getByRole("link", { name: "Travaux et budget", exact: true }).click();
    await page.getByRole("navigation", { name: "Pages de l'espace Travaux et budget", exact: true }).getByRole("link", { name: "Évolution des travaux", exact: true }).click();
    await expect(page).toHaveURL(/\/chantiers\/evolution/);
    await expect(page.getByRole("heading", { level: 1, name: "Évolution des travaux" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Carte de l'évolution des travaux" })).toBeVisible();

    await page.getByLabel("Rechercher un chantier").fill(intitule);
    await page.getByRole("list", { name: "Chantiers" }).getByRole("button", { name: new RegExp(intitule) }).click();
    await expect(page).toHaveURL(new RegExp(`projet=${chantierId}`));
    const fiche = page.getByRole("complementary", { name: "Fiche" });
    await expect(fiche.getByRole("heading", { name: intitule })).toBeVisible();
    await expect(fiche.getByText(/saisi à la main dans le module Chantiers/)).toBeVisible();
    await expect(fiche).not.toContainText(/ENTREPRISE E2E|123456789/);
    // La section est dessinee (trace SVG de Leaflet) : le chantier n'a pas de geometrie propre.
    await expect(page.locator("path.leaflet-interactive").first()).toBeVisible();
    await expect(page.locator(".rp-repere-section").first()).toBeVisible();

    await fiche.getByRole("button", { name: /de 100 m à 600 m/ }).click();
    await expect(page).toHaveURL(/section=/);
    await expect(fiche.getByRole("heading", { name: /^Section / })).toBeVisible();
    await expect(fiche.getByText("Validée")).toBeVisible();
    await expect(fiche.getByText("Déclarée, à valider")).toBeVisible();
    await expect(fiche.getByText("Dates non renseignées")).toBeVisible();

    // Le contexte survit au rechargement : il vit dans l'adresse.
    await page.reload();
    await expect(page.getByRole("complementary", { name: "Fiche" }).getByRole("heading", { name: /^Section / })).toBeVisible();
  });

  test("LECTEUR sans le module Chantiers : ni onglet, ni ecran, ni API", async ({ ouvrirProfil, run }) => {
    const { page } = await ouvrirProfil();
    await seConnecter(page, run.comptes.lecteur);
    await expect(menu(page).getByRole("link", { name: "Travaux et budget", exact: true })).toHaveCount(0);
    await page.goto("/chantiers/evolution");
    await expect(page.getByRole("heading", { level: 1, name: "Évolution des travaux" })).toHaveCount(0);
    const statut = await page.evaluate(async (id) => (await fetch(`/api/v2/roadprogress/carte/projets/${id}`, { credentials: "include" })).status, chantierId);
    expect([401, 403]).toContain(statut);
  });
});
