import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { Prisma } from "@prisma/client";

/**
 * Routes de la carte RoadProgress (Lot 2, docs/roadprogress/CONTRAT-LOT-02.md). Ce que ces tests defendent :
 *   - AUCUN CHAMP FINANCIER : ni le SQL brut ni les `select` Prisma ne nomment entreprise, bailleur, montant ou contrat ;
 *   - LES DROITS DU MODULE SOURCE : module `chantiers` pour sections et activites, `troncons` pour la provenance « inventaire » ;
 *   - LE PERIMETRE REGIONAL dans la requete elle-meme, et le 404 uniforme hors perimetre ;
 *   - LES BORNES : limite plafonnee, troncature dite ; les filtres invalides refuses.
 * Le SQL est execute pour de vrai par le banc tests-integration/roadprogress-carte.integration.mts.
 */

const h = vi.hoisted(() => ({
  compte: { id: "u1", role: "GESTIONNAIRE" },
  modules: null as Set<string> | null,
  regions: null as number[] | null,
  sql: [] as { texte: string; valeurs: unknown[] }[],
  selects: [] as unknown[],
  lignesProjets: [] as Record<string, unknown>[],
  lignesSections: [] as Record<string, unknown>[],
  chantier: null as Record<string, unknown> | null,
  activites: [] as Record<string, unknown>[],
  ouvrages: [] as Record<string, unknown>[],
  inventaire: [] as Record<string, unknown>[],
  lignesReferentiel: [] as Record<string, unknown>[],
  compteReferentiel: { total: 0, sansTrace: 0, majLe: null as Date | null },
  prefectures: [] as { prefecture: string }[],
  lignesOuvragesReferentiel: [] as Record<string, unknown>[],
  compteOuvrages: { total: 0, sansLocalisation: 0, majLe: null as Date | null },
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
        if (t.includes("reseau_national_sections")) return h.inventaire;
        // Couche ouvrages du referentiel (Lot 1) : ligne detaillee avec ST_AsGeoJSON(o."geomLigne"...), puis son compte.
        if (t.includes('ST_AsGeoJSON(o."geomLigne"')) return h.lignesOuvragesReferentiel;
        if (t.includes('count(*) FILTER (WHERE o.geom IS NULL')) return [h.compteOuvrages];
        // Couche referentiel routier (Lot 1) : page, compte et liste des prefectures.
        if (t.includes("SELECT DISTINCT t.prefecture")) return h.prefectures;
        if (t.includes('count(*) FILTER (WHERE t.geom IS NULL')) return [h.compteReferentiel];
        if (t.includes("ST_SimplifyPreserveTopology(t.geom")) return h.lignesReferentiel;
        // Ouvrages d'un projet : la requete designe les troncons du chantier.
        if (t.includes('"tronconId" IN (')) return h.ouvrages;
        if (t.includes('count(*)::int AS total')) return [{ total: h.lignesProjets.length, nonLocalises: h.lignesProjets.filter((l) => !l.geometrie).length }];
        if (t.includes('"methodeEmprise"')) return h.lignesProjets;
        if (t.includes("AS repere")) return h.lignesSections;
        if (t.includes("FROM chantiers WHERE id")) return [{ geometrie: null }];
        return [];
      }),
      chantier: {
        findFirst: vi.fn(async (args: { where: { id: string; regionId?: { in: number[] } }; select: unknown }) => {
          h.selects.push(args.select);
          const c = h.chantier;
          if (!c || c.id !== args.where.id) return null;
          if (args.where.regionId && !args.where.regionId.in.includes(c.regionId as number)) return null;
          return c;
        }),
      },
      activiteChantier: {
        groupBy: vi.fn(async () => [{ chantierId: "c1", statutValidation: "VALIDE", _count: { _all: 2 } }, { chantierId: "c1", statutValidation: "A_VALIDER", _count: { _all: 1 } }]),
        findMany: vi.fn(async (args: { select: unknown; where: { sectionId?: string } }) => {
          h.selects.push(args.select);
          return args.where.sectionId ? h.activites.filter((a) => a.sectionId === args.where.sectionId) : h.activites;
        }),
      },
      chantierSection: { groupBy: vi.fn(async () => [{ chantierId: "c1", _count: { _all: 1 } }]) },
      portion: { findUnique: vi.fn(async () => null) },
      catalogueActiviteTravaux: { findMany: vi.fn(async () => [{ code: "TERRASSEMENT", libelle: "Terrassement", description: null, ordre: 3, actif: true }]) },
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
const chantier = {
  id: "c1", intitule: "Reconstruction de la RN1 Coyah - Kindia (section 2)", regionId: 3, tronconId: "t1", pkDebut: 10, pkFin: 25,
  avancementPct: 40, statut: "EN_COURS", statutLocalisation: "NONE", statutValidation: null, dateDebutPrevue: null, dateFinPrevue: null,
  dateDebutReelle: null, dateFinReelle: null, referenceReseauNational: "RN1#2", region: { id: 3, nom: "Kindia" },
};
const section = (id: string, extra: Record<string, unknown> = {}) => ({
  id, chantierId: "c1", tronconId: "t1", portionId: null, debutM: null, finM: null, commentaire: null, creeLe: new Date("2026-12-15T00:00:00Z"),
  retireLe: null, motifRetrait: null, tronconCode: "RN1-02", tronconNom: "Coyah - Kindia", tronconAvecTrace: true, traceValide: true,
  portionAvecGeom: false, portionRemplacee: false, longueurTraceM: 1097, longueurM: 1097, geometrie: JSON.stringify(LIGNE),
  repere: JSON.stringify({ type: "Point", coordinates: [-13.595, 9.64] }), ...extra,
});
const activite = (id: string, sectionId: string | null, statut: string, debut: string | null) => ({
  id, chantierId: "c1", sectionId, debutLe: debut ? new Date(debut) : null, finLe: null, source: "Rapport de mission", notes: null,
  statutValidation: statut, createdAt: new Date("2026-12-01T00:00:00Z"),
  catalogue: { code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3 }, constatePar: { nomComplet: "Agent synthétique" },
});

const FINANCIER = /entreprise|bailleur|montant|numContrat|"observations"/i;

beforeEach(() => {
  h.compte = { id: "u1", role: "GESTIONNAIRE" };
  h.modules = null;
  h.regions = null;
  h.sql = [];
  h.selects = [];
  h.lignesProjets = [
    { id: "c1", intitule: chantier.intitule, statut: "EN_COURS", regionId: 3, region: "Kindia", referenceReseauNational: "RN1#2", pkDebut: 10, pkFin: 25, methodeEmprise: "SECTIONS", geometrie: JSON.stringify(LIGNE) },
    { id: "c2", intitule: "Chantier sans emprise", statut: "PLANIFIE", regionId: 3, region: "Kindia", referenceReseauNational: null, pkDebut: null, pkFin: null, methodeEmprise: null, geometrie: null },
  ];
  h.lignesSections = [section("s1"), section("s2", { tronconAvecTrace: false, traceValide: false, geometrie: null, repere: null, longueurM: null, longueurTraceM: null })];
  h.chantier = { ...chantier };
  h.activites = [activite("a1", "s1", "VALIDE", "2026-03-05T00:00:00Z"), activite("a2", "s1", "A_VALIDER", null), activite("a3", null, "A_CORRIGER", "2026-04-01T00:00:00Z")];
  h.ouvrages = [{ id: "o1", nom: "Pont de Kolente", type: "PONT", etat: "BON", pk: 12.4, code: "OA-1", tronconId: "t1", tronconCode: "RN1-02", lat: 9.64, lon: -13.59, ligne: null, repris: false, derniereInspectionDate: null }];
  h.inventaire = [{ sectionId: "rns1", situation: "RECONSTRUCTION_EN_COURS", situationMotif: null, mention: "Travaux en cours", dateReference: new Date("2026-12-01"), source: "RESEAU ROUTIER NATIONAL.xls" }];
  h.lignesReferentiel = [
    { id: "t1", code: "RN1-01", nom: "Kolenté - Coyah", classe: "RN", regionId: 3, region: "Kindia", prefecture: "Coyah", longueurKm: 42, sourceType: "IMPORT_CODE_PATTERN", sourceDetectedAt: new Date("2026-09-01T00:00:00Z"), geometrie: JSON.stringify(LIGNE) },
    { id: "t2", code: "RR2-05", nom: "Route régionale sans tracé", classe: "RR", regionId: 3, region: "Kindia", prefecture: null, longueurKm: 12, sourceType: null, sourceDetectedAt: null, geometrie: null },
  ];
  h.compteReferentiel = { total: 2, sansTrace: 1, majLe: new Date("2026-12-10T00:00:00Z") };
  h.prefectures = [{ prefecture: "Coyah" }, { prefecture: "Kindia" }];
  h.lignesOuvragesReferentiel = [
    { id: "o1", nom: "Pont de Kolente", type: "PONT", etat: "BON", pk: 12.4, code: "OA-1", tronconId: "t1", tronconCode: "RN1-01", region: "Kindia", lat: 9.64, lon: -13.59, ligne: null, sourceType: null, sourceDetectedAt: null, repris: false, derniereInspectionDate: null },
    { id: "o2", nom: "Buse non localisée", type: "BUSE", etat: "NON_EVALUE", pk: null, code: null, tronconId: null, tronconCode: null, region: "Kindia", lat: null, lon: null, ligne: null, sourceType: "IMPORT_CODE_PATTERN", sourceDetectedAt: null, repris: true, derniereInspectionDate: null },
  ];
  h.compteOuvrages = { total: 2, sansLocalisation: 1, majLe: new Date("2026-12-08T00:00:00Z") };
});

describe("aucun champ financier", () => {
  it("le SQL brut et les select Prisma de toutes les routes n'en nomment aucun", async () => {
    await request(app).get("/api/v2/roadprogress/carte/projets").expect(200);
    await request(app).get("/api/v2/roadprogress/carte/projets/c1").expect(200);
    await request(app).get("/api/v2/roadprogress/carte/projets/c1/ouvrages").expect(200);
    await request(app).get("/api/v2/roadprogress/sections/s1").expect(200);
    expect(h.sql.length).toBeGreaterThan(5);
    for (const q of h.sql) expect(q.texte).not.toMatch(FINANCIER);
    for (const s of h.selects) expect(JSON.stringify(s)).not.toMatch(FINANCIER);
  });
});

describe("GET /carte/projets", () => {
  it("sert l'emprise, sa methode, le resume par etat et compte les non localises sans les placer", async () => {
    const r = await request(app).get("/api/v2/roadprogress/carte/projets");
    expect(r.status).toBe(200);
    expect(r.body.projets[0]).toMatchObject({ id: "c1", methodeEmprise: "SECTIONS", sectionsEnVigueur: 1, etatsActivites: { VALIDE: 2, A_VALIDER: 1, A_CORRIGER: 0, REJETE: 0 } });
    expect(r.body.projets[0].geometrie.type).toBe("LineString");
    expect(r.body.projets[1].geometrie).toBeNull();
    expect(r.body.nonLocalises).toBe(1);
    expect(r.body.tronque).toBe(false);
  });

  it("exige le module chantiers", async () => {
    h.modules = new Set(["troncons", "geoportail"]);
    expect((await request(app).get("/api/v2/roadprogress/carte/projets")).status).toBe(403);
  });

  it("le perimetre regional est dans la requete", async () => {
    h.regions = [3, 5];
    await request(app).get("/api/v2/roadprogress/carte/projets").expect(200);
    const q = h.sql.find((x) => x.texte.includes('"methodeEmprise"'))!;
    expect(q.texte).toContain(`c."regionId" IN (?,?)`);
    expect(q.valeurs).toEqual(expect.arrayContaining([3, 5]));
    h.regions = [];
    await request(app).get("/api/v2/roadprogress/carte/projets").expect(200);
    expect(h.sql.at(-2)!.texte).toContain("AND FALSE");
  });

  it("borne la limite a 500 et dit la troncature", async () => {
    expect((await request(app).get("/api/v2/roadprogress/carte/projets?limite=501")).status).toBe(400);
    const r = await request(app).get("/api/v2/roadprogress/carte/projets?limite=1");
    expect(r.body.projets).toHaveLength(1);
    expect(r.body.tronque).toBe(true);
    expect(h.sql.find((x) => x.texte.includes('"methodeEmprise"'))!.valeurs).toContain(2); // LIMIT limite + 1
  });

  it("filtre par activite, statut et periode dans le SQL ; refuse les valeurs invalides", async () => {
    await request(app).get("/api/v2/roadprogress/carte/projets?activite=TERRASSEMENT&statutValidation=VALIDE&du=2026-01-01&au=2026-12-31").expect(200);
    const q = h.sql.find((x) => x.texte.includes('"methodeEmprise"'))!;
    expect(q.texte).toContain("EXISTS (SELECT 1 FROM activites_chantier a");
    expect(q.valeurs).toEqual(expect.arrayContaining(["TERRASSEMENT", "VALIDE"]));
    expect((await request(app).get("/api/v2/roadprogress/carte/projets?statutValidation=EN_COURS")).status).toBe(400);
    expect((await request(app).get("/api/v2/roadprogress/carte/projets?activite=drop table")).status).toBe(400);
    expect((await request(app).get("/api/v2/roadprogress/carte/projets?du=2026-05-01&au=2026-01-01")).status).toBe(422);
    expect((await request(app).get("/api/v2/roadprogress/carte/projets?inconnu=1")).status).toBe(400);
  });
});

describe("GET /carte/projets/:id", () => {
  it("sert les sections avec methode, celles sans trace listees avec leur motif, les activites hors section, sans fusion d'etats", async () => {
    const r = await request(app).get("/api/v2/roadprogress/carte/projets/c1");
    expect(r.status).toBe(200);
    const [s1, s2] = r.body.sections;
    expect(s1).toMatchObject({ methode: "TRONCON_ENTIER", etats: { VALIDE: 1, A_VALIDER: 1 }, activitesDocumentees: 2 });
    expect(s1.activites.map((a: { id: string }) => a.id)).toEqual(["a1", "a2"]);
    expect(s2.geometrie).toBeNull();
    expect(s2.sansGeometrie).toMatch(/pas de tracé/);
    expect(r.body.activitesHorsSection.map((a: { id: string }) => a.id)).toEqual(["a3"]);
    expect(r.body.comptes).toMatchObject({ sections: 2, sectionsSansGeometrie: 1, activitesDocumentees: 3 });
    expect(r.body.projet.avancementSaisi).toBe(40);
    expect(r.body.projet).not.toHaveProperty("avancementPct");
  });

  it("filtre de periode : l'activite non datee est ecartee et comptee", async () => {
    const r = await request(app).get("/api/v2/roadprogress/carte/projets/c1?du=2026-01-01&au=2026-12-31");
    expect(r.body.sections[0].activites.map((a: { id: string }) => a.id)).toEqual(["a1"]);
    expect(r.body.sections[0].activitesDocumentees).toBe(2);
    expect(r.body.comptes.activitesNonDateesEcartees).toBe(1);
  });

  it("provenance inventaire : servie avec le module troncons, null sans lui", async () => {
    let r = await request(app).get("/api/v2/roadprogress/carte/projets/c1");
    expect(r.body.provenance.inventaire).toMatchObject({ reference: "RN1#2", situation: "RECONSTRUCTION_EN_COURS" });
    const q = h.sql.find((x) => x.texte.includes("reseau_national_sections"))!;
    expect(q.valeurs).toEqual(["RN1", 2]);
    h.modules = new Set(["chantiers"]);
    h.sql = [];
    r = await request(app).get("/api/v2/roadprogress/carte/projets/c1");
    expect(r.body.provenance.inventaire).toBeNull();
    expect(h.sql.some((x) => x.texte.includes("reseau_national_sections"))).toBe(false);
  });

  it("404 uniforme hors perimetre et pour un identifiant inconnu", async () => {
    h.regions = [9];
    const hors = await request(app).get("/api/v2/roadprogress/carte/projets/c1");
    h.regions = null;
    const inconnu = await request(app).get("/api/v2/roadprogress/carte/projets/zz");
    expect(hors.status).toBe(404);
    expect(hors.body).toEqual(inconnu.body);
  });
});

describe("GET /carte/projets/:id/ouvrages", () => {
  it("sert la regle de rattachement avec la reponse, et seulement pour un projet visible", async () => {
    const r = await request(app).get("/api/v2/roadprogress/carte/projets/c1/ouvrages");
    expect(r.body.methode).toMatch(/ne dit pas que l'ouvrage est dans l'emprise/);
    expect(r.body.ouvrages[0]).toMatchObject({ id: "o1", localise: true });
    h.regions = [9];
    expect((await request(app).get("/api/v2/roadprogress/carte/projets/c1/ouvrages")).status).toBe(404);
  });
});

describe("GET /sections/:id", () => {
  it("fiche de consultation : section, chantier, activites et resume ; 404 hors perimetre", async () => {
    const r = await request(app).get("/api/v2/roadprogress/sections/s1");
    expect(r.status).toBe(200);
    expect(r.body.section).toMatchObject({ id: "s1", methodeLibelle: "Tronçon entier" });
    expect(r.body.chantier.intitule).toBe(chantier.intitule);
    expect(r.body.etats).toMatchObject({ VALIDE: 1, A_VALIDER: 1 });
    expect(r.body.activites[0].auteur).toBe("Agent synthétique");
    h.regions = [9];
    expect((await request(app).get("/api/v2/roadprogress/sections/s1")).status).toBe(404);
  });
  it("exige le module chantiers", async () => {
    h.modules = new Set(["troncons"]);
    expect((await request(app).get("/api/v2/roadprogress/sections/s1")).status).toBe(403);
  });
});

describe("GET /catalogue-activites", () => {
  it("ouvert a tout compte authentifie", async () => {
    h.modules = new Set();
    const r = await request(app).get("/api/v2/roadprogress/catalogue-activites");
    expect(r.status).toBe(200);
    expect(r.body.activites[0].code).toBe("TERRASSEMENT");
  });
});

// ============================ Lot 1 : couches de reference ============================

describe("GET /carte/referentiel (Lot 1)", () => {
  it("sert la couche avec sa provenance, sa date de reference, ses prefectures et compte les troncons sans trace", async () => {
    const r = await request(app).get("/api/v2/roadprogress/carte/referentiel?zoom=9");
    expect(r.status).toBe(200);
    expect(r.body.provenance).toMatch(/Référentiel routier/);
    expect(r.body.dateReference).toBe(new Date("2026-12-10T00:00:00Z").toISOString());
    expect(r.body.troncons[0]).toMatchObject({ id: "t1", code: "RN1-01", classe: "RN", prefecture: "Coyah" });
    expect(r.body.troncons[0].geometrie.type).toBe("LineString");
    expect(r.body.troncons[1].geometrie).toBeNull();
    expect(r.body.total).toBe(2);
    expect(r.body.sansTrace).toBe(1);
    expect(r.body.tronque).toBe(false);
    expect(r.body.prefectures).toEqual(["Coyah", "Kindia"]);
  });

  it("ouvert a tout compte authentifie (regle du module source Troncons), mais le perimetre regional est dans CHAQUE requete", async () => {
    h.modules = new Set();
    await request(app).get("/api/v2/roadprogress/carte/referentiel").expect(200);
    h.regions = [3, 5];
    h.sql = [];
    await request(app).get("/api/v2/roadprogress/carte/referentiel").expect(200);
    const page = h.sql.find((x) => x.texte.includes("ST_SimplifyPreserveTopology(t.geom"))!;
    expect(page.texte).toContain(`t."regionId" IN (?,?)`);
    const compte = h.sql.find((x) => x.texte.includes("count(*) FILTER (WHERE t.geom IS NULL"))!;
    expect(compte.texte).toContain(`t."regionId" IN (?,?)`);
    const prefectures = h.sql.find((x) => x.texte.includes("SELECT DISTINCT t.prefecture"))!;
    expect(prefectures.texte).toContain(`t."regionId" IN (?,?)`);
    h.regions = [];
    h.sql = [];
    await request(app).get("/api/v2/roadprogress/carte/referentiel").expect(200);
    expect(h.sql.at(-1)!.texte).toContain("AND FALSE");
  });

  it("filtre par classe reelle du referentiel et par prefecture ; refuse une classe inconnue et un parametre inconnu", async () => {
    await request(app).get("/api/v2/roadprogress/carte/referentiel?classe=RN,RR&prefecture=Coyah&regionId=3").expect(200);
    const page = h.sql.find((x) => x.texte.includes("ST_SimplifyPreserveTopology(t.geom"))!;
    expect(page.texte).toContain("t.classe::text IN (?,?)");
    expect(page.texte).toContain("lower(t.prefecture) = lower(?)");
    expect(page.texte).toContain(`t."regionId" = ?`);
    expect(page.valeurs).toEqual(expect.arrayContaining(["RN", "RR", "Coyah", 3]));
    expect((await request(app).get("/api/v2/roadprogress/carte/referentiel?classe=RP")).status).toBe(400);
    expect((await request(app).get("/api/v2/roadprogress/carte/referentiel?inconnu=1")).status).toBe(400);
  });

  it("borne la limite au plafond de la couche", async () => {
    expect((await request(app).get("/api/v2/roadprogress/carte/referentiel?limite=2501")).status).toBe(400);
    const r = await request(app).get("/api/v2/roadprogress/carte/referentiel?limite=1");
    expect(r.body.troncons).toHaveLength(1);
    expect(r.body.tronque).toBe(true);
    expect(h.sql.find((x) => x.texte.includes("ST_SimplifyPreserveTopology(t.geom"))!.valeurs).toContain(2); // LIMIT limite + 1
  });

  it("ne lit aucun champ financier du referentiel (coutRehabEstime, observations absents du SQL)", async () => {
    await request(app).get("/api/v2/roadprogress/carte/referentiel").expect(200);
    await request(app).get("/api/v2/roadprogress/carte/ouvrages").expect(200);
    for (const q of h.sql) expect(q.texte).not.toMatch(/coutRehabEstime|observations|bailleur|entreprise|montant/i);
  });
});

describe("GET /carte/ouvrages (Lot 1 : couche du referentiel)", () => {
  it("sert les ouvrages ponctuels et lineaires, compte les non localises, porte provenance et date de reference", async () => {
    const r = await request(app).get("/api/v2/roadprogress/carte/ouvrages");
    expect(r.status).toBe(200);
    expect(r.body.provenance).toMatch(/Référentiel des ouvrages/);
    expect(r.body.dateReference).toBe(new Date("2026-12-08T00:00:00Z").toISOString());
    expect(r.body.ouvrages[0]).toMatchObject({ id: "o1", localise: true, tronconCode: "RN1-01" });
    expect(r.body.ouvrages[1].localise).toBe(false);
    expect(r.body.total).toBe(2);
    expect(r.body.sansLocalisation).toBe(1);
  });

  it("le perimetre regional est dans la requete et le compte", async () => {
    h.regions = [3];
    await request(app).get("/api/v2/roadprogress/carte/ouvrages").expect(200);
    expect(h.sql.find((x) => x.texte.includes('ST_AsGeoJSON(o."geomLigne"'))!.texte).toContain(`o."regionId" IN (?)`);
    expect(h.sql.find((x) => x.texte.includes("count(*) FILTER (WHERE o.geom IS NULL"))!.texte).toContain(`o."regionId" IN (?)`);
  });

  it("borne la limite au plafond de la couche et accepte la region choisie de l'ecran", async () => {
    expect((await request(app).get("/api/v2/roadprogress/carte/ouvrages?limite=1501")).status).toBe(400);
    await request(app).get("/api/v2/roadprogress/carte/ouvrages?regionId=3&limite=1").expect(200);
    expect(h.sql.find((x) => x.texte.includes('ST_AsGeoJSON(o."geomLigne"'))!.texte).toContain(`o."regionId" = ?`);
    const r = await request(app).get("/api/v2/roadprogress/carte/ouvrages?limite=1");
    expect(r.body.ouvrages).toHaveLength(1);
    expect(r.body.tronque).toBe(true);
  });
});

describe("GET /carte/projets : filtres de categorie et de troncon (Lot 1, RP-F-002)", () => {
  it("un chantier repond par son troncon principal OU le troncon d'une section en vigueur", async () => {
    await request(app).get("/api/v2/roadprogress/carte/projets?classe=RN&troncon=t1").expect(200);
    const q = h.sql.find((x) => x.texte.includes('"methodeEmprise"'))!;
    expect(q.texte).toContain("EXISTS (SELECT 1 FROM troncons t3");
    expect(q.texte).toContain("OR EXISTS (");
    expect(q.texte).toContain("JOIN troncons t4 ON t4.id = s3.\"tronconId\"");
    expect(q.texte).toContain("t3.classe::text IN (?)");
    expect(q.texte).toContain("t3.id = ?");
    expect(q.valeurs).toEqual(expect.arrayContaining(["RN", "t1"]));
  });

  it("sans ces filtres, aucune clause de troncon n'est ajoutee", async () => {
    await request(app).get("/api/v2/roadprogress/carte/projets").expect(200);
    expect(h.sql.find((x) => x.texte.includes('"methodeEmprise"'))!.texte).not.toContain("FROM troncons t3");
  });

  it("refuse une classe inconnue (les classes servies sont celles du referentiel)", async () => {
    expect((await request(app).get("/api/v2/roadprogress/carte/projets?classe=OA")).status).toBe(400);
    expect((await request(app).get("/api/v2/roadprogress/carte/projets?classe=RN")).status).toBe(200);
  });
});
