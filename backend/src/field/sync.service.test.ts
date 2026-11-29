import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  catalogue: {
    id: 2,
    code: "ORNIERAGE",
    unite: "METRE",
    mesuresRequises: ["LONGUEUR", "PROFONDEUR"],
    graviteMax: 4,
    actif: true,
  },
  operationExists: null as Record<string, unknown> | null,
  /** Trace qu'une requete concurrente valide APRES la premiere lecture : visible seulement dans la transaction. */
  traceConcurrente: null as Record<string, unknown> | null,
  defautExists: null as Record<string, unknown> | null,
  observationRead: null as Record<string, unknown> | null,
  observationCurrent: null as Record<string, unknown> | null,
  observationCreated: null as Record<string, unknown> | null,
  observationUpdates: [] as Array<{ where: Record<string, unknown>; data: Record<string, unknown> }>,
  missionAccessible: true,
  forceObservationCompareFailure: false,
  operationsTracees: [] as Array<Record<string, unknown>>,
  /** Nombre de transactions qui echouent encore sur une violation d'unicite (course entre deux envois). */
  p2002Restants: 0,
  /** Erreur (autre que P2002) levee par la transaction, et traces ecrites HORS transaction. */
  erreurTransaction: null as Error | null,
  tracesHorsTransaction: [] as Array<Record<string, unknown>>,
  conflitExistant: null as { id: string } | null,
  defautsCrees: [] as Array<Record<string, unknown>>,
  qualites: [] as Array<Record<string, unknown>>,
  setPointGeom: vi.fn(async () => {}),
  synchroniserGeom: vi.fn(async (_tx?: unknown, _id?: string) => {}),
  deriveGeomFromTroncon: vi.fn(async () => true),
  deriveGeomFromTronconAbscisse: vi.fn(async () => true),
  logAudit: vi.fn(async (_params?: Record<string, unknown>) => {}),
}));

vi.mock("../lib/prisma", () => ({
  prisma: {
    operationSync: {
      findUnique: vi.fn(async () => h.operationExists),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.operationsTracees.push(data); return data; }),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => { h.tracesHorsTransaction.push(create); return create; }),
    },
    defaut: { findUnique: vi.fn(async () => h.defautExists) },
    observation: { findUnique: vi.fn(async () => h.observationRead) },
    conflitSync: { findFirst: vi.fn(async () => h.conflitExistant) },
    $transaction: vi.fn(async (run: (tx: unknown) => Promise<unknown>) => {
      if (h.erreurTransaction) throw h.erreurTransaction;
      if (h.p2002Restants > 0) {
        h.p2002Restants -= 1;
        const { Prisma } = await import("@prisma/client");
        throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
      }
      return run({
      $executeRaw: vi.fn(async () => 0),
      operationSync: {
        findUnique: vi.fn(async () => h.traceConcurrente ?? h.operationExists),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.operationsTracees.push(data); return data; }),
        // La trace est un UPSERT : on enregistre ce qui serait cree, et on note si la ligne existait deja.
        upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
          h.operationsTracees.push({ ...create, ...(h.operationExists ? { _miseAJour: true } : {}) });
          return create;
        }),
      },
      catalogueDefaut: { findUnique: vi.fn(async () => h.catalogue) },
      troncon: { findFirst: vi.fn(async () => null) },
      mission: { findFirst: vi.fn(async () => h.missionAccessible ? ({ id: "m1" }) : null) },
      observation: {
        findFirst: vi.fn(async () => ({ id: "o1", missionId: null })),
        findUnique: vi.fn(async () => h.observationCurrent),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          h.observationCreated = { ...data, version: 1, deletedAt: null };
          h.observationCurrent = h.observationCreated;
          return h.observationCreated;
        }),
        updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          h.observationUpdates.push({ where, data });
          if (!h.observationCurrent || h.forceObservationCompareFailure) {
            if (h.forceObservationCompareFailure && h.observationCurrent) {
              h.observationCurrent = { ...h.observationCurrent, version: Number(h.observationCurrent.version) + 1 };
            }
            return { count: 0 };
          }
          if (where.version !== h.observationCurrent.version || where.agentId !== h.observationCurrent.agentId) return { count: 0 };
          h.observationCurrent = { ...h.observationCurrent, ...data };
          return { count: 1 };
        }),
      },
      conflitSync: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "conflict-1", ...data })),
      },
      defaut: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const cree = { ...data, version: 1, updatedAt: new Date("2026-10-08T10:00:00Z") };
          h.defautsCrees.push(cree);
          return cree;
        }),
      },
      valeurQualite: {
        upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => { h.qualites.push(create); return create; }),
      },
      });
    }),
  },
}));

