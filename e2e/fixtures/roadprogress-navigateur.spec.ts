import { expect, test } from "@playwright/test";

const intitule = "Chantier synthétique de Coyah à Kindia";
const ligne = { type: "LineString", coordinates: [[-13.6, 9.64], [-13.58, 9.65], [-13.55, 9.64]] };
const etats = { VALIDE: 1, A_VALIDER: 0, A_CORRIGER: 0, REJETE: 0 };
const dates = ["2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z", "2026-12-04T10:00:00Z"];
const region = { id: 3, nom: "Kindia" };
const troncon = { id: "t1", code: "RN1-02", nom: "Coyah - Kindia" };
const activite = {
  id: "a1", sectionId: "s1", code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3,
  debutLe: dates[0], finLe: null, source: "Rapport synthétique", statutValidation: "VALIDE", documenteeLe: dates[0],
};
const projet = { id: "c1", intitule, statut: "EN_COURS", regionId: 3, region: region.nom, pkDebut: 10, pkFin: 25, geometrie: ligne, sectionsEnVigueur: 1, etatsActivites: etats };
const section = {
  id: "s1", chantierId: "c1", troncon, debutM: 200, finM: 800, longueurM: 600,
  methode: "INTERVALLE", methodeLibelle: "Intervalle en mètres", geometrie: ligne,
  repere: { type: "Point", coordinates: [-13.58, 9.65] }, activites: [activite], etats, activitesDocumentees: 1,
};
const ouvrage = { id: "o1", nom: "Pont de recette", type: "PONT", etat: "BON", code: "OA-1", tronconId: "t1", pk: 12.4, lat: 9.64, lon: -13.59, localise: true };
const evenementPhoto = (mediaId: string, date: string) => ({ type: "PHOTO", date, mediaId, fichier: mediaId + ".png", observationId: mediaId, lat: 9.645, lon: -13.59 });
const evenements = [
  { type: "ACTIVITE", date: dates[0], activite: activite.libelle, code: activite.code, id: activite.id, sectionId: "s1" },
  evenementPhoto("avant", dates[1]),
  { type: "TRANSITION_OT", date: "2026-12-03T09:00:00Z", otId: "ot1", action: "DEMARRER", de: "PLANIFIE", vers: "EN_COURS" },
  evenementPhoto("apres", dates[2]),
];
const scene = (ordre: number, titre: string) => ({ id: "sc" + ordre, ordre, titre, vue: { fond:"osm", filtres:{du:"2026-01-01"}, centre: [9.64, -13.58], zoom: 10, selection: { type: "section", id: "s1" } } });
const presentation = { id: "p1", titre: "Comité synthétique", chantierId: "c1", scenes: [scene(1, "État initial"), scene(2, "Travaux") ] };
const rp = "/api/v2/roadprogress";
const json: Record<string, unknown> = {
  "/api/regions": [region],
  "/api/v2/reseau-national/sections": {sections:[{id:"rn8",route:"RN8",rang:1,origine:"Point A",extremite:"Point B",source:"Recette",dateReference:"2026-01-01",situation:"SANS_INFORMATION",correspondance:"PARTIELLE",tronconIds:["t1"],geometrie:{type:"MultiLineString",coordinates:[ligne.coordinates]}}]},
  [rp + "/catalogue-activites"]: { activites: [] },
  [rp + "/carte/projets"]: { projets: [projet], total: 1, nonLocalises: 0, tronque: false, limite: 300 },
  [rp + "/carte/projets/c1"]: {
    projet: { ...projet, region, tronconId: troncon.id, avancementSaisi: 40 },
    provenance: { systeme: "Inventaire synthétique" },
    emprise: ligne, sections: [section], activitesHorsSection: [],
    comptes: { sections: 1, sectionsSansGeometrie: 0, activitesDocumentees: 1, activitesRetenues: 1, activitesNonDateesEcartees: 0 },
    tronque: { sections: false, activites: false },
  },
  [rp + "/carte/projets/c1/ouvrages"]: { ouvrages: [ouvrage], methode: "Vérification synthétique", tronque: false },
  [rp + "/projets/c1/chronologie"]: { bornes: { debut: null, fin: null }, evenements, sansDate: { activites: 1, photos: 0, missions: 0 }, note: "" },
  [rp + "/presentations"]: { presentations: [presentation] },
};
const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQKVgPAAIXAUxHZKEgAAAAAElFTkSuQmCC", "base64");

