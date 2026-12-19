import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Lot 3 « Preuves » : GET /projets/:id/medias -- l'index des médias d'un projet (cahier §8).
 * Ce que ces tests défendent :
 *   - CHAQUE SOURCE PORTE SON MODULE : sans `inspections` ni les médias d'observations ni ceux
 *     des défauts ; sans `ordres-travaux` aucune photo d'OT ; sans `documents`+`troncons`
 *     aucune pièce ; sans `ouvrages` aucune photo d'ouvrage (visibilite le dit, jamais « 0 ») ;
 *   - MÉTADONNÉES SÉPARÉES : capture != dépôt != validation ; empreinte SHA-256 servie quand la
 *     source la porte (observations, défauts), jamais inventée pour les sources qui ne la portent
 *     pas (OT, pièces, photos d'ouvrages) ;
 *   - TOUT LIEN SERVI EST « CONFIRME » : aucune proximité, aucune table de liens proposés inventée ;
 *   - FILTRES : type, fenêtres de capture et de dépôt (un média sans la date demandée n'y entre
 *     jamais), statut dans le vocabulaire de chaque source, ouvrage par clé métier ; valeur
 *     inconnue = 422 ;
 *   - PÉRIMÈTRE TERRITORIAL SUR TOUT, TOTAUX COMPRIS : un OT sans région est invisible d'un compte
 *     régional ; les pièces suivent la région de leur tronçon ; les photos d'ouvrages, la région
 *     de l'ouvrage ;
 *   - AUCUN CHAMP FINANCIER dans aucun select envoyé à Prisma.
 */

const h = vi.hoisted(() => ({
  compte: { id: "u1", role: "GESTIONNAIRE" },
  modules: null as Set<string> | null,
  regions: null as number[] | null,
  chantier: null as Record<string, unknown> | null,
  sectionsLien: [] as Record<string, unknown>[],
  mediasObservation: [] as Record<string, unknown>[],
  mediasDefaut: [] as Record<string, unknown>[],
  photosOt: [] as Record<string, unknown>[],
  documents: [] as Record<string, unknown>[],
  ouvrages: [] as Record<string, unknown>[],
  validationsDefauts: [] as Record<string, unknown>[],
  selects: [] as unknown[],
  wheres: [] as unknown[],
  appelMediaObservation: 0,
  appelMediaDefaut: 0,
  appelPhotoOt: 0,
  appelDocument: 0,
  appelOuvrage: 0,
}));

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
      if (roles.includes((req as unknown as { user: { role: string } }).user.role)) return n();
      return res.status(403).json({ error: "Rôle insuffisant" });
    },
}));
vi.mock("../lib/access", () => ({
  moduleAutorise: (m: Set<string> | null, cle: string) => m === null || m.has(cle),
  modulesAutorisesDe: vi.fn(async () => h.modules),
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: (cle: string) => (_req: express.Request, res: express.Response, n: express.NextFunction) =>
    h.modules === null || h.modules.has(cle) ? n() : res.status(403).json({ message: "Module non autorisé" }),
}));
vi.mock("../territoire/territoire.lecture", () => ({
  regionsVisibles: vi.fn(async () => h.regions),
  filtreRegion: vi.fn(async () => (h.regions === null ? {} : { regionId: { in: h.regions } })),
}));
vi.mock("./observations.routes", () => ({
  // Le périmètre des observations a SES tests ; ici on paramètre ce que l'index en reçoit.
  perimetreObservations: vi.fn(async () => ({})),
}));
vi.mock("./defauts.routes", () => ({
  perimetreDefauts: vi.fn(async () => ({})),
}));

