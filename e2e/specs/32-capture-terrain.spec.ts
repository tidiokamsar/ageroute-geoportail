import type { BrowserContext, Page } from "@playwright/test";
import { requete } from "../lib/base";
import { DELAI_SYNC_MS } from "../lib/env";
import { ECRAN_ROULAGE, expect, ouvrirEcranTerrain, seConnecter, test } from "../lib/fixtures";
import { appelerApi, jetonDe } from "../lib/session";

/**
 * Essai du lot G2 « capture sur le téléphone », dans un navigateur, d'un seul tenant. Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md,
 * section 14 comprise (décisions de collecte du 01/12/2026 : D-C1-3, photos en Wi-Fi seulement par défaut, réglage par compte
 * « photos en données mobiles » ; l'ancienne case « envoi différé » n'existe plus).
 *
 * La caméra et le micro sont ceux que Chromium SIMULE (`media: true` : mire de synthèse, son de synthèse) : l'essai prouve le circuit
 * (lot ouvert puis fermé, file existante, médias d'observation, marqueur serveur), jamais la qualité d'une image ni la tenue d'un
 * téléphone. Le déplacement est simulé en changeant la position du contexte (vers le nord-est, le long de E2E-RN1-01).
 *
 * Données SYNTHÉTIQUES seulement. Les tests se suivent mais ne dépendent pas les uns des autres (chacun ouvre son profil) : ils ne sont
 * pas « serial », pour qu'un échec du premier ne masque pas les deux autres.
 */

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

/**
 * Roule SUR E2E-RN1-01 : une position toutes les 1,2 s, `pasM` mètres plus loin, le long du segment (-13.68 9.53) vers (-13.65 9.56),
 * cap nord-est à 45 degrés (un mètre vaut environ 1/110 574 degré de latitude et 1/109 785 degré de longitude à 9,5 degrés nord).
 * La première version roulait plein est, à latitude constante : dès 70 m, la position s'écartait de plus de 50 m du tracé, le bandeau
 * ne désignait plus de tronçon et la capture se suspendait (« En attente d'un tronçon désigné »), comme le veut le contrat (section 3).
 */
async function rouler(context: BrowserContext, page: Page, positions: number, pasM = 30) {
  const composante = pasM * Math.SQRT1_2;
  for (let i = 1; i <= positions; i++) {
    await context.setGeolocation({ latitude: 9.53 + (i * composante) / 110_574, longitude: -13.68 + (i * composante) / 109_785, accuracy: 5 });
    await page.waitForTimeout(1_200);
  }
}

/** Transport annoncé par le navigateur (`navigator.connection.type`), ou `null` : l'essai exige qu'il ne soit pas un Wi-Fi reconnu. */
async function transportPasWifi(page: Page): Promise<void> {
  const type = await page.evaluate(() => (navigator as unknown as { connection?: { type?: string } }).connection?.type ?? null);
  console.log("navigator.connection.type :", type);
  expect(["wifi", "ethernet"], "précondition : transport inconnu ou mobile (les photos attendent sauf réglage)").not.toContain(type);
}

