import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Lot G2 (« capture sur le telephone »), routes des observations. Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, sections 8.2 et 8.3.
 * Ce que ces tests defendent :
 *   - `POST /:id/audio` : la note vocale devient un media `AUDIO` (type nu, sans `;codecs=`), position par paire, ecriture auditee ;
 *     idempotence par SHA-256 (200, rien de cree), 409 typee si le fichier est sur une autre observation, 404 identique pour « pas a
 *     vous », 400 typees (fichier absent, metadonnees), signature du contenu (415), un role hors liste refuse (403) AVANT toute
 *     ecriture de fichier, un LECTEUR accepte (D-C1-6, 01/12/2026) ;
 *   - `POST /:id/photos` sur un lot `PHOTOS_AUTO` : refuse a un role hors liste (403), le fichier ecrit est retire ; accepte d'un LECTEUR
 *     (D-C1-6) ; une observation ordinaire
 *     garde la regle d'avant (D-C1-6 inchangee) ;
 *   - `POST /:id/validate` : un lot `PHOTOS_AUTO` ne se VALIDE pas (422 typee) ; il se REJETTE.
 */
const h = vi.hoisted(() => ({
  compte: { id: "agent-1", role: "INSPECTEUR" },
  observation: { id: "o1", agentId: "agent-1", natureCapture: null, statut: "PROPOSEE" } as Record<string, unknown> | null,
  mediaExistant: null as Record<string, unknown> | null,
  medias: [] as Record<string, unknown>[],
  audits: [] as Record<string, unknown>[],
  supprimes: [] as string[],
  fichierAudio: true,
  typeAudio: "audio/webm;codecs=opus",
  uploadsAppeles: 0,
  majs: [] as Record<string, unknown>[],
  // Octets lus du fichier recu : par defaut l'en-tete EBML d'un WebM (signature verifiee par la route, revue G2, mineur 1).
  octets: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]),
}));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _r: express.Response, n: express.NextFunction) => { (req as unknown as { user: unknown }).user = { ...h.compte }; n(); },
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: () => (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(),
}));
vi.mock("../territoire/territoire.v2", () => ({
  territoireObservation: (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(),
  territoireConfirmationObservation: (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(),
  regionObservation: vi.fn(async () => 3),
}));
vi.mock("../middleware/upload-photo.middleware", () => ({
  uploadPhoto: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    h.uploadsAppeles += 1;
    Object.assign(req, { file: { path: "uploads/photos/photo-test.jpg", filename: "photo-test.jpg", originalname: "photo.jpg", mimetype: "image/jpeg", size: 12 } });
    next();
  },
  PHOTOS_UPLOAD_DIR: "uploads/photos",
}));
vi.mock("../middleware/upload-audio.middleware", async (importOriginal) => {
  const vrai = await importOriginal<typeof import("../middleware/upload-audio.middleware")>();
  return {
    ...vrai,
    uploadAudio: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      h.uploadsAppeles += 1;
      if (h.fichierAudio) Object.assign(req, { file: { path: "uploads/photos/note-test.weba", filename: "note-test.weba", originalname: "note.webm", mimetype: h.typeAudio, size: 4096 } });
      next();
    },
  };
});
vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(async () => h.octets),
  unlink: vi.fn(async (chemin: string) => { h.supprimes.push(chemin); }),
  readdir: vi.fn(async () => []),
  stat: vi.fn(async () => ({ size: 12 })),
}));
vi.mock("../governance/validation", () => ({ validationPermise: () => ({ permis: true }), EXPLICATIONS: {} }));
vi.mock("../governance/delegation.service", () => ({ verdictDelegation: vi.fn(async () => ({ ok: true })) }));
vi.mock("../lib/qualite", () => ({ enregistrerQualite: vi.fn(async () => undefined) }));
vi.mock("../utils/audit", () => ({
  logAuditTransactionnelle: vi.fn(async (_tx: unknown, p: Record<string, unknown>) => { h.audits.push(p); }),
}));
vi.mock("../lib/prisma", () => {
  const tx = {
    mediaObservation: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { const m = { id: "m1", ...data }; h.medias.push(m); return m; }),
    },
    observation: {
      updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.majs.push(data); return { count: 1 }; }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { h.majs.push(data); return { ...h.observation, ...data }; }),
      findUnique: vi.fn(async () => h.observation),
      findFirst: vi.fn(async () => h.observation),
    },
  };
  return {
    prisma: {
      mission: { findMany: vi.fn(async () => []) },
      observation: {
        findFirst: vi.fn(async (args: { select?: Record<string, unknown>; where: { agentId?: string } }) => {
          const o = h.observation;
          if (!o) return null;
          if (args.where.agentId && args.where.agentId !== o.agentId) return null;
          if (args.select && "_count" in args.select) return { _count: { medias: 0 } };
          return o;
        }),
      },
      mediaObservation: { findUnique: vi.fn(async () => h.mediaExistant) },
      $transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    },
  };
});

