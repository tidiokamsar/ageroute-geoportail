import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { basename, join } from "path";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

/**
 * Vignettes (Lot 3 IQ, §8.1). Ce que ces tests défendent, chacun littéral :
 *   - l'ORIGINAL N'EST JAMAIS MODIFIÉ (octets identiques avant/après génération) ;
 *   - la DÉRIVATION est distincte (dossier vignettes/, même nom, recalculable du nom seul)
 *     et protégée du parcours de répertoire (basename) ;
 *   - la génération est IDEMPOTENTE (une vignette existante n'est jamais recalculée) ;
 *   - un original absent ou non image ne produit rien et ne lève pas ;
 *   - la ROUTE sert la vignette avec EXACTEMENT la chaîne de droits de l'original
 *     (propriétaire -> module -> permission), sans module : 404 uniforme, jamais 403 ;
 *   - en-tête privé sans cache, jamais de dossier statique ni d'URL publique.
 */

const h = vi.hoisted(() => {
  // process est un global disponible au moment hoisté : la racine temporaire est fixée
  // AVANT tout import (les imports ne sont pas encore initialisés dans ce bloc, d'où la
  // concaténation), puis créée dans beforeEach. Node accepte les slashes sur Windows.
  const racine = `${process.env.TMPDIR || process.env.TEMP || "/tmp"}/bdri-vignettes-test-${process.pid}`;
  const trouver = () => vi.fn(async (): Promise<unknown> => null);
  return {
    racine,
    dossier: `${racine}/uploads/photos`,
    modules: null as Set<string> | null,
    compte: { id: "u1", role: "GESTIONNAIRE" },
    db: {
      otPhoto: { findFirst: trouver() },
      ouvrage: { findFirst: trouver() },
      inspection: { findFirst: trouver() },
      mediaDefaut: { findFirst: trouver() },
      mediaObservation: { findFirst: trouver() },
      mission: { findMany: vi.fn(async () => [] as unknown[]) },
    },
  };
});

vi.mock("../../middleware/upload-photo.middleware", () => ({ PHOTOS_UPLOAD_DIR: h.dossier }));
vi.mock("../../lib/prisma", () => ({ prisma: h.db }));
vi.mock("../../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _r: express.Response, n: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { ...h.compte };
    n();
  },
}));
vi.mock("../../lib/access", () => ({
  moduleAutorise: (m: Set<string> | null, cle: string) => m === null || m.has(cle),
  modulesAutorisesDe: vi.fn(async () => h.modules),
}));
vi.mock("../../territoire/territoire.service", () => ({ perimetreDe: vi.fn(async () => ({ national: true })) }));
vi.mock("../../territoire/territoire.noyau", () => ({ verifierTerritoire: vi.fn(() => ({ ok: true })) }));
vi.mock("../../territoire/territoire.lecture", () => ({ filtreRegionObservation: vi.fn(() => ({})) }));

import { photosRouter } from "./photos.routes";
import { errorHandler } from "../../middleware/error.middleware";
import { cheminVignetteDe, estImageTeleversee, genererVignette, planifierVignettes, typeMimeVignette, vignetteExiste } from "./vignettes.service";

const app = express();
app.use("/api/photos", photosRouter);
app.use(errorHandler);

const ORIGINAL = join(h.dossier, "essai-1.jpg");

async function ecrireOriginal(largeur = 800, hauteur = 600): Promise<void> {
  await sharp({ create: { width: largeur, height: hauteur, channels: 3, background: { r: 10, g: 120, b: 60 } } }).jpeg().toFile(ORIGINAL);
}

beforeEach(async () => {
  mkdirSync(h.dossier, { recursive: true });
  h.modules = null;
  h.compte = { id: "u1", role: "GESTIONNAIRE" };
  h.db.ouvrage.findFirst.mockResolvedValue(null);
});

afterEach(() => {
  rmSync(h.racine, { recursive: true, force: true });
});

describe("chemins de dérivation", () => {
  it("la vignette se déduit du nom de l'original : même nom, dossier distinct", () => {
    expect(cheminVignetteDe("abc-1.jpg")).toBe(join(h.dossier, "vignettes", "abc-1.jpg"));
    expect(basename(cheminVignetteDe("abc-1.webp"))).toBe("abc-1.webp");
    expect(cheminVignetteDe("abc-1.jpg")).not.toBe(join(h.dossier, "abc-1.jpg"));
  });

  it("le parcours de répertoire est impossible : seul le nom de base est conservé", () => {
    expect(basename(cheminVignetteDe("../../etc/passwd.jpg"))).toBe("passwd.jpg");
  });

  it("seules les extensions téléversées comme images sont candidates ; une note vocale n'a pas de vignette", () => {
    expect(estImageTeleversee("a.jpg")).toBe(true);
    expect(estImageTeleversee("a.JPEG")).toBe(true);
    expect(estImageTeleversee("a.png")).toBe(true);
    expect(estImageTeleversee("a.webp")).toBe(true);
    expect(estImageTeleversee("a.weba")).toBe(false);
    expect(estImageTeleversee("a.m4a")).toBe(false);
    expect(estImageTeleversee("a.pdf")).toBe(false);
    expect(typeMimeVignette("a.jpg")).toBe("image/jpeg");
    expect(typeMimeVignette("a.png")).toBe("image/png");
  });
});

