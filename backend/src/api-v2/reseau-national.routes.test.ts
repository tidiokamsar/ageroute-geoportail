import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

/** Routes du referentiel du reseau national : droits (lecture par le module, import ADMIN), validation des filtres, exports. */
const h = vi.hoisted(() => ({ role: "LECTEUR", module: true, appels: [] as unknown[] }));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { id: "u1", role: h.role };
    next();
  },
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: () => (_req: express.Request, res: express.Response, next: express.NextFunction) =>
    h.module ? next() : res.status(403).json({ message: "Module non autorisé" }),
}));
vi.mock("../middleware/rbac.middleware", () => ({
  requireRole: (...roles: string[]) => (_req: express.Request, res: express.Response, next: express.NextFunction) =>
    roles.includes(h.role) ? next() : res.status(403).json({ message: "Accès refusé" }),
}));
vi.mock("../reseau-national/reseau-national.service", () => ({
  sectionsActives: vi.fn(async (f: unknown, o: unknown) => { h.appels.push({ f, o }); return []; }),
  sectionParId: vi.fn(async () => null),
  synthese: vi.fn(async () => ({ importActif: null, parSituation: [], parCorrespondance: [], routes: 0 })),
  historiqueImports: vi.fn(async () => []),
  importer: vi.fn(async (o: { simuler?: boolean }) => ({ importId: o.simuler ? null : "i1", simulation: !!o.simuler, nbSections: 0, parCorrespondance: {}, parSituation: {}, remplaceImportId: null, sections: [] })),
}));
vi.mock("../reseau-national/exports", () => ({
  classeurExcel: vi.fn(async () => Buffer.from("xlsx")),
  csvSections: vi.fn(async () => "﻿Route\r\n"),
  geojsonSections: vi.fn(async () => ({ type: "FeatureCollection", features: [] })),
}));

import { reseauNationalV2Router } from "./reseau-national.routes";

function app() {
  const a = express();
  a.use(express.json());
  a.use("/api/v2/reseau-national", reseauNationalV2Router);
  a.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status((err as { name?: string }).name === "ZodError" ? 400 : 500).json({ message: "erreur" });
  });
  return a;
}

beforeEach(() => { h.role = "LECTEUR"; h.module = true; h.appels.length = 0; });

describe("lecture", () => {
  it("un LECTEUR qui a le module lit les sections ; les filtres listes arrivent au service", async () => {
    const r = await request(app()).get("/api/v2/reseau-national/sections?situation=CONSTRUCTION_EN_COURS,EN_PROJET&route=RN 2&geometrie=0");
    expect(r.status).toBe(200);
    expect(h.appels[0]).toEqual({ f: expect.objectContaining({ situations: ["CONSTRUCTION_EN_COURS", "EN_PROJET"], route: "RN 2" }), o: { geometrie: false } });
  });
  it("sans le module : 403", async () => {
    h.module = false;
    expect((await request(app()).get("/api/v2/reseau-national/sections")).status).toBe(403);
  });
  it("filtre inconnu ou valeur hors liste : 400", async () => {
    expect((await request(app()).get("/api/v2/reseau-national/sections?situation=TERMINE")).status).toBe(400);
    expect((await request(app()).get("/api/v2/reseau-national/sections?inconnu=1")).status).toBe(400);
    expect((await request(app()).get("/api/v2/reseau-national/sections?route=DROP%20TABLE")).status).toBe(400);
  });
  it("fiche absente : 404 ; identifiant non UUID : 400", async () => {
    expect((await request(app()).get("/api/v2/reseau-national/sections/2f1c1c2e-8a4b-4a1e-9a3f-1d2b3c4d5e6f")).status).toBe(404);
    expect((await request(app()).get("/api/v2/reseau-national/sections/abc")).status).toBe(400);
  });
});

describe("import", () => {
  it("un GESTIONNAIRE ne peut pas importer : 403", async () => {
    h.role = "GESTIONNAIRE";
    expect((await request(app()).post("/api/v2/reseau-national/imports")).status).toBe(403);
  });
  it("un ADMIN simule (200, rien d'ecrit) puis importe (201)", async () => {
    h.role = "ADMIN";
    const s = await request(app()).post("/api/v2/reseau-national/imports?simuler=1");
    expect(s.status).toBe(200);
    expect(s.body.simulation).toBe(true);
    const i = await request(app()).post("/api/v2/reseau-national/imports");
    expect(i.status).toBe(201);
    expect(i.body.importId).toBe("i1");
  });
});

describe("exports", () => {
  it("xlsx, csv, geojson : type et nom de fichier", async () => {
    const x = await request(app()).get("/api/v2/reseau-national/export.xlsx");
    expect(x.headers["content-type"]).toContain("spreadsheetml");
    expect(x.headers["content-disposition"]).toMatch(/reseau-routier-national-\d{4}-\d{2}-\d{2}\.xlsx/);
    expect((await request(app()).get("/api/v2/reseau-national/export.csv")).headers["content-type"]).toContain("text/csv");
    expect((await request(app()).get("/api/v2/reseau-national/export.geojson")).headers["content-type"]).toContain("geo+json");
  });
});
