import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { Prisma } from "@prisma/client";

/**
 * Lot 2 « Dossiers 360 » : routes de lecture ajoutees pour les fiches (§6 du cahier).
 * Ce que ces tests defendent :
 *   - GET /activites/:id : module `chantiers` exige, perimetre regional du CHANTIER porteur (404 uniforme),
 *     historique de validation servi, AUCUN champ financier dans les select, pieces declarees non disponibles ;
 *   - GET /ouvrages/:id/ordres-travaux : module `ordres-travaux` exige, perimetre regional du MODULE dans le where
 *     (un OT sans region est invisible d'un compte regional), AUCUN champ financier (coutEstimeGnf, coutReelGnf,
 *     entreprise ne sont JAMAIS lus), troncature dite ;
 *   - GET /carte/projets/:id : sections RETIREES listees avec leur motif, jamais confondues avec les en vigueur.
 */

const h = vi.hoisted(() => ({
  compte: { id: "u1", role: "GESTIONNAIRE" },
  modules: null as Set<string> | null,
  regions: null as number[] | null,
  sql: [] as { texte: string; valeurs: unknown[] }[],
  selects: [] as unknown[],
  wheres: [] as unknown[],
  activite: null as Record<string, unknown> | null,
  validations: [] as Record<string, unknown>[],
  ouvrage: null as Record<string, unknown> | null,
  ordres: [] as Record<string, unknown>[],
  chantier: null as Record<string, unknown> | null,
  activitesChantier: [] as Record<string, unknown>[],
  lignesSections: [] as Record<string, unknown>[],
  lignesSectionsRetirees: [] as Record<string, unknown>[],
  emprise: [] as { geometrie: string | null }[],
  inventaire: [] as Record<string, unknown>[],
  ouvragesProjet: [] as Record<string, unknown>[],
}));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _r: express.Response, n: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { ...h.compte };
    n();
  },
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: (cle: string) => (_req: express.Request, res: express.Response, n: express.NextFunction) =>
    h.modules === null || h.modules.has(cle) ? n() : res.status(403).json({ message: "Module non autorisé" }),
}));
vi.mock("../lib/access", () => ({
  moduleAutorise: (m: Set<string> | null, cle: string) => m === null || m.has(cle),
  modulesAutorisesDe: vi.fn(async () => h.modules),
}));
vi.mock("../territoire/territoire.lecture", () => ({ regionsVisibles: vi.fn(async () => h.regions) }));
vi.mock("../lib/prisma", () => {
  const lireSql = (strings: TemplateStringsArray, ...valeurs: unknown[]) => {
    const s = Prisma.sql(strings, ...valeurs);
    h.sql.push({ texte: s.sql, valeurs: s.values });
    return s.sql;
  };
  return {
    prisma: {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...valeurs: unknown[]) => {
        const t = lireSql(strings, ...valeurs);
        // Fiche de section : la requete des RETIREES porte « "retireLe" IS NOT NULL » ; celle des en vigueur, « IS NULL ».
        if (t.includes('"retireLe" IS NOT NULL')) return h.lignesSectionsRetirees;
        if (t.includes("AS repere")) return h.lignesSections;
        if (t.includes("FROM chantiers WHERE id")) return h.emprise;
        if (t.includes("reseau_national_sections")) return h.inventaire;
        if (t.includes('"tronconId" IN (')) return h.ouvragesProjet;
        return [];
      }),
      chantier: {
        findFirst: vi.fn(async (args: { where: { id?: string; regionId?: { in: number[] } }; select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          const c = h.chantier;
          if (!c || c.id !== args.where.id) return null;
          if (args.where.regionId && !args.where.regionId.in.includes(c.regionId as number)) return null;
          return c;
        }),
      },
      activiteChantier: {
        findFirst: vi.fn(async (args: { where: { chantier?: { deletedAt?: unknown; regionId?: { in: number[] } } }; select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          const a = h.activite;
          if (!a) return null;
          const c = a.chantier as { deletedAt?: unknown; regionId?: number } | undefined;
          if (args.where.chantier && args.where.chantier.deletedAt === null && c?.deletedAt) return null;
          if (args.where.chantier?.regionId && !args.where.chantier.regionId.in.includes(c?.regionId ?? -1)) return null;
          return a;
        }),
        findMany: vi.fn(async (args: { select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          return h.activitesChantier;
        }),
      },
      validation: {
        findMany: vi.fn(async (args: { select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          return h.validations;
        }),
      },
      ouvrage: {
        findFirst: vi.fn(async (args: { where: { id: string }; select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          const o = h.ouvrage;
          if (!o || o.id !== args.where.id) return null;
          return o;
        }),
      },
      ordreTravaux: {
        findMany: vi.fn(async (args: { where?: Record<string, unknown>; select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          h.wheres.push(args.where ?? {});
          return h.ordres;
        }),
      },
      chantierSection: { groupBy: vi.fn(async () => [{ chantierId: "c1", _count: { _all: 1 } }]) },
      portion: { findUnique: vi.fn(async () => null) },
    },
  };
});

import { roadprogressCarteV2Router } from "./roadprogress-carte.routes";
import { errorHandler } from "../middleware/error.middleware";

const app = express();
app.use(express.json());
app.use("/api/v2/roadprogress", roadprogressCarteV2Router);
app.use(errorHandler);

const LIGNE = { type: "LineString", coordinates: [[-13.6, 9.64], [-13.59, 9.64]] };
const FINANCIER = /entreprise|bailleur|montant|numContrat|coutEstime|coutReel|coutRehab|"observations"/i;

/** Activite portee par le chantier c1 (region 3), catalogue Terrassement, validee. */
const activite = {
  id: "a1", chantierId: "c1", sectionId: "s1", debutLe: new Date("2026-03-05T00:00:00Z"), finLe: new Date("2026-03-20T00:00:00Z"),
  source: "Rapport de mission", notes: "Terrassement de la plateforme", statutValidation: "VALIDE", version: 2,
  createdAt: new Date("2026-03-21T00:00:00Z"),
  catalogue: { code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3 },
  constatePar: { nomComplet: "Agent synthétique" },
  chantier: { id: "c1", intitule: "Reconstruction de la RN1 Coyah - Kindia (section 2)", statut: "EN_COURS", regionId: 3, deletedAt: null },
  section: {
    id: "s1", debutM: 200, finM: 800, retireLe: null,
    troncon: { id: "t1", code: "RN1-02", nom: "Coyah - Kindia" },
  },
};

const ligneSection = (id: string, extra: Record<string, unknown> = {}) => ({
  id, chantierId: "c1", tronconId: "t1", portionId: null, debutM: null, finM: null, commentaire: null,
  creeLe: new Date("2026-12-15T00:00:00Z"), retireLe: null, motifRetrait: null,
  tronconCode: "RN1-02", tronconNom: "Coyah - Kindia", tronconAvecTrace: true, traceValide: true,
  portionAvecGeom: false, portionRemplacee: false, longueurTraceM: 1097, longueurM: 1097,
  geometrie: JSON.stringify(LIGNE), repere: JSON.stringify({ type: "Point", coordinates: [-13.595, 9.64] }), ...extra,
});

beforeEach(() => {
  h.compte = { id: "u1", role: "GESTIONNAIRE" };
  h.modules = null;
  h.regions = null;
  h.sql = [];
  h.selects = [];
  h.wheres = [];
  h.activite = { ...activite };
  h.validations = [
    { id: "v1", statutAvant: null, statutApres: "VALIDE", decideA: new Date("2026-03-22T00:00:00Z"), commentaire: null, source: "roadprogress:delegation", decidePar: { nomComplet: "Validateur synthétique" } },
    { id: "v2", statutAvant: "VALIDE", statutApres: "A_CORRIGER", decideA: new Date("2026-04-02T00:00:00Z"), commentaire: "Préciser les bornes", source: "roadprogress:gouvernance", decidePar: { nomComplet: "Validateur synthétique" } },
  ];
  h.ouvrage = { id: "o1", nom: "Pont de Kolente" };
  h.ordres = [{ id: "ot1", numero: "OT-2026-001", titre: "Réfection de la tablier", typeIntervention: "REHABILITATION", statut: "EN_COURS", priorite: "HAUTE", dateEcheance: new Date("2026-06-01T00:00:00Z"), dateDebutReel: new Date("2026-03-01T00:00:00Z"), dateFinReelle: null, createdAt: new Date("2026-02-20T00:00:00Z") }];
  h.chantier = {
    id: "c1", intitule: "Reconstruction de la RN1 Coyah - Kindia (section 2)", regionId: 3, tronconId: "t1", pkDebut: 10, pkFin: 25,
    avancementPct: 40, statut: "EN_COURS", statutLocalisation: "NONE", statutValidation: null, dateDebutPrevue: null, dateFinPrevue: null,
    dateDebutReelle: null, dateFinReelle: null, referenceReseauNational: "RN1#2", updatedAt: new Date("2026-12-10T00:00:00Z"),
    region: { id: 3, nom: "Kindia" },
  };
  h.activitesChantier = [];
  h.lignesSections = [ligneSection("s1")];
  h.lignesSectionsRetirees = [
    ligneSection("s9", { retireLe: new Date("2026-11-30T00:00:00Z"), motifRetrait: "Section fusionnée avec la section suivante", geometrie: null, repere: null, longueurM: null }),
  ];
  h.emprise = [{ geometrie: null }];
  h.inventaire = [];
  h.ouvragesProjet = [];
});

describe("GET /activites/:id (fiche activite, §6.4)", () => {
  it("exige le module chantiers", async () => {
    h.modules = new Set(["troncons"]);
    expect((await request(app).get("/api/v2/roadprogress/activites/a1")).status).toBe(403);
  });

  it("404 uniforme pour un identifiant inconnu et hors du perimetre regional du chantier porteur", async () => {
    h.activite = null;
    const inconnu = await request(app).get("/api/v2/roadprogress/activites/zz");
    h.regions = [9];
    const hors = await request(app).get("/api/v2/roadprogress/activites/a1");
    expect(inconnu.status).toBe(404);
    expect(hors.status).toBe(404);
    expect(hors.body).toEqual(inconnu.body);
  });

  it("sert le detail, le contexte chantier/section et l'historique de validation, sans aucun champ financier", async () => {
    const r = await request(app).get("/api/v2/roadprogress/activites/a1");
    expect(r.status).toBe(200);
    expect(r.body.activite).toMatchObject({ id: "a1", code: "TERRASSEMENT", libelle: "Terrassement", statutValidation: "VALIDE", version: 2, auteur: "Agent synthétique" });
    expect(r.body.chantier).toMatchObject({ id: "c1", intitule: /RN1 Coyah/ });
    expect(r.body.section).toMatchObject({ id: "s1", troncon: { code: "RN1-02" } });
    expect(r.body.validations).toHaveLength(2);
    expect(r.body.validations[0]).toMatchObject({ statutApres: "VALIDE", decidePar: "Validateur synthétique", source: "roadprogress:delegation" });
    expect(r.body.validations[1].commentaire).toBe("Préciser les bornes");
    expect(r.body.pieces).toMatchObject({ disponible: false });
    for (const s of h.selects) expect(JSON.stringify(s)).not.toMatch(FINANCIER);
  });

  it("une activite portee par un chantier archive est introuvable", async () => {
    h.activite = { ...activite, chantier: { ...activite.chantier, deletedAt: new Date("2026-12-01T00:00:00Z") } };
    expect((await request(app).get("/api/v2/roadprogress/activites/a1")).status).toBe(404);
  });
});

describe("GET /ouvrages/:id/ordres-travaux (§6.3 interventions associees)", () => {
  it("exige le module ordres-travaux", async () => {
    h.modules = new Set(["chantiers"]);
    expect((await request(app).get("/api/v2/roadprogress/ouvrages/o1/ordres-travaux")).status).toBe(403);
  });

  it("404 uniforme pour un ouvrage inconnu", async () => {
    h.ouvrage = null;
    expect((await request(app).get("/api/v2/roadprogress/ouvrages/zz/ordres-travaux")).status).toBe(404);
  });

  it("filtre par la region du MODULE (un OT sans region est invisible d'un compte regional) et ne lit aucun champ financier", async () => {
    h.regions = [3];
    const r = await request(app).get("/api/v2/roadprogress/ouvrages/o1/ordres-travaux");
    expect(r.status).toBe(200);
    expect(r.body.ouvrage).toMatchObject({ id: "o1", nom: "Pont de Kolente" });
    expect(r.body.ordres[0]).toMatchObject({ numero: "OT-2026-001", statut: "EN_COURS" });
    expect(r.body.tronque).toBe(false);
    for (const w of h.wheres) {
      expect((w as { regionId?: { in: number[] } }).regionId).toEqual({ in: [3] });
    }
    for (const s of h.selects) expect(JSON.stringify(s)).not.toMatch(FINANCIER);
  });

  it("compte national : aucun filtre de region, ordres plafonnes et troncature dite", async () => {
    h.ordres = Array.from({ length: 60 }, (_, i) => ({
      id: `ot${i}`, numero: `OT-${i}`, titre: `Intervention ${i}`, typeIntervention: "ENTRETIEN", statut: "TERMINE",
      priorite: "NORMALE", dateEcheance: null, dateDebutReel: null, dateFinReelle: null, createdAt: new Date(2026, 0, i + 1),
    }));
    const r = await request(app).get("/api/v2/roadprogress/ouvrages/o1/ordres-travaux");
    expect(r.body.ordres).toHaveLength(50);
    expect(r.body.tronque).toBe(true);
  });
});

describe("GET /carte/projets/:id : sections retirees du dossier (§6.1)", () => {
  it("liste les sections retirees avec leur date et leur motif, sans les confondre avec les en vigueur, et sert la fraicheur du projet", async () => {
    const r = await request(app).get("/api/v2/roadprogress/carte/projets/c1");
    expect(r.status).toBe(200);
    expect(r.body.sections.map((s: { id: string }) => s.id)).toEqual(["s1"]);
    expect(r.body.sectionsRetirees).toHaveLength(1);
    expect(r.body.sectionsRetirees[0]).toMatchObject({ id: "s9", retireLe: new Date("2026-11-30T00:00:00Z").toISOString(), motifRetrait: "Section fusionnée avec la section suivante" });
    expect(r.body.sectionsRetirees[0].geometrie).toBeNull();
    expect(r.body.comptes).toMatchObject({ sections: 1, sectionsRetirees: 1 });
    expect(r.body.tronque.sectionsRetirees).toBe(false);
    expect(r.body.projet.updatedAt).toBe(new Date("2026-12-10T00:00:00Z").toISOString());
    // La requete des retirees est distincte de celle des en vigueur.
    expect(h.sql.filter((x) => x.texte.includes("AS repere")).length).toBe(2);
  });

  it("aucune section retiree inventee : une ligne sans retrait n'entre jamais dans la liste", async () => {
    h.lignesSectionsRetirees = [ligneSection("sx", { retireLe: null })];
    const r = await request(app).get("/api/v2/roadprogress/carte/projets/c1");
    expect(r.body.sectionsRetirees).toHaveLength(0);
    expect(r.body.comptes.sectionsRetirees).toBe(0);
  });
});
