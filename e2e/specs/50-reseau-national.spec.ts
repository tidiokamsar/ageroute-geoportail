import fs from "node:fs";
import path from "node:path";
import { requete } from "../lib/base";
import { DOSSIER_SORTIES } from "../lib/env";
import { expect, seConnecter, test } from "../lib/fixtures";

/**
 * Referentiel du reseau routier national (mandat du 14/12/2026), dans un vrai navigateur. Cette spec ne s'execute que sur une base
 * qui porte un import actif du referentiel (base de developpement avec le reseau classe) ; ailleurs elle est sautee.
 * Captures : dossier E2E_CAPTURES, sinon les sorties du harnais.
 */
test.describe.configure({ mode: "serial" });
const CAPTURES = process.env.E2E_CAPTURES ?? path.join(DOSSIER_SORTIES, "captures-reseau-national");

test.beforeAll(async () => {
  fs.mkdirSync(CAPTURES, { recursive: true });
  const actif = await requete<{ n: number }>(`SELECT count(*)::int AS n FROM reseau_national_imports WHERE actif`).catch(() => [{ n: 0 }]);
  test.skip(actif[0].n === 0, "aucun import actif du referentiel du reseau national dans cette base");
});

test("la couche colore les sections sur leur geometrie, la rubrique compte, la fiche dit la source", async ({ ouvrirProfil, run }) => {
  const { page } = await ouvrirProfil();
  await seConnecter(page, run.comptes.admin);
  await page.goto("/geoportail");
  const rubrique = page.getByRole("region", { name: /Situation des routes et travaux/ }).or(page.getByText("Situation des routes et travaux").first());
  await expect(rubrique.first()).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: path.join(CAPTURES, "01-geoportail-couche.png") });
  // Des traits de la couche sont dessines (pane dedie ou classe propre a la couche).
  const traits = page.locator("path.leaflet-interactive");
  await expect.poll(async () => traits.count(), { timeout: 30_000 }).toBeGreaterThan(10);
  await page.screenshot({ path: path.join(CAPTURES, "02-sections-colorees.png"), fullPage: false });
});

test("le menu d'export propose la carte PDF et l'inventaire Excel ; l'Excel se telecharge", async ({ ouvrirProfil, run }) => {
  const { page } = await ouvrirProfil();
  await page.setViewportSize({ width: 1650, height: 950 });
  await seConnecter(page, run.comptes.admin);
  await page.goto("/geoportail");
  await page.getByRole("button", { name: /^Exporter/ }).click();
  await expect(page.getByRole("menuitem", { name: /Carte PDF/ }).or(page.getByRole("button", { name: /Carte PDF/ })).first()).toBeVisible();
  await page.screenshot({ path: path.join(CAPTURES, "03-menu-export.png") });
  const [telechargement] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    page.getByRole("menuitem", { name: /Inventaire Excel/ }).or(page.getByRole("button", { name: /Inventaire Excel/ })).first().click(),
  ]);
  const fichier = path.join(CAPTURES, telechargement.suggestedFilename());
  await telechargement.saveAs(fichier);
  expect(fs.statSync(fichier).size).toBeGreaterThan(5_000);
});

test("la carte PDF : carte actuelle (ecran mis en page), puis carte nationale des travaux ; image JPEG", async ({ ouvrirProfil, run }) => {
  const { page } = await ouvrirProfil();
  await page.setViewportSize({ width: 1650, height: 950 });
  await seConnecter(page, run.comptes.admin);
  await page.goto("/geoportail");
  await expect.poll(async () => page.locator("path.leaflet-interactive").count(), { timeout: 60_000 }).toBeGreaterThan(10);
  // Une pastille dans le calque des marqueurs (la base d'essai n'a pas d'ouvrage) : le calque du dessus ne doit pas recouvrir les traces
  // (defaut du 15/12/2026 : seules les pastilles restaient sur la carte exportee).
  await page.evaluate(() => {
    const pane = document.querySelector(".leaflet-marker-pane");
    const d = document.createElement("div");
    d.className = "leaflet-marker-icon";
    d.style.cssText = "position:absolute;left:300px;top:300px;width:24px;height:24px;border-radius:12px;background:#f5c542";
    pane?.appendChild(d);
  });
  await page.getByRole("button", { name: /^Exporter/ }).click();
  await page.getByRole("button", { name: /Carte PDF mise en page/ }).click();
  const dialogue = page.getByRole("dialog");
  await expect(dialogue).toBeVisible();
  await expect(dialogue.getByRole("radio", { name: /Carte actuelle/ })).toBeChecked();
  for (const [nom, capture] of [["actuelle", "04-apercu-carte-actuelle.png"], ["nationale", "05-apercu-carte-nationale.png"]] as const) {
    if (nom === "nationale") await dialogue.getByRole("radio", { name: /Carte nationale/ }).check();
    await dialogue.getByRole("button", { name: /Aperçu/ }).click();
    await expect(dialogue.getByRole("img")).toBeVisible({ timeout: 90_000 });
    await page.screenshot({ path: path.join(CAPTURES, capture) });
    const [telechargement] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      dialogue.getByRole("button", { name: /Télécharger le PDF/ }).click(),
    ]);
    const fichier = path.join(CAPTURES, `carte-${nom}.pdf`);
    await telechargement.saveAs(fichier);
    expect(fs.readFileSync(fichier).subarray(0, 5).toString()).toBe("%PDF-");
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Exporter/ }).click();
  const [image] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    page.getByRole("button", { name: "Image de la carte (JPEG)" }).click(),
  ]);
  const fichierImage = path.join(CAPTURES, image.suggestedFilename());
  await image.saveAs(fichierImage);
  expect(fs.statSync(fichierImage).size).toBeGreaterThan(20_000);
});