vi.mock("../lib/geo", () => ({
  synchroniserGeomObservation: h.synchroniserGeom,
  setPointGeom: h.setPointGeom,
  deriveGeomFromTroncon: h.deriveGeomFromTroncon,
  deriveGeomFromTronconAbscisse: h.deriveGeomFromTronconAbscisse,
}));
vi.mock("../utils/audit", () => ({
  logAudit: h.logAudit,
  logAuditTransactionnelle: vi.fn(async (_tx: unknown, params: Record<string, unknown>) => { h.logAudit(params); }),
}));

import { Prisma } from "@prisma/client";
import { appliquer, champReferenceInconnue, rejetRetentable } from "./sync.service";

const contexte = { appareilId: "device-1", userId: "agent-1" };
const operationId = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  h.operationExists = null;
  h.traceConcurrente = null;
  h.defautExists = null;
  h.observationRead = null;
  h.observationCurrent = null;
  h.observationCreated = null;
  h.observationUpdates = [];
  h.missionAccessible = true;
  h.forceObservationCompareFailure = false;
  h.operationsTracees = [];
  h.p2002Restants = 0;
  h.erreurTransaction = null;
  h.tracesHorsTransaction = [];
  h.conflitExistant = null;
  h.defautsCrees = [];
  h.qualites = [];
  vi.clearAllMocks();
});

describe("synchronisation des défauts", () => {
  it("crée un défaut proposé, mesure la quantité et conserve la provenance", async () => {
    const resultat = await appliquer({
      operationId,
      entityType: "Defaut",
      entityId: "defaut-1",
      operation: "CREATE",
      baseVersion: null,
      payload: {
        catalogueCode: "ORNIERAGE",
        lat: 9.5,
        lon: -13.7,
        mesures: { longueurM: 50, profondeurM: 0.04 },
        gravite: 2,
      },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "SYNCHRONISE", entityId: "defaut-1", version: 1 });
    expect(h.defautsCrees[0]).toMatchObject({
      id: "defaut-1",
      clientOperationId: operationId,
      constateParId: "agent-1",
      statutValidation: "A_VALIDER",
      quantite: 50,
      methodeQuantite: "LONGUEUR",
    });
    expect(h.qualites[0]).toMatchObject({ entityType: "Defaut", champ: "quantite", statut: "DERIVED" });
    expect(h.operationsTracees[0]).toMatchObject({ entityType: "Defaut", statut: "SYNCHRONISE" });
    expect(h.setPointGeom).toHaveBeenCalledWith("defauts", "defaut-1", 9.5, -13.7);
  });

  it("refuse un payload qui tente de choisir l'auteur ou le statut officiel", async () => {
    const resultat = await appliquer({
      operationId,
      entityType: "Defaut",
      entityId: "defaut-1",
      operation: "CREATE",
      baseVersion: null,
      payload: {
        catalogueCode: "ORNIERAGE",
        lat: 9.5,
        lon: -13.7,
        constateParId: "autre-agent",
        statutValidation: "VALIDE",
      },
    }, contexte);

    expect(resultat.statut).toBe("REJETE");
    expect(resultat.motif).toContain("PAYLOAD_INVALIDE");
    expect(h.defautsCrees).toHaveLength(0);
    expect(h.operationsTracees[0]).toMatchObject({ statut: "REJETE" });
    expect(h.operationsTracees[0].payload).toEqual({ redacted: true });
  });

  it("ne révèle pas l'identifiant d'une opération connue d'un autre compte", async () => {
    h.operationExists = { entityId: "secret-defaut", statut: "SYNCHRONISE", userId: "agent-2" };
    const resultat = await appliquer({
      operationId,
      entityType: "Defaut",
      entityId: "defaut-1",
      operation: "CREATE",
      baseVersion: null,
      payload: {},
    }, contexte);

    expect(resultat).toMatchObject({ statut: "REJETE", motif: "OPERATION_NON_AUTORISEE" });
    expect(resultat).not.toHaveProperty("entityId");
  });

  it("ne révèle pas un défaut existant sous une clé d'idempotence d'un autre auteur", async () => {
    h.defautExists = { id: "secret-defaut", version: 1, constateParId: "agent-2" };
    const resultat = await appliquer({
      operationId,
      entityType: "Defaut",
      entityId: "defaut-1",
      operation: "CREATE",
      baseVersion: null,
      payload: { catalogueCode: "ORNIERAGE", lat: 9.5, lon: -13.7 },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "REJETE", motif: "OPERATION_NON_AUTORISEE" });
    expect(resultat).not.toHaveProperty("entityId");
    expect(h.operationsTracees).toHaveLength(0);
  });

  it("rejette les mises à jour de défaut tant que les transitions métier dédiées ne sont pas synchronisables", async () => {
    const resultat = await appliquer({
      operationId,
      entityType: "Defaut",
      entityId: "defaut-1",
      operation: "UPDATE",
      baseVersion: 1,
      payload: { etat: "TRAITE" },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "REJETE", motif: "OPERATION_NON_SUPPORTEE:Defaut:UPDATE" });
    expect(h.defautsCrees).toHaveLength(0);
  });
});

