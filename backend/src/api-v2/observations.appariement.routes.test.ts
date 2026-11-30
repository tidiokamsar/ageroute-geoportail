import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

// Controle territorial (A10) : compte NATIONAL par defaut. La confirmation, elle, est eprouvee ici avec un compte REGIONAL
// (contre-revue G1, C2) : le perimetre est celui de `h.perimetre`, et la vraie garde de la route s'execute.
vi.mock("../territoire/territoire.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  perimetreDe: async () => h.perimetre,
}));

/**
 * Rattacher une observation à un tronçon, SUR PROPOSITION. Ce que ces tests défendent :
 *   - le serveur propose, un responsable confirme : sans confirmation, rien n'est écrit ;
 *   - la confirmation reverifie le candidat : un autre tronçon que celui calculé est refusé (409) ;
 *   - une observation déjà tranchée n'est pas déplacée ; sans position GPS, 422 ;
 *   - réservé aux responsables ; écriture auditée avec l'avant et l'après, version incrémentée.
 */
const h = vi.hoisted(() => ({
  compte: { id: "chef-1", role: "GESTIONNAIRE" },
  perimetre: { national: true } as { national: true } | { national: false; regions: ReadonlySet<number> },
  /** Region de chaque troncon connu : t1 et t-r1 en region 1, t-r2 en region 2 ; un troncon absent n'a pas de region. */
  regionsTroncons: { t1: 1, "t-r1": 1, "t-r2": 2 } as Record<string, number>,
  observation: { id: "o1", lat: 9.64, lon: -13.6, precisionM: 7, statut: "PROPOSEE", version: 3, tronconId: null } as Record<string, unknown> | null,
  suggestion: { tronconId: "t1", code: "GN N0001", nom: "RN1", classe: "RN", distanceM: 12, abscisseM: 340, pk: 4.2, pkMotif: "CALCULE", confiance: 0.88, ambigu: false } as Record<string, unknown> | null,
  majCount: 1,
  majAppels: [] as Record<string, unknown>[],
  audits: [] as Record<string, unknown>[],
  apparier: vi.fn(),
}));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _r: express.Response, n: express.NextFunction) => { (req as unknown as { user: unknown }).user = { ...h.compte }; n(); },
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: () => (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(),
}));
// La garde de la region ACTUELLE de l'observation reste neutralisee (son sujet est ailleurs) ; la garde de la confirmation est la
// vraie (`territoireConfirmationObservation`), avec la vraie derivation de la region.
vi.mock("../territoire/territoire.v2", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  territoireObservation: (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(),
}));
vi.mock("../geo/appariement", () => ({ apparier: h.apparier }));
vi.mock("../middleware/upload-photo.middleware", () => ({ uploadPhoto: (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(), PHOTOS_UPLOAD_DIR: "uploads/photos" }));
vi.mock("../governance/validation", () => ({ validationPermise: () => ({ ok: true }), EXPLICATIONS: {} }));
vi.mock("../governance/delegation.service", () => ({ verdictDelegation: vi.fn(async () => ({ ok: true })) }));
vi.mock("../lib/qualite", () => ({ enregistrerQualite: vi.fn(async () => undefined) }));
vi.mock("../utils/audit", () => ({
  logAuditTransactionnelle: vi.fn(async (_tx: unknown, p: Record<string, unknown>) => { h.audits.push(p); }),
}));
vi.mock("../lib/prisma", () => ({
  prisma: {
    mission: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null) },
    troncon: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (where.id in h.regionsTroncons ? { regionId: h.regionsTroncons[where.id] } : null)) },
    observation: { findFirst: vi.fn(async () => h.observation), findUnique: vi.fn(async () => h.observation) },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({
      observation: {
        updateMany: vi.fn(async (args: Record<string, unknown>) => { h.majAppels.push(args); return { count: h.majCount }; }),
        findUnique: vi.fn(async () => ({ id: "o1", tronconId: "t1", version: 4 })),
      },
    })),
  },
}));

import { observationsV2Router } from "./observations.routes";

const app = express();
app.use(express.json());
app.use("/api/v2/observations", observationsV2Router);

beforeEach(() => {
  h.compte = { id: "chef-1", role: "GESTIONNAIRE" };
  h.perimetre = { national: true };
  h.observation = { id: "o1", lat: 9.64, lon: -13.6, precisionM: 7, statut: "PROPOSEE", version: 3, tronconId: null };
  h.suggestion = { tronconId: "t1", code: "GN N0001", nom: "RN1", classe: "RN", distanceM: 12, abscisseM: 340, pk: 4.2, pkMotif: "CALCULE", confiance: 0.88, ambigu: false };
  h.majCount = 1; h.majAppels = []; h.audits = [];
  h.apparier.mockReset();
  h.apparier.mockImplementation(async () => h.suggestion);
});

