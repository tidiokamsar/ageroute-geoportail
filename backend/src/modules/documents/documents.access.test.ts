import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  cible: vi.fn(async () => null),
  autorise: true,
  regions: [1] as number[] | null,
  doc: { id: "doc-a", deletedAt: null, tronconId: "t2", troncon: { regionId: 2 }, filePath: "fichier-test.pdf", fileName: "dossier.pdf" },
  findFirst: vi.fn(),
  findMany: vi.fn(async () => []),
  count: vi.fn(async () => 0),
}));
vi.mock("../../lib/prisma", () => ({ prisma: { troncon: { findFirst: h.cible }, document: { findFirst: h.findFirst, findMany: h.findMany, count: h.count } } }));
vi.mock("../../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    Object.assign(req, { user: { id: "u1", role: "GESTIONNAIRE" } });
    next();
  },
}));
vi.mock("../../middleware/rbac.middleware", () => ({ requireRole: () => (_req: unknown, _res: unknown, next: express.NextFunction) => next() }));
vi.mock("../../middleware/module-access.middleware", () => ({
  requireModuleAccess: () => (_req: unknown, res: express.Response, next: express.NextFunction) =>
    h.autorise ? next() : res.sendStatus(403),
}));
vi.mock("../../territoire/territoire.service", () => ({
  perimetreDe: async () => h.regions === null ? { national: true } : { national: false, regions: new Set(h.regions) },
}));

vi.mock("../../middleware/upload-document.middleware", () => ({
  uploadDocument: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    Object.assign(req,{file:{filename:"test"},body:{titre:"test", type:"AUTRE", tronconId:"t2"}});
    next();
  },
}));
import { documentsRouter } from "./documents.routes";
import { ApiError } from "../../middleware/error.middleware";

const app = express();
app.use("/documents", documentsRouter);
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(err instanceof ApiError ? err.status : 500).end();
});

describe("accès aux documents routiers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.autorise = true;
    h.regions = [1];
    h.findFirst.mockImplementation(async ({ where }: { where: { id: string; troncon?: { regionId: { in: number[] } } } }) =>
      where.id === h.doc.id && (!where.troncon || where.troncon.regionId.in.includes(h.doc.troncon.regionId)) ? h.doc : null);
  });

  it("refuse le rattachement hors région avant création", async ()=>{
    expect((await request(app).post("/documents")).status).toBe(404);
    expect(h.cible).toHaveBeenCalledWith({where:{id:"t2",deletedAt:null,regionId:{in:[1]}},select:{id:true}});
  });
  it.each(["", "/doc-a", "/doc-a/download"])("exige le droit Documents avant de consulter %s", async (suffixe) => {
    h.autorise = false;
    expect((await request(app).get("/documents" + suffixe)).status).toBe(403);
    expect(h.findFirst).not.toHaveBeenCalled();
    expect(h.findMany).not.toHaveBeenCalled();
  });

  it("masque la fiche et le téléchargement d’une autre région et filtre la liste", async () => {
    expect((await request(app).get("/documents/doc-a")).status).toBe(404);
    expect((await request(app).get("/documents/doc-a/download")).status).toBe(404);
    expect((await request(app).get("/documents")).status).toBe(200);
    expect(h.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ troncon: { regionId: { in: [1] } } }),
    }));
    h.regions = [2];
    expect((await request(app).get("/documents/doc-a")).status).toBe(200);
  });
});
