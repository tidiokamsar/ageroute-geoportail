import type { Page } from "@playwright/test";
import { requete } from "../lib/base";
import { DELAI_SYNC_MS } from "../lib/env";
import { ECRAN_ROULAGE, expect, ouvrirEcranTerrain, seConnecter, test } from "../lib/fixtures";

/**
 * Essai reel du lot G1 « troncon identifie en direct », d'un seul tenant, dans un navigateur : l'agent ouvre l'ecran du roulage,
 * telecharge le pack de sa region, le bandeau nomme le troncon sous sa position (E2E-RN1-01, position GPS du contexte de test),
 * une observation saisie depuis le bandeau arrive au serveur rattachee par le serveur lui-meme, et un etat saisi en direct
 * devient une proposition « constate, non valide » qui ne touche pas l'etat officiel.
 *
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md. Donnees SYNTHETIQUES seulement. Les tests se suivent.
 */
test.describe.configure({ mode: "serial" });

const debut = new Date();

/** Telecharge le pack de la region Conakry (le pack vit sur l'appareil : chaque profil de navigateur doit le telecharger). */
async function telechargerPackConakry(page: Page) {
  const bandeau = page.getByRole("region", { name: "Vous êtes sur" });
  await expect(bandeau).toBeVisible();
  // Le compte de test couvre tout le pays : le pack ne telecharge jamais tout le reseau, il faut choisir une region (contrat 2.3).
  await bandeau.getByRole("button", { name: "Choisir une région ou ajouter la voirie" }).click();
  const region = bandeau.getByLabel("Région");
  await expect(region.locator("option", { hasText: "Conakry" })).toHaveCount(1);
  const conakry = await region.locator("option", { hasText: "Conakry" }).first().getAttribute("value");
  await region.selectOption(conakry!);
  await bandeau.getByRole("button", { name: "Télécharger le pack des tronçons" }).click();
  await expect(bandeau.getByRole("button", { name: "Mettre à jour le pack" })).toBeVisible({ timeout: 60_000 });
  // Le noyau local identifie le troncon depuis le pack, sans reseau : son code apparait dans le bandeau.
  await expect(bandeau.getByText("E2E-RN1-01").first()).toBeVisible({ timeout: 30_000 });

  return bandeau;
}

test("1. pack telecharge : le bandeau nomme le troncon sous la position, une observation est rattachee par le serveur", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentA;
  const rn1 = run.troncons.find((t) => t.code === "E2E-RN1-01")!;
  const { page } = await ouvrirProfil();
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);

  const bandeau = await telechargerPackConakry(page);

  const saisie = bandeau.getByRole("group", { name: "Saisie directe" });
  await saisie.getByRole("button", { name: "Constat" }).click();
  const rapide = bandeau.getByRole("group", { name: "Observation rapide ici" });
  await rapide.getByRole("button", { name: "Dégradation" }).click();
  await rapide.getByRole("button", { name: "Forte", exact: true }).click();
  await expect(page.getByText("Observation conservée sur ce téléphone").first()).toBeVisible();

  await expect.poll(async () => (await requete(
    `SELECT 1 FROM observations WHERE "agentId" = $1 AND "createdAt" >= $2 AND "rattachementOrigine" IS NOT NULL`, [agent.id, debut])).length,
    { timeout: DELAI_SYNC_MS }).toBe(1);
  const [o] = await requete<{ tronconId: string | null; origine: string; detail: Record<string, unknown> | null }>(
    `SELECT "tronconId", "rattachementOrigine"::text AS origine, "rattachementDetail" AS detail
       FROM observations WHERE "agentId" = $1 AND "createdAt" >= $2 AND "rattachementOrigine" IS NOT NULL`, [agent.id, debut]);
  console.log("Rattachement enregistre par le serveur :", JSON.stringify(o));
  expect(o.tronconId, "le serveur rattache l'observation au troncon sous la position").toBe(rn1.id);
});

test("2. un etat saisi en direct devient une proposition « constate, non valide » ; l'etat officiel ne change pas", async ({ ouvrirProfil, run }) => {
  const agent = run.comptes.agentA;
  const rn1 = run.troncons.find((t) => t.code === "E2E-RN1-01")!;
  const [{ etat: avant }] = await requete<{ etat: string }>(`SELECT etat::text AS etat FROM troncons WHERE id = $1`, [rn1.id]);
  const { page } = await ouvrirProfil();
  await seConnecter(page, agent);
  await ouvrirEcranTerrain(page, ECRAN_ROULAGE, agent);

  const bandeau = await telechargerPackConakry(page);
  await bandeau.getByRole("group", { name: "Saisie directe" }).getByRole("button", { name: "État" }).click();
  const choix = bandeau.getByRole("group", { name: "État constaté de E2E-RN1-01" });
  // Aucun etat preselectionne : rien n'est deduit d'avance.
  for (const nom of ["Bon", "Moyen", "Mauvais", "Critique"]) await expect(choix.getByRole("button", { name: nom, exact: true })).toHaveAttribute("aria-pressed", "false");
  await choix.getByRole("button", { name: "Mauvais", exact: true }).click();
  await choix.getByRole("button", { name: /^Enregistrer « Mauvais » pour E2E-RN1-01$/ }).click();
  await expect(bandeau.getByText(/État « Mauvais » constaté sur/)).toBeVisible();

  await expect.poll(async () => (await requete(
    `SELECT 1 FROM mises_a_jour_terrain WHERE "tronconId" = $1 AND "auteurId" = $2 AND champ = 'etat' AND "valeurProposee" = 'MAUVAIS' AND "createdAt" >= $3`,
    [rn1.id, agent.id, debut])).length, { timeout: DELAI_SYNC_MS }).toBe(1);
  const [m] = await requete<{ statut: string }>(
    `SELECT statut::text AS statut FROM mises_a_jour_terrain WHERE "tronconId" = $1 AND "auteurId" = $2 AND champ = 'etat' AND "createdAt" >= $3`,
    [rn1.id, agent.id, debut]);
  expect(m.statut, "la proposition attend la validation d'un tiers").toBe("A_VALIDER");
  const [{ etat: apres }] = await requete<{ etat: string }>(`SELECT etat::text AS etat FROM troncons WHERE id = $1`, [rn1.id]);
  expect(apres, "l'etat officiel ne change qu'a la validation").toBe(avant);
});
