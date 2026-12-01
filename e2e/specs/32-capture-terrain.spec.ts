import type { BrowserContext, Page } from "@playwright/test";
import { requete } from "../lib/base";
import { DELAI_SYNC_MS } from "../lib/env";
import { ECRAN_ROULAGE, expect, ouvrirEcranTerrain, seConnecter, test } from "../lib/fixtures";

/**
 * Essai du lot G2 « capture sur le téléphone », dans un navigateur, d'un seul tenant. ÉCRIT, PAS ENCORE LANCÉ (consigne du lot : une
 * autre barrière de tests tournait sur la machine). Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md.
 *
 * La caméra et le micro sont ceux que Chromium SIMULE (`media: true` : mire de synthèse, son de synthèse) : l'essai prouve le circuit
 * (lot ouvert puis fermé, file existante, médias d'observation, marqueur serveur), jamais la qualité d'une image ni la tenue d'un
 * téléphone. Le déplacement est simulé en changeant la position du contexte (vers l'est, le long de E2E-RN1-01).
 *
 * Données SYNTHÉTIQUES seulement. Les tests se suivent.
 */
test.describe.configure({ mode: "serial" });

const debut = new Date();

async function telechargerPackConakry(page: Page) {
  const bandeau = page.getByRole("region", { name: "Vous êtes sur" });
  await expect(bandeau).toBeVisible();
  await bandeau.getByRole("button", { name: "Choisir une région ou ajouter la voirie" }).click();
  const region = bandeau.getByLabel("Région");
  const conakry = await region.locator("option", { hasText: "Conakry" }).first().getAttribute("value");
  await region.selectOption(conakry!);
  await bandeau.getByRole("button", { name: "Télécharger le pack des tronçons" }).click();
  await expect(bandeau.getByRole("button", { name: "Mettre à jour le pack" })).toBeVisible({ timeout: 60_000 });
  await expect(bandeau.getByText("E2E-RN1-01").first()).toBeVisible({ timeout: 30_000 });
}

/** Roule vers l'est : une position toutes les 1,2 s, `pasM` mètres plus loin (environ 0,0000091 degré de longitude par mètre). */
async function rouler(context: BrowserContext, page: Page, positions: number, pasM = 30) {
  for (let i = 1; i <= positions; i++) {
    await context.setGeolocation({ latitude: 9.53, longitude: -13.68 + (i * pasM) / 110_000, accuracy: 5 });
    await page.waitForTimeout(1_200);
  }
}

test("1. photos automatiques : un lot PHOTOS_AUTO arrive au serveur avec ses photos, sans devenir un relevé", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentA;
  const rn1 = run.troncons.find((t) => t.code === "E2E-RN1-01")!;
  const { page, context } = await ouvrirProfil({ media: true });
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  await telechargerPackConakry(page);

  const capture = page.getByRole("region", { name: "Capture sur le téléphone" });
  const photos = capture.getByRole("group", { name: "Photos automatiques" });
  await photos.getByLabel("Pas des photos automatiques").selectOption("25");
  // L'essai veut voir le lot partir : envoi immédiat (par défaut, l'envoi est différé jusqu'au geste « Synchroniser »).
  await photos.getByRole("checkbox", { name: /Garder les photos sur le téléphone/ }).uncheck();
  await photos.getByRole("checkbox", { name: /Prendre une photo tous les/ }).check();
  await page.getByRole("button", { name: "Démarrer l'enregistrement" }).click();
  await expect(photos.getByText(/Capture en cours/)).toBeVisible({ timeout: 20_000 });

  await rouler(context, page, 8);
  await expect(photos.getByText(/[1-9]\d* photo\(s\) pendant cette session/)).toBeVisible({ timeout: 20_000 });
  // La pause ferme le lot : il rejoint la file d'envoi.
  await page.getByRole("button", { name: "Pause" }).click();

  await expect.poll(async () => (await requete(
    `SELECT 1 FROM observations WHERE "agentId" = $1 AND "createdAt" >= $2 AND "natureCapture" = 'PHOTOS_AUTO'`, [agent.id, debut])).length,
    { timeout: DELAI_SYNC_MS }).toBeGreaterThanOrEqual(1);
  const [lot] = await requete<{ id: string; type: string; gravite: string | null; tronconId: string | null; photos: number }>(
    `SELECT o.id, o.type::text AS type, o.gravite::text AS gravite, o."tronconId",
            (SELECT count(*)::int FROM medias_observation m WHERE m."observationId" = o.id AND m.type = 'PHOTO') AS photos
       FROM observations o WHERE o."agentId" = $1 AND o."createdAt" >= $2 AND o."natureCapture" = 'PHOTOS_AUTO' ORDER BY o."createdAt" LIMIT 1`,
    [agent.id, debut]);
  expect(lot.type, "un lot est de type AUTRE").toBe("AUTRE");
  expect(lot.gravite, "une photo n'est jamais un constat : aucune gravité").toBeNull();
  await expect.poll(async () => (await requete<{ n: number }>(`SELECT count(*)::int AS n FROM medias_observation WHERE "observationId" = $1 AND type = 'PHOTO'`, [lot.id]))[0].n,
    { timeout: DELAI_SYNC_MS }).toBeGreaterThanOrEqual(1);

  // Le lot n'est jamais le « dernier relevé » du tronçon.
  const r = await page.request.get(`/api/v2/terrain/troncons/${rn1.id}/dernier-releve`);
  if (r.ok()) expect((await r.json()).dernierReleve?.id ?? null).not.toBe(lot.id);
});

test("2. note vocale à un point : l'audio arrive comme média AUDIO de l'observation, sans transcription", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentA;
  const { page, context } = await ouvrirProfil({ media: true });
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  await telechargerPackConakry(page);
  await page.getByRole("button", { name: "Démarrer l'enregistrement" }).click();
  await rouler(context, page, 2);

  const note = page.getByRole("region", { name: "Capture sur le téléphone" }).getByRole("group", { name: "Note vocale ici" });
  await note.getByRole("button", { name: "Enregistrer une note vocale" }).click();
  await page.waitForTimeout(2_500);
  await note.getByRole("button", { name: /Arrêter et garder la note/ }).click();
  await expect(page.getByText(/Note vocale de \d+ s conservée sur ce téléphone/).first()).toBeVisible();

  await expect.poll(async () => (await requete(
    `SELECT 1 FROM medias_observation m JOIN observations o ON o.id = m."observationId"
      WHERE o."agentId" = $1 AND o."createdAt" >= $2 AND m.type = 'AUDIO' AND m."mimeType" LIKE 'audio/%'`, [agent.id, debut])).length,
    { timeout: DELAI_SYNC_MS }).toBe(1);
});

test("3. mode route : commandes d'au moins 64 px, gardé après un rechargement, rien de retiré", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentA;
  const { page } = await ouvrirProfil();
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  const titres = await page.getByRole("heading").allTextContents();

  await page.getByRole("button", { name: /Mode route/ }).click();
  await expect(page.getByRole("button", { name: "Quitter le mode route" })).toHaveAttribute("aria-pressed", "true");
  const hauteurs = await page.locator(".mode-route button:visible, .mode-route label:visible, .mode-route a:visible").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(hauteurs.length).toBeGreaterThan(3);
  for (const hauteur of hauteurs) expect(hauteur).toBeGreaterThanOrEqual(64);
  // Aucune information retirée : les mêmes titres restent affichés.
  expect(await page.getByRole("heading").allTextContents()).toEqual(titres);

  await page.reload();
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  await expect(page.getByRole("button", { name: "Quitter le mode route" })).toBeVisible();
});
