import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { randomBytes, randomUUID } from "node:crypto";
import { request, type Page } from "@playwright/test";
import * as argon2 from "argon2";
import { requete } from "../lib/base";
import type { CompteRun } from "../lib/donnees";
import { DELAI_SYNC_MS, DOSSIER_SORTIES, ORIGINE_API } from "../lib/env";
import { appelerApi, jetonDe } from "../lib/session";
import { ECRAN_ROULAGE, expect, ouvrirEcranTerrain, seConnecter, test } from "../lib/fixtures";

/**
 * Essai reel du « dernier releve de terrain » (lots F1 et F2 ensemble), dans l'ordre de la vie d'un releve.
 *
 * Les tests se suivent (`serial`) : chacun part de l'etat laisse par le precedent. Donnees SYNTHETIQUES seulement.
 * Captures d'ecran : dossier E2E_CAPTURES (hors depot), sinon dans les sorties temporaires du harnais.
 */
test.describe.configure({ mode: "serial" });

const CAPTURES = process.env.E2E_CAPTURES ?? path.join(DOSSIER_SORTIES, "captures-terrain");
const CARTE = "/geoportail?lat=9.548&lng=-13.66&zoom=13";
const CARTE_RN2 = "/geoportail?lat=9.65&lng=-13.55&zoom=12";
const MODULES = ["dashboard", "geoportail", "troncons", "ouvrages", "inspections"];

const secret = () => randomBytes(18).toString("base64url");
const nouveau = (prefixe: string, nomComplet: string, role: string): CompteRun => ({
  id: randomUUID(), email: `${prefixe}@e2e.test.invalid`, motDePasse: secret(), pin: secret().slice(0, 12), nomComplet, role,
});
const responsable2 = nouveau("e2e-responsable-2", "Responsable Deux E2E", "GESTIONNAIRE");
const lecteur = nouveau("e2e-lecteur", "Lecteur E2E", "LECTEUR");
const OUVRAGE_ID = randomUUID();
const OBS_OUVRAGE = randomUUID();
const OBS_RN102 = randomUUID();
/** Releve du LECTEUR (decision D-C1-6), sur E2E-RN2-01 : hors des deux troncons que la suite de la spec observe et tranche. */
const OBS_LECTEUR = randomUUID();
const CARTE_RN3 = "/geoportail?lat=10.09&lng=-12.86&zoom=13";

/** Observation de terrain semee (rattachee si troncon ou ouvrage), au statut PROPOSEE, constatee une heure plus tot. */
const SQL_OBSERVATION = `INSERT INTO observations (id, "clientOperationId", "agentId", type, statut, description, "tronconId", "ouvrageId", lat, lon, geom, "observeA", "updatedAt")
  VALUES ($1, $2, $3, 'DEGRADATION', 'PROPOSEE', $4, $5, $6, $7, $8, ST_SetSRID(ST_MakePoint($8, $7), 4326), now() - interval '1 hour', now())`;

test.beforeAll(async () => {
  fs.mkdirSync(CAPTURES, { recursive: true });
});

/** Semis complementaire (base jetable essai_e2e), fait une fois par le premier test. */
async function semer(agentId: string, rn1: string, rn2: string): Promise<void> {
  for (const u of [responsable2, lecteur]) {
    await requete(
      `INSERT INTO users (id, email, "nomComplet", "passwordHash", role, "modulesAutorises", "updatedAt")
       VALUES ($1, $2, $3, $4, $5::"Role", $6::text[], now())`,
      [u.id, u.email, u.nomComplet, await argon2.hash(u.motDePasse, { type: argon2.argon2id }), u.role, MODULES]);
  }
  await requete(`UPDATE troncons SET etat = 'BON' WHERE id IN ($1, $2)`, [rn1, rn2]);
  await requete(
    `INSERT INTO ouvrages (id, nom, type, etat, "regionId", "tronconId", code, geom, "updatedAt")
     SELECT $1, 'Pont synthetique E2E', (enum_range(NULL::"TypeOuvrage"))[1], 'BON', "regionId", id, 'E2E-OA-01',
            ST_SetSRID(ST_MakePoint(-13.6500, 9.5600), 4326), now() FROM troncons WHERE id = $2`,
    [OUVRAGE_ID, rn1]);
  const obs = SQL_OBSERVATION;
  await requete(obs, [OBS_OUVRAGE, randomUUID(), agentId, "Appui fissure (synthetique)", null, OUVRAGE_ID, 9.5600, -13.6500]);
  await requete(obs, [OBS_RN102, randomUUID(), agentId, "Nids de poule (synthetique)", rn2, null, 9.6500, -13.5500]);
}

/** Photo synthetique lisible : chaussee grise, bandes de rive et fissure sombre. Unique a chaque appel. */
function photoSynthetique(): { name: string; mimeType: string; buffer: Buffer } {
  const L = 320, H = 240;
  const chunk = (type: string, data: Buffer) => {
    const n = Buffer.alloc(4); n.writeUInt32BE(data.length);
    const corps = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(corps) >>> 0);
    return Buffer.concat([n, corps, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(L, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  const alea = randomBytes(H);
  const lignes: Buffer[] = [];
  for (let y = 0; y < H; y++) {
    const l = Buffer.alloc(1 + L * 3);
    for (let x = 0; x < L; x++) {
      const fissure = Math.abs(x - (160 + 40 * Math.sin(y / 23) + (alea[y] % 7))) < 5;
      const rive = x < 40 || x > 280;
      const c = fissure ? [25, 20, 20] : rive ? [166, 98, 52] : [128, 128, 132];
      l[1 + x * 3] = c[0]; l[2 + x * 3] = c[1]; l[3 + x * 3] = c[2];
    }
    lignes.push(l);
  }
  const buffer = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.concat(lignes))), chunk("IEND", Buffer.alloc(0))]);
  return { name: "chaussee-synthetique.png", mimeType: "image/png", buffer };
}

