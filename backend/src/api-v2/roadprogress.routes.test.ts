import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createHash } from "node:crypto";

/**
 * `/api/v2/roadprogress` -- ce que ces tests defendent.
 *
 * AUCUN CHAMP FINANCIER NE PART. Les listes `select` du routeur sont leur propre garde,
 * mais la memoire du routeur ne suffit pas : un test exige que la requete envoyee a
 * Prisma ne contienne NI montantGnf NI entreprise NI bailleur NI numContrat. Le jour
 * ou quelqu'un les ajoute « pour la fiche complete », ce test tombe.
 *
 * L'AUTEUR VIENT DE LA LIGNE. Comme pour les defauts et les observations, la
 * separation des roles repose sur constateParId lu en base : un champ d'identite
 * fourni par le client est rejete par le schema strict, teste ici.
 *
 * PROJETER N'EST PAS MODIFIER. Le perimetre des presentations reproduit celui des
 * missions : un LECTEUR ne cree ni ne modifie rien ; un INSPECTEUR corrige les siennes.
 */

const h = vi.hoisted(() => {
  // Identifiants au format reel (uuid) : les schemas des routes les exigent.
  const ch1 = "11111111-1111-4111-8111-111111111111";
  const s1 = "22222222-2222-4222-8222-222222222222";
  const chantier = {
    id: ch1,
    intitule: "Réhabilitation Coyah–Kindia",
    regionId: 1,
    tronconId: "t1",
    pkDebut: 0,
    pkFin: 12.5,
    avancementPct: 35,
    statut: "EN_COURS",
    statutLocalisation: "LINEAIRE",
    statutValidation: null,
    deletedAt: null,
  };
  return {
    ids: { ch1, s1 },
    compte: { id: "u1", role: "GESTIONNAIRE" },
    chantier,
    chantiers: [chantier],
    avecGeom: [] as { id: string }[],
    catalogue: { id: 7, code: "TERRASSEMENT", libelle: "Terrassement", actif: true, ordre: 3 },
    section: { id: s1, chantierId: ch1, retireLe: null } as { id: string; chantierId: string; retireLe: Date | null },
    activite: null as Record<string, unknown> | null,
    activiteCreee: null as Record<string, unknown> | null,
    presentation: null as Record<string, unknown> | null,
    presentationCreee: null as Record<string, unknown> | null,
    sceneCreee: null as Record<string, unknown> | null,
    versionFigee: null as Record<string, unknown> | null,
    validations: [] as Record<string, unknown>[],
    audits: [] as Record<string, unknown>[],
    exports: [] as Record<string, unknown>[],
    dernierSelectChantier: null as Record<string, unknown> | null,
    perimetreObservations: {} as Record<string, unknown>,
    perimetreDefauts: {} as Record<string, unknown>,
    modulesAutorises: null as Set<string> | null,
    delegationPermise: true,
    dernierNumero: 0,
    /** Regions visibles du compte : null = compte national. */
    regions: null as number[] | null,
  };
});