const suggerer = () => request(app).post("/api/v2/observations/o1/appariement/suggestion").send({});
const confirmer = (tronconId = "t1") => request(app).post("/api/v2/observations/o1/appariement/confirmation").send({ tronconId });

describe("suggestion", () => {
  it("propose le tronçon sans rien écrire, avec distance, confiance et ambiguïté", async () => {
    const r = await suggerer();
    expect(r.status).toBe(200);
    expect(r.body.suggestion).toMatchObject({ tronconId: "t1", distanceM: 12, confiance: 0.88, ambigu: false });
    expect(h.majAppels).toHaveLength(0);
    expect(h.apparier).toHaveBeenCalledWith({ lat: 9.64, lon: -13.6, precisionM: 7 }, expect.objectContaining({ emprise: expect.stringContaining("POLYGON") }));
  });

  it("aucun candidat sûr : suggestion nulle avec son motif, jamais un tronçon forcé", async () => {
    h.suggestion = null;
    const r = await suggerer();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ suggestion: null, motif: "AUCUN_CANDIDAT_SUR" });
  });

  it("sans position GPS : 422 ; observation inconnue : 404 ; un agent simple : 403", async () => {
    h.observation = { ...h.observation, lat: null, lon: null };
    expect((await suggerer()).status).toBe(422);
    h.observation = null;
    expect((await suggerer()).status).toBe(404);
    h.compte = { id: "agent-1", role: "INSPECTEUR" };
    expect((await suggerer()).status).toBe(403);
  });
});