vi.mock("../lib/prisma", () => {
  /** Simule la sémantique `regionId: { in: [...] }` : une ligne sans région n'y entre jamais. */
  const dansRegions = (ligne: { regionId?: number | null }, filtre: { regionId?: { in: number[] } } | undefined) =>
    !filtre?.regionId || (ligne.regionId != null && filtre.regionId.in.includes(ligne.regionId));
  const note = (args: { select?: unknown; where?: unknown }) => {
    if (args.select) h.selects.push(args.select);
    if (args.where) h.wheres.push(args.where);
  };
  return {
    prisma: {
      chantier: {
        findFirst: vi.fn(async (args: { where: { id?: string; regionId?: { in: number[] } }; select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          const c = h.chantier;
          if (!c || c.id !== args.where.id) return null;
          if (args.where.regionId && !args.where.regionId.in.includes(c.regionId as number)) return null;
          return c;
        }),
      },
      chantierSection: {
        findMany: vi.fn(async (args: { select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          return h.sectionsLien;
        }),
      },
      mediaObservation: {
        findMany: vi.fn(async (args: { where?: Record<string, unknown>; select?: unknown }) => {
          note(args);
          h.appelMediaObservation += 1;
          return h.mediasObservation;
        }),
      },
      mediaDefaut: {
        findMany: vi.fn(async (args: { where?: Record<string, unknown>; select?: unknown }) => {
          note(args);
          h.appelMediaDefaut += 1;
          return h.mediasDefaut;
        }),
      },
      otPhoto: {
        findMany: vi.fn(async (args: { where?: Record<string, unknown>; select?: unknown }) => {
          note(args);
          h.appelPhotoOt += 1;
          const ot = args.where?.ot as { regionId?: { in: number[] } } | undefined;
          return h.photosOt.filter((p) => dansRegions((p.ot ?? {}) as { regionId?: number | null }, ot));
        }),
      },
      document: {
        findMany: vi.fn(async (args: { where?: Record<string, unknown>; select?: unknown }) => {
          note(args);
          h.appelDocument += 1;
          const filtre = args.where?.troncon as { regionId?: { in: number[] } } | undefined;
          return h.documents.filter((d) => dansRegions((d.troncon ?? {}) as { regionId?: number | null }, filtre));
        }),
      },
      ouvrage: {
        findMany: vi.fn(async (args: { where?: Record<string, unknown>; select?: unknown }) => {
          note(args);
          h.appelOuvrage += 1;
          const filtre = args.where as { regionId?: { in: number[] } } | undefined;
          return h.ouvrages.filter((o) => dansRegions(o as { regionId?: number | null }, filtre));
        }),
      },
      validation: {
        findMany: vi.fn(async (args: { select?: unknown }) => {
          if (args.select) h.selects.push(args.select);
          return h.validationsDefauts;
        }),
      },
    },
  };
});

import { roadprogressV2Router } from "./roadprogress.routes";
import { errorHandler } from "../middleware/error.middleware";

const app = express();
app.use(express.json());
app.use("/api/v2/roadprogress", roadprogressV2Router);
app.use(errorHandler);

const FINANCIER = /entreprise|bailleur|montant|numContrat|coutEstime|coutReel|coutRehab|"observations"/i;
const PROJET = { id: "c1", regionId: 3, tronconId: "t1", deletedAt: null };

/** Photo d'observation : capture, dépôt et validation du constat distincts, GPS et empreinte portés par la source. */
const photoObs = {
  id: "m1", type: "PHOTO", chemin: "abc-1.jpg", cheminVignette: null, sha256: "fa11e...1", mimeType: "image/jpeg",
  tailleOctets: 1_048_576, lat: 9.64, lon: -13.59, precisionM: 5, cap: 45, capturedA: new Date("2026-05-01T08:00:00Z"),
  createdAt: new Date("2026-05-02T09:00:00Z"), observationId: "o1",
  observation: { statut: "VALIDEE", valideeA: new Date("2026-05-03T10:00:00Z"), ouvrageId: "oa1", agent: { nomComplet: "Agent synthétique" }, validateur: { nomComplet: "Validateur synthétique" } },
};
const audioObs = {
  ...photoObs, id: "m2", type: "AUDIO", chemin: "def-2.weba", sha256: "fa11e...2", mimeType: "audio/webm",
  capturedA: new Date("2026-05-01T08:30:00Z"), observation: { ...photoObs.observation, statut: "PROPOSEE", valideeA: null, validateur: null },
};
const photoDefaut = {
  id: "md1", type: "PHOTO", chemin: "ghi-3.jpg", cheminVignette: null, sha256: "fa11e...3", mimeType: "image/png",
  tailleOctets: 2_048, lat: 9.65, lon: -13.58, precisionM: 8, cap: null, capturedA: new Date("2026-04-10T07:00:00Z"),
  createdAt: new Date("2026-04-11T07:30:00Z"), defautId: "d1",
  defaut: { statutValidation: "A_VALIDER", ouvrageId: null, constatePar: { nomComplet: "Constatant synthétique" } },
};
const photoOtd = {
  id: "mo1", fileName: "jkl-4.jpg", type: "AVANT", priseLe: new Date("2026-03-01T06:00:00Z"),
  lat: 9.66, lon: -13.57, otId: "ot1", ot: { ouvrageId: "oa1", regionId: 3 },
};
const pieceDoc = {
  id: "doc1", titre: "Plan d'exécution", type: "PLAN", annee: 2026, fileName: "plan.pdf", mimeType: "application/pdf",
  sizeBytes: 12_345, createdAt: new Date("2026-02-01T00:00:00Z"), tronconId: "t1", troncon: { id: "t1", code: "RN1-02", nom: "Coyah - Kindia", regionId: 3 },
};
const ouvragePhoto = { id: "oa1", nom: "Pont de Kolente", regionId: 3, photos: ["ph1.jpg", "ph2.png"] };

beforeEach(() => {
  h.compte = { id: "u1", role: "GESTIONNAIRE" };
  h.modules = null;
  h.regions = null;
  h.chantier = { ...PROJET };
  h.sectionsLien = [];
  h.mediasObservation = [photoObs, audioObs];
  h.mediasDefaut = [photoDefaut];
  h.photosOt = [photoOtd];
  h.documents = [pieceDoc];
  h.ouvrages = [ouvragePhoto];
  h.validationsDefauts = [];
  h.selects = [];
  h.wheres = [];
  h.appelMediaObservation = 0;
  h.appelMediaDefaut = 0;
  h.appelPhotoOt = 0;
  h.appelDocument = 0;
  h.appelOuvrage = 0;
});

describe("GET /projets/:id/medias : accès et 404 uniforme", () => {
  it("404 identique pour un projet inconnu et hors du périmètre régional", async () => {
    h.chantier = null;
    const inconnu = await request(app).get("/api/v2/roadprogress/projets/zz/medias");
    h.regions = [9];
    const hors = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(inconnu.status).toBe(404);
    expect(hors.status).toBe(404);
    expect(hors.body).toEqual(inconnu.body);
  });

  it("valeur de type ou de statut inconnue : 422 explicite, aucune lecture", async () => {
    expect((await request(app).get("/api/v2/roadprogress/projets/c1/medias?type=VIDEO")).status).toBe(422);
    expect((await request(app).get("/api/v2/roadprogress/projets/c1/medias?statut=TERMINE")).status).toBe(422);
    expect(h.appelMediaObservation).toBe(0);
    expect(h.appelPhotoOt).toBe(0);
  });
});

describe("Chaque source porte le contrôle de SON module", () => {
  it("sans le module Inspections : ni médias d'observations ni médias de défauts, l'absence dite par visibilite", async () => {
    h.modules = new Set(["ordres-travaux", "documents", "troncons", "ouvrages", "chantiers"]);
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.status).toBe(200);
    expect(r.body.modules.inspections).toBe(false);
    expect(r.body.medias.some((m: { source: string }) => m.source === "OBSERVATION" || m.source === "DEFAUT")).toBe(false);
    expect(h.appelMediaObservation).toBe(0);
    expect(h.appelMediaDefaut).toBe(0);
    expect(r.body.comptes.observations).toBe(0);
    expect(r.body.comptes.total).toBeGreaterThan(0);
  });

  it("sans le module Ordres de travaux : aucune photo d'OT lue ni servie", async () => {
    h.modules = new Set(["inspections", "documents", "troncons", "ouvrages", "chantiers"]);
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.body.modules["ordres-travaux"]).toBe(false);
    expect(h.appelPhotoOt).toBe(0);
    expect(r.body.medias.some((m: { source: string }) => m.source === "ORDRE_TRAVAUX")).toBe(false);
  });

  it("sans les modules Documents et Tronçons : aucune pièce du référentiel", async () => {
    h.modules = new Set(["inspections", "ordres-travaux", "ouvrages", "chantiers"]);
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.body.modules.documents).toBe(false);
    expect(h.appelDocument).toBe(0);
    expect(r.body.medias.some((m: { source: string }) => m.source === "DOCUMENT")).toBe(false);
  });

  it("sans le module Ouvrages : aucune photo d'ouvrage", async () => {
    h.modules = new Set(["inspections", "ordres-travaux", "documents", "troncons", "chantiers"]);
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.body.modules.ouvrages).toBe(false);
    expect(h.appelOuvrage).toBe(0);
    expect(r.body.medias.some((m: { source: string }) => m.source === "OUVRAGE")).toBe(false);
  });
});