/** Le pointeur est ecarte avant la prise : une infobulle restee ouverte masquerait la carte. */
async function capture(page: Page, nom: string): Promise<void> {
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(CAPTURES, `${nom}.png`) });
}
const epingles = (page: Page) => page.locator(".leaflet-marker-icon.bdri-releve-epingle");
const epingleObs = (page: Page) => page.locator('.leaflet-marker-icon.bdri-releve-epingle[title*="Agent Releve E2E"]');
const pastilles = (page: Page) => page.locator(".leaflet-marker-icon.bdri-pastille-constate");
const volet = (page: Page) => page.getByRole("dialog", { name: /^Relevé de terrain/ });
const carteMaj = (page: Page, libelle: string) => page.getByRole("listitem", { name: libelle });

async function etatTroncon(id: string): Promise<string> {
  return (await requete<{ etat: string }>(`SELECT etat::text AS etat FROM troncons WHERE id = $1`, [id]))[0].etat;
}
async function etatOuvrage(): Promise<string> {
  return (await requete<{ etat: string }>(`SELECT etat::text AS etat FROM ouvrages WHERE id = $1`, [OUVRAGE_ID]))[0].etat;
}
async function propositions() {
  return requete<{ champ: string; statut: string; auteurId: string }>(
    `SELECT champ::text AS champ, statut::text AS statut, "auteurId" FROM mises_a_jour_terrain ORDER BY "createdAt"`);
}

/** Position GPS du releve : le premier sommet apres le depart du troncon E2E-RN1-01. */
const POS = { lat: 9.53, lon: -13.68 };

/**
 * Debut de CETTE spec, a l'horloge de la base. La spec a son propre agent (agentReleve) ; par prudence, chaque requete ne lit
 * aussi que les observations creees depuis ce debut (la base e2e est partagee).
 */
let debutSpec = "-infinity";

test("1a. un agent envoie une observation avec photo (releve en roulant)", async ({ ouvrirProfil, run }) => {
  debutSpec = (await requete<{ t: string }>(`SELECT now()::text AS t`))[0].t;
  await semer(run.comptes.agentReleve.id, run.troncons[0].id, run.troncons[1].id);
  const agent = run.comptes.agentReleve;
  const { page } = await ouvrirProfil();
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);
  await page.getByRole("button", { name: "Démarrer l'enregistrement" }).click();
  await expect(page.getByText(/GPS : signal reçu/)).toBeVisible();
  const rapide = page.getByRole("group", { name: "Observation rapide ici" });
  await rapide.getByRole("button", { name: "Dégradation" }).click();
  await rapide.getByLabel("Prendre une photo (facultatif)").setInputFiles(photoSynthetique());
  await expect(rapide.getByText("1 photo(s) jointe(s)")).toBeVisible();
  await rapide.getByRole("button", { name: "Forte", exact: true }).click();
  await expect(page.getByText("Observation conservée sur ce téléphone").first()).toBeVisible();

  // Decision D-C1-3 « collecte » (01/12/2026 ; contrat G2, 14.4) : hors Wi-Fi reconnu, l'observation part et sa photo attend sur le
  // telephone, jusqu'au reglage « photos en donnees mobiles ». Ce Chromium ne dit pas son transport (type inconnu = pas Wi-Fi).
  const typeReseau = await page.evaluate(() => (navigator as unknown as { connection?: { type?: string } }).connection?.type ?? null);
  console.log("navigator.connection.type :", typeReseau);
  expect(["wifi", "ethernet"], "precondition : un transport inconnu ou mobile").not.toContain(typeReseau);
  await expect.poll(async () => (await requete(
    `SELECT 1 FROM observations WHERE "agentId" = $1 AND description LIKE 'Relev%' AND "createdAt" >= $2::timestamptz`,
    [agent.id, debutSpec])).length, { timeout: DELAI_SYNC_MS }).toBe(1);
  expect((await requete(
    `SELECT 1 FROM observations o JOIN medias_observation m ON m."observationId" = o.id WHERE o."agentId" = $1 AND o.description LIKE 'Relev%' AND o."createdAt" >= $2::timestamptz`,
    [agent.id, debutSpec])).length, "la photo attend le Wi-Fi").toBe(0);
  const reglage = page.getByRole("checkbox", { name: /Envoyer aussi les photos en données mobiles/ });
  await expect(reglage).not.toBeChecked();
  await reglage.check();

  await expect.poll(async () => (await requete(
    `SELECT 1 FROM observations o JOIN medias_observation m ON m."observationId" = o.id WHERE o."agentId" = $1 AND o.description LIKE 'Relev%' AND o."createdAt" >= $2::timestamptz`,
    [agent.id, debutSpec])).length, { timeout: DELAI_SYNC_MS }).toBe(1);
  const [o] = await requete<{ tronconId: string | null }>(`SELECT "tronconId" FROM observations WHERE "agentId" = $1 AND description LIKE 'Relev%' AND "createdAt" >= $2::timestamptz`, [agent.id, debutSpec]);
  // Constat de parcours : le releve en roulant n'a pas de troncon ; un responsable doit confirmer le rattachement.
  expect(o.tronconId).toBeNull();

  // La base locale des saisies reste en version 5.
  const bases = await page.evaluate(async () => (await indexedDB.databases()).map((b) => ({ nom: b.name, version: b.version })));
  console.log("Bases locales apres la saisie :", JSON.stringify(bases));
  expect(bases.some((b) => b.version === 5)).toBe(true);
});