describe("confirmation", () => {
  it("rattache l'observation, incrémente la version et audite l'avant et l'après", async () => {
    const r = await confirmer();
    expect(r.status).toBe(200);
    expect(r.body.observation).toMatchObject({ tronconId: "t1", version: 4 });
    expect(h.majAppels[0]).toMatchObject({
      where: { id: "o1", deletedAt: null, statut: "PROPOSEE", version: 3 },
      data: { tronconId: "t1", pk: 4.2, confianceAppariement: 0.88, version: { increment: 1 } },
    });
    expect(h.audits[0]).toMatchObject({ userId: "chef-1", action: "UPDATE", entityType: "Observation", entityId: "o1", before: { tronconId: null, version: 3 } });
  });

  it("un autre tronçon que le candidat calculé : 409, rien n'est écrit", async () => {
    const r = await confirmer("t-autre");
    expect(r.status).toBe(409);
    expect(h.majAppels).toHaveLength(0);
  });

  it("plus aucun candidat au moment de confirmer : 409", async () => {
    h.suggestion = null;
    expect((await confirmer()).status).toBe(409);
    expect(h.majAppels).toHaveLength(0);
  });

  it("une observation déjà tranchée n'est pas déplacée : 409", async () => {
    h.observation = { ...h.observation, statut: "VALIDEE" };
    expect((await confirmer()).status).toBe(409);
    expect(h.majAppels).toHaveLength(0);
  });

  it("l'observation a changé entre-temps (version) : 409, sans audit", async () => {
    h.majCount = 0;
    expect((await confirmer()).status).toBe(409);
    expect(h.audits).toHaveLength(0);
  });

  /**
   * LA REGION DU TRONCON POSE EST JUGEE (contre-revue G1, C2). La garde ne jugeait que la region ACTUELLE de l'observation : un
   * responsable de la region 1 pouvait poser un troncon de la region 2 (celui que le serveur designe franchement a une limite de
   * region), et l'observation quittait sa region, ecrite par un compte qui n'a pas ce droit (regle A10). Meme regle que le
   * rattachement confirme d'un defaut (`territoireDefaut`).
   */
  describe("C2 : region du troncon pose", () => {
    const enR1 = { id: "o1", lat: 9.64, lon: -13.6, precisionM: 7, statut: "PROPOSEE", version: 3, tronconId: null, ouvrageId: null, chantierId: null, missionId: null, regionSaisieId: 1 };

    it("responsable REGIONAL (R1), troncon d'une autre region (R2) : 403 HORS_PERIMETRE explicite, rien n'est ecrit, rien n'est audite", async () => {
      h.perimetre = { national: false, regions: new Set([1]) };
      h.observation = { ...enR1 };
      h.suggestion = { ...h.suggestion!, tronconId: "t-r2" };
      const r = await confirmer("t-r2");
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ code: "HORS_PERIMETRE" });
      expect(r.body.error).toMatch(/hors de votre perimetre/);
      expect(h.majAppels).toHaveLength(0);
      expect(h.audits).toHaveLength(0);
    });

    it("responsable REGIONAL (R1), troncon de SA region : rattache", async () => {
      h.perimetre = { national: false, regions: new Set([1]) };
      h.observation = { ...enR1 };
      h.suggestion = { ...h.suggestion!, tronconId: "t-r1" };
      const r = await confirmer("t-r1");
      expect(r.status).toBe(200);
      expect(h.majAppels[0]).toMatchObject({ data: { tronconId: "t-r1" } });
    });

    it("responsable REGIONAL, troncon sans region connue : 403 REGION_INCONNUE, rien n'est ecrit", async () => {
      h.perimetre = { national: false, regions: new Set([1]) };
      h.observation = { ...enR1 };
      h.suggestion = { ...h.suggestion!, tronconId: "t-fantome" };
      const r = await confirmer("t-fantome");
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ code: "REGION_INCONNUE" });
      expect(h.majAppels).toHaveLength(0);
    });

    it("compte NATIONAL : un troncon de toute region", async () => {
      h.perimetre = { national: true };
      h.observation = { ...enR1 };
      h.suggestion = { ...h.suggestion!, tronconId: "t-r2" };
      expect((await confirmer("t-r2")).status).toBe(200);
    });

    it("responsable REGIONAL (R1 et R2) : un troncon de R2 pour une observation de R1 passe (les deux regions sont les siennes)", async () => {
      h.perimetre = { national: false, regions: new Set([1, 2]) };
      h.observation = { ...enR1 };
      h.suggestion = { ...h.suggestion!, tronconId: "t-r2" };
      expect((await confirmer("t-r2")).status).toBe(200);
    });
  });

  /**
   * LA CONFIRMATION REECRIT LE DETAIL DU RATTACHEMENT (contre-revue G1, C5). Le validateur lisait encore « le serveur n'a pas
   * retenu... rattachee a aucun troncon » apres le rattachement par un responsable.
   */
  describe("C5 : detail du rattachement", () => {
    const detailCreation = { local: { tronconId: "t-local" }, serveur: { issue: "PRESELECTION" }, decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_SERVEUR_AUTRE_REGION", arbitreLe: "2026-11-30T09:00:00.000Z" };

    it("observation ARBITREE : le detail garde la creation et gagne la confirmation (qui, quand, quel troncon, d'ou) ; la region de saisie s'efface", async () => {
      h.observation = { id: "o1", lat: 9.64, lon: -13.6, precisionM: 7, statut: "PROPOSEE", version: 3, tronconId: null, rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: detailCreation, regionSaisieId: 1 };
      const r = await confirmer();
      expect(r.status).toBe(200);
      const data = h.majAppels[0].data as Record<string, unknown>;
      expect(data.regionSaisieId).toBeNull();
      const d = data.rattachementDetail as Record<string, unknown>;
      expect(d).toMatchObject({ ...detailCreation });
      expect(d.confirmation).toMatchObject({ tronconId: "t1", tronconAvant: null, pk: 4.2, confiance: 0.88, parId: "chef-1" });
      expect(typeof (d.confirmation as { le: unknown }).le).toBe("string");
      expect(h.audits[0]).toMatchObject({ after: { tronconId: "t1", rattachementDetail: d } });
    });

    it("observation SANS arbitrage (saisie par formulaire) : aucun detail n'est cree (pas de detail sans origine)", async () => {
      h.observation = { id: "o1", lat: 9.64, lon: -13.6, precisionM: 7, statut: "PROPOSEE", version: 3, tronconId: null, rattachementOrigine: null, rattachementDetail: null, regionSaisieId: null };
      expect((await confirmer()).status).toBe(200);
      const data = h.majAppels[0].data as Record<string, unknown>;
      expect(data).not.toHaveProperty("rattachementDetail");
      expect(data).not.toHaveProperty("regionSaisieId");
    });
  });

  it("corps invalide : 400 ; agent simple : 403", async () => {
    expect((await request(app).post("/api/v2/observations/o1/appariement/confirmation").send({ tronconId: "t1", pk: 9 })).status).toBeGreaterThanOrEqual(400);
    h.compte = { id: "agent-1", role: "INSPECTEUR" };
    expect((await confirmer()).status).toBe(403);
  });
});
