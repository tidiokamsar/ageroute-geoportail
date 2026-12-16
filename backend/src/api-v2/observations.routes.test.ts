import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

// Controle territorial (A10) : compte NATIONAL ici, le sujet de ce fichier est ailleurs. Le
// controle lui-meme est eprouve par territoire/*.test.ts et api-v2/perimetres.routes.test.ts.
vi.mock("../territoire/territoire.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  perimetreDe: async () => ({ national: true }),
}));

const h = vi.hoisted(() => ({
  /** Delegations du domaine OBSERVATION presentes en base. */
  delegations: [] as Record<string, unknown>[],
  user: { id: "gestionnaire-1", role: "GESTIONNAIRE" },
  observation: {
    id: "obs-1", statut: "PROPOSEE", agentId: "agent-1", version: 3,
    deletedAt: null, clientOperationId: "op-1", missionId: null,
  } as Record<string, unknown> | null,
  count: 1,
  /** Regions des fiches liees, lues par la derivation unique de la region d'une observation (`territoire.v2.regionObservation`). */
  regions: { troncon: {} as Record<string, number>, ouvrage: {} as Record<string, number>, chantier: {} as Record<string, number>, mission: {} as Record<string, number> },
  validations: [] as Record<string, unknown>[],
  audits: [] as Record<string, unknown>[],
  qualites: [] as Record<string, unknown>[],
}));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { ...h.user };
    next();
  },
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
vi.mock("../lib/prisma", () => ({
  prisma: {
    mission: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (where.id in h.regions.mission ? { regionId: h.regions.mission[where.id] } : null)),
    },
    troncon: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (where.id in h.regions.troncon ? { regionId: h.regions.troncon[where.id] } : null)) },
    ouvrage: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (where.id in h.regions.ouvrage ? { regionId: h.regions.ouvrage[where.id] } : null)) },
    chantier: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (where.id in h.regions.chantier ? { regionId: h.regions.chantier[where.id] } : null)) },
    // Paragraphe 35 : « un validateur est designe pour chaque domaine ». La route de
    // validation lit ces designations ; un mock sans ce delegue fait rendre 500.
    delegationValidation: { findMany: vi.fn(async () => h.delegations) },
    user: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id, role: "INSPECTEUR" })) },
    observation: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => h.observation),
      findUnique: vi.fn(async () => h.observation),
    },
    validation: {
      findMany: vi.fn(async () => h.validations),
    },
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({
      observation: {
        updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          if (h.count === 1 && h.observation) {
            const updated = { ...data };
            updated.version = Number(h.observation.version) + 1;
            h.observation = { ...h.observation, ...updated };
          }
          return { count: h.count };
        }),
        findUnique: vi.fn(async () => h.observation),
      },
      validation: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          h.validations.push(data);
          return data;
        }),
      },
      auditLog: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.audits.push(data); return data; }),
      },
    })),
  },
}));
const mj = vi.hoisted(() => ({ propositions: [] as unknown[], decisions: [] as unknown[], refus: null as string | null, refusTrancher: null as string | null }));
vi.mock("../terrain/mises-a-jour.service", () => ({
  proposer: vi.fn(async (_tx: unknown, entree: { proposition: unknown }, auteur: unknown) => {
    mj.propositions.push({ ...(entree.proposition as object), auteur });
    if (mj.refus) throw new Error(mj.refus);
    return { miseAJour: { id: "maj-1" }, cree: true };
  }),
  trancher: vi.fn(async (demande: unknown, decideur: { role: string }) => {
    mj.decisions.push({ demande, decideur });
    if (mj.refusTrancher) throw new Error(mj.refusTrancher);
    return { miseAJour: { id: "maj-1" } };
  }),
}));
vi.mock("../lib/qualite", () => ({
  enregistrerQualite: vi.fn(async (data: Record<string, unknown>) => { h.qualites.push(data); }),
}));
vi.mock("../utils/audit", () => ({
  logAudit: vi.fn(async (data: Record<string, unknown>) => { h.audits.push(data); }),
  logAuditTransactionnelle: vi.fn(async (tx: { auditLog: { create: (args: { data: Record<string, unknown> }) => Promise<unknown> } }, data: Record<string, unknown>) => tx.auditLog.create({ data })),
}));

import { observationsV2Router } from "./observations.routes";
import { errorHandler } from "../middleware/error.middleware";

const app = express();
app.use(express.json());
app.use("/api/v2/observations", observationsV2Router);
app.use(errorHandler);

beforeEach(() => {
  h.user = { id: "gestionnaire-1", role: "GESTIONNAIRE" };
  h.observation = {
    id: "obs-1", statut: "PROPOSEE", agentId: "agent-1", version: 3,
    deletedAt: null, clientOperationId: "op-1", missionId: null,
  };
  h.count = 1;
  h.regions = { troncon: {}, ouvrage: {}, chantier: {}, mission: {} };
  h.validations = [];
  h.delegations = [];
  h.audits = [];
  h.qualites = [];
  vi.clearAllMocks();
});