test("1b. un responsable confirme le rattachement au troncon", async ({ ouvrirProfil, run }) => {
  const { page } = await ouvrirProfil();
  await seConnecter(page, run.comptes.gestionnaire);
  await page.goto("/inspections/defauts/validation");
  await page.getByRole("tab", { name: /Observations/ }).click();
  const liste = page.getByRole("region", { name: "Observations à valider" });
  // Le releve de l'agent A de CETTE spec, par son texte exact : la base est partagee, une autre spec peut y avoir laisse un releve en roulant.
  const [{ description }] = await requete<{ description: string }>(`SELECT description FROM observations WHERE "agentId" = $1 AND description LIKE 'Relev%' AND "createdAt" >= $2::timestamptz`, [run.comptes.agentReleve.id, debutSpec]);
  await expect(liste.getByText(description, { exact: true })).toBeVisible();
  // La carte de CETTE observation (les deux autres sont semees avec leur rattachement).
  await liste.locator("div").filter({ has: page.getByText(description, { exact: true }) }).filter({ has: page.getByRole("button", { name: "Examiner" }) }).last()
    .getByRole("button", { name: "Examiner" }).click();
  await page.getByRole("button", { name: "Proposer un tronçon" }).click();
  await expect(page.getByText(/E2E-RN1-01/)).toBeVisible();
  await page.getByRole("button", { name: "Confirmer ce tronçon" }).click();
  await expect.poll(async () => (await requete<{ tronconId: string | null }>(
    `SELECT "tronconId" FROM observations WHERE "agentId" = $1 AND description LIKE 'Relev%' AND "createdAt" >= $2::timestamptz`, [run.comptes.agentReleve.id, debutSpec]))[0].tronconId).toBe(run.troncons[0].id);
});

/**
 * Defaut D1 de l'essai du 29/11/2026, corrige : le serveur pose desormais le point (geom) d'une observation recue par
 * POST /api/v2/sync/push (synchroniserGeomObservation, backend/src/lib/geo.ts) ; la migration 20261105200000 rattrape les
 * observations deja recues. Avant la correction, lat et lon etaient remplis et geom restait NULL : aucune epingle sur la carte.
 */
test("1b bis. l'observation envoyee par l'application apparait sur la carte (defaut D1 corrige)", async ({ ouvrirProfil, run }) => {
  const [o] = await requete<{ avecGeom: boolean }>(`SELECT geom IS NOT NULL AS "avecGeom" FROM observations WHERE "agentId" = $1 AND description LIKE 'Relev%' AND "createdAt" >= $2::timestamptz`, [run.comptes.agentReleve.id, debutSpec]);
  expect(o.avecGeom).toBe(true);
  const { page } = await ouvrirProfil();
  await seConnecter(page, run.comptes.agentReleve);
  await page.goto(CARTE);
  await expect(page.locator('.leaflet-marker-icon.bdri-releve-epingle[title*="1 photo"]')).toHaveCount(1);
});

test("1b ter. le serveur a pose lui-meme le point de l'observation, sans contournement", async ({ run }) => {
  const [o] = await requete<{ lat: number | null; lon: number | null; avecGeom: boolean; ecart: number | null }>(
    `SELECT lat, lon, geom IS NOT NULL AS "avecGeom",
            ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) AS ecart
       FROM observations WHERE "agentId" = $1 AND description LIKE 'Relev%' AND "createdAt" >= $2::timestamptz`, [run.comptes.agentReleve.id, debutSpec]);
  expect(o.lat).not.toBeNull();
  expect(o.avecGeom).toBe(true);
  expect(Number(o.ecart)).toBeLessThan(0.01);
});