test("1. photos automatiques : le lot attend le Wi-Fi par défaut, puis part avec le réglage « données mobiles », sans devenir un relevé", async ({ ouvrirProfil, run }, testInfo) => {
  const agent = run.comptes.agentA;
  const rn1 = run.troncons.find((t) => t.code === "E2E-RN1-01")!;
  const { page, context } = await ouvrirProfil({ media: true });
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  await telechargerPackConakry(page);

  const capture = page.getByRole("region", { name: "Capture sur le téléphone" });
  const photos = capture.getByRole("group", { name: "Photos automatiques" });
  await photos.getByLabel("Pas des photos automatiques").selectOption("25");
  // D-C1-3 : réglage désactivé par défaut ; transport inconnu (ou mobile) = pas Wi-Fi, l'écran le dit et propose le réglage.
  await transportPasWifi(page);
  const reglage = photos.getByRole("checkbox", { name: /Envoyer aussi les photos en données mobiles/ });
  await expect(reglage).not.toBeChecked();
  await expect(photos.getByText(/les photos attendent le Wi-Fi/)).toBeVisible();
  await photos.getByRole("checkbox", { name: /Prendre une photo tous les/ }).check();
  await page.getByRole("button", { name: "Démarrer l'enregistrement" }).click();
  await expect(photos.getByText(/Capture en cours/)).toBeVisible({ timeout: 20_000 });

  await rouler(context, page, 8);
  // DÉFAUT D'APPLICATION constaté le 02/12/2026 (non contourné ici) : à chaque nouvelle position, le rendu qui la porte arrive avec
  // `tronconId` nul (le bandeau « Vous êtes sur » renvoie le tronçon un rendu plus tard) ; le déclencheur consomme alors le pas
  // (hooks/useCaptureTerrain.ts, effet des positions : `avancer` puis `capturer`) et `capturer` sort sans rien dire sur
  // `lieuCapturable` faux. Résultat : aucune photo automatique sans mission, alors que l'écran dit « Capture en cours sur E2E-RN1-01 ».
  await expect(photos.getByText(/[1-9]\d* photo\(s\) pendant cette session/)).toBeVisible({ timeout: 20_000 });
  // La pause ferme le lot : il rejoint la file d'envoi.
  await page.getByRole("button", { name: "Pause", exact: true }).click();

  // Sans le réglage, le lot (qui n'est que des photos) attend EN ENTIER sur le téléphone, même quand la synchronisation est relancée.
  await expect(photos.getByText(/En attente d'envoi sur ce téléphone : [1-9]\d* photo\(s\)/)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(8_000);
  expect((await requete(
    `SELECT 1 FROM observations WHERE "agentId" = $1 AND "createdAt" >= $2 AND "natureCapture" = 'PHOTOS_AUTO'`, [agent.id, debut])).length,
    "aucun lot ne part sans Wi-Fi ni réglage").toBe(0);
  await expect(photos.getByText(/En attente d'envoi sur ce téléphone : [1-9]\d* photo\(s\)/)).toBeVisible();

  // L'agent autorise les photos en données mobiles : la synchronisation reprend le lot retenu.
  await reglage.check();
  await expect(photos.getByText("Les photos partent sur tout réseau (données mobiles autorisées).")).toBeVisible();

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

  // Le lot n'est jamais le « dernier relevé » du tronçon (appel authentifié : la réponse doit être lue, pas ignorée).
  const r = await appelerApi(testInfo, await jetonDe(agent, testInfo, "10.77.32.1"), "GET", `/api/v2/terrain/troncons/${rn1.id}/dernier-releve`);
  expect(r.statut).toBe(200);
  expect(r.corps?.dernierReleve?.id ?? null).not.toBe(lot.id);
});

test("2. note vocale à un point : l'audio arrive comme média AUDIO de l'observation, sans transcription", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentA;
  const { page, context } = await ouvrirProfil({ media: true });
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  await telechargerPackConakry(page);
  await page.getByRole("button", { name: "Démarrer l'enregistrement" }).click();
  await rouler(context, page, 2);

  // La note vocale est une donnée légère (contrat 14.4) : elle part sur tout réseau, SANS le réglage « photos en données mobiles ».
  await transportPasWifi(page);
  await expect(page.getByRole("checkbox", { name: /Envoyer aussi les photos en données mobiles/ })).not.toBeChecked();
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
  const profil = await ouvrirProfil();
  const { page } = profil;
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

  // Aucun rafraichissement de session en vol avant le rechargement (constat E2E-4, voir Profil.attendreCalme) : sinon le serveur voit
  // une reutilisation du jeton et ferme la session (essai du 02/12/2026 : ecran de connexion apres le rechargement).
  await profil.attendreCalme();
  // Le rechargement complet est celui d'ouvrirEcranTerrain (page.goto) : un reload suivi d'un goto ferait deux chargements, et le
  // second pourrait couper le rafraichissement de session du premier.
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  await expect(page.getByRole("button", { name: "Quitter le mode route" })).toBeVisible();
});