describe("POST /api/v2/observations/:id/validate", () => {
  it("enregistre la décision dans l'historique commun et avance la version", async () => {
    const response = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });

    expect(response.status).toBe(200);
    expect(response.body.statut).toBe("VALIDEE");
    expect(response.body.version).toBe(4);
    expect(h.validations).toEqual([expect.objectContaining({
      entityType: "Observation", entityId: "obs-1", statutAvant: "A_VALIDER",
      statutApres: "VALIDE", auteurId: "agent-1",
      // `source` porte desormais l'AUTORITE en plus de l'origine : aucun validateur n'est
      // designe sur ce domaine, donc la decision repose sur la regle d'avant. Sans cette
      // mention, on ne saurait pas dans un an si elle reposait sur une designation ou sur
      // son absence (paragraphe 35).
      source: "terrain:DOMAINE_NON_DESIGNE",
    })]);
    expect(h.audits[0]).toMatchObject({ action: "VALIDATE", entityType: "Observation" });
  });

  it("refuse l'auto-validation", async () => {
    h.user = { id: "agent-1", role: "GESTIONNAIRE" };
    const response = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(response.status).toBe(403);
    expect(response.body.motif).toBe("AUTO_VALIDATION");
    expect(h.validations).toHaveLength(0);
  });

  it("exige un motif pour le rejet", async () => {
    const response = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "REJETEE" });
    expect(response.status).toBe(409);
    expect(response.body.motif).toBe("COMMENTAIRE_REQUIS");
    expect(h.validations).toHaveLength(0);
  });

  it("refuse une décision si la version a changé depuis la lecture", async () => {
    h.count = 0;
    const response = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(response.status).toBe(409);
    expect(h.validations).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
  });
});