describe("Métadonnées minimales (§8.2)", () => {
  it("photo d'observation : empreinte, MIME, taille, format, trois dates distinctes, position déclarée, auteur", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const p = r.body.medias.find((m: { id: string }) => m.id === "m1");
    expect(p).toMatchObject({
      source: "OBSERVATION", type: "PHOTO", moduleSource: "inspections",
      identite: { mimeType: "image/jpeg", tailleOctets: 1_048_576, sha256: "fa11e...1", format: "jpg" },
      temps: {
        captureLe: new Date("2026-05-01T08:00:00Z").toISOString(),
        deposeLe: new Date("2026-05-02T09:00:00Z").toISOString(),
        valideLe: new Date("2026-05-03T10:00:00Z").toISOString(),
      },
      position: { lat: 9.64, lon: -13.59, precisionM: 5, cap: 45 },
      auteur: "Agent synthétique",
      etatConstat: { statut: "VALIDEE", decidePar: "Validateur synthétique" },
    });
    expect(p.temps.captureLe).not.toBe(p.temps.deposeLe);
    expect(p.temps.deposeLe).not.toBe(p.temps.valideLe);
    expect(p.position.source).toMatch(/déclarées à la capture/);
    expect(p.rattachement.typeLien).toBe("CONFIRME");
    expect(p.rattachement.observationId).toBe("o1");
  });

  it("note vocale : type AUDIO distinct, sans être présentée comme une photo", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const a = r.body.medias.find((m: { id: string }) => m.id === "m2");
    expect(a.type).toBe("AUDIO");
    expect(a.rattachement.detail).toMatch(/Note vocale/);
  });

  it("photo d'OT : ce que la source ne porte pas reste « null », jamais inventé", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const p = r.body.medias.find((m: { id: string }) => m.id === "mo1");
    expect(p).toMatchObject({
      source: "ORDRE_TRAVAUX", type: "PHOTO_OT", moduleSource: "ordres-travaux",
      identite: { mimeType: null, tailleOctets: null, sha256: null, format: "jpg" },
      temps: { captureLe: new Date("2026-03-01T06:00:00Z").toISOString(), deposeLe: null, valideLe: null },
      auteur: null, etatConstat: null,
    });
    expect(p.rattachement.ouvrageId).toBe("oa1");
  });

  it("défaut : validation lue dans la table commune, dernière décision avec sa date et son décideur", async () => {
    h.validationsDefauts = [
      { entityId: "d1", statutApres: "A_CORRIGER", decideA: new Date("2026-04-12T10:00:00Z"), decidePar: { nomComplet: "Validateur synthétique" } },
      { entityId: "d1", statutApres: "VALIDE", decideA: new Date("2026-04-20T10:00:00Z"), decidePar: { nomComplet: "Validateur synthétique" } },
    ];
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const p = r.body.medias.find((m: { id: string }) => m.id === "md1");
    expect(p.etatConstat).toEqual({ statut: "A_VALIDER", date: new Date("2026-04-20T10:00:00Z").toISOString(), decidePar: "Validateur synthétique" });
    expect(p.temps.valideLe).toBe(new Date("2026-04-20T10:00:00Z").toISOString());
    expect(p.rattachement.typeLien).toBe("CONFIRME");
  });

  it("pièce de tronçon : qualifiée comme contexte, dépôt seul, jamais une pièce propre au chantier", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const d = r.body.medias.find((m: { id: string }) => m.id === "doc1");
    expect(d.rattachement.detail).toMatch(/tronçon principal/);
    expect(d.rattachement.detail).toMatch(/pas une pièce propre au chantier/);
    expect(d.temps.captureLe).toBeNull();
    expect(d.temps.deposeLe).toBe(new Date("2026-02-01T00:00:00Z").toISOString());
    expect(d.identite.tailleOctets).toBe(12_345);
  });

  it("photo d'ouvrage : nom de fichier sans métadonnées, l'absence est servie sans être comblée", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const p = r.body.medias.find((m: { id: string }) => m.id === "oa1:ph1.jpg");
    expect(p).toMatchObject({
      source: "OUVRAGE", type: "OUVRAGE",
      identite: { mimeType: null, tailleOctets: null, sha256: null, format: "jpg" },
      temps: { captureLe: null, deposeLe: null, valideLe: null },
      position: { lat: null, lon: null },
      auteur: null,
    });
    expect(p.rattachement.ouvrageId).toBe("oa1");
  });

  it("tri par date d'ancre décroissante (capture d'abord), médias sans date en dernier groupe", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const ancres = r.body.medias.map((m: { temps: { captureLe: string | null; deposeLe: string | null } }) => m.temps.captureLe ?? m.temps.deposeLe);
    // L'ancre est la CAPTURE : la note vocale du 05-01 08h30 précède la photo du 05-01 08h00,
    // elle-même avant le dépôt du document (02-01). L'ancre n'est jamais la date de dépôt
    // quand une capture existe.
    expect(ancres[0]).toBe(new Date("2026-05-01T08:30:00Z").toISOString());
    const dates = ancres.filter((d: string | null) => d !== null);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(ancres.at(-1)).toBeNull(); // les photos d'ouvrages, sans aucune date, ferment la liste
  });

  it("aucun champ financier dans aucun select envoyé à Prisma", async () => {
    await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    for (const s of h.selects) expect(JSON.stringify(s)).not.toMatch(FINANCIER);
  });
});

