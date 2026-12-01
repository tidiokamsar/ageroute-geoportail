import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lot G2 (« capture sur le telephone ») : le bloc `capture` de la creation d'une observation (`sync/push`), contrat
 * docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 8.1. Ce que ces tests defendent :
 *   - sans bloc, la charge est celle d'avant (rien d'ecrit dans `natureCapture`) ;
 *   - un lot de photos automatiques est de type AUTRE, sans gravite : sinon `PAYLOAD_INVALIDE:Observation`, rien de cree, rien de
 *     conserve du contenu ;
 *   - D-C1-6 (01/12/2026) : un LECTEUR cree un lot comme un INSPECTEUR ; un role hors de la liste fermee (inconnu, compte absent) est
 *     refuse `CAPTURE_REFUSEE:ROLE_INSUFFISANT`, definitif (pas de `reessayerDansMs`), rien de cree ;
 *   - le bloc est refuse sur `UPDATE` (schema strict d'avant) ;
 *   - une modification qui poserait une gravite ou un autre type sur un lot est refusee `CAPTURE_AUTO_NON_CONSTAT`, avant tout conflit.
 */
const h = vi.hoisted(() => ({
  role: "INSPECTEUR" as string | null,
  observationRead: null as Record<string, unknown> | null,
  observationCurrent: null as Record<string, unknown> | null,
  observationCreated: null as Record<string, unknown> | null,
  observationUpdates: [] as Array<Record<string, unknown>>,
  conflits: [] as Array<Record<string, unknown>>,
  operationsTracees: [] as Array<Record<string, unknown>>,
}));

vi.mock("../lib/prisma", () => ({
  prisma: {
    operationSync: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.operationsTracees.push(data); return data; }),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => { h.operationsTracees.push(create); return create; }),
    },
    defaut: { findUnique: vi.fn(async () => null) },
    observation: { findUnique: vi.fn(async () => h.observationRead) },
    conflitSync: { findFirst: vi.fn(async () => null) },
    $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => run({
      $executeRaw: vi.fn(async () => 0),
      operationSync: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.operationsTracees.push(data); return data; }),
        upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => { h.operationsTracees.push(create); return create; }),
      },
      user: { findUnique: vi.fn(async () => (h.role ? { id: "agent-1", role: h.role } : null)) },
      mission: { findFirst: vi.fn(async () => ({ id: "m1" })) },
      troncon: { findFirst: vi.fn(async () => null) },
      observation: {
        findFirst: vi.fn(async () => h.observationCurrent),
        findUnique: vi.fn(async () => h.observationCurrent),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          h.observationCreated = { ...data, version: 1, deletedAt: null };
          return h.observationCreated;
        }),
        updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.observationUpdates.push(data); return { count: 1 }; }),
      },
      conflitSync: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.conflits.push(data); return { id: "c1", ...data }; }) },
    })),
  },
}));
vi.mock("../lib/geo", () => ({
  synchroniserGeomObservation: vi.fn(async () => undefined),
  setPointGeom: vi.fn(async () => undefined),
  deriveGeomFromTroncon: vi.fn(async () => true),
  deriveGeomFromTronconAbscisse: vi.fn(async () => true),
}));
vi.mock("../utils/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  logAuditTransactionnelle: vi.fn(async () => undefined),
}));

import { appliquer, devientConstat } from "./sync.service";
import { preparerPayloadObservationSync } from "./observation-sync-payload";

const contexte = { appareilId: "device-1", userId: "agent-1" };
const operationId = "22222222-2222-4222-8222-222222222222";
const creation = (payload: Record<string, unknown>) => appliquer({
  operationId, entityType: "Observation", entityId: "lot-1", operation: "CREATE", baseVersion: null, payload,
}, contexte);
const LOT = { type: "AUTRE", observeA: "2026-12-01T09:00:00.000Z", lat: 9.6, lon: -13.6, precisionM: 8, description: "Photos automatiques en roulant, aucun constat", capture: { nature: "PHOTOS_AUTO" } };

beforeEach(() => {
  h.role = "INSPECTEUR";
  h.observationRead = null; h.observationCurrent = null; h.observationCreated = null;
  h.observationUpdates = []; h.conflits = []; h.operationsTracees = [];
});

describe("schema : le bloc capture", () => {
  it("absent : la charge d'avant passe a l'identique, sans cle `capture`", () => {
    const r = preparerPayloadObservationSync("CREATE", { type: "CHAUSSEE", observeA: "2026-12-01T09:00:00.000Z", gravite: "FORTE" });
    expect(r).toEqual({ ok: true, payload: { type: "CHAUSSEE", observeA: "2026-12-01T09:00:00.000Z", gravite: "FORTE" } });
  });

  it("PHOTOS_AUTO de type AUTRE sans gravite : accepte", () => {
    expect(preparerPayloadObservationSync("CREATE", LOT).ok).toBe(true);
  });

  it.each([
    ["un type qualifie", { ...LOT, type: "DEGRADATION" }],
    ["une gravite", { ...LOT, gravite: "FAIBLE" }],
    ["une nature inconnue", { ...LOT, capture: { nature: "VIDEO" } }],
    ["une cle de plus dans le bloc", { ...LOT, capture: { nature: "PHOTOS_AUTO", detection: "nid-de-poule" } }],
  ])("refuse %s", (_nom, payload) => {
    expect(preparerPayloadObservationSync("CREATE", payload).ok).toBe(false);
  });

  it("une gravite nulle est acceptee (equivaut a l'absence)", () => {
    expect(preparerPayloadObservationSync("CREATE", { ...LOT, gravite: null }).ok).toBe(true);
  });

  it("refuse le bloc sur UPDATE (schema strict d'avant)", () => {
    expect(preparerPayloadObservationSync("UPDATE", { capture: { nature: "PHOTOS_AUTO" } }).ok).toBe(false);
  });
});

