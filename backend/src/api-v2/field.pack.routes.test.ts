import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

/**
 * `GET /api/v2/field/pack-troncons` (lot G1) : le CONTRAT HTTP et les gardes.
 *
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 2. Le perimetre est teste dans `terrain-direct/pack.noyau.test.ts`,
 * les requetes et la non-contamination dans le banc `tests-integration/pack-troncons.integration.mts`. Ici : la cle de module
 * demandee, le role, la validation des parametres, ce que la route transmet au service et la traduction des refus.
 */

const h = vi.hoisted(() => ({
  role: "INSPECTEUR" as string,
  modules: [] as string[],
  moduleRefuse: false,
  regions: [3] as number[] | null,
  appels: [] as { compte: unknown; regions: unknown; options: Record<string, unknown> }[],
  reponse: null as unknown,
  erreur: null as unknown,
}));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { id: "u1", role: h.role };
    next();
  },
}));

vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: (cle: string) => (_r: express.Request, res: express.Response, n: express.NextFunction) => {
    h.modules.push(cle);
    if (h.moduleRefuse) { res.status(403).json({ error: "Accès à ce module non autorisé pour votre compte" }); return; }
    n();
  },
}));

vi.mock("../field/contexte.prisma", () => ({ sourcesPrisma: {} }));
vi.mock("../field/contexte", () => ({ RAYON_ACTIFS_M: 150, contexteTerrain: async () => ({}) }));
vi.mock("../territoire/territoire.lecture", () => ({ regionsVisibles: async () => h.regions }));

vi.mock("../terrain-direct/pack.service", () => {
  class ErreurPack extends Error {
    constructor(readonly status: number, readonly code: string, message: string, readonly details: Record<string, unknown> = {}) { super(message); }
  }
  return {
    ErreurPack,
    estDelaiDepasse: (e: unknown) => e instanceof Error && /statement timeout/.test(e.message),
    lirePack: async (compte: unknown, regions: unknown, options: Record<string, unknown>) => {
      h.appels.push({ compte, regions, options });
      if (h.erreur) throw h.erreur;
      return h.reponse;
    },
  };
});

import { fieldV2Router } from "./field.routes";
import { ErreurPack } from "../terrain-direct/pack.service";
import { encoderCurseur } from "../terrain-direct/pack.noyau";

function app() {
  const a = express();
  a.use("/api/v2/field", fieldV2Router);
  a.use((_err: unknown, _rq: express.Request, rs: express.Response, _n: express.NextFunction) => { rs.status(500).json({ erreur: "interne" }); });
  return a;
}

const PACK = { version: 1, empreinte: "e", troncons: [], ouvrages: [] };
const URL = "/api/v2/field/pack-troncons";

beforeEach(() => {
  h.role = "INSPECTEUR"; h.moduleRefuse = false; h.regions = [3]; h.appels.length = 0; h.modules.length = 0; h.reponse = PACK; h.erreur = null;
});

describe("gardes", () => {
  it("demande la cle de module `inspections`, pas `geoportail` : un inspecteur doit pouvoir telecharger son pack", async () => {
    await request(app()).get(URL);
    // La garde de CETTE route, et elle seule, a ete traversee.
    expect(h.modules).toEqual(["inspections"]);
  });

  it("`current-context` garde sa cle historique : ce lot ne la change pas", async () => {
    await request(app()).get("/api/v2/field/current-context?lat=9.5&lon=-13.7");
    expect(h.modules).toEqual(["geoportail"]);
  });

  it("sans le module : 403, et le service n'est pas appele", async () => {
    h.moduleRefuse = true;
    const r = await request(app()).get(URL);
    expect(r.status).toBe(403);
    expect(h.appels).toHaveLength(0);
  });

  it.each(["LECTEUR", "INVITE"])("role %s : 403, et le service n'est pas appele", async (role) => {
    h.role = role;
    const r = await request(app()).get(URL);
    expect(r.status).toBe(403);
    expect(h.appels).toHaveLength(0);
  });

  it.each(["ADMIN", "GESTIONNAIRE", "INSPECTEUR"])("role %s : accepte", async (role) => {
    h.role = role;
    const r = await request(app()).get(URL);
    expect(r.status).toBe(200);
    expect(h.appels).toHaveLength(1);
  });
});