describe("Filtres (§8.1)", () => {
  it("filtre de type : seules les sources demandées sont lues", async () => {
    await request(app).get("/api/v2/roadprogress/projets/c1/medias?type=PHOTO_OT");
    expect(h.appelPhotoOt).toBe(1);
    expect(h.appelMediaObservation).toBe(0);
    expect(h.appelMediaDefaut).toBe(0);
    expect(h.appelDocument).toBe(0);
    expect(h.appelOuvrage).toBe(0);
  });

  it("fenêtre de capture : posée sur la colonne de capture de chaque source, jamais sur une autre date", async () => {
    await request(app).get("/api/v2/roadprogress/projets/c1/medias?captureDu=2026-03-01&captureAu=2026-06-30");
    const whereObs = h.wheres.find((w) => "observation" in (w as Record<string, unknown>)) as Record<string, unknown>;
    expect(whereObs.capturedA).toEqual({ gte: new Date("2026-03-01T00:00:00.000Z"), lte: new Date("2026-06-30T23:59:59.999Z") });
    const whereOt = h.wheres.find((w) => "ot" in (w as Record<string, unknown>)) as Record<string, unknown>;
    expect(whereOt.priseLe).toEqual({ gte: new Date("2026-03-01T00:00:00.000Z"), lte: new Date("2026-06-30T23:59:59.999Z") });
  });

  it("fenêtre de dépôt : les sources sans date de dépôt ne sont pas lues du tout", async () => {
    await request(app).get("/api/v2/roadprogress/projets/c1/medias?deposeDu=2026-05-01");
    expect(h.appelPhotoOt).toBe(0);
    expect(h.appelOuvrage).toBe(0);
    expect(h.appelDocument).toBe(1); // le dépôt existe pour les pièces (createdAt)
    const whereObs = h.wheres.find((w) => "observation" in (w as Record<string, unknown>)) as Record<string, unknown>;
    expect(whereObs.createdAt).toEqual({ gte: new Date("2026-05-01T00:00:00.000Z") });
  });

  it("statut : chaque source garde son vocabulaire, l'autre source ne bouge pas", async () => {
    await request(app).get("/api/v2/roadprogress/projets/c1/medias?statut=VALIDEE");
    const whereObs = h.wheres.find((w) => "observation" in (w as Record<string, unknown>)) as { observation?: Record<string, unknown> };
    expect(whereObs.observation?.statut).toEqual({ in: ["VALIDEE"] });
    h.wheres = [];
    await request(app).get("/api/v2/roadprogress/projets/c1/medias?statut=A_CORRIGER");
    const whereDef = h.wheres.find((w) => "defaut" in (w as Record<string, unknown>)) as { defaut?: Record<string, unknown> };
    expect(whereDef.defaut?.statutValidation).toEqual({ in: ["A_CORRIGER"] });
    const whereObs2 = h.wheres.find((w) => "observation" in (w as Record<string, unknown>)) as { observation?: Record<string, unknown> };
    expect(whereObs2.observation?.statut).toBeUndefined(); // A_CORRIGER n'appartient pas au vocabulaire des observations
  });

  it("filtre par ouvrage : clé métier dans le where de chaque source porteur, pièces hors lien non lues", async () => {
    await request(app).get("/api/v2/roadprogress/projets/c1/medias?ouvrage=oa1");
    const whereObs = h.wheres.find((w) => "observation" in (w as Record<string, unknown>)) as { observation?: Record<string, unknown> };
    expect(whereObs.observation?.ouvrageId).toBe("oa1");
    expect(h.appelDocument).toBe(0); // aucun lien document-ouvrage en base : la source n'est pas lue
    expect(h.appelOuvrage).toBe(1);
    const whereOa = h.wheres.find((w) => "tronconId" in (w as Record<string, unknown>) && !("troncon" in (w as Record<string, unknown>))) as Record<string, unknown>;
    expect(whereOa.id).toBe("oa1");
  });
});