describe("synchronisation des observations", () => {
  it("attribue l'auteur au compte authentifié et crée une proposition", async () => {
    const resultat = await appliquer({
      operationId,
      entityType: "Observation",
      entityId: "observation-1",
      operation: "CREATE",
      baseVersion: null,
      payload: { type: "CHAUSSEE", observeA: "2026-10-08T10:00:00.000Z", description: "Fissure" },
    }, contexte);

    expect(resultat.statut).toBe("SYNCHRONISE");
    // Defaut D1 : le point de la carte est pose pour l'observation creee, dans la transaction.
    expect(h.synchroniserGeom).toHaveBeenCalledWith(expect.anything(), "observation-1");
    expect(h.observationCreated).toMatchObject({
      id: "observation-1",
      clientOperationId: operationId,
      agentId: "agent-1",
      statut: "PROPOSEE",
      type: "CHAUSSEE",
      observeA: new Date("2026-10-08T10:00:00.000Z"),
    });
    expect(h.observationCreated).not.toHaveProperty("validateurId");
  });

  it("rejette et masque les payloads qui essaient de choisir auteur ou validation", async () => {
    const resultat = await appliquer({
      operationId,
      entityType: "Observation",
      entityId: "observation-1",
      operation: "CREATE",
      baseVersion: null,
      payload: {
        type: "CHAUSSEE", observeA: "2026-10-08T10:00:00.000Z",
        statut: "VALIDEE", validateurId: "agent-1", agentId: "agent-2",
      },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "REJETE", motif: "PAYLOAD_INVALIDE:Observation" });
    expect(h.observationCreated).toBeNull();
    expect(h.operationsTracees[0].payload).toEqual({ redacted: true });
  });

  it("rejette une création rattachée à une mission hors périmètre", async () => {
    h.missionAccessible = false;
    const resultat = await appliquer({
      operationId,
      entityType: "Observation",
      entityId: "observation-1",
      operation: "CREATE",
      baseVersion: null,
      payload: {
        type: "CHAUSSEE", observeA: "2026-10-08T10:00:00.000Z",
        missionId: "00000000-0000-4000-8000-000000000002",
      },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "REJETE", motif: "MISSION_NON_AUTORISEE" });
    expect(h.observationCreated).toBeNull();
    expect(h.operationsTracees[0].payload).toEqual({ redacted: true });
  });

  it("applique une mise à jour de son auteur avec comparaison atomique de version", async () => {
    h.observationRead = { id: "observation-1", version: 3 };
    h.observationCurrent = {
      id: "observation-1", version: 3, agentId: "agent-1", statut: "PROPOSEE", deletedAt: null,
    };
    const resultat = await appliquer({
      operationId,
      entityType: "Observation",
      entityId: "observation-1",
      operation: "UPDATE",
      baseVersion: 3,
      payload: { description: "Description corrigée" },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "SYNCHRONISE", version: 4 });
    expect(h.observationUpdates[0]).toMatchObject({
      where: { id: "observation-1", version: 3, agentId: "agent-1", deletedAt: null },
      data: { description: "Description corrigée", version: 4 },
    });
  });

  it("conserve un conflit si la version change entre lecture et mise à jour", async () => {
    h.observationRead = { id: "observation-1", version: 3 };
    h.observationCurrent = {
      id: "observation-1", version: 3, agentId: "agent-1", statut: "PROPOSEE", deletedAt: null,
    };
    h.forceObservationCompareFailure = true;
    const resultat = await appliquer({
      operationId,
      entityType: "Observation",
      entityId: "observation-1",
      operation: "UPDATE",
      baseVersion: 3,
      payload: { description: "Description concurrente" },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "CONFLIT", motif: "VERSION_MODIFIEE", conflitId: "conflict-1" });
    expect(h.observationCurrent?.version).toBe(4);
    expect(h.operationsTracees[0]).toMatchObject({ statut: "CONFLIT" });
  });

  it("refuse les modifications d'une observation d'un autre auteur", async () => {
    h.observationRead = { id: "observation-1", version: 2 };
    h.observationCurrent = {
      id: "observation-1", version: 2, agentId: "agent-2", statut: "PROPOSEE", deletedAt: null,
    };
    const resultat = await appliquer({
      operationId,
      entityType: "Observation",
      entityId: "observation-1",
      operation: "UPDATE",
      baseVersion: 2,
      payload: { description: "Tenter une modification tierce" },
    }, contexte);

    expect(resultat).toMatchObject({ statut: "REJETE", motif: "OPERATION_NON_AUTORISEE" });
    expect(h.observationUpdates).toHaveLength(0);
  });
});