import { observationsV2Router } from "./observations.routes";

const app = express();
app.use(express.json());
app.use("/api/v2/observations", observationsV2Router);
// Les erreurs non typees deviennent 500 : un test qui attend un code typé échoue si la route lève au lieu de répondre.
app.use((_e: unknown, _q: express.Request, res: express.Response, _n: express.NextFunction) => { res.status(500).json({ message: "erreur" }); });

beforeEach(() => {
  h.compte = { id: "agent-1", role: "INSPECTEUR" };
  h.observation = { id: "o1", agentId: "agent-1", natureCapture: null, statut: "PROPOSEE" };
  h.mediaExistant = null; h.medias = []; h.audits = []; h.supprimes = []; h.fichierAudio = true; h.typeAudio = "audio/webm;codecs=opus";
  h.uploadsAppeles = 0; h.majs = []; h.octets = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04]);
});

const audio = (corps: Record<string, string> = {}) => request(app).post("/api/v2/observations/o1/audio").send(corps);
const noteRetiree = () => h.supprimes.some((c) => c.split("\\").join("/").endsWith("uploads/photos/note-test.weba"));

describe("POST /observations/:id/audio (note vocale)", () => {
  it("cree un media AUDIO au type nu, avec position et date, et audite l'ecriture", async () => {
    const r = await audio({ lat: "9.5", lon: "-13.7", precisionM: "6", capturedA: "2026-12-01T09:30:00.000Z" });
    expect(r.status).toBe(201);
    expect(h.medias[0]).toMatchObject({ observationId: "o1", type: "AUDIO", mimeType: "audio/webm", lat: 9.5, lon: -13.7, precisionM: 6, tailleOctets: 4096, chemin: "note-test.weba" });
    expect(String(h.medias[0].sha256)).toMatch(/^[0-9a-f]{64}$/);
    expect(h.audits[0]).toMatchObject({ userId: "agent-1", action: "CREATE", entityType: "MediaObservation", entityId: "m1" });
    expect((h.audits[0].after as Record<string, unknown>).type).toBe("AUDIO");
  });

  it("sans position : acceptee, position nulle (jamais inventee)", async () => {
    const r = await audio();
    expect(r.status).toBe(201);
    expect(h.medias[0]).toMatchObject({ lat: null, lon: null, precisionM: null });
  });

  it("contenu qui n'est pas de l'audio annonce (signature absente) : 415 FORMAT_AUDIO_REFUSE, fichier retire, rien de cree", async () => {
    h.octets = Buffer.from("<html><script>alert(1)</script></html>");
    const r = await audio();
    expect(r.status).toBe(415);
    expect(r.body.code).toBe("FORMAT_AUDIO_REFUSE");
    expect(noteRetiree()).toBe(true);
    expect(h.medias).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
  });

  it("latitude sans longitude : 400 METADONNEES_INVALIDES, fichier retire", async () => {
    const r = await audio({ lat: "9.5" });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("METADONNEES_INVALIDES");
    expect(noteRetiree()).toBe(true);
    expect(h.medias).toHaveLength(0);
  });

  it("une cle inconnue dans les metadonnees : 400 (schema strict)", async () => {
    const r = await audio({ transcription: "texte" });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("METADONNEES_INVALIDES");
  });

  it("fichier absent : 400 AUDIO_MANQUANT", async () => {
    h.fichierAudio = false;
    const r = await audio();
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("AUDIO_MANQUANT");
  });

  it("renvoi apres une reponse perdue : 200, la ligne existante, rien de cree", async () => {
    h.mediaExistant = { id: "m0", observationId: "o1", type: "AUDIO" };
    const r = await audio();
    expect(r.status).toBe(200);
    expect(r.body.id).toBe("m0");
    expect(h.medias).toHaveLength(0);
    expect(noteRetiree()).toBe(true);
  });

  it("le meme fichier sur une AUTRE observation : 409 AUDIO_DEJA_RATTACHE", async () => {
    h.mediaExistant = { id: "m0", observationId: "autre", type: "AUDIO" };
    const r = await audio();
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("AUDIO_DEJA_RATTACHE");
    expect(noteRetiree()).toBe(true);
  });

  it("l'observation d'un autre agent : 404 identique a l'inexistante", async () => {
    h.compte = { id: "agent-2", role: "INSPECTEUR" };
    const r1 = await audio();
    h.observation = null;
    const r2 = await audio();
    expect(r1.status).toBe(404);
    expect(r2.status).toBe(404);
    expect(r1.body).toEqual(r2.body);
    expect(h.medias).toHaveLength(0);
  });

  it("un role hors de la liste fermee : 403, et aucun fichier n'est meme recu", async () => {
    h.compte = { id: "agent-1", role: "VISITEUR" };
    const r = await audio();
    expect(r.status).toBe(403);
    expect(h.uploadsAppeles).toBe(0);
    expect(h.medias).toHaveLength(0);
  });

  it("D-C1-6 : un LECTEUR auteur de l'observation joint sa note vocale (201, auditee)", async () => {
    h.compte = { id: "agent-1", role: "LECTEUR" };
    const r = await audio();
    expect(r.status).toBe(201);
    expect(h.medias[0]).toMatchObject({ type: "AUDIO" });
    expect(h.audits[0]).toMatchObject({ userId: "agent-1", action: "CREATE", entityType: "MediaObservation" });
  });

  it("un LECTEUR ne joint pas de note a l'observation d'autrui : 404 identique a l'inexistant", async () => {
    h.compte = { id: "lecteur-2", role: "LECTEUR" };
    const r = await audio();
    expect(r.status).toBe(404);
    expect(h.medias).toHaveLength(0);
  });

  it("un responsable peut joindre une note a l'observation d'un agent", async () => {
    h.compte = { id: "chef", role: "GESTIONNAIRE" };
    const r = await audio();
    expect(r.status).toBe(201);
  });
});