function presentationSiVisible(where: { createurId?: string; OR?: { chantier?: { regionId?: { in: number[] } } }[] }) {
  const p = h.presentation;
  if (!p || p.deletedAt || (where.createurId && where.createurId !== p.createurId)) return null;
  if (p.chantierId && where.OR) {
    const chantier = h.chantiers.find((c) => c.id === p.chantierId && !c.deletedAt);
    const regions = where.OR.find((c) => c.chantier)?.chantier?.regionId?.in;
    if (!chantier || (regions && !regions.includes(chantier.regionId))) return null;
  }
  return p;
}

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _r: express.Response, n: express.NextFunction) => {
    (req as unknown as { user: unknown }).user = { ...h.compte };
    n();
  },
}));
vi.mock("../middleware/rbac.middleware", () => ({
  requireRole:
    (...roles: string[]) =>
    (req: express.Request, res: express.Response, n: express.NextFunction) => {
      if (roles.includes(req.user!.role)) return n();
      return res.status(403).json({ error: "Rôle insuffisant" });
    },
}));
vi.mock("../lib/access", () => ({
  moduleAutorise: (modules: Set<string> | null, cle: string) => modules === null || modules.has(cle),
  modulesAutorisesDe: vi.fn(async () => h.modulesAutorises),
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: (cle: string) => (_req: express.Request, res: express.Response, n: express.NextFunction) =>
    h.modulesAutorises === null || h.modulesAutorises.has(cle) ? n() : res.status(403).json({ message: "Module non autorisé" }),
}));
vi.mock("../territoire/territoire.lecture", () => ({
  regionsVisibles: vi.fn(async () => h.regions),
  filtreRegion: vi.fn(async () => (h.regions === null ? {} : { regionId: { in: h.regions } })),
}));
vi.mock("./observations.routes", () => ({
  // Le perimetre des observations a SES tests (observations.routes.test.ts) ; ici on
  // parametre seulement ce que le visualiseur en recoit.
  perimetreObservations: vi.fn(async () => h.perimetreObservations),
}));
vi.mock("./defauts.routes", () => ({
  // Idem defauts : perimetre exporte pour le comptage du portefeuille.
  perimetreDefauts: vi.fn(async () => h.perimetreDefauts),
}));
vi.mock("../lib/prisma", () => ({
  prisma: {
    chantier: {
      findFirst: vi.fn(async ({ where }: { where: { id?: string; regionId?: { in: number[] } } }) => {
        const c = where.id ? (h.chantiers.find((x) => x.id === where.id && !x.deletedAt) ?? null) : null;
        // Le perimetre regional est applique par la requete : hors perimetre, la base ne rend rien.
        if (c && where.regionId && !where.regionId.in.includes((c as { regionId?: number }).regionId ?? -1)) return null;
        return c;
      }),
      findMany: vi.fn(async (args: { select?: Record<string, unknown> } = {}) => {
        h.dernierSelectChantier = args.select ?? null;
        return [...h.chantiers];
      }),
      count: vi.fn(async () => h.chantiers.length),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        h.chantiers.find((c) => c.id === where.id) ?? null),
    },
    chantierSection: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        h.section && where.id === h.section.id ? { ...h.section } : null),
      findMany: vi.fn(async () => []),
    },
    catalogueActiviteTravaux: {
      findUnique: vi.fn(async ({ where }: { where: { code?: string } }) =>
        where.code === h.catalogue.code ? { ...h.catalogue } : null),
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
      count: vi.fn(async () => 12),
    },
    activiteChantier: {
      findFirst: vi.fn(async () => h.activite),
      findMany: vi.fn(async () => (h.activite ? [h.activite] : [])),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        h.activiteCreee = { id: "a1", statutValidation: "A_VALIDER", version: 1, ...data };
        return h.activiteCreee;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...h.activite, ...data })),
    },
    mission: { count: vi.fn(async () => 2), findMany: vi.fn(async () => []) },
    observation: { findMany: vi.fn(async () => []), groupBy: vi.fn(async () => [{ statut: "VALIDEE", _count: { _all: 3 } }]) },
    mediaObservation: { count: vi.fn(async () => 5), findMany: vi.fn(async () => []) },
    mediaDefaut: { count: vi.fn(async () => 3) },
    document: { findMany: vi.fn(async () => []) },
    otPhoto: { count: vi.fn(async () => 4), findMany: vi.fn(async () => []) },
    otHistorique: { findMany: vi.fn(async () => []) },
    presentation: {
      findMany: vi.fn(async ({ where }: { where: { createurId?: string; OR?: { chantier?: { regionId?: { in: number[] } } }[] } }) => (presentationSiVisible(where) ? [h.presentation] : [])),
      findFirst: vi.fn(async ({ where }: { where: { createurId?: string; OR?: { chantier?: { regionId?: { in: number[] } } }[] } }) => presentationSiVisible(where)),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        h.presentationCreee = { id: "p1", createurId: "u1", deletedAt: null, ...data };
        h.presentation = h.presentationCreee;
        return h.presentationCreee;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...h.presentation, ...data })),
    },
    scenePresentation: {
      findMany: vi.fn(async () => (h.sceneCreee ? [h.sceneCreee] : [])),
      findFirst: vi.fn(async () => h.sceneCreee),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        h.sceneCreee = { id: "sc1", ...data };
        return h.sceneCreee;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...h.sceneCreee, ...data })),
      delete: vi.fn(async () => ({})),
    },
    versionPresentation: {
      findFirst: vi.fn(async () => h.versionFigee ?? (h.dernierNumero > 0 ? { numero: h.dernierNumero } : null)),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        h.versionFigee = { id: "v1", ...data };
        return h.versionFigee;
      }),
    },
    validation: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        h.validations.push(data);
        return data;
      }),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        activiteChantier: {
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...h.activite, ...data })),
        },
        validation: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            h.validations.push(data);
            return data;
          }),
        },
        versionPresentation: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
            h.versionFigee = { id: "v1", ...data };
            return h.versionFigee;
          }),
        },
        exportJournal: {
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.exports.push(data); return data; }),
        },
      }),
    ),
    $queryRaw: vi.fn(async () =>
      [
        {
          projetsReferences: 2,
          projetsCartographies: 1,
          projetsAvecSections: 1,
          activitesDocumentees: 4,
          ouvragesReferences: 9,
          photosObservations: 30,
          photosDefauts: 5,
          photosOrdresTravaux: 4,
          projetsAvecHistorique: 2,
        },
      ] as unknown as never,
    ),
  },
}));
vi.mock("../governance/delegation.service", () => ({
  // Le verdict de delegation a SES tests (governance/delegation.test.ts) ; ici on
  // parametre seulement ce que la route en recoit.
  verdictDelegation: vi.fn(async () =>
    h.delegationPermise
      ? { permis: true, motif: "DOMAINE_NON_DESIGNE" }
      : { permis: false, motif: "HORS_DELEGATION" },
  ),
}));
vi.mock("../utils/audit", () => ({
  logAudit: vi.fn(async (p: Record<string, unknown>) => { h.audits.push(p); }),
  logAuditTransactionnelle: vi.fn(async (_tx: unknown, p: Record<string, unknown>) => { h.audits.push(p); }),
}));

import { roadprogressV2Router } from "./roadprogress.routes";
import { errorHandler } from "../middleware/error.middleware";