/**
 * Le rejeu d'une operation deja enregistree rend SON resultat, pas toujours « deja traitee ».
 *
 * Avant : toute operation connue etait rendue `REJOUEE`, c'est-a-dire comme un succes, meme si
 * elle avait ete REFUSEE ou mise en CONFLIT. Le telephone la retirait de sa file : saisie perdue
 * sans erreur. Eprouve en base par `tests-integration/sync.integration.mts` (A7.4, A8.1, A8.2).
 */
describe("rejeu d'une operation deja enregistree", () => {
  const op = (extra: Record<string, unknown> = {}) => ({
    operationId, entityType: "Observation", entityId: "observation-1", operation: "UPDATE" as const,
    baseVersion: 1, payload: { description: "Corrigee" }, ...extra,
  });

  it("un succes enregistre est rendu REJOUEE, sans rien ecrire", async () => {
    h.operationExists = { entityId: "observation-1", entityType: "Observation", statut: "SYNCHRONISE", userId: "agent-1", derniereErreur: null };
    const r = await appliquer(op(), contexte);
    expect(r).toEqual({ operationId, statut: "REJOUEE", entityId: "observation-1" });
    expect(h.operationsTracees).toHaveLength(0);
    expect(h.observationUpdates).toHaveLength(0);
  });

  it("un CONFLIT enregistre reste un conflit, avec le meme identifiant, et n'est pas rendu comme un succes", async () => {
    h.operationExists = { entityId: "observation-1", entityType: "Observation", statut: "CONFLIT", userId: "agent-1", derniereErreur: "VERSION_PERIMEE" };
    h.conflitExistant = { id: "conflit-42" };
    const r = await appliquer(op(), contexte);
    expect(r).toEqual({ operationId, statut: "CONFLIT", motif: "VERSION_PERIMEE", conflitId: "conflit-42" });
    expect(h.operationsTracees).toHaveLength(0);
  });

  it("un refus DEFINITIF reste un refus, avec son motif, et n'est pas reevalue", async () => {
    h.operationExists = { entityId: "observation-1", entityType: "Observation", statut: "REJETE", userId: "agent-1", derniereErreur: "PAYLOAD_INVALIDE:Observation" };
    const r = await appliquer(op(), contexte);
    expect(r).toEqual({ operationId, statut: "REJETE", motif: "PAYLOAD_INVALIDE:Observation" });
    expect(h.operationsTracees).toHaveLength(0);
  });

  it("un conflit tranche cote serveur reste REJETE pour le telephone qui renvoie l'operation", async () => {
    h.operationExists = { entityId: "observation-1", entityType: "Observation", statut: "REJETE", userId: "agent-1", derniereErreur: "CONFLIT_RESOLU_VERSION_SERVEUR" };
    expect(await appliquer(op(), contexte)).toMatchObject({ statut: "REJETE", motif: "CONFLIT_RESOLU_VERSION_SERVEUR" });
  });

  it("un refus TEMPORAIRE (entite pas encore creee) est REEVALUE au renvoi, et la trace est mise a jour", async () => {
    h.operationExists = { entityId: "observation-1", entityType: "Observation", statut: "REJETE", userId: "agent-1", derniereErreur: "ENTITE_INTROUVABLE" };
    // Entre-temps, la creation est arrivee (ordre inverse d'un lot).
    h.observationRead = { id: "observation-1", version: 1 };
    h.observationCurrent = { id: "observation-1", version: 1, agentId: "agent-1", statut: "PROPOSEE", deletedAt: null };
    const r = await appliquer(op(), contexte);
    expect(r).toMatchObject({ statut: "SYNCHRONISE", version: 2 });
    expect(h.observationUpdates).toHaveLength(1);
    expect(h.operationsTracees[0]).toMatchObject({ statut: "SYNCHRONISE", _miseAJour: true });
  });

  it("un refus temporaire dont l'entite manque TOUJOURS reste un refus temporaire", async () => {
    h.operationExists = { entityId: "observation-1", entityType: "Observation", statut: "REJETE", userId: "agent-1", derniereErreur: "ENTITE_INTROUVABLE" };
    const r = await appliquer(op(), contexte);
    expect(r).toMatchObject({ statut: "REJETE", motif: "ENTITE_INTROUVABLE" });
    expect(typeof r.reessayerDansMs).toBe("number");
    expect(h.observationUpdates).toHaveLength(0);
  });

  it("deux envois simultanes : la perdante de la course reessaie UNE fois et aboutit", async () => {
    h.p2002Restants = 1;
    const r = await appliquer({ ...op(), operation: "CREATE" as const, baseVersion: null, payload: { type: "CHAUSSEE", observeA: "2026-10-08T10:00:00.000Z" } }, contexte);
    expect(r.statut).toBe("SYNCHRONISE");
    expect(h.operationsTracees).toHaveLength(1);
  });

  it("la gagnante valide entre la premiere lecture et la transaction : la perdante rend REJOUEE, sans conflit ni ecrasement de la trace", async () => {
    // La premiere lecture ne voit rien ; l'entite existe deja (la gagnante a valide) : sans la relecture sous verrou,
    // decider() rendrait CONFLIT / DEJA_EXISTANTE et la trace SYNCHRONISE serait ecrasee.
    h.observationRead = { id: "observation-1", version: 1 };
    h.traceConcurrente = { entityId: "observation-1", entityType: "Observation", statut: "SYNCHRONISE", userId: "agent-1", derniereErreur: null };
    const r = await appliquer({ ...op(), operation: "CREATE" as const, baseVersion: null, payload: { type: "CHAUSSEE", observeA: "2026-10-08T10:00:00.000Z" } }, contexte);
    expect(r).toMatchObject({ statut: "REJOUEE", entityId: "observation-1" });
    expect(h.operationsTracees).toHaveLength(0);
  });

  it("une violation d'unicite qui persiste n'est pas avalee : elle remonte apres le seul reessai", async () => {
    h.p2002Restants = 2;
    await expect(appliquer({ ...op(), operation: "CREATE" as const, baseVersion: null, payload: { type: "CHAUSSEE", observeA: "2026-10-08T10:00:00.000Z" } }, contexte))
      .rejects.toMatchObject({ code: "P2002" });
  });

  it("l'operation d'un autre compte reste invisible, meme si elle est en conflit", async () => {
    h.operationExists = { entityId: "secret", entityType: "Observation", statut: "CONFLIT", userId: "agent-2", derniereErreur: "VERSION_PERIMEE" };
    const r = await appliquer(op(), contexte);
    expect(r).toEqual({ operationId, statut: "REJETE", motif: "OPERATION_NON_AUTORISEE" });
  });
});