describe("Observations — délégation de validation (§35)", () => {
  /**
   * Deuxième des sept domaines à consulter les délégations, après les défauts.
   *
   * La règle est un RESSERREMENT PAR DOMAINE, et les domaines sont indépendants :
   * désigner un validateur pour `DEFAUT` ne change rien aux observations, et
   * inversement. Ce test le fixe, parce que c'est le genre de nuance qu'une refonte
   * remplacerait par un drapeau global.
   */
  const delegation = (p: Record<string, unknown> = {}) => ({
    domaine: "OBSERVATION",
    validateurId: "gestionnaire-1",
    regionId: null,
    debutLe: new Date("2026-01-01T00:00:00.000Z"),
    finLe: null,
    revoqueeLe: null,
    ...p,
  });

  it("laisse valider tant que personne n'est désigné, et le dit dans l'historique", async () => {
    h.user = { id: "gestionnaire-1", role: "GESTIONNAIRE" };
    h.delegations = [];

    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(r.status).toBe(200);
    expect(h.validations.at(-1)).toMatchObject({ source: "terrain:DOMAINE_NON_DESIGNE" });
  });

  it("RÉSERVE le domaine aux désignés dès qu'un seul l'est", async () => {
    h.user = { id: "gestionnaire-1", role: "GESTIONNAIRE" };
    h.delegations = [delegation({ validateurId: "quelqu-un-d-autre" })];

    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(r.status).toBe(403);
    expect(r.body.motif).toBe("HORS_DELEGATION");
  });

  it("laisse passer le désigné, et l'inscrit dans l'historique", async () => {
    h.user = { id: "gestionnaire-1", role: "GESTIONNAIRE" };
    h.delegations = [delegation({ validateurId: "gestionnaire-1" })];

    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(r.status).toBe(200);
    expect(h.validations.at(-1)).toMatchObject({ source: "terrain:DELEGATION_COUVRANTE" });
  });

  /**
   * UNE SEULE DERIVATION DE LA REGION (contre-revue du lot G1, C1). La region qui decide d'une delegation est celle de toutes les
   * autres gardes : troncon, region de la saisie (observation arbitree non rattachee), ouvrage, chantier, mission. La route
   * calculait la sienne (troncon, sinon mission) : une observation non rattachee sans mission etait de region inconnue, et le
   * delegue de SA region etait refuse ; une observation rattachee a un ouvrage aussi.
   */
  it("C1 : observation NON rattachee, sans mission : la region de sa saisie (R1) decide, le delegue R1 valide", async () => {
    h.observation = { ...h.observation, tronconId: null, ouvrageId: null, chantierId: null, missionId: null, regionSaisieId: 1 };
    h.delegations = [delegation({ validateurId: "gestionnaire-1", regionId: 1 })];
    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(r.status).toBe(200);
    expect(h.validations.at(-1)).toMatchObject({ source: "terrain:DELEGATION_COUVRANTE" });
  });

  it("C1 : region de la saisie R1 et mission R2 : c'est R1 qui decide (meme ordre que le controle territorial), jamais R2", async () => {
    h.observation = { ...h.observation, tronconId: null, ouvrageId: null, chantierId: null, missionId: "m-r2", regionSaisieId: 1 };
    h.regions.mission = { "m-r2": 2 };
    h.delegations = [delegation({ validateurId: "gestionnaire-1", regionId: 2 })];
    const r2 = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(r2.status).toBe(403);
    expect(r2.body.motif).toBe("HORS_DELEGATION");
    h.delegations = [delegation({ validateurId: "gestionnaire-1", regionId: 1 })];
    expect((await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" })).status).toBe(200);
  });

  it("C1 : observation rattachee a un OUVRAGE de R3 (sans troncon) : le delegue R3 valide", async () => {
    h.observation = { ...h.observation, tronconId: null, ouvrageId: "ou-3", chantierId: null, missionId: null, regionSaisieId: null };
    h.regions.ouvrage = { "ou-3": 3 };
    h.delegations = [delegation({ validateurId: "gestionnaire-1", regionId: 3 })];
    expect((await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" })).status).toBe(200);
  });

  it("C1 : le troncon passe avant tout (rattachee depuis par un responsable) : region du troncon, pas celle de la saisie", async () => {
    h.observation = { ...h.observation, tronconId: "t-4", ouvrageId: null, chantierId: null, missionId: null, regionSaisieId: 1 };
    h.regions.troncon = { "t-4": 4 };
    h.delegations = [delegation({ validateurId: "gestionnaire-1", regionId: 1 })];
    expect((await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" })).status).toBe(403);
    h.delegations = [delegation({ validateurId: "gestionnaire-1", regionId: 4 })];
    expect((await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" })).status).toBe(200);
  });

  it("NOMME L'AUTO-VALIDATION avant la délégation", async () => {
    // La séparation des rôles n'est pas délégable : répondre « vous n'êtes pas désigné »
    // enverrait demander une délégation qui ne changerait rien.
    // L'auteur de l'observation EST le validateur : c'est le cas a defendre.
    h.user = { id: "agent-1", role: "GESTIONNAIRE" };
    h.delegations = [delegation({ validateurId: "autre" })];

    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(r.status).toBe(403);
    expect(r.body.motif).toBe("AUTO_VALIDATION");
  });
});

describe("valider un releve ET mettre a jour l'etat officiel en un geste (15/12/2026)", () => {
  it("propose ET tranche au nom du validateur (jamais au nom de l'agent), et le dit dans la reponse", async () => {
    mj.propositions.length = 0; mj.decisions.length = 0; mj.refus = null;
    h.observation = { ...h.observation, tronconId: "t-1" };
    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE", etatTroncon: "MAUVAIS" });
    expect(r.status).toBe(200);
    expect(mj.propositions).toEqual([expect.objectContaining({
      cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: "obs-1" }, auteur: { id: "gestionnaire-1", role: "GESTIONNAIRE" },
    })]);
    expect(mj.decisions).toEqual([expect.objectContaining({ demande: expect.objectContaining({ id: "maj-1", decision: "VALIDE" }), decideur: { id: "gestionnaire-1", role: "GESTIONNAIRE" } })]);
    expect(r.body.misesAJour).toEqual([{ cible: "TRONCON", valeur: "MAUVAIS", ok: true, resultat: "APPLIQUEE" }]);
  });

  it("si le circuit refuse que le validateur tranche sa propre proposition, elle reste PROPOSEE pour une autre personne", async () => {
    mj.propositions.length = 0; mj.decisions.length = 0; mj.refus = null; mj.refusTrancher = "Une autre personne doit décider.";
    h.observation = { ...h.observation, tronconId: "t-1" };
    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE", etatTroncon: "MAUVAIS" });
    expect(r.status).toBe(200);
    expect(r.body.misesAJour).toEqual([{ cible: "TRONCON", valeur: "MAUVAIS", ok: false, resultat: "PROPOSEE", message: "Une autre personne doit décider." }]);
    mj.refusTrancher = null;
  });

  it("un refus du circuit de mise a jour n'annule pas la validation du releve : il est rendu", async () => {
    mj.propositions.length = 0; mj.decisions.length = 0; mj.refus = "Constat plus ancien que l'officiel.";
    h.observation = { ...h.observation, tronconId: "t-1" };
    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE", etatTroncon: "BON" });
    expect(r.status).toBe(200);
    expect(r.body.statut).toBe("VALIDEE");
    expect(r.body.misesAJour).toEqual([{ cible: "TRONCON", valeur: "BON", ok: false, resultat: "REFUSEE", message: "Constat plus ancien que l'officiel." }]);
    expect(mj.decisions).toHaveLength(0);
    mj.refus = null;
  });

  it("sans etat donne, rien n'est propose", async () => {
    mj.propositions.length = 0;
    const r = await request(app).post("/api/v2/observations/obs-1/validate").send({ decision: "VALIDEE" });
    expect(r.status).toBe(200);
    expect(mj.propositions).toHaveLength(0);
    expect(r.body.misesAJour).toBeUndefined();
  });
});