describe("Périmètre territorial sur tout, totaux compris", () => {
  it("compte régional : un OT sans région est invisible ; les pièces suivent la région de leur tronçon", async () => {
    h.regions = [3];
    h.photosOt = [photoOtd, { ...photoOtd, id: "mo2", ot: { ouvrageId: null, regionId: null } }, { ...photoOtd, id: "mo3", ot: { ouvrageId: null, regionId: 7 } }];
    h.documents = [pieceDoc, { ...pieceDoc, id: "doc2", troncon: { ...pieceDoc.troncon, id: "t9", regionId: 7 } }];
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.body.comptes.ordresTravaux).toBe(1);
    expect(r.body.comptes.documents).toBe(1);
    const whereOt = h.wheres.find((w) => "ot" in (w as Record<string, unknown>)) as { ot?: Record<string, unknown> };
    expect(whereOt.ot?.regionId).toEqual({ in: [3] });
    const whereDoc = h.wheres.find((w) => "troncon" in (w as Record<string, unknown>)) as { troncon?: Record<string, unknown> };
    expect(whereDoc.troncon?.regionId).toEqual({ in: [3] });
  });

  it("compte régional : les photos d'ouvrages suivent la région de l'ouvrage", async () => {
    h.regions = [3];
    h.ouvrages = [ouvragePhoto, { ...ouvragePhoto, id: "oa2", nom: "Pont hors périmètre", regionId: 7, photos: ["x.jpg"] }];
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.body.comptes.ouvrages).toBe(2); // deux photos de oa1
    expect(r.body.medias.filter((m: { source: string }) => m.source === "OUVRAGE").every((m: { fichier: string }) => m.fichier.startsWith("ph"))).toBe(true);
  });
});