describe("reference inconnue : un refus, pas une panne", () => {
  const p2003 = (field_name: string) => new Prisma.PrismaClientKnownRequestError("Foreign key constraint violated", { code: "P2003", clientVersion: "test", meta: { field_name } });

  it("reconnait une violation de cle etrangere et nomme le champ", () => {
    expect(champReferenceInconnue(p2003("portions_revetement_fkey (index)"))).toBe("revetement");
    expect(champReferenceInconnue(p2003("observations_tronconId_fkey (index)"))).toBe("tronconId");
    expect(champReferenceInconnue(p2003("inconnu"))).toBe("");
    const brut = new Prisma.PrismaClientKnownRequestError("raw", { code: "P2010", clientVersion: "test", meta: { code: "23503" } });
    expect(champReferenceInconnue(brut)).toBe("");
  });

  it("ne confond pas avec les autres erreurs", () => {
    expect(champReferenceInconnue(new Error("x"))).toBeUndefined();
    expect(champReferenceInconnue(new Prisma.PrismaClientKnownRequestError("u", { code: "P2002", clientVersion: "test" }))).toBeUndefined();
  });

  it("une creation dont la reference est inconnue rend REJETE retentable, trace sans payload, au lieu de lever", async () => {
    h.erreurTransaction = p2003("portions_revetement_fkey (index)");
    const r = await appliquer({ operationId, entityType: "Portion", entityId: "11111111-1111-4111-8111-aaaaaaaaaaaa", operation: "CREATE", baseVersion: null, payload: {} }, contexte);
    expect(r).toMatchObject({ statut: "REJETE", motif: "REFERENCE_INCONNUE:revetement" });
    expect(typeof r.reessayerDansMs).toBe("number");
    expect(h.tracesHorsTransaction[0]).toMatchObject({ statut: "REJETE", derniereErreur: "REFERENCE_INCONNUE:revetement", payload: { redacted: true } });
  });

  it("le renvoi d'une operation a reference inconnue est reevalue, comme ENTITE_INTROUVABLE", () => {
    expect(rejetRetentable("Portion", "REFERENCE_INCONNUE:revetement")).toBe(true);
    expect(rejetRetentable("Observation", "REFERENCE_INCONNUE:tronconId")).toBe(true);
    expect(rejetRetentable("Defaut", "REFERENCE_INCONNUE")).toBe(true);
  });
});

describe("rejetRetentable", () => {
  it("l'entite pas encore la est retentable, quel que soit le type", () => {
    expect(rejetRetentable("Observation", "ENTITE_INTROUVABLE")).toBe(true);
    expect(rejetRetentable("Defaut", "ENTITE_INTROUVABLE")).toBe(true);
  });
  it("un refus de portion non definitif est retentable, un refus definitif non", () => {
    expect(rejetRetentable("Portion", "TRONCON_INTROUVABLE")).toBe(true);
    expect(rejetRetentable("Portion", "CHEVAUCHE_UNE_VALIDEE")).toBe(false);
    expect(rejetRetentable("Portion", "PAYLOAD_INVALIDE")).toBe(false);
  });
  it("tout le reste est definitif", () => {
    for (const motif of ["PAYLOAD_INVALIDE:Observation", "OPERATION_NON_AUTORISEE", "MISSION_NON_AUTORISEE", "VERSION_MANQUANTE", "TYPE_DEFAUT_INCONNU"]) {
      expect(rejetRetentable("Observation", motif)).toBe(false);
    }
    expect(rejetRetentable("Observation", null)).toBe(false);
  });
});