describe("contrat HTTP", () => {
  it("rend le pack, sans cache, avec les valeurs par defaut du contrat", async () => {
    const r = await request(app()).get(URL);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(PACK);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(h.appels[0].compte).toMatchObject({ id: "u1", role: "INSPECTEUR" });
    // Le perimetre du compte est relu a chaque requete et transmis tel quel : la route ne le deduit pas des parametres.
    expect(h.appels[0].regions).toEqual([3]);
    expect(h.appels[0].options).toEqual({ regionId: undefined, missionId: undefined, corridorKm: 5, reseau: "reference", toleranceM: 5, limite: 500, apres: undefined, resume: false });
  });

  it("transmet les parametres demandes, et decode le curseur", async () => {
    const mission = "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11";
    const r = await request(app()).get(`${URL}?regionId=3&missionId=${mission}&corridorKm=2.5&reseau=tout&toleranceM=10&limite=200&curseur=${encoderCurseur("troncon-41")}&resume=1`);
    expect(r.status).toBe(200);
    expect(h.appels[0].options).toEqual({ regionId: 3, missionId: mission, corridorKm: 2.5, reseau: "tout", toleranceM: 10, limite: 200, apres: "troncon-41", resume: true });
  });

  it.each([
    ["regionId=abc"], ["regionId=0"], ["missionId=pas-un-uuid"], ["corridorKm=0.1"], ["corridorKm=50"], ["reseau=public"],
    ["toleranceM=-1"], ["toleranceM=500"], ["limite=5"], ["limite=100000"], ["resume=oui"], ["curseur=%21%21"], ["inconnu=1"],
  ])("parametre invalide (%s) : 400 PARAMETRES_INVALIDES, sans appel du service", async (q) => {
    const r = await request(app()).get(`${URL}?${q}`);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("PARAMETRES_INVALIDES");
    expect(h.appels).toHaveLength(0);
  });

  it.each([
    [new ErreurPack(400, "PERIMETRE_REQUIS", "Choisissez une région ou une mission."), 400, "PERIMETRE_REQUIS"],
    [new ErreurPack(403, "HORS_PERIMETRE", "Cette région est hors de votre périmètre."), 403, "HORS_PERIMETRE"],
    [new ErreurPack(404, "INTROUVABLE", "Ressource introuvable."), 404, "INTROUVABLE"],
    [new ErreurPack(422, "CORRIDOR_INDEFINI", "Cette mission n'a ni itinéraire ni région."), 422, "CORRIDOR_INDEFINI"],
  ])("refus du service rendu avec son statut et son code", async (erreur, statut, code) => {
    h.erreur = erreur;
    const r = await request(app()).get(`${URL}?regionId=3`);
    expect(r.status).toBe(statut);
    expect(r.body).toMatchObject({ code, error: (erreur as Error).message });
  });

  it("pack trop grand : 422 avec le nombre de troncons et le plafond", async () => {
    h.erreur = new ErreurPack(422, "PACK_TROP_GRAND", "Trop de tronçons.", { troncons: 91_000, plafond: 80_000 });
    const r = await request(app()).get(`${URL}?regionId=3&reseau=tout`);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({ code: "PACK_TROP_GRAND", troncons: 91_000, plafond: 80_000 });
  });

  it("delai de base depasse : 504 PACK_TROP_LONG, jamais un 500", async () => {
    h.erreur = new Error("canceling statement due to statement timeout");
    const r = await request(app()).get(`${URL}?regionId=3`);
    expect(r.status).toBe(504);
    expect(r.body.code).toBe("PACK_TROP_LONG");
  });

  it("toute autre erreur suit le gestionnaire d'erreurs commun", async () => {
    h.erreur = new Error("panne");
    const r = await request(app()).get(`${URL}?regionId=3`);
    expect(r.status).toBe(500);
  });
});