for (const viewport of [{ width: 768, height: 1024 }, { width: 1920, height: 1080 }, { width: 3840, height: 2160 }]) {
  test(`RoadProgress ${viewport.width}×${viewport.height} : fiche, médias, frise et présentation`, async ({ page }) => {
    const erreurs: string[] = [];
    page.on("pageerror", (error) => { erreurs.push(error.message); });
    await page.setViewportSize(viewport);
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:5241(?:\/|$))/, (route) => route.abort());
    await page.route("**/api/**", async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.startsWith("/api/photos/")) return route.fulfill({ contentType: "image/png", body: image });
      if (pathname.endsWith("/export-pdf")) {
        const pdf = route.request().postDataBuffer();
        expect(pdf?.subarray(0, 5).toString()).toBe("%PDF-");
        return route.fulfill({ contentType: "application/pdf", body: pdf! });
      }
      return pathname in json ? route.fulfill({ json: json[pathname] }) : route.fulfill({ status: 404 });
    });
    if (viewport.width===1920) {
      await page.goto("/roadprogress-recette");
      await page.getByRole("button",{name:"Présenter la sélection"}).click();
      await expect(page.getByRole("dialog",{name:"Briefing géographique"})).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByLabel("Atlas des réalisations").check();
      await expect(page.getByText("Aucun chantier avec ces critères.")).toBeVisible();
      await page.getByLabel("Atlas des réalisations").uncheck();
      await page.getByLabel("Inclure les RN sans chantier").check();
      await page.getByLabel("Axe national").selectOption("RN8");
      await page.getByText(/Point A → Point B/).click();
      await expect(page.getByRole("link",{name:"Tronçon 1"})).toHaveAttribute("href","/geoportail?select=troncon&id=t1");
    }
    await page.goto("/roadprogress-recette?projet=c1");
    await expect(page.getByRole("heading", { name: intitule })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole("region", { name: "Carte de l'évolution des travaux" })).toBeVisible();
    await expect(page.locator("path.leaflet-interactive").first()).toBeVisible();
    await expect(page.getByText("Pont de recette")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Comparer deux prises de vue" })).toBeVisible();
    const apercu = page.getByRole("img", { name: /^Travaux/ }).first();
    await apercu.scrollIntoViewIfNeeded();
    await expect.poll(() => apercu.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
    const recherche = page.getByLabel("Rechercher dans les archives du projet");
    await recherche.fill("Quelles photos en 2025 ?");
    await expect(page.getByText(/Aucun événement accessible pour cette recherche/)).toBeVisible();
    await recherche.fill("Quelles photos en 2026 ?");
    await page.getByText("Comparer deux périodes documentaires").click();
    await page.getByLabel(/Début de la seconde période/).fill("2026-12-03");
    await expect(page.getByRole("row",{name:"PHOTO 1 1"})).toBeVisible();
    await page.getByLabel(/Film historique/).check();
    await expect(page.getByText(/2 résultat/)).toBeVisible();
    await page.getByLabel(/Film historique/).uncheck();
    await recherche.clear();
    await expect(page.getByText(/Historique incomplet/)).toBeVisible();
    await page.getByRole("combobox", { name: /^Événements/ }).selectOption("SUIVI");
    await expect(page.getByRole("group", { name: "Événements sur la période sélectionnée" }).getByRole("button", { name: /TRANSITION OT/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.getByLabel(/ajouter une scène/).selectOption("p1");
    await page.getByRole("button", { name: "Voir : État initial" }).click();
    const dialogue = page.getByRole("dialog", { name: /Présentation/ });
    await expect(dialogue).toBeVisible();
    expect(await dialogue.boundingBox()).toEqual({ x: 0, y: 0, ...viewport });
    await dialogue.getByRole("button", { name: "Scène suivante" }).click();
    await expect(dialogue.getByRole("heading", { name: "Travaux", exact: true })).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(dialogue.getByRole("heading", { name: "État initial", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialogue).toHaveCount(0);
    if (viewport.width === 1920) {
      const resultat = page.waitForEvent("download");
      await page.getByRole("region", { name: "Exporter le rapport du projet" }).getByRole("button", { name: "Télécharger" }).click();
      expect((await resultat).suggestedFilename()).toBe("roadprogress-rapport-projet.pdf");
    }
    expect(erreurs).toEqual([]);
  });
}