test("1c. la carte montre l'epingle, le volet, puis le constat MAUVAIS non valide", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentReleve;
  const rn1 = run.troncons[0];
  const { page } = await ouvrirProfil();
  await seConnecter(page, agent);
  await page.goto(CARTE);
  await expect(page.getByText("Relevés terrain", { exact: true }).first()).toBeVisible();
  const epingle = page.locator('.leaflet-marker-icon.bdri-releve-epingle[title*="1 photo"]');
  await expect(epingle).toHaveCount(1);
  await capture(page, "01-carte-epingles");
  await epingle.click();
  const v = volet(page);
  await expect(v).toBeVisible();
  await expect(v.getByText("Agent Releve E2E")).toBeVisible();
  const [{ jour }] = await requete<{ jour: string }>(`SELECT to_char("observeA" AT TIME ZONE 'UTC', 'DD/MM/YYYY') AS jour FROM observations WHERE "agentId" = $1 AND description LIKE 'Relev%' AND "createdAt" >= $2::timestamptz`, [run.comptes.agentReleve.id, debutSpec]);
  await expect(v.getByText(jour).first()).toBeVisible();
  await expect.poll(() => v.getByRole("img", { name: /Photo du relevé/ }).first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(320);
  await capture(page, "02-volet-releve");

  await v.getByRole("button", { name: "Proposer une mise à jour du tronçon" }).click();
  const dialogue = page.getByRole("dialog", { name: "Proposer une mise à jour du tronçon" });
  // Aucun etat preselectionne : rien n'est deduit de la gravite.
  for (const nom of ["Bon", "Moyen", "Mauvais", "Critique"]) await expect(dialogue.getByRole("radio", { name: nom })).not.toBeChecked();
  await dialogue.getByRole("radio", { name: "Mauvais" }).check();
  await dialogue.getByLabel("Justification").fill("Fissure ouverte sur 40 m (essai synthetique)");
  await dialogue.getByRole("button", { name: "Envoyer la proposition" }).click();
  await expect(dialogue.getByText("Proposition envoyée.")).toBeVisible();
  await dialogue.getByRole("button", { name: "Fermer" }).last().click();
  await expect(v.getByRole("region", { name: "Mises à jour déjà proposées" }).getByText("Constaté, non validé")).toBeVisible();
  await page.getByRole("button", { name: "Fermer le relevé" }).click();

  await expect(pastilles(page)).toHaveCount(1);
  await expect(pastilles(page)).toHaveAttribute("title", /État officiel : Bon.*Mauvais \(non validé\)/);
  expect(await etatTroncon(rn1.id), "la valeur officielle n'est pas ecrite").toBe("BON");
  const publicGeo = await (await fetch(`${ORIGINE_API}/api/public/carte/geo`)).text();
  expect(publicGeo).not.toContain("MAUVAIS");
  await capture(page, "03-carte-constat-non-valide");

  // La fiche du troncon dit les deux valeurs.
  await pastilles(page).click();
  await expect(page.getByText("Constaté, non validé").nth(1)).toBeVisible();
  await expect(page.getByText(/Dernier relevé/).first()).toBeVisible();
  await capture(page, "04-fiche-troncon-constat");

  // L'agent (INSPECTEUR) n'a pas l'entree de validation, et la page en acces direct est refusee (redirection).
  // L'entree est l'onglet « Mises à jour à valider » de l'espace « À valider » (chantier simplification de la navigation). L'agent
  // ouvre cet espace (sa page « Portions à valider » lui est ouverte) : l'onglet n'y figure pas.
  await page.goto("/portions/validation");
  await expect(page.getByRole("navigation", { name: "Pages de l'espace À valider", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Mises à jour à valider" })).toHaveCount(0);
  await page.goto("/inspections/mises-a-jour");
  await expect(page).not.toHaveURL(/mises-a-jour/);
  await expect(page.getByRole("button", { name: /^(Trancher|Valider|Rejeter)$/ })).toHaveCount(0);
});

test("1d. la carte publique ne montre rien et n'appelle pas /v2/terrain", async ({ ouvrirProfil, run }) => {
  for (const connecte of [false, true]) {
    const { page } = await ouvrirProfil();
    if (connecte) await seConnecter(page, run.comptes.agentReleve);
    const appels: string[] = [];
    const tous: string[] = [];
    page.context().on("request", (r) => { tous.push(r.url()); if (r.url().includes("/v2/terrain")) appels.push(r.url()); });
    await page.goto("/carte?lat=9.548&lng=-13.66&zoom=13");
    await expect(page.locator(".leaflet-container")).toBeVisible();
    await expect.poll(() => tous.some((u) => u.includes("/api/public/"))).toBe(true);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    expect(appels, `connecte=${connecte}`).toEqual([]);
    await expect(epingles(page)).toHaveCount(0);
    await expect(pastilles(page)).toHaveCount(0);
    await expect(page.getByText(/Constaté, non validé|Relevés terrain/)).toHaveCount(0);
    await capture(page, connecte ? "05b-carte-publique-connecte" : "05-carte-publique");
  }
});

test("1e. clavier, telephone 375 px, proposition hors ligne et base locale en version 5", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentReleve;
  const { page, context } = await ouvrirProfil();
  await seConnecter(page, agent);
  // Cree le code PIN (les saisies hors ligne en ont besoin), puis va a la carte SANS rechargement : un rechargement reverrouille la session
  // locale, et la carte n'offre aucun moyen de saisir le PIN (voir le rapport, defaut mineur « Verrouille »).
  await ouvrirEcranTerrain(page, "/inspections/terrain/observations", agent);
  await page.evaluate((u) => { history.pushState(null, "", u); window.dispatchEvent(new PopStateEvent("popstate")); }, CARTE);
  await expect(epingleObs(page).first()).toBeVisible();

  // Clavier : l'epingle s'atteint par Tab, Entree ouvre le volet, Echap le ferme et rend le focus ; Espace ouvre aussi.
  const surEpingle = () => page.evaluate(() => (document.activeElement?.getAttribute("title") ?? "").includes("1 photo"));
  let pas = 0;
  while (!(await surEpingle()) && pas < 300) { await page.keyboard.press("Tab"); pas++; }
  console.log(`Epingle atteinte apres ${pas} appuis sur Tab`);
  expect(await surEpingle()).toBe(true);
  await page.keyboard.press("Enter");
  await expect(volet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(volet(page)).toBeHidden();
  expect(await surEpingle(), "focus rendu a l'epingle").toBe(true);
  await page.keyboard.press("Space");
  await expect(volet(page)).toBeVisible();
  await page.keyboard.press("Escape");

  // Coupure PENDANT l'envoi (le navigateur se croit en ligne, la requete echoue) : la proposition d'un revetement est conservee sur
  // l'appareil, puis envoyee une seule fois. Une coupure franche (hors ligne) remplace toute la page Geoportail par « Disponible en
  // ligne seulement » : voir le test.fixme « DEFAUT : proposer hors ligne » plus bas.
  await epingleObs(page).first().click();
  await page.route("**/api/v2/terrain/mises-a-jour", (r) => (r.request().method() === "POST" ? r.abort("internetdisconnected") : r.continue()));
  await volet(page).getByRole("button", { name: "Proposer une mise à jour du tronçon" }).click();
  const dialogue = page.getByRole("dialog", { name: "Proposer une mise à jour du tronçon" });
  await dialogue.getByLabel(/Revêtement à proposer/).selectOption("LATERITE");
  await dialogue.getByLabel("Justification").fill("Revetement degrade (essai synthetique, coupure pendant l'envoi)");
  await dialogue.getByRole("button", { name: "Envoyer la proposition" }).click();
  await expect(dialogue.getByText("Proposition enregistrée sur cet appareil.", { exact: false })).toBeVisible();
  await capture(page, "08-telephone-proposition-en-file");
  // Le renvoi par la file part tout seul (/v2/sync/push n'est pas coupe) : on ne suppose pas qu'elle reste en attente.
  const bases = await page.evaluate(async () => (await indexedDB.databases()).map((b) => ({ nom: b.name, version: b.version })));
  console.log("Bases locales avec une proposition en file :", JSON.stringify(bases.map((b) => ({ ...b, nom: b.nom?.replace(/[0-9a-f]{12,}/g, "<empreinte>") }))));
  const saisies = bases.filter((b) => b.nom?.startsWith("bdri-offline"));
  expect(saisies.length).toBeGreaterThan(0);
  for (const b of saisies) expect(b.version, b.nom).toBe(5);
  await page.unroute("**/api/v2/terrain/mises-a-jour");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await propositions()).filter((p) => p.champ === "revetement").length, { timeout: DELAI_SYNC_MS }).toBe(1);
  // Rejouer la synchronisation ne cree pas de doublon.
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(3000);
  expect((await propositions()).filter((p) => p.champ === "revetement")).toHaveLength(1);

  // Telephone : 375 px, rechargement pour que le panneau demarre replie.
  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  const epingle = page.locator('.leaflet-marker-icon.bdri-releve-epingle[title*="1 photo"]');
  await expect(epingle).toBeVisible();
  const largeur = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await largeur()).toBeLessThanOrEqual(375);
  await capture(page, "06-telephone-carte");
  await epingle.click();
  await expect(volet(page)).toBeVisible();
  await expect(volet(page).getByRole("img", { name: /Photo du relevé/ }).first()).toBeVisible();
  const boite = (await volet(page).boundingBox())!;
  expect(boite.x).toBeGreaterThanOrEqual(0);
  expect(boite.x + boite.width).toBeLessThanOrEqual(376);
  expect(await largeur()).toBeLessThanOrEqual(375);
  await capture(page, "07-telephone-volet");
});