const CH = h.ids.ch1;
const S1 = h.ids.s1;

const app = express();
app.use(express.json());
app.use("/api/v2/roadprogress", roadprogressV2Router);
app.use((_req, res) => res.status(404).json({ error: "Route introuvable" }));
app.use(errorHandler);

const VUE = {
  centre: [9.5, -13.7] as [number, number],
  zoom: 9,
  couches: { chantiers: true, sections: true, activites: true },
  selection: { type: "chantier", id: CH },
};

beforeEach(() => {
  h.compte.id = "u1";
  h.compte.role = "GESTIONNAIRE";
  h.chantiers = [{ ...h.chantier }];
  h.avecGeom = [];
  h.catalogue = { id: 7, code: "TERRASSEMENT", libelle: "Terrassement", actif: true, ordre: 3 };
  h.section = { id: S1, chantierId: CH, retireLe: null };
  h.activite = null;
  h.activiteCreee = null;
  h.presentation = null;
  h.presentationCreee = null;
  h.sceneCreee = null;
  h.versionFigee = null;
  h.validations = [];
  h.audits = [];
  h.exports = [];
  h.perimetreObservations = {};
  h.perimetreDefauts = {};
  h.delegationPermise = true;
  h.modulesAutorises = null; // ADMIN-like par defaut dans les mocks : moduleAutorise(null, x) = true
  h.regions = null;
  h.dernierNumero = 0;
  vi.clearAllMocks();
});

describe("GET /portefeuille", () => {
  it("sert chaque indicateur avec sa methode, et l'avertissement non-avancement", async () => {
    const r = await request(app).get("/api/v2/roadprogress/portefeuille");
    expect(r.status).toBe(200);
    expect(r.body.indicateurs.projetsReferences).toBe(2);
    expect(r.body.methodes.projetsCartographies).toContain("géométrie");
    expect(r.body.methodes.mediasDisponibles).toContain("n'est pas un avancement");
    expect(r.body.avertissement).toContain("couverture documentaire");
  });

  it("refuse les totaux nationaux a un compte regional", async () => {
    h.regions = [3];
    try {
      const r = await request(app).get("/api/v2/roadprogress/portefeuille");
      expect(r.status).toBe(403);
    } finally {
      h.regions = null;
    }
  });
});

describe("GET /projets", () => {
  it("ne demande AUCUN champ financier a Prisma -- le select est la garde", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets");
    expect(r.status).toBe(200);
    expect(h.dernierSelectChantier).not.toBeNull();
    expect(h.dernierSelectChantier).not.toHaveProperty("montantGnf");
    expect(h.dernierSelectChantier).not.toHaveProperty("entreprise");
    expect(h.dernierSelectChantier).not.toHaveProperty("bailleur");
    expect(h.dernierSelectChantier).not.toHaveProperty("numContrat");
    expect(r.body.projets[0]).toHaveProperty("cartographie");
  });

  it("refuse un statut hors enum", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets?statut=NIMPORTE");
    expect(r.status).toBe(400);
  });
});

describe("GET /recherche", () => {
  it("exige Chantiers et n'interroge pas les documents sans leur module", async () => {
    const { prisma } = await import("../lib/prisma");
    h.modulesAutorises = new Set(["chantiers"]);
    const r = await request(app).get("/api/v2/roadprogress/recherche?texte=Kindia&page=0");
    expect(r.status).toBe(200);
    expect(prisma.document.findMany).not.toHaveBeenCalled();
    h.modulesAutorises = new Set(["documents"]);
    expect((await request(app).get("/api/v2/roadprogress/recherche?texte=Kindia")).status).toBe(403);
  });

  it("borne la page et applique le périmètre régional aux projets", async () => {
    const { prisma } = await import("../lib/prisma");
    h.regions = [1];
    const r = await request(app).get("/api/v2/roadprogress/recherche?texte=Kindia&page=2");
    expect(r.status).toBe(200);
    expect(prisma.chantier.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 60, take: 31, where: expect.objectContaining({ regionId: { in: [1] } }),
    }));
    expect((await request(app).get("/api/v2/roadprogress/recherche?texte=K&page=101")).status).toBe(400);
  });
});