describe("creation d'un lot de photos automatiques", () => {
  it("INSPECTEUR : cree l'observation avec natureCapture PHOTOS_AUTO ; le bloc n'est pas une colonne", async () => {
    const r = await creation(LOT);
    expect(r.statut).toBe("SYNCHRONISE");
    expect(h.observationCreated).toMatchObject({ type: "AUTRE", natureCapture: "PHOTOS_AUTO", statut: "PROPOSEE", agentId: "agent-1" });
    expect(h.observationCreated).not.toHaveProperty("capture");
    expect(h.observationCreated).not.toHaveProperty("gravite");
  });

  it("observation ordinaire : aucune nature de capture n'est ecrite", async () => {
    await creation({ type: "CHAUSSEE", observeA: "2026-12-01T09:00:00.000Z", lat: 9.6, lon: -13.6 });
    expect(h.observationCreated).not.toHaveProperty("natureCapture");
  });

  it.each(["VISITEUR", null])("role %s (hors liste fermee) : CAPTURE_REFUSEE:ROLE_INSUFFISANT, definitif, rien de cree, contenu non conserve", async (role) => {
    h.role = role;
    const r = await creation(LOT);
    expect(r).toMatchObject({ statut: "REJETE", motif: "CAPTURE_REFUSEE:ROLE_INSUFFISANT" });
    expect(r).not.toHaveProperty("reessayerDansMs");
    expect(h.observationCreated).toBeNull();
    expect(h.operationsTracees.at(-1)?.payload).toEqual({ redacted: true });
  });

  it("D-C1-6 : un LECTEUR cree un lot de photos automatiques (marque, sans gravite) et une observation ordinaire", async () => {
    h.role = "LECTEUR";
    const lot = await creation(LOT);
    expect(lot.statut).toBe("SYNCHRONISE");
    expect(h.observationCreated).toMatchObject({ type: "AUTRE", natureCapture: "PHOTOS_AUTO", statut: "PROPOSEE" });
    expect(h.observationCreated).not.toHaveProperty("gravite");
    h.observationCreated = null;
    const r = await creation({ type: "CHAUSSEE", observeA: "2026-12-01T09:00:00.000Z" });
    expect(r.statut).toBe("SYNCHRONISE");
  });

  it("un lot avec une gravite : PAYLOAD_INVALIDE:Observation, rien de cree", async () => {
    const r = await creation({ ...LOT, gravite: "FORTE" });
    expect(r).toMatchObject({ statut: "REJETE", motif: "PAYLOAD_INVALIDE:Observation" });
    expect(h.observationCreated).toBeNull();
  });
});

describe("modification d'un lot : il ne devient pas un constat", () => {
  const lotEnBase = { id: "lot-1", version: 2, agentId: "agent-1", deletedAt: null, statut: "PROPOSEE", type: "AUTRE", natureCapture: "PHOTOS_AUTO" };
  const maj = (payload: Record<string, unknown>, baseVersion = 2) => appliquer({
    operationId, entityType: "Observation", entityId: "lot-1", operation: "UPDATE", baseVersion, payload,
  }, contexte);

  it("poser une gravite : REJETE CAPTURE_AUTO_NON_CONSTAT, rien d'ecrit", async () => {
    h.observationRead = { id: "lot-1", version: 2 }; h.observationCurrent = { ...lotEnBase };
    const r = await maj({ gravite: "FORTE" });
    expect(r).toMatchObject({ statut: "REJETE", motif: "CAPTURE_AUTO_NON_CONSTAT" });
    expect(h.observationUpdates).toHaveLength(0);
  });

  it("changer le type : meme refus, AVANT tout conflit (version perimee)", async () => {
    h.observationRead = { id: "lot-1", version: 3 }; h.observationCurrent = { ...lotEnBase, version: 3 };
    const r = await maj({ type: "DEGRADATION" }, 2);
    expect(r).toMatchObject({ statut: "REJETE", motif: "CAPTURE_AUTO_NON_CONSTAT" });
    expect(h.conflits).toHaveLength(0);
  });

  it("corriger la description reste permis", async () => {
    h.observationRead = { id: "lot-1", version: 2 }; h.observationCurrent = { ...lotEnBase };
    const r = await maj({ description: "Photos automatiques, pluie forte" });
    expect(r.statut).toBe("SYNCHRONISE");
  });

  it("devientConstat : gravite non nulle ou type autre que AUTRE", () => {
    expect(devientConstat({ gravite: "FAIBLE" })).toBe(true);
    expect(devientConstat({ type: "OUVRAGE" })).toBe(true);
    expect(devientConstat({ type: "AUTRE", gravite: null })).toBe(false);
    expect(devientConstat({ description: "x" })).toBe(false);
  });
});