/**
 * DEFAUT (essai du 29/11/2026) : la proposition hors ligne decrite au rapport F2 (section 12, scenario B) n'est pas atteignable.
 * Reproduction : agent connecte, deverrouille, carte ouverte, volet d'un releve ouvert ; couper le reseau (context.setOffline(true)).
 * La page Geoportail est remplacee par « Disponible en ligne seulement » (hors ligne, seuls le releve en roulant et la saisie de
 * terrain fonctionnent) : le volet disparait, aucune proposition ne peut etre saisie. La file locale des propositions n'est donc
 * atteinte que par une coupure PENDANT l'envoi.
 */
test.fixme("DEFAUT : proposer une mise a jour hors ligne depuis le volet", async ({ ouvrirProfil, run }) => {
  const { page, context } = await ouvrirProfil();
  await seConnecter(page, run.comptes.agentReleve);
  await page.goto(CARTE);
  await page.locator('.leaflet-marker-icon.bdri-releve-epingle[title*="1 photo"]').click();
  await context.setOffline(true);
  await expect(volet(page)).toBeVisible();
});

test("1f. l'export de la carte ne porte aucun constat", async ({ ouvrirProfil, run }) => {
  const { page } = await ouvrirProfil();
  await seConnecter(page, run.comptes.gestionnaire);
  await page.goto(CARTE);
  await expect(pastilles(page)).toHaveCount(1);
  await expect(epingleObs(page).first()).toBeVisible();
  // Trace ce que le document contient quand html2canvas le clone (iframe ajoute au body).
  await page.evaluate(() => {
    const w = window as unknown as { pendantExport: { pastilles: number; epingles: number; texte: boolean }[] };
    w.pendantExport = [];
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of Array.from(m.addedNodes)) {
        if (n instanceof HTMLIFrameElement && n.classList.contains("html2canvas-container")) {
          w.pendantExport.push({
            pastilles: document.querySelectorAll(".bdri-pastille-constate").length,
            epingles: document.querySelectorAll(".bdri-releve-epingle").length,
            texte: /Constaté, non validé/.test((document.querySelector(".leaflet-container") as HTMLElement).innerText),
          });
        }
      }
    }).observe(document.body, { childList: true });
  });
  await page.getByRole("button", { name: /Exporter/ }).click();
  const telechargement = page.waitForEvent("download");
  await page.getByRole("button", { name: "Image PNG" }).click();
  await (await telechargement).saveAs(path.join(CAPTURES, "09-export-carte.png"));
  const pendant = await page.evaluate(() => (window as unknown as { pendantExport: unknown[] }).pendantExport);
  console.log("Pendant l'export :", JSON.stringify(pendant));
  expect(pendant).toEqual([{ pastilles: 0, epingles: 0, texte: false }]);
  await expect(pastilles(page), "restaure apres l'export").toHaveCount(1);
});