describe("POST /projets/:id/activites", () => {
  const corps = { catalogueCode: "TERRASSEMENT", sectionId: S1, source: "saisie_console" };

  it("cree l'activite en proposition, l'auteur venant de la ligne et pas du corps", async () => {
    const r = await request(app).post(`/api/v2/roadprogress/projets/${CH}/activites`).send({
      ...corps,
      constateParId: "quelquun-dautre", // doit etre IGNORE (schema strict -> 400)
    });
    expect(r.status).toBe(400);
    expect(h.activiteCreee).toBeNull();
  });

  it("cree l'activite quand tout est coherent, et l'audite", async () => {
    const r = await request(app).post(`/api/v2/roadprogress/projets/${CH}/activites`).send(corps);
    expect(r.status).toBe(201);
    expect(h.activiteCreee!.constateParId).toBe("u1");
    expect(h.activiteCreee!.statutValidation).toBe("A_VALIDER");
    expect(h.audits[0]).toMatchObject({ action: "CREATE", entityType: "ActiviteChantier" });
  });

  it("refuse la section d'un AUTRE chantier : la coherence se lit en base", async () => {
    h.section = { id: S1, chantierId: "ch-AUTRE", retireLe: null };
    const r = await request(app).post(`/api/v2/roadprogress/projets/${CH}/activites`).send(corps);
    expect(r.status).toBe(422);
    expect(r.body.motif).toBe("SECTION_FOREIGN");
  });

  it("refuse une section retiree : lisible, plus saisissable", async () => {
    h.section = { id: S1, chantierId: CH, retireLe: new Date() };
    const r = await request(app).post(`/api/v2/roadprogress/projets/${CH}/activites`).send(corps);
    expect(r.status).toBe(422);
    expect(r.body.message).toContain("retirée");
  });

  it("refuse un type retire du catalogue et des bornes inversees", async () => {
    h.catalogue = { ...h.catalogue, actif: false };
    const retire = await request(app).post(`/api/v2/roadprogress/projets/${CH}/activites`).send(corps);
    expect(retire.status).toBe(422);
    expect(retire.body.motif).toBe("CATALOGUE_RETIRE");

    h.catalogue = { ...h.catalogue, actif: true };
    const bornes = await request(app).post(`/api/v2/roadprogress/projets/${CH}/activites`).send({
      ...corps,
      debutLe: new Date("2026-03-01").toISOString(),
      finLe: new Date("2026-01-10").toISOString(),
    });
    expect(bornes.status).toBe(422);
    expect(bornes.body.motif).toBe("BORNES_INVERSES");
  });

  it("un LECTEUR ne documente pas d'activites", async () => {
    h.compte.role = "LECTEUR";
    const r = await request(app).post(`/api/v2/roadprogress/projets/${CH}/activites`).send(corps);
    expect(r.status).toBe(403);
  });
});

describe("POST /activites/:id/decision", () => {
  beforeEach(() => {
    h.activite = {
      id: "a1",
      statutValidation: "A_VALIDER",
      version: 1,
      constateParId: "agent-1",
      deletedAt: null,
      chantier: { regionId: 1 },
    };
  });

  it("valide l'activite d'un autre et ecrit l'historique dans validations", async () => {
    h.compte.id = "gestionnaire-1";
    const r = await request(app).post("/api/v2/roadprogress/activites/a1/decision").send({ decision: "VALIDE" });
    expect(r.status).toBe(200);
    expect(h.validations[0]).toMatchObject({
      entityType: "ActiviteChantier",
      entityId: "a1",
      statutApres: "VALIDE",
      auteurId: "agent-1",
      source: "roadprogress:DOMAINE_NON_DESIGNE",
    });
    expect(h.audits[0]).toMatchObject({ action: "VALIDATE" });
  });

  it("refuse a l'auteur de valider sa propre saisie, et au LECTEUR de trancher", async () => {
    h.compte.id = "agent-1";
    const auto = await request(app).post("/api/v2/roadprogress/activites/a1/decision").send({ decision: "VALIDE" });
    expect(auto.status).toBe(403);
    expect(auto.body.motif).toBe("AUTO_VALIDATION");

    h.compte.id = "u9";
    h.compte.role = "LECTEUR";
    const role = await request(app).post("/api/v2/roadprogress/activites/a1/decision").send({ decision: "VALIDE" });
    expect(role.status).toBe(403);
    expect(role.body.motif).toBe("ROLE_INSUFFISANT");
  });

  it("refuse a un validateur hors delegation quand le domaine est designe", async () => {
    h.compte.id = "hors-delegation";
    h.delegationPermise = false;
    const r = await request(app).post("/api/v2/roadprogress/activites/a1/decision").send({ decision: "VALIDE" });
    expect(r.status).toBe(403);
    expect(r.body.motif).toBe("HORS_DELEGATION");
  });

  it("exige le motif d'un renvoi en correction", async () => {
    h.compte.id = "gestionnaire-1";
    const r = await request(app)
      .post("/api/v2/roadprogress/activites/a1/decision")
      .send({ decision: "A_CORRIGER" });
    expect(r.status).toBe(409);
    expect(r.body.motif).toBe("COMMENTAIRE_REQUIS");
  });

  it("un activite validee ne revient pas en arriere", async () => {
    h.compte.id = "gestionnaire-1";
    h.activite = { ...h.activite, statutValidation: "VALIDE" };
    const r = await request(app)
      .post("/api/v2/roadprogress/activites/a1/decision")
      .send({ decision: "REJETE", commentaire: "erreur" });
    expect(r.status).toBe(409);
    expect(r.body.motif).toBe("TRANSITION_INTERDITE");
  });
});

it("masque les volumes des modules retirés sur la fiche projet", async () => {
  h.modulesAutorises = new Set(["chantiers"]);
  const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
  expect(r.status).toBe(200);
  expect(r.body.comptages).toEqual({missions:null, observations:null, mediasObservation:null, photosOrdresTravaux:null});
});