describe("genererVignette", () => {
  it("génère une dérivation plus légère que l'original, sans JAMAIS modifier l'original", async () => {
    await ecrireOriginal();
    const avant = readFileSync(ORIGINAL);
    const ok = await genererVignette("essai-1.jpg");
    expect(ok).toBe(true);
    expect(readFileSync(ORIGINAL).equals(avant)).toBe(true); // octets identiques
    const vignette = cheminVignetteDe("essai-1.jpg");
    expect(existsSync(vignette)).toBe(true);
    const meta = await sharp(vignette).metadata();
    expect(meta.width).toBeLessThanOrEqual(480);
    expect(meta.format).toBe("jpeg");
    expect(statSync(vignette).size).toBeLessThan(statSync(ORIGINAL).size);
  });

  it("garde LE FORMAT de l'original : une dérivation d'un original png reste un png lisible", async () => {
    await sharp({ create: { width: 900, height: 500, channels: 3, background: { r: 200, g: 20, b: 20 } } }).png().toFile(join(h.dossier, "essai-2.png"));
    expect(await genererVignette("essai-2.png")).toBe(true);
    const meta = await sharp(cheminVignetteDe("essai-2.png")).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBeLessThanOrEqual(480);
  });

  it("est idempotente : une vignette existante n'est jamais recalculée", async () => {
    await ecrireOriginal();
    expect(await genererVignette("essai-1.jpg")).toBe(true);
    const mtime = statSync(cheminVignetteDe("essai-1.jpg")).mtimeMs;
    expect(await genererVignette("essai-1.jpg")).toBe(true);
    expect(statSync(cheminVignetteDe("essai-1.jpg")).mtimeMs).toBe(mtime);
  });

  it("un original absent ou non image ne produit rien et ne lève pas", async () => {
    expect(await genererVignette("absente-1.jpg")).toBe(false);
    expect(vignetteExiste("absente-1.jpg")).toBe(false);
    writeFileSync(join(h.dossier, "note-1.weba"), "octets audio");
    expect(await genererVignette("note-1.weba")).toBe(false);
    expect(existsSync(cheminVignetteDe("note-1.weba"))).toBe(false);
  });
});

describe("planifierVignettes (génération en arrière-plan)", () => {
  it("génère en tâche de fond les originaux listés, sans lever ni bloquer", async () => {
    await ecrireOriginal();
    expect(vignetteExiste("essai-1.jpg")).toBe(false);
    planifierVignettes(["essai-1.jpg", "absente-2.jpg", "note-2.weba"]);
    const deadline = Date.now() + 3000;
    while (!vignetteExiste("essai-1.jpg") && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(vignetteExiste("essai-1.jpg")).toBe(true);
    expect(vignetteExiste("absente-2.jpg")).toBe(false);
    expect(vignetteExiste("note-2.weba")).toBe(false);
  }, 10000);
});

describe("GET /api/photos/vignettes/:fichier : la chaîne de droits de l'original, littéralement", () => {
  it("sert une dérivation recalculée à la première demande, avec type et en-tête privés", async () => {
    await ecrireOriginal();
    // Une photo d'ouvrage active : moduleProprietaire répond « ouvrages », le compte a le module.
    h.db.ouvrage.findFirst.mockResolvedValue({ id: "ov-1" });
    h.modules = new Set(["ouvrages"]);
    const r = await request(app).get("/api/photos/vignettes/essai-1.jpg");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/image\/jpeg/);
    expect(r.headers["cache-control"]).toBe("private, no-store");
    expect(r.body.length).toBeGreaterThan(0);
    expect(existsSync(cheminVignetteDe("essai-1.jpg"))).toBe(true);
    // Seconde demande : la dérivation existe, servie telle quelle.
    const r2 = await request(app).get("/api/photos/vignettes/essai-1.jpg");
    expect(r2.status).toBe(200);
  });

  it("refuse comme l'original : module non résolu (404 uniforme) ou module non autorisé (404 uniforme)", async () => {
    await ecrireOriginal();
    // Aucun moduleProprietaire ne répond pour ce fichier : mocks findFirst null par défaut.
    const sansProprietaire = await request(app).get("/api/photos/vignettes/essai-1.jpg");
    expect(sansProprietaire.status).toBe(404);
    expect(existsSync(cheminVignetteDe("essai-1.jpg"))).toBe(false); // rien n'est généré pour un refus
    h.modules = new Set(["chantiers"]); // le module existe mais n'est pas ouvert au compte
    const sansModule = await request(app).get("/api/photos/vignettes/essai-1.jpg");
    expect(sansModule.status).toBe(404);
    expect(sansModule.body).toEqual(sansProprietaire.body);
  });

  it("une note vocale ou un fichier non image n'a pas de vignette : 404 uniforme", async () => {
    writeFileSync(join(h.dossier, "note-2.weba"), "octets audio");
    expect((await request(app).get("/api/photos/vignettes/note-2.weba")).status).toBe(404);
    expect((await request(app).get("/api/photos/vignettes/note-2.m4a")).status).toBe(404);
  });

  it("la traversée de répertoire ne sort jamais du dossier des dérivations", async () => {
    expect((await request(app).get("/api/photos/vignettes/..%2F..%2Fessai-1.jpg")).status).toBe(404);
  });
});