test("2a. un responsable propose (ouvrage et second troncon) et ne peut pas trancher ses propres propositions", async ({ ouvrirProfil, run }) => {
  const { page } = await ouvrirProfil();
  await seConnecter(page, run.comptes.gestionnaire);
  for (const cas of [
    { carte: CARTE, lat: "ouvrage", obs: "Pont synthetique", bouton: "Proposer une mise à jour de l'ouvrage", valeur: "Critique" },
    { carte: CARTE_RN2, lat: "troncon", obs: "E2E-RN1-02", bouton: "Proposer une mise à jour du tronçon", valeur: "Critique" },
  ]) {
    await page.goto(cas.carte);
    await expect(page.getByText("Liste des relevés de la vue", { exact: false })).toBeVisible();
    await page.getByText("Liste des relevés de la vue", { exact: false }).click();
    const lignes = page.getByRole("list", { name: "Relevés de la vue" }).getByRole("button");
    let ouvert = false;
    for (let i = 0; i < (await lignes.count()) && !ouvert; i++) {
      await lignes.nth(i).click();
      await expect(volet(page)).toBeVisible();
      const rattachement = volet(page).getByRole("region", { name: "Rattachement" });
      if ((await rattachement.innerText()).includes(cas.obs) && (await volet(page).getByRole("button", { name: cas.bouton }).count())) ouvert = true;
      else await page.getByRole("button", { name: "Fermer le relevé" }).click();
    }
    expect(ouvert, `releve de ${cas.obs} introuvable`).toBe(true);
    await volet(page).getByRole("button", { name: cas.bouton }).click();
    const dialogue = page.getByRole("dialog", { name: cas.bouton });
    await dialogue.getByRole("radio", { name: cas.valeur }).check();
    await dialogue.getByLabel("Justification").fill(`Essai synthetique ${cas.lat}`);
    await dialogue.getByRole("button", { name: "Envoyer la proposition" }).click();
    await expect(dialogue.getByText("Proposition envoyée.")).toBeVisible();
  }
  await page.goto("/inspections/mises-a-jour");
  for (const libelle of ["Mise à jour État de l'ouvrage de E2E-OA-01", `Mise à jour État du tronçon de ${run.troncons[1].code}`]) {
    const c = carteMaj(page, libelle);
    await expect(c.getByText("Vous avez proposé cette mise à jour : vous ne pouvez pas la trancher.", { exact: false })).toBeVisible();
    await expect(c.getByRole("button", { name: /^(Trancher|Valider|Rejeter)$/ })).toHaveCount(0);
  }
  await capture(page, "10-validation-auteur-sans-decision");
});

/**
 * DECISION D-C1-6 DE L'UTILISATEUR (01/12/2026 ; contrat G2, 14.1) : le LECTEUR dote du module `inspections` voit SES releves et propose une
 * mise a jour depuis eux. Il ne voit pas les releves d'autrui, ne valide ni ne rejette rien, n'ecrit jamais la valeur officielle.
 * Les deux cotes sont prouves ici : a l'ecran, puis par l'API avec son propre jeton (le serveur refait le controle).
 */