describe("GET /projets/:id/chronologie", () => {
  it("applique même une borne finale seule, garde le compte des dates absentes et filtre les transitions OT", async () => {
    const { prisma } = await import("../lib/prisma");
    h.regions = [1];
    vi.mocked(prisma.mediaObservation.findMany).mockResolvedValueOnce([
      { id: "sans-capture", type: "PHOTO", chemin: "preuve.jpg", mimeType: "image/jpeg", capturedA: null },
    ] as never);
    vi.mocked(prisma.otHistorique.findMany).mockResolvedValueOnce([
      { id: "t-apres", otId: "ot1", action: "UPDATE", ancienStatut: "EN_COURS", nouveauStatut: "TERMINE", createdAt: new Date("2026-05-03T00:00:00Z") },
      { id: "t-avant", otId: "ot1", action: "UPDATE", ancienStatut: "EMIS", nouveauStatut: "EN_COURS", createdAt: new Date("2026-04-02T00:00:00Z") },
    ] as never);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie?fin=2026-04-02T00:00:00Z`);
    expect(r.status).toBe(200);
    expect(r.body.sansDate.photos).toBe(1);
    expect(r.body.evenements).toEqual([
      expect.objectContaining({ type: "TRANSITION_OT", date: "2026-04-02T00:00:00.000Z", de: "EMIS", vers: "EN_COURS" }),
    ]);
    for (const consultation of [prisma.otPhoto.findMany, prisma.otHistorique.findMany]) {
      expect(consultation).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ ot: { chantierId: CH, deletedAt: null, regionId: { in: [1] } } }),
      }));
    }
    expect(prisma.document.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ troncon: { regionId: { in: [1] } }, createdAt: { gte: undefined, lte: new Date("2026-04-02T00:00:00Z") } }),
    }));
  });

  it("n'interroge ni les observations, ni les médias, ni les documents sans les modules sources", async () => {
    const { prisma } = await import("../lib/prisma");
    h.modulesAutorises = new Set(["chantiers", "documents"]);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(200);
    for (const consultation of [prisma.mediaObservation.findMany, prisma.document.findMany, prisma.otPhoto.findMany, prisma.otHistorique.findMany]) {
      expect(consultation).not.toHaveBeenCalled();
    }
  });
  it("refuse des bornes inversees", async () => {
    const r = await request(app).get(
      `/api/v2/roadprogress/projets/${CH}/chronologie?debut=2026-06-01T00:00:00Z&fin=2026-01-01T00:00:00Z`,
    );
    expect(r.status).toBe(422);
  });

  it("sert les evenements avec la note non-interpolation", async () => {
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(200);
    expect(r.body.note).toContain("interpolée");
    expect(r.body).toHaveProperty("sansDate");
  });

  it("chaque evenement observation porte sa mission et son auteur (Lot 2 dossiers 360)", async () => {
    const { prisma } = await import("../lib/prisma");
    h.modulesAutorises = new Set(["chantiers", "inspections"]);
    vi.mocked(prisma.observation.findMany).mockResolvedValueOnce([
      {
        id: "obs-1", observeA: new Date("2026-04-03T00:00:00Z"), statut: "VALIDEE", type: "DEGRADATION", missionId: "m1",
        mission: { code: "M-2026-04", intitule: "Tournée Kindia" }, agent: { nomComplet: "Agent synthétique" },
      },
    ] as never);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(200);
    const obs = r.body.evenements.find((e: { type: string }) => e.type === "OBSERVATION");
    expect(obs).toMatchObject({ id: "obs-1", missionCode: "M-2026-04", missionIntitule: "Tournée Kindia", agent: "Agent synthétique" });
  });

  it("n'expose que les photos image dans la galerie et garde capture, dépôt et GPS distincts", async () => {
    const { prisma } = await import("../lib/prisma");
    const deposeLe = new Date("2026-04-02T00:00:00Z");
    vi.mocked(prisma.mediaObservation.findMany).mockResolvedValue([
      { id: "photo-1", type: "PHOTO", chemin: "preuve.jpg", mimeType: "image/jpeg", capturedA: new Date("2026-04-01T00:00:00Z"), createdAt: deposeLe, lat: 9.5, lon: -13.7, precisionM: 8, cap: 90, observationId: "obs-1" },
      { id: "audio-1", type: "AUDIO", chemin: "note.weba", mimeType: "audio/webm", capturedA: null, createdAt: deposeLe, lat: null, lon: null, precisionM: null, cap: null, observationId: "obs-1" },
    ] as never);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(200);
    expect(r.body.evenements).toContainEqual(expect.objectContaining({ type: "PHOTO", mediaId: "photo-1", date: "2026-04-01T00:00:00.000Z", deposeLe: deposeLe.toISOString(), lat: 9.5, lon: -13.7, precisionM: 8 }));
    expect(r.body.evenements).toContainEqual(expect.objectContaining({ type: "AUDIO", mediaId: "audio-1", deposeLe: deposeLe.toISOString() }));
    expect(r.body.evenements.some((e: { type: string; mediaId?: string }) => e.type === "PHOTO" && e.mediaId === "audio-1")).toBe(false);
    vi.mocked(prisma.mediaObservation.findMany).mockResolvedValue([]);
  });

  it("ne rattache au projet que les documents des tronçons liés explicitement, et les date comme documents", async () => {
    const { prisma } = await import("../lib/prisma");
    vi.mocked(prisma.chantierSection.findMany).mockResolvedValue([{ tronconId: "t2" }] as never);
    vi.mocked(prisma.document.findMany).mockResolvedValue([{
      id: "doc-1", titre: "Cahier des charges", type: "CAHIER_CHARGES", annee: 2024, mimeType: "application/pdf", createdAt: new Date("2026-05-03T00:00:00Z"),
      troncon: { id: "t1", code: "RN1-02", nom: "Coyah–Kindia" },
    }] as never);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(200);
    expect(r.body.evenements).toContainEqual(expect.objectContaining({ type: "DOCUMENT", documentId: "doc-1", date: "2026-05-03T00:00:00.000Z", troncon: "RN1-02 · Coyah–Kindia" }));
    expect(vi.mocked(prisma.document.findMany)).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tronconId: { in: ["t1", "t2"] } }), take: 201 }));
    vi.mocked(prisma.chantierSection.findMany).mockResolvedValue([]);
    vi.mocked(prisma.document.findMany).mockResolvedValue([]);
  });

  it("404 pour un projet inconnu", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/inconnu/chronologie");
    expect(r.status).toBe(404);
  });
});

describe("POST /projets/:id/export-pdf", () => {
  it("refuse l'absence du module source et masque un chantier hors périmètre", async () => {
    h.modulesAutorises = new Set(["documents"]);
    const sansModule = await request(app).post(`/api/v2/roadprogress/projets/${CH}/export-pdf`).set("Content-Type", "application/pdf").send(Buffer.from("%PDF-1.4 x"));
    expect(sansModule.status).toBe(403);
    h.modulesAutorises = null;
    h.regions = [7];
    const horsZone = await request(app).post(`/api/v2/roadprogress/projets/${CH}/export-pdf`).set("Content-Type", "application/pdf").send(Buffer.from("%PDF-1.4 x"));
    expect(horsZone.status).toBe(404);
    expect(h.exports).toHaveLength(0);
  });

  it("recalcule l'empreinte, journalise dans la transaction et remet le PDF", async () => {
    const pdf = Buffer.from("%PDF-1.4\nrapport de recette\n%%EOF");
    const sha256 = createHash("sha256").update(pdf).digest("hex");
    const r = await request(app).post(`/api/v2/roadprogress/projets/${CH}/export-pdf`).set("Content-Type", "application/pdf").send(pdf);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("application/pdf");
    expect(r.headers["x-export-empreinte-sha256"]).toBe(sha256);
    expect(Buffer.from(r.body)).toEqual(pdf);
    expect(h.exports[0]).toMatchObject({ type: "roadprogress:rapport-projet", format: "pdf", nbLignes: 1, tailleOctets: pdf.length, empreinteSha256: sha256, droitFinancier: false });
    expect(h.audits.at(-1)).toMatchObject({ entityType: "ExportJournal", entityId: r.headers["x-export-id"] });
  });

  it("rejette un corps qui n'est pas un PDF", async () => {
    const r = await request(app).post(`/api/v2/roadprogress/projets/${CH}/export-pdf`).set("Content-Type", "application/pdf").send(Buffer.from("not a pdf"));
    expect(r.status).toBe(415);
    expect(h.exports).toHaveLength(0);
  });
});

describe("Presentations", () => {
  it("un LECTEUR ne cree pas de presentation", async () => {
    h.compte.role = "LECTEUR";
    const r = await request(app).post("/api/v2/roadprogress/presentations").send({ titre: "Comité" });
    expect(r.status).toBe(403);
  });

  it("cree, ajoute une scene, fige une version reproductible", async () => {
    const creation = await request(app).post("/api/v2/roadprogress/presentations").send({
      titre: "Comité de direction",
      chantierId: CH,
    });
    expect(creation.status).toBe(201);
    expect(h.presentationCreee!.createurId).toBe("u1");

    const scene = await request(app)
      .post("/api/v2/roadprogress/presentations/p1/scenes")
      .send({ titre: "Vue du tracé", ordre: 1, vue: VUE });
    expect(scene.status).toBe(201);

    const figage = await request(app).post("/api/v2/roadprogress/presentations/p1/figer").send({});
    expect(figage.status).toBe(201);
    expect(h.versionFigee!.numero).toBe(1);
    expect((h.versionFigee!.contenu as { scenes: unknown[] }).scenes).toHaveLength(1);
    expect(h.audits.at(-1)).toMatchObject({ action: "UPDATE", entityType: "Presentation" });
  });

  it("refuse de figer une presentation sans scene", async () => {
    h.presentation = { id: "p1", createurId: "u1", deletedAt: null, titre: "Vide", chantierId: null };
    const r = await request(app).post("/api/v2/roadprogress/presentations/p1/figer").send({});
    expect(r.status).toBe(422);
  });

  it("un INSPECTEUR corrige sa presentation, pas celle d'autrui", async () => {
    h.compte.id = "insp-1";
    h.compte.role = "INSPECTEUR";
    h.presentation = { id: "p1", createurId: "insp-1", deletedAt: null, titre: "Sa prépa", chantierId: null };
    const sienne = await request(app)
      .patch("/api/v2/roadprogress/presentations/p1")
      .send({ titre: "Sa prépa corrigée" });
    expect(sienne.status).toBe(200);

    h.presentation = { id: "p1", createurId: "autre", deletedAt: null, titre: "D'autrui", chantierId: null };
    const dAutrui = await request(app)
      .patch("/api/v2/roadprogress/presentations/p1")
      .send({ titre: "Écrasée" });
    expect(dAutrui.status).toBe(404);
  });

  it("un responsable régional ne lit, ne crée et ne modifie pas d’ancrage hors de sa région", async () => {
    h.regions = [2];
    h.presentation = { id: "p1", createurId: "u1", deletedAt: null, titre: "Hors région", chantierId: CH };
    const base = "/api/v2/roadprogress/presentations";
    expect((await request(app).get(base)).body.presentations).toEqual([]);
    expect((await request(app).get(base + "/p1")).status).toBe(404);
    expect((await request(app).post(base).send({ titre: "Ancrage", chantierId: CH })).status).toBe(422);
    h.presentation.chantierId = null;
    expect((await request(app).patch(base + "/p1").send({ chantierId: CH })).status).toBe(422);
    h.versionFigee = { contenu: { presentation: { chantierId: CH, chantierLibelle: "Titre réservé" } } };
    expect((await request(app).get(base + "/p1/versions/1")).status).toBe(404);
  });

  it("archive logiquement : DELETE pose deletedAt, il n'efface rien", async () => {
    h.presentation = { id: "p1", createurId: "u1", deletedAt: null, titre: "Ancienne", chantierId: null };
    const r = await request(app).delete("/api/v2/roadprogress/presentations/p1");
    expect(r.status).toBe(204);
    expect(h.audits[0]).toMatchObject({ action: "DELETE", after: { archivee: true } });
  });

  it("la vue d'une scene est validee : centre hors du monde refuse", async () => {
    h.presentation = { id: "p1", createurId: "u1", deletedAt: null, titre: "T", chantierId: null };
    const r = await request(app)
      .post("/api/v2/roadprogress/presentations/p1/scenes")
      .send({ titre: "Scène", vue: { ...VUE, centre: [120, 999] } });
    expect(r.status).toBe(400);
  });
});

describe("perimetre regional (revue du 15/12/2026)", () => {
  it("un compte regional ne lit pas la fiche ni la chronologie d'un chantier hors de ses regions, ni n'y documente d'activite", async () => {
    const id = h.chantiers[0]?.id;
    expect(id).toBeTruthy();
    h.regions = [987654];
    try {
      expect((await request(app).get(`/api/v2/roadprogress/projets/${id}`)).status).toBe(404);
      expect((await request(app).get(`/api/v2/roadprogress/projets/${id}/chronologie`)).status).toBe(404);
      const r = await request(app).post(`/api/v2/roadprogress/projets/${id}/activites`).send({ catalogueCode: "TERRASSEMENT", source: "terrain" });
      expect([403, 404]).toContain(r.status);
    } finally {
      h.regions = null;
    }
  });
});

describe("sections et activites suivent le module chantiers (correctif du Lot 2, 16/12/2026)", () => {
  const activiteDocumentee = () => ({
    id: "a9", chantierId: CH, sectionId: null, debutLe: new Date("2026-03-01T00:00:00Z"), finLe: null,
    statutValidation: "A_VALIDER", catalogue: { code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3 }, section: null,
  });

  it("sans le module chantiers, la fiche rend sections et activites a null (hors de vos modules), sans interroger ces tables", async () => {
    h.modulesAutorises = new Set(["geoportail"]);
    h.activite = activiteDocumentee();
    const { prisma } = await import("../lib/prisma");
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
    expect(r.status).toBe(200);
    expect(r.body.sections).toBeNull();
    expect(r.body.activites).toBeNull();
    expect(prisma.chantierSection.findMany).not.toHaveBeenCalled();
    expect(prisma.activiteChantier.findMany).not.toHaveBeenCalled();
  });

  it("avec le module chantiers, la fiche les sert", async () => {
    h.modulesAutorises = new Set(["chantiers"]);
    h.activite = activiteDocumentee();
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.sections)).toBe(true);
    expect(r.body.activites).toHaveLength(1);
  });

  it("sans le module chantiers, la chronologie ne porte aucun evenement d'activite", async () => {
    h.modulesAutorises = new Set(["geoportail"]);
    h.activite = activiteDocumentee();
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(200);
    expect(r.body.evenements.filter((e: { type: string }) => e.type === "ACTIVITE")).toHaveLength(0);
    h.modulesAutorises = null;
    const r2 = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r2.body.evenements.filter((e: { type: string }) => e.type === "ACTIVITE")).toHaveLength(1);
  });
});

/**
 * Qualification Lot 0 du cahier RoadProgress Intelligence (18/12/2026) : quatre ecarts P0 trouves dans
 * l'agregateur du Lot 1, tous dans roadprogress.routes.ts. Exigence (a) « un utilisateur sans acces a un
 * module source ne doit pas recevoir ses donnees via l'agregateur » ; exigence (b) « un compte regional ne
 * recoit pas les donnees hors de son perimetre ».
 */
describe("observations, photos et missions suivent le module inspections (qualification Lot 0)", () => {
  it("sans le module inspections, la fiche ne compte ni missions, ni observations, ni medias : null, et n'interroge pas ces tables", async () => {
    h.modulesAutorises = new Set(["chantiers"]);
    const { prisma } = await import("../lib/prisma");
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
    expect(r.status).toBe(200);
    expect(r.body.comptages.missions).toBeNull();
    expect(r.body.comptages.observations).toBeNull();
    expect(r.body.comptages.mediasObservation).toBeNull();
    expect(prisma.mission.count).not.toHaveBeenCalled();
    expect(prisma.observation.groupBy).not.toHaveBeenCalled();
    expect(prisma.mediaObservation.count).not.toHaveBeenCalled();
  });

  it("avec le module inspections, la fiche les compte", async () => {
    h.modulesAutorises = new Set(["inspections"]);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
    expect(r.body.comptages.missions).toBe(2);
    expect(r.body.comptages.observations).toEqual({ VALIDEE: 3 });
    expect(r.body.comptages.mediasObservation).toBe(5);
  });

  it("sans le module inspections, la chronologie n'interroge ni observations, ni photos, ni missions", async () => {
    h.modulesAutorises = new Set(["chantiers"]);
    const { prisma } = await import("../lib/prisma");
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(200);
    expect(prisma.observation.findMany).not.toHaveBeenCalled();
    expect(prisma.mediaObservation.findMany).not.toHaveBeenCalled();
    expect(prisma.mission.findMany).not.toHaveBeenCalled();
  });
});

describe("portefeuille : chaque photo se compte dans le perimetre et le module de sa route (qualification Lot 0)", () => {
  it("compte les trois sources quand leurs modules sont ouverts", async () => {
    const r = await request(app).get("/api/v2/roadprogress/portefeuille");
    expect(r.body.indicateurs.mediasDisponibles).toBe(12); // 5 observations + 3 defauts + 4 ordres de travaux
  });

  it("sans le module ordres-travaux, ses photos ne comptent pas", async () => {
    h.modulesAutorises = new Set(["inspections"]);
    const r = await request(app).get("/api/v2/roadprogress/portefeuille");
    expect(r.body.indicateurs.mediasDisponibles).toBe(8);
    expect(r.body.methodes.mediasDisponibles).toContain("Inspections");
  });

  it("sans le module inspections, ni les photos d'observations ni celles de defauts ne comptent", async () => {
    h.modulesAutorises = new Set(["ordres-travaux"]);
    const { prisma } = await import("../lib/prisma");
    const r = await request(app).get("/api/v2/roadprogress/portefeuille");
    expect(r.body.indicateurs.mediasDisponibles).toBe(4);
    expect(prisma.mediaObservation.count).not.toHaveBeenCalled();
    expect(prisma.mediaDefaut.count).not.toHaveBeenCalled();
  });
});

describe("chronologie : chaque borne s'applique seule (qualification Lot 0)", () => {
  const activiteDeMars = () => ({
    id: "a9", chantierId: CH, sectionId: null, debutLe: new Date("2026-03-01T00:00:00Z"), finLe: null,
    statutValidation: "A_VALIDER", catalogue: { code: "TERRASSEMENT", libelle: "Terrassement", ordre: 3 }, section: null,
  });
  const activites = (r: { body: { evenements: { type: string }[] } }) => r.body.evenements.filter((e) => e.type === "ACTIVITE").length;

  it("`?debut=` sans `fin` ne rend que le posterieur ; `?fin=` sans `debut` ne rend que l'anterieur", async () => {
    h.activite = activiteDeMars();
    expect(activites(await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie?debut=2026-06-01T00:00:00Z`))).toBe(0);
    expect(activites(await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie?debut=2026-02-01T00:00:00Z`))).toBe(1);
    expect(activites(await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie?fin=2026-02-01T00:00:00Z`))).toBe(0);
    expect(activites(await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie?fin=2026-06-01T00:00:00Z`))).toBe(1);
  });
});

// Ancrage territorial des presentations : la liste, la lecture, la creation et la modification d'ancrage hors region sont
// eprouves par le test « un responsable régional ne lit, ne crée et ne modifie pas d'ancrage hors de sa région » (section
// Presentations, mocks comportementaux). Ici le seul effet qui n'y figure pas : le FIGAGE d'une presentation ancrée hors
// du perimetre est refuse comme une presentation introuvable, aucune version ne s'ecrit.
describe("presentations : le figage suit l'ancrage territorial (qualification Lot 0)", () => {
  it("un compte regional ne fige pas une presentation ancrée sur un chantier hors de sa region, et n'en écrit aucune version", async () => {
    const { prisma } = await import("../lib/prisma");
    h.presentation = { id: "p1", createurId: "u1", deletedAt: null, titre: "Comité", chantierId: CH };
    h.sceneCreee = { id: "sc1", presentationId: "p1", titre: "Vue du tracé", ordre: 1 };
    h.regions = [3]; // CH est en region 1
    try {
      const hors = await request(app).post("/api/v2/roadprogress/presentations/p1/figer").send({});
      expect(hors.status).toBe(404);
      expect(prisma.versionPresentation.create).not.toHaveBeenCalled();
    } finally {
      h.regions = null;
    }
  });
});
