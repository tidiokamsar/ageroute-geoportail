import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { VALEURS_DEFAUT } from "../field/parametres-collecte.noyau";

/**
 * Parametres de collecte administres (D-C1-4 « collecte », 01/12/2026 ; contrat G2, 14.2) : lecture par tout compte du module, ecriture
 * ADMIN justifiee, versionnee, historisee et auditee dans la meme transaction ; profils DEFAUT et EXPERIMENTATION_RN1 ; jeu personnalise
 * borne (invariants) ; aucune ecriture sur un refus.
 */
type Ligne = Record<string, unknown>;
const h = vi.hoisted(() => ({
  compte: { id: "admin-1", role: "ADMIN" } as { id: string; role: string },
  config: null as Record<string, unknown> | null,
  historique: [] as Record<string, unknown>[],
  audits: [] as Record<string, unknown>[],
  p2002: false,
}));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _r: express.Response, n: express.NextFunction) => { (req as unknown as { user: unknown }).user = { ...h.compte }; n(); },
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: () => (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(),
}));
vi.mock("../utils/audit", () => ({ logAuditTransactionnelle: vi.fn(async (_tx: unknown, p: Ligne) => { h.audits.push(p); }) }));
vi.mock("../lib/prisma", () => {
  const client = {
    configurationCollecte: {
      findUnique: async () => (h.config ? { ...h.config, approuvePar: { id: "admin-1", nomComplet: "Admin" } } : null),
      create: async ({ data }: { data: Ligne }) => {
        if (h.p2002) throw Object.assign(new Error("unique"), { code: "P2002" });
        h.config = { ...data }; return h.config;
      },
      updateMany: async ({ where, data }: { where: { version: number }; data: Ligne }) => {
        if (!h.config || h.config.version !== where.version) return { count: 0 };
        h.config = { ...h.config, ...data }; return { count: 1 };
      },
    },
    configurationCollecteHistorique: {
      create: async ({ data }: { data: Ligne }) => { h.historique.push({ id: BigInt(h.historique.length + 1), createdAt: new Date(), ...data }); return data; },
      findMany: async () => [...h.historique].reverse().map((l) => ({ ...l, acteur: { id: "admin-1", nomComplet: "Admin" } })),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(client),
  };
  return { prisma: client };
});

import { parametresCollecteV2Router } from "./parametres-collecte.routes";
const app = express();
app.use(express.json());
app.use("/t/parametres-collecte", parametresCollecteV2Router);
app.use((_e: unknown, _q: express.Request, res: express.Response, _n: express.NextFunction) => { res.status(500).json({ message: "erreur" }); });

beforeEach(() => { h.compte = { id: "admin-1", role: "ADMIN" }; h.config = null; h.historique = []; h.audits = []; h.p2002 = false; });
const lire = () => request(app).get("/t/parametres-collecte");
const ecrire = (corps: unknown) => request(app).put("/t/parametres-collecte").send(corps as object);

describe("GET /parametres-collecte", () => {
  it.each(["LECTEUR", "INSPECTEUR", "GESTIONNAIRE", "ADMIN"])("%s lit les valeurs ; sans version posee : profil DEFAUT, version 0, valeurs decidees le 01/12/2026", async (role) => {
    h.compte = { id: "u", role };
    const r = await lire();
    expect(r.status).toBe(200);
    expect(r.body.parametres).toMatchObject({ profil: "DEFAUT", version: 0, valeurs: VALEURS_DEFAUT, lisible: true });
    expect(r.body.parametres.valeurs).toEqual({ espacementPhotoM: 100, precisionGps: { souhaiteeM: 10, acceptableM: 20, degradeeMaxM: 50 }, stockage: { alertePct: 70, critiquePct: 85 }, capaciteIndicative: { photos: 400, mo: 120 }, capaciteMaxMo: 2048 });
    expect(r.body.profils.map((p: { code: string }) => p.code)).toEqual(["DEFAUT", "EXPERIMENTATION_RN1"]);
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  it("une ligne illisible en base sert le defaut et le dit (lisible: false), jamais un seuil invente", async () => {
    h.config = { cle: "PARAMETRES_COLLECTE", valeur: { espacementPhotoM: "beaucoup" }, profil: "PERSONNALISE", version: 3 };
    const r = await lire();
    expect(r.body.parametres).toMatchObject({ valeurs: VALEURS_DEFAUT, lisible: false, version: 3 });
  });
});

describe("revue du lot (02/12/2026)", () => {
  it("MOYEN 3 : une version posee avant la borne absolue se lit avec la borne par defaut (2048 Mo), sans devenir illisible", async () => {
    const { capaciteMaxMo: _ignoree, ...ancienne } = VALEURS_DEFAUT as unknown as Record<string, unknown>;
    h.config = { cle: "PARAMETRES_COLLECTE", valeur: ancienne, profil: "EXPERIMENTATION_RN1", version: 1 };
    const r = await lire();
    expect(r.body.parametres).toMatchObject({ lisible: true, valeurs: { capaciteMaxMo: 2048 } });
  });

  it("mineur 5 : l'approbateur et la justification ne sont rendus qu'a un ADMIN", async () => {
    await ecrire({ profil: "EXPERIMENTATION_RN1", justification: "Lancement de l'essai sur la RN1" });
    expect((await lire()).body.parametres).toMatchObject({ justification: "Lancement de l'essai sur la RN1", approuvePar: { id: "admin-1" } });
    h.compte = { id: "l", role: "LECTEUR" };
    expect((await lire()).body.parametres).toMatchObject({ justification: null, approuvePar: null, version: 1, profil: "EXPERIMENTATION_RN1" });
  });

  it("mineur 5 : deux ADMIN posent la premiere version en meme temps : 409 MODIFICATION_CONCURRENTE, pas 500", async () => {
    h.p2002 = true;
    const r = await ecrire({ profil: "DEFAUT", justification: "Premiere version posee" });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("MODIFICATION_CONCURRENTE");
  });
});

describe("PUT /parametres-collecte (ADMIN)", () => {
  it.each(["GESTIONNAIRE", "INSPECTEUR", "LECTEUR"])("%s : 403, rien n'est ecrit", async (role) => {
    h.compte = { id: "u", role };
    const r = await ecrire({ profil: "EXPERIMENTATION_RN1", justification: "Essai sur la RN1" });
    expect(r.status).toBe(403);
    expect(h.config).toBeNull();
    expect(h.historique).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
  });

  it("applique le profil « Experimentation RN1 » : version 1, historique et audit dans la meme transaction", async () => {
    const r = await ecrire({ profil: "EXPERIMENTATION_RN1", justification: "Lancement de l'essai sur la RN1" });
    expect(r.status).toBe(200);
    expect(r.body.parametres).toMatchObject({ profil: "EXPERIMENTATION_RN1", version: 1, valeurs: VALEURS_DEFAUT, justification: "Lancement de l'essai sur la RN1" });
    expect(h.historique).toEqual([expect.objectContaining({ version: 1, profil: "EXPERIMENTATION_RN1", acteurId: "admin-1", justification: "Lancement de l'essai sur la RN1" })]);
    expect(h.audits).toEqual([expect.objectContaining({ userId: "admin-1", action: "UPDATE", entityType: "ConfigurationCollecte", entityId: "PARAMETRES_COLLECTE" })]);
  });

  it("un jeu personnalise borne passe (version +1, avant/apres historises) ; profil PERSONNALISE", async () => {
    await ecrire({ profil: "DEFAUT", justification: "Valeurs de depart" });
    const valeurs = { ...VALEURS_DEFAUT, espacementPhotoM: 50, stockage: { alertePct: 60, critiquePct: 80 } };
    const r = await ecrire({ valeurs, justification: "Pas plus serre sur la RN1 apres une semaine" });
    expect(r.status).toBe(200);
    expect(r.body.parametres).toMatchObject({ profil: "PERSONNALISE", version: 2, valeurs });
    expect(h.historique[1]).toMatchObject({ version: 2, avant: VALEURS_DEFAUT, apres: valeurs });
    const hist = await request(app).get("/t/parametres-collecte/historique");
    expect(hist.status).toBe(200);
    expect(hist.body.historique.map((l: { version: number }) => l.version)).toEqual([2, 1]);
  });

  it.each([
    [{ profil: "DEFAUT" }, 422, "JUSTIFICATION_REQUISE"],
    [{ profil: "DEFAUT", justification: "court" }, 422, "JUSTIFICATION_REQUISE"],
    [{ profil: "DEFAUT", valeurs: VALEURS_DEFAUT, justification: "les deux a la fois" }, 400, "PARAMETRES_INVALIDES"],
    [{ justification: "ni l'un ni l'autre" }, 400, "PARAMETRES_INVALIDES"],
    [{ profil: "INCONNU", justification: "profil inconnu ici" }, 400, "PARAMETRES_INVALIDES"],
    [{ valeurs: { ...VALEURS_DEFAUT, espacementPhotoM: 5 }, justification: "espacement trop court" }, 400, "VALEUR_INVALIDE"],
    [{ valeurs: { ...VALEURS_DEFAUT, precisionGps: { souhaiteeM: 30, acceptableM: 20, degradeeMaxM: 50 } }, justification: "ordre des seuils GPS viole" }, 400, "VALEUR_INVALIDE"],
    [{ valeurs: { ...VALEURS_DEFAUT, stockage: { alertePct: 90, critiquePct: 85 } }, justification: "alerte apres le critique" }, 400, "VALEUR_INVALIDE"],
    [{ valeurs: { ...VALEURS_DEFAUT, intrus: 1 }, justification: "champ inconnu dans le jeu" }, 400, "VALEUR_INVALIDE"],
  ])("refus %j : %i %s, rien n'est ecrit", async (corps, statut, code) => {
    const r = await ecrire(corps);
    expect(r.status).toBe(statut);
    expect(r.body.code).toBe(code);
    expect(h.config).toBeNull();
    expect(h.historique).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
  });

  it("historique : reserve a ADMIN (403 pour un GESTIONNAIRE)", async () => {
    h.compte = { id: "g", role: "GESTIONNAIRE" };
    expect((await request(app).get("/t/parametres-collecte/historique")).status).toBe(403);
  });
});