test("2b. un lecteur voit et propose depuis SES releves ; il ne voit pas ceux d'autrui et ne tranche rien", async ({ ouvrirProfil, run }, testInfo) => {
  const rn2 = run.troncons[1];
  const rn3 = run.troncons.find((t) => t.code === "E2E-RN2-01")!;
  // Son releve, rattache a E2E-RN2-01 (vue CARTE_RN3, hors des vues CARTE et CARTE_RN2). Officiel connu avant la proposition.
  await requete(`UPDATE troncons SET etat = 'BON' WHERE id = $1`, [rn3.id]);
  await requete(SQL_OBSERVATION, [OBS_LECTEUR, randomUUID(), lecteur.id, "Accotement erode (synthetique, lecteur)", rn3.id, null, 10.0900, -12.8600]);

  const { page } = await ouvrirProfil();
  await seConnecter(page, lecteur);

  // NE PEUT PAS (1) : voir les releves d'autrui. La vue CARTE porte ceux de l'agent (photo) et du pont : aucune epingle pour lui ;
  // la superposition (sans photo ni texte) reste ouverte. La reponse de la couche est attendue : un zero avant chargement ne prouverait rien.
  const couche = page.waitForResponse((r) => r.url().includes("/api/v2/terrain/carte") && r.ok());
  await page.goto(CARTE);
  await couche;
  await expect(pastilles(page).first()).toBeVisible();
  await expect(epingles(page)).toHaveCount(0);
  // NE PEUT PAS (2) : aucun bouton d'ecriture sur la fiche d'un troncon ou il n'a aucun releve (« Proposer » compris : il ne propose
  // jamais depuis le releve d'un autre).
  const ecriture = /Proposer|Trancher|Valider|Rejeter|Modifier|Archiver|Supprimer|Signaler|Enregistrer|Ajouter|Déplacer|Nouveau|Dessiner|Changer/i;
  await page.locator('.leaflet-marker-icon.bdri-pastille-constate[title*="E2E Conakry"]').first().click();
  await expect(page.getByText("Constaté, non validé").nth(1)).toBeVisible();
  const boutons = (await page.getByRole("button").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  console.log("Boutons visibles du lecteur (fiche troncon) :", JSON.stringify(boutons));
  await capture(page, "11-lecteur-fiche");
  expect(boutons.filter((t) => ecriture.test(t))).toEqual([]);
  // Vue CARTE_RN2 : le releve de l'agent sur E2E-RN1-02 ne lui est pas montre non plus.
  const coucheRn2 = page.waitForResponse((r) => r.url().includes("/api/v2/terrain/carte") && r.ok());
  await page.goto(CARTE_RN2);
  await coucheRn2;
  await expect(epingles(page)).toHaveCount(0);
  // NE PEUT PAS (3) : la page de decision lui est fermee (redirection), aucun bouton de decision.
  await page.goto("/inspections/mises-a-jour");
  await expect(page).not.toHaveURL(/mises-a-jour/);
  await expect(page.getByRole("button", { name: /^(Trancher|Valider|Rejeter)$/ })).toHaveCount(0);

  // PEUT : voir SON releve (epingle a son nom, et elle seule), l'ouvrir, en proposer une mise a jour.
  await page.goto(CARTE_RN3);
  const sienne = page.locator('.leaflet-marker-icon.bdri-releve-epingle[title*="Lecteur E2E"]');
  await expect(sienne).toHaveCount(1);
  await expect(epingles(page)).toHaveCount(1);
  await sienne.click();
  const v = volet(page);
  await expect(v.getByText("Lecteur E2E")).toBeVisible();
  // Dans son volet : « Proposer » oui, aucune decision ni ecriture directe.
  const decision = /Trancher|Valider|Rejeter|Modifier|Archiver|Supprimer|Enregistrer|Déplacer|Changer/i;
  const boutonsVolet = (await v.getByRole("button").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  console.log("Boutons du volet de son releve :", JSON.stringify(boutonsVolet));
  expect(boutonsVolet.filter((t) => decision.test(t))).toEqual([]);
  await v.getByRole("button", { name: "Proposer une mise à jour du tronçon" }).click();
  const dialogue = page.getByRole("dialog", { name: "Proposer une mise à jour du tronçon" });
  await dialogue.getByRole("radio", { name: "Moyen" }).check();
  await dialogue.getByLabel("Justification").fill("Accotement erode sur 20 m (essai synthetique, lecteur)");
  await dialogue.getByRole("button", { name: "Envoyer la proposition" }).click();
  await expect(dialogue.getByText("Proposition envoyée.")).toBeVisible();
  await dialogue.getByRole("button", { name: "Fermer" }).last().click();
  // PEUT : suivre le statut de sa proposition (constatee, non validee).
  await expect(v.getByRole("region", { name: "Mises à jour déjà proposées" }).getByText("Constaté, non validé")).toBeVisible();
  await capture(page, "11b-lecteur-propose-depuis-son-releve");
  await page.getByRole("button", { name: "Fermer le relevé" }).click();

  const [sa] = await requete<{ id: string; statut: string; champ: string; valeurProposee: string }>(
    `SELECT id, statut::text AS statut, champ::text AS champ, "valeurProposee" FROM mises_a_jour_terrain WHERE "auteurId" = $1`, [lecteur.id]);
  expect(sa).toMatchObject({ statut: "A_VALIDER", champ: "etat", valeurProposee: "MOYEN" });
  expect(await etatTroncon(rn3.id), "proposer n'ecrit pas l'officiel").toBe("BON");

  // NE PEUT PAS (4), cote serveur, avec son propre jeton.
  const jeton = await jetonDe(lecteur, testInfo, "10.77.30.2");
  expect((await appelerApi(testInfo, jeton, "POST", `/api/v2/terrain/mises-a-jour/${sa.id}/valider`, {})).statut, "valider sa proposition").toBe(403);
  expect((await appelerApi(testInfo, jeton, "POST", `/api/v2/terrain/mises-a-jour/${sa.id}/rejeter`, { motif: "essai" })).statut, "rejeter sa proposition").toBe(403);
  const depuisAutrui = await appelerApi(testInfo, jeton, "POST", "/api/v2/terrain/mises-a-jour", {
    clientOperationId: randomUUID(), cible: { type: "TRONCON", id: rn2.id }, champ: "etat", valeur: "MOYEN", releve: { type: "OBSERVATION", id: OBS_RN102 },
  });
  expect(depuisAutrui.statut, "proposer depuis le releve d'un autre").toBe(404);
  expect(depuisAutrui.corps?.code).toBe("INTROUVABLE");
  const validerObs = await appelerApi(testInfo, jeton, "POST", `/api/v2/observations/${OBS_RN102}/validate`, { decision: "VALIDEE" });
  expect(validerObs.statut, "valider l'observation d'autrui").toBe(403);
  expect(validerObs.corps?.motif).toBe("ROLE_INSUFFISANT");
  const api = await request.newContext({ baseURL: testInfo.project.use.baseURL as string, extraHTTPHeaders: { "X-Forwarded-For": "10.77.30.3", authorization: `Bearer ${jeton}` } });
  try {
    expect((await api.put(`/api/troncons/${rn3.id}`, { data: { etat: "MOYEN" } })).status(), "ecrire l'officiel directement").toBe(403);
  } finally {
    await api.dispose();
  }
  // Rien n'a bouge : officiel, proposition, observation d'autrui.
  expect(await etatTroncon(rn3.id)).toBe("BON");
  expect((await requete<{ statut: string }>(`SELECT statut::text AS statut FROM mises_a_jour_terrain WHERE id = $1`, [sa.id]))[0].statut).toBe("A_VALIDER");
  expect((await requete<{ statut: string }>(`SELECT statut::text AS statut FROM observations WHERE id = $1`, [OBS_RN102]))[0].statut).toBe("PROPOSEE");
});

test("2c. un autre responsable valide : l'officiel change, le marquage disparait ; un rejet retablit l'affichage", async ({ ouvrirProfil, run }) => {
  const [rn1, rn2] = run.troncons;
  const { page } = await ouvrirProfil();
  await seConnecter(page, responsable2);

  await page.goto(CARTE_RN2);
  await expect(page.locator(`.bdri-pastille-constate[title*="Coyah - Kindia"]`)).toHaveCount(1);
  await capture(page, "12-avant-decisions");

  // Menu « À valider », puis onglet « Mises à jour à valider » (chantier simplification de la navigation).
  await page.getByRole("navigation", { name: "Menu principal" }).getByRole("link", { name: /^À valider/ }).click();
  await page.getByRole("navigation", { name: "Pages de l'espace À valider", exact: true }).getByRole("link", { name: /^Mises à jour à valider/ }).click();
  const c1 = carteMaj(page, `Mise à jour État du tronçon de ${rn1.code}`);
  await c1.getByRole("button", { name: "Voir le relevé d'origine et ses photos" }).click();
  await expect.poll(() => c1.getByRole("img", { name: /Photo 1 du relevé/ }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(320);
  await c1.getByRole("button", { name: "Trancher" }).click();
  await expect(c1.getByText("Valider remplacera « Bon » par « Mauvais ».")).toBeVisible();
  await c1.scrollIntoViewIfNeeded();
  await c1.screenshot({ path: path.join(CAPTURES, "13-ecran-validation.png") });
  await c1.getByRole("button", { name: "Valider", exact: true }).click();
  await expect(c1).toHaveCount(0);
  expect(await etatTroncon(rn1.id)).toBe("MAUVAIS");

  // Rejet de la proposition sur l'ouvrage : motif obligatoire, valeur officielle intacte. La proposition du lecteur (test 2b, D-C1-6)
  // est tranchee ici par un tiers, comme toute proposition.
  for (const [libelle, motif] of [["Mise à jour État de l'ouvrage de E2E-OA-01", "Photo insuffisante"], [`Mise à jour État du tronçon de ${rn2.code}`, "Constat non confirme"], ["Mise à jour État du tronçon de E2E-RN2-01", "Constat du lecteur non confirme"]]) {
    const c = carteMaj(page, libelle);
    await c.getByRole("button", { name: "Trancher" }).click();
    await c.getByRole("button", { name: "Rejeter" }).click();
    await expect(c.getByText("Le motif est obligatoire pour rejeter une mise à jour.")).toBeVisible();
    await c.getByRole("textbox").fill(motif);
    await c.getByRole("button", { name: "Rejeter" }).click();
    await expect(c).toHaveCount(0);
  }
  expect(await etatOuvrage()).toBe("BON");
  expect(await etatTroncon(rn2.id)).toBe("BON");
  expect(await etatTroncon(run.troncons.find((t) => t.code === "E2E-RN2-01")!.id)).toBe("BON");
  await page.getByRole("button", { name: "Rejetées" }).click();
  await expect(page.getByText(/Rejetée par Responsable Deux E2E.*Photo insuffisante/)).toBeVisible();
  await capture(page, "14-propositions-rejetees");

  await page.goto(CARTE_RN2);
  await expect(page.getByText(/Aucun constat en attente|portent un constat/)).toBeVisible();
  await expect(page.locator(`.bdri-pastille-constate[title*="Coyah - Kindia"]`)).toHaveCount(0);
  await page.goto(CARTE);
  await expect(epingleObs(page).first()).toBeVisible();
  await expect(page.locator(".bdri-pastille-constate[title*='E2E-OA-01'], .bdri-pastille-constate[title*='Pont synthetique']")).toHaveCount(0);
  // Sur RN1-01 il ne reste que la proposition de revetement (faite hors ligne), plus aucun constat d'etat.
  const reste = page.locator(`.bdri-pastille-constate[title*="Conakry - Coyah"]`);
  await expect(reste).toHaveCount(1);
  await expect(reste).not.toHaveAttribute("title", /Mauvais \(non validé\)/);
  console.log("Marquage restant sur RN1-01 :", await reste.getAttribute("title"));
  await capture(page, "15-carte-apres-validation");

  // Dernier constat (revetement) rejete : plus aucun marquage, la carte est revenue a l'officiel.
  await page.goto("/inspections/mises-a-jour");
  const c3 = carteMaj(page, `Mise à jour Revêtement de ${rn1.code}`);
  await c3.getByRole("button", { name: "Trancher" }).click();
  await c3.getByRole("textbox").fill("Revetement inchange apres controle");
  await c3.getByRole("button", { name: "Rejeter" }).click();
  await expect(c3).toHaveCount(0);
  await page.goto(CARTE);
  await expect(page.getByText("Aucun constat en attente de validation.")).toBeVisible();
  await expect(pastilles(page)).toHaveCount(0);
  await capture(page, "16-carte-retour-a-l-officiel");
  const [{ revetement }] = await requete<{ revetement: string }>(`SELECT revetement::text AS revetement FROM troncons WHERE id = $1`, [rn1.id]);
  expect(revetement).toBe("BITUME");
  // Quatre propositions de responsables et d'agent, plus celle du lecteur (2b) : toutes tranchees par un tiers.
  expect((await propositions()).map((p) => p.statut).sort()).toEqual(["REJETE", "REJETE", "REJETE", "REJETE", "VALIDE"]);
  expect((await propositions()).filter((p) => p.auteurId === lecteur.id).map((p) => p.statut)).toEqual(["REJETE"]);
});

/**
 * Defaut D3 de l'essai du 29/11/2026, corrige par le lot G1 : apres un chargement de page, la session locale verrouillee ne fait plus
 * afficher le cadre « Saisies refusees : droits modifies (0) » dans la rubrique « Releves terrain » quand aucune saisie n'est refusee.
 */
test("3. pas de « Saisies refusees : droits modifies (0) » quand aucune saisie n'est refusee (defaut D3 corrige)", async ({ ouvrirProfil, run }) => {
  const { page } = await ouvrirProfil();
  await seConnecter(page, run.comptes.agentReleve);
  await page.goto(CARTE);
  await expect(page.getByText("Relevés terrain", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Saisies refusées : droits modifiés/)).toHaveCount(0);
});
