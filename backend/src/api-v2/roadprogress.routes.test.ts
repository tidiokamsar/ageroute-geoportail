import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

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
    dernierSelectChantier: null as Record<string, unknown> | null,
    perimetreObservations: {} as Record<string, unknown>,
    modulesAutorises: null as Set<string> | null,
    delegationPermise: true,
    geoBrut: [
      { id: "11111111-1111-4111-8111-111111111111", intitule: "Coyah–Kindia", statut: "EN_COURS", avancementPct: 35, statutValidation: null, geometry: '{"type":"LineString","coordinates":[[-13.5,9.6],[-13.4,9.7]]}' },
    ],
    medias: [
      { id: "m1", chemin: "ph1.jpg", type: "PHOTO", capturedA: new Date("2026-10-05"), createdAt: new Date("2026-10-06"), lat: 9.6, lon: -13.5, precisionM: 8, cap: null, observationId: "o1" },
    ],
    photosOt: [
      { id: "ot-p1", fileName: "avant.jpg", type: "AVANT", priseLe: new Date("2026-10-01"), lat: 9.6, lon: -13.5, otId: "ot1" },
    ],
    dernierNumero: 0,
    // Perimetres du compte, parametres comme les modules : le territoire a SES tests
    // (territoire/*.test.ts) ; ici on regle seulement ce que le visualiseur en recoit.
    // Null = compte national (regle du module territoire.lecture).
    perimetreDefauts: {} as Record<string, unknown>,
    regionsVisibles: null as readonly number[] | null,
    dernierSql: null as unknown,
    dernierWhereChantiers: null as Record<string, unknown> | null,
  };
});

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
vi.mock("./observations.routes", () => ({
  // Le perimetre des observations a SES tests (observations.routes.test.ts) ; ici on
  // parametre seulement ce que le visualiseur en recoit.
  perimetreObservations: vi.fn(async () => h.perimetreObservations),
}));
vi.mock("./defauts.routes", () => ({
  // Idem defauts : le perimetre exporte pour le comptage portefeuille.
  perimetreDefauts: vi.fn(async () => h.perimetreDefauts),
}));
vi.mock("../territoire/territoire.lecture", () => ({
  // Compte national par defaut : le commentaire du module original impose que les
  // tests de routes declarent explicitement le perimetre qu'ils simulent.
  regionsVisibles: vi.fn(async () => h.regionsVisibles),
  filtreRegion: vi.fn(async (_u: unknown, colonne: string | undefined) =>
    h.regionsVisibles === null ? {} : { [colonne ?? "regionId"]: { in: [...h.regionsVisibles] } }),
}));
vi.mock("../lib/prisma", () => ({
  prisma: {
    chantier: {
      findFirst: vi.fn(
        async ({ where }: { where: { id?: string; regionId?: { in?: number[] } } }) =>
          where.id
            ? (h.chantiers.find(
                (c) =>
                  c.id === where.id &&
                  !c.deletedAt &&
                  (!where.regionId?.in || where.regionId.in.includes(c.regionId)),
              ) ?? null)
            : null,
      ),
      findMany: vi.fn(async (args: { select?: Record<string, unknown>; where?: Record<string, unknown> } = {}) => {
        h.dernierSelectChantier = args.select ?? null;
        h.dernierWhereChantiers = args.where ?? null;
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
    mediaObservation: { count: vi.fn(async () => 5), findMany: vi.fn(async () => h.medias) },
    mediaDefaut: { count: vi.fn(async () => 3) },
    otPhoto: { count: vi.fn(async () => 4), findMany: vi.fn(async (args?: { where?: { type?: string } }) =>
      args?.where?.type ? h.photosOt.filter((p) => p.type === args.where?.type) : h.photosOt) },
    otHistorique: { findMany: vi.fn(async () => []) },
    presentation: {
      findMany: vi.fn(async () => (h.presentation ? [h.presentation] : [])),
      findFirst: vi.fn(async () => h.presentation),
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
      findFirst: vi.fn(async () => (h.dernierNumero > 0 ? { numero: h.dernierNumero } : null)),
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
      }),
    ),
    // La requete brute est distinguee par sa forme : le portefeuille compte, la geo
    // retourne des traces. Deux appels, deux reponses, un seul mock. La derniere
    // requete est gardee : le test regional y lit son predicat territorial.
    $queryRaw: vi.fn(async (sql: unknown) => {
      h.dernierSql = sql;
      if (sql && typeof sql === "object" && "strings" in (sql as Record<string, unknown>)) {
        const texte = ((sql as { strings: string[] }).strings ?? []).join("?");
        if (texte.includes("ST_AsGeoJSON")) return h.geoBrut;
      }
      return [
        {
          projetsReferences: 2,
          projetsCartographies: 1,
          projetsAvecSections: 1,
          activitesDocumentees: 4,
          ouvragesReferences: 9,
          projetsAvecHistorique: 2,
        },
      ] as unknown as never;
    }),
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
vi.mock("../utils/audit", () => ({ logAudit: vi.fn(async (p: Record<string, unknown>) => { h.audits.push(p); }) }));

import { roadprogressV2Router } from "./roadprogress.routes";
import { errorHandler } from "../middleware/error.middleware";

const CH = h.ids.ch1;
const S1 = h.ids.s1;

/**
 * Texte complet d'un Prisma.sql, fragments imbriques compris : les predicats
 * construits par Prisma.sql/Prisma.join sont des VALEURS de la requete externe, leurs
 * chaines ne sont donc pas dans `strings` au premier niveau.
 */
function texteSql(x: unknown): string {
  if (x === null || typeof x !== "object") return "";
  const o = x as { strings?: unknown[]; values?: unknown[] };
  const litteral = Array.isArray(o.strings) ? o.strings.join("?") : "";
  const imbrique = Array.isArray(o.values) ? o.values.map((v) => (v && typeof v === "object" ? texteSql(v) : String(v))).join(" ") : "";
  return `${litteral} ${imbrique}`;
}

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
  h.perimetreObservations = {};
  h.perimetreDefauts = {};
  h.regionsVisibles = null; // compte national, sauf si le test le dit autrement
  h.dernierSql = null;
  h.dernierWhereChantiers = null;
  h.delegationPermise = true;
  h.geoBrut = [
    { id: "11111111-1111-4111-8111-111111111111", intitule: "Coyah–Kindia", statut: "EN_COURS", avancementPct: 35, statutValidation: null, geometry: '{"type":"LineString","coordinates":[[-13.5,9.6],[-13.4,9.7]]}' },
  ];
  h.medias = [
    { id: "m1", chemin: "ph1.jpg", type: "PHOTO", capturedA: new Date("2026-10-05"), createdAt: new Date("2026-10-06"), lat: 9.6, lon: -13.5, precisionM: 8, cap: null, observationId: "o1" },
  ];
  h.photosOt = [
    { id: "ot-p1", fileName: "avant.jpg", type: "AVANT", priseLe: new Date("2026-10-01"), lat: 9.6, lon: -13.5, otId: "ot1" },
  ];
  h.modulesAutorises = null; // ADMIN-like par defaut dans les mocks : moduleAutorise(null, x) = true
  h.dernierNumero = 0;
  vi.clearAllMocks();
});

describe("GET /portefeuille", () => {
  it("sert chaque indicateur avec sa methode, et l'avertissement non-avancement", async () => {
    const r = await request(app).get("/api/v2/roadprogress/portefeuille");
    expect(r.status).toBe(200);
    expect(r.body.indicateurs.projetsReferences).toBe(2);
    // 5 photos d'observations + 3 de defauts + 4 d'OT : les perimetres du compte,
    // pas la couverture documentaire du pays.
    expect(r.body.indicateurs.mediasDisponibles).toBe(12);
    expect(r.body.methodes.projetsCartographies).toContain("géométrie");
    expect(r.body.methodes.mediasDisponibles).toContain("n'est pas un avancement");
    expect(r.body.avertissement).toContain("couverture documentaire");
  });

  it("les photos se comptent dans le perimetre du compte : sans le module ordres-travaux, ses photos ne comptent pas", async () => {
    h.modulesAutorises = new Set(["inspections"]);
    const r = await request(app).get("/api/v2/roadprogress/portefeuille");
    expect(r.status).toBe(200);
    expect(r.body.indicateurs.mediasDisponibles).toBe(8);
  });

  it("un compte regional ne compte que ses regions : le SQL porte le predicat territorial", async () => {
    h.regionsVisibles = [2, 3];
    const r = await request(app).get("/api/v2/roadprogress/portefeuille");
    expect(r.status).toBe(200);
    expect(texteSql(h.dernierSql)).toContain('regionId" IN');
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

  it("un compte regional ne recoit que les chantiers de ses regions", async () => {
    h.regionsVisibles = [2];
    const r = await request(app).get("/api/v2/roadprogress/projets");
    expect(r.status).toBe(200);
    expect(h.dernierWhereChantiers?.regionId).toEqual({ in: [2] });
  });

  it("le filtre de requete n'elargit pas le perimetre : equals et in se cumulent sur la colonne", async () => {
    h.regionsVisibles = [2, 3];
    const r = await request(app).get("/api/v2/roadprogress/projets?regionId=2");
    expect(r.status).toBe(200);
    expect(h.dernierWhereChantiers?.regionId).toEqual({ equals: 2, in: [2, 3] });
  });
});

describe("GET /projets/:id", () => {
  it("sert la fiche avec ses comptages ; missions et photos d'OT exigent leurs modules", async () => {
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
    expect(r.status).toBe(200);
    expect(r.body.projet.id).toBe(CH);
    expect(r.body.comptages.missions).toBe(2);
    expect(r.body.comptages.photosOrdresTravaux).toBe(4);
  });

  it("sans le module inspections, missions est null : « pas dans votre perimetre », pas « aucune »", async () => {
    h.modulesAutorises = new Set(["chantiers"]);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
    expect(r.status).toBe(200);
    expect(r.body.comptages.missions).toBeNull();
  });

  it("un chantier hors des regions du compte est introuvable -- meme reponse que l'inconnu", async () => {
    h.regionsVisibles = [2]; // le chantier du harnas est en region 1
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}`);
    expect(r.status).toBe(404);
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

describe("GET /projets/:id/chronologie", () => {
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

  it("404 pour un projet inconnu", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/inconnu/chronologie");
    expect(r.status).toBe(404);
  });

  it("un projet hors des regions du compte n'a pas de chronologie", async () => {
    h.regionsVisibles = [2]; // le chantier du harnas est en region 1
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/chronologie`);
    expect(r.status).toBe(404);
  });
});

describe("GET /projets/geo", () => {
  it("sert les traces GeoJSON sans AUCUN champ financier", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/geo");
    expect(r.status).toBe(200);
    expect(r.body.type).toBe("FeatureCollection");
    expect(r.body.features).toHaveLength(1);
    expect(r.body.features[0].geometry.type).toBe("LineString");
    const props = r.body.features[0].properties as Record<string, unknown>;
    expect(props).toHaveProperty("id");
    expect(props).not.toHaveProperty("montantGnf");
    expect(props).not.toHaveProperty("entreprise");
    expect(props).not.toHaveProperty("bailleur");
    expect(props).not.toHaveProperty("numContrat");
  });
});

describe("GET /projets/:id/medias", () => {
  it("sert l'index des medias : capture distincte du depot, photos d'OT selon le module", async () => {
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/medias`);
    expect(r.status).toBe(200);
    expect(r.body.photos[0].captureLe).toContain("2026-10-05");
    expect(r.body.photos[0].deposeLe).toContain("2026-10-06");
    expect(r.body.ordresTravauxVisibles).toBe(true);
    expect(r.body.photosOrdresTravaux[0].prise).toBe("AVANT");
    expect(r.body.note).toContain("/api/photos/");
  });

  it("sans le module ordres-travaux : photos d'OT absentes et drapeau null, pas 'aucun'", async () => {
    h.modulesAutorises = new Set(["inspections"]);
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/medias`);
    expect(r.status).toBe(200);
    expect(r.body.photosOrdresTravaux).toEqual([]);
    expect(r.body.ordresTravauxVisibles).toBe(false);
  });

  it("404 pour un projet inconnu", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/00000000-0000-4000-8000-000000000000/medias");
    expect(r.status).toBe(404);
  });

  it("un projet hors des regions du compte n'a pas de galerie", async () => {
    h.regionsVisibles = [2]; // le chantier du harnas est en region 1
    const r = await request(app).get(`/api/v2/roadprogress/projets/${CH}/medias`);
    expect(r.status).toBe(404);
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
    expect(dAutrui.status).toBe(403);
    expect(dAutrui.body.message).toContain("créateur");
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