describe("POST /observations/:id/photos sur un lot de photos automatiques", () => {
  it("D-C1-6 : un LECTEUR auteur du lot y joint ses photos (201)", async () => {
    h.compte = { id: "agent-1", role: "LECTEUR" };
    h.observation = { id: "o1", agentId: "agent-1", natureCapture: "PHOTOS_AUTO", statut: "PROPOSEE" };
    const r = await request(app).post("/api/v2/observations/o1/photos").send({});
    expect(r.status).toBe(201);
    expect(h.medias[0]).toMatchObject({ type: "PHOTO" });
  });

  it("un role hors de la liste fermee, auteur du lot : 403, fichier retire, rien de cree", async () => {
    h.compte = { id: "agent-1", role: "VISITEUR" };
    h.observation = { id: "o1", agentId: "agent-1", natureCapture: "PHOTOS_AUTO", statut: "PROPOSEE" };
    const r = await request(app).post("/api/v2/observations/o1/photos").send({});
    expect(r.status).toBe(403);
    expect(h.medias).toHaveLength(0);
    expect(h.supprimes.some((c) => c.split("\\").join("/").endsWith("uploads/photos/photo-test.jpg"))).toBe(true);
  });

  it("un INSPECTEUR : la photo rejoint le lot, avec son cap", async () => {
    h.observation = { id: "o1", agentId: "agent-1", natureCapture: "PHOTOS_AUTO", statut: "PROPOSEE" };
    const r = await request(app).post("/api/v2/observations/o1/photos").send({ lat: "9.5", lon: "-13.7", cap: "87" });
    expect(r.status).toBe(201);
    expect(h.medias[0]).toMatchObject({ type: "PHOTO", cap: 87 });
  });

  it("observation ORDINAIRE et LECTEUR : acceptee (D-C1-6)", async () => {
    h.compte = { id: "agent-1", role: "LECTEUR" };
    const r = await request(app).post("/api/v2/observations/o1/photos").send({});
    expect(r.status).toBe(201);
  });
});

describe("POST /observations/:id/validate sur un lot de photos automatiques", () => {
  it("VALIDEE : 422 CAPTURE_AUTOMATIQUE_NON_VALIDABLE, rien n'est ecrit", async () => {
    h.compte = { id: "chef", role: "GESTIONNAIRE" };
    h.observation = { id: "o1", agentId: "agent-1", natureCapture: "PHOTOS_AUTO", statut: "PROPOSEE", version: 1 };
    const r = await request(app).post("/api/v2/observations/o1/validate").send({ decision: "VALIDEE" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("CAPTURE_AUTOMATIQUE_NON_VALIDABLE");
    expect(h.majs).toHaveLength(0);
  });

  it("REJETEE : le refus ne s'applique pas (la decision passe a la suite de la route)", async () => {
    h.compte = { id: "chef", role: "GESTIONNAIRE" };
    h.observation = { id: "o1", agentId: "agent-1", natureCapture: "PHOTOS_AUTO", statut: "PROPOSEE", version: 1 };
    const r = await request(app).post("/api/v2/observations/o1/validate").send({ decision: "REJETEE", motif: "photo floue" });
    expect(r.body.code).not.toBe("CAPTURE_AUTOMATIQUE_NON_VALIDABLE");
  });
});