describe("Sections en vigueur et plafonds", () => {
  it("les tronçons des sections en vigueur nourrissent pièces et photos d'ouvrages, jamais les sections retirées", async () => {
    h.modules = new Set(["inspections", "documents", "troncons", "ouvrages", "chantiers"]);
    h.sectionsLien = [{ tronconId: "t5" }, { tronconId: "t6" }];
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const whereOa = h.wheres.find((w) => "tronconId" in (w as Record<string, unknown>) && !("troncon" in (w as Record<string, unknown>))) as { tronconId?: unknown };
    expect(whereOa.tronconId).toEqual({ in: ["t1", "t5", "t6"] });
    expect(r.status).toBe(200);
  });

  it("sans le module Chantiers : le tronçon principal seul nourrit les pièces et photos d'ouvrages", async () => {
    h.modules = new Set(["inspections", "documents", "troncons", "ouvrages"]);
    await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    const whereOa = h.wheres.find((w) => "tronconId" in (w as Record<string, unknown>) && !("troncon" in (w as Record<string, unknown>))) as { tronconId?: unknown };
    expect(whereOa.tronconId).toEqual({ in: ["t1"] });
  });

  it("plafond d'une source : tronque le dit, le compte reste dans le périmètre", async () => {
    h.mediasObservation = Array.from({ length: 302 }, (_, i) => ({
      ...photoObs, id: `m${i}`, capturedA: new Date(2026, 0, (i % 28) + 1),
    }));
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias?type=PHOTO");
    expect(r.body.comptes.observations).toBe(300);
    expect(r.body.tronque.observations).toBe(true);
    expect(r.body.medias).toHaveLength(300);
  });
});

describe("Capacités du lot servies avec leur raison", () => {
  it("vidéo et liens proposés indisponibles avec leur raison ; vignettes annoncées avec leur mécanisme", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.body.capacites.video.disponible).toBe(false);
    expect(r.body.capacites.video.raison).toMatch(/Aucune source vidéo/);
    expect(r.body.capacites.vignettes.disponible).toBe(true);
    expect(r.body.capacites.vignettes.raison).toMatch(/vignettes/);
    expect(r.body.capacites.vignettes.raison).toMatch(/regenerer-vignettes/);
    expect(r.body.capacites.liensProposes.disponible).toBe(false);
    expect(r.body.capacites.liensProposes.raison).toMatch(/proposés/);
  });

  it("tous les médias servis portent un lien confirmé, jamais une proximité", async () => {
    const r = await request(app).get("/api/v2/roadprogress/projets/c1/medias");
    expect(r.body.medias.length).toBeGreaterThan(0);
    for (const m of r.body.medias) {
      expect(m.rattachement.typeLien).toBe("CONFIRME");
      // La réponse mentionne l'absence de proximité (capacités, note) ; aucun rattachement
      // ne peut en porter une : le détail de chaque lien le dit, jamais une coordonnée.
      expect(m.rattachement.detail.toLowerCase()).not.toMatch(/proximité/);
    }
  });
});
