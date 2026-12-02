import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Routes `/api/v2/terrain` : ce que le ROUTEUR garantit (gardes, validation des parametres, forme des erreurs, masquage 404). Les
 * regles metier sont dans `terrain/regles.test.ts` ; leur effet sur la base est prouve par le banc
 * `tests-integration/mises-a-jour-terrain.integration.mts`. Les services sont simules ici : on verifie ce que la route leur demande.
 */
const h = vi.hoisted(() => ({
  compte: { id: "chef-1", role: "GESTIONNAIRE" } as { id: string; role: string },
  perimetre: { national: true } as { national: true } | { national: false; regions: Set<number> },
  regionsFiche: vi.fn(async (_e: string, _id: string): Promise<(number | null)[]> => [1]),
  regionMiseAJour: vi.fn(async (_id: string): Promise<number | null | undefined> => 1),
  regionsVisibles: vi.fn(async (): Promise<number[] | null> => null),
  dernierReleveDuTroncon: vi.fn(),
  actifsDuTroncon: vi.fn(),
  carte: vi.fn(),
  superposition: vi.fn(),
  proposerEnTransaction: vi.fn(),
  trancher: vi.fn(),
  lister: vi.fn(),
  detail: vi.fn(),
}));

vi.mock("../middleware/auth.middleware", () => ({
  requireAuth: (req: express.Request, _r: express.Response, n: express.NextFunction) => { (req as unknown as { user: unknown }).user = { ...h.compte }; n(); },
}));
vi.mock("../middleware/module-access.middleware", () => ({
  requireModuleAccess: () => (_q: express.Request, _s: express.Response, n: express.NextFunction) => n(),
}));
vi.mock("../territoire/territoire.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  perimetreDe: async () => h.perimetre,
  regionsFiche: (e: string, id: string) => h.regionsFiche(e, id),
}));
vi.mock("../territoire/territoire.lecture", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  regionsVisibles: () => h.regionsVisibles(),
}));
vi.mock("../territoire/territoire.v2", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  regionMiseAJour: (id: string) => h.regionMiseAJour(id),
}));
vi.mock("../terrain/lecture", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  porteeDeReleves: async () => ({ gestion: true, userId: "chef-1", regions: null }),
}));
vi.mock("../terrain/dernier-releve.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  dernierReleveDuTroncon: (...a: unknown[]) => h.dernierReleveDuTroncon(...a),
  actifsDuTroncon: (...a: unknown[]) => h.actifsDuTroncon(...a),
}));
vi.mock("../terrain/carte.service", () => ({ carte: (...a: unknown[]) => h.carte(...a) }));
vi.mock("../terrain/superposition.service", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  superposition: (...a: unknown[]) => h.superposition(...a),
}));
vi.mock("../terrain/mises-a-jour.service", () => ({
  proposerEnTransaction: (...a: unknown[]) => h.proposerEnTransaction(...a),
  trancher: (...a: unknown[]) => h.trancher(...a),
  lister: (...a: unknown[]) => h.lister(...a),
  detail: (...a: unknown[]) => h.detail(...a),
}));

import { terrainV2Router } from "./terrain.routes";
import { ErreurTerrain } from "../terrain/regles";

const app = express();
app.use(express.json());
app.use("/api/v2/terrain", terrainV2Router);
app.use((err: unknown, _q: express.Request, res: express.Response, _n: express.NextFunction) => { res.status(500).json({ error: String(err) }); });

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const proposition = {
  clientOperationId: UUID_A,
  cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: "o-1" },
};

beforeEach(() => {
  h.compte = { id: "chef-1", role: "GESTIONNAIRE" };
  h.perimetre = { national: true };
  h.regionsFiche.mockReset(); h.regionsFiche.mockImplementation(async () => [1]);
  h.regionMiseAJour.mockReset(); h.regionMiseAJour.mockImplementation(async () => 1);
  h.regionsVisibles.mockReset(); h.regionsVisibles.mockImplementation(async () => null);
  for (const f of [h.dernierReleveDuTroncon, h.actifsDuTroncon, h.carte, h.superposition, h.proposerEnTransaction, h.trancher, h.lister, h.detail]) f.mockReset();
});

describe("dernier releve du troncon", () => {
  it("rend le dernier releve, sans cache (donnee privee et mouvante)", async () => {
    h.dernierReleveDuTroncon.mockResolvedValue({ troncon: { id: "t-1" }, dernierReleve: null });
    const r = await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve");
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(h.dernierReleveDuTroncon).toHaveBeenCalledWith("t-1", expect.objectContaining({ gestion: true }));
  });

  it("troncon inconnu : 404 INTROUVABLE", async () => {
    h.dernierReleveDuTroncon.mockResolvedValue(null);
    const r = await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve");
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("INTROUVABLE");
  });

  it("D-C1-6 (01/12/2026) : un LECTEUR lit le dernier releve (portee « les siens », prouvee par le banc) ; un role hors liste : 403", async () => {
    h.dernierReleveDuTroncon.mockResolvedValue({ troncon: { id: "t-1" } });
    h.compte = { id: "l-1", role: "LECTEUR" };
    expect((await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve")).status).toBe(200);
    h.compte = { id: "a-1", role: "INSPECTEUR" };
    expect((await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve")).status).toBe(200);
    h.compte = { id: "v-1", role: "VISITEUR" };
    expect((await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve")).status).toBe(403);
  });

  it("hors perimetre regional : le MEME 404 qu'un troncon inconnu, et le service n'est pas appele", async () => {
    h.perimetre = { national: false, regions: new Set([1]) };
    h.regionsFiche.mockImplementation(async () => [2]); // un troncon d'une autre region
    const horsZone = await request(app).get("/api/v2/terrain/troncons/t-autre/dernier-releve");
    h.regionsFiche.mockImplementation(async () => []); // un troncon qui n'existe pas
    const inconnu = await request(app).get("/api/v2/terrain/troncons/t-nul/dernier-releve");
    expect(horsZone.status).toBe(404);
    expect(inconnu.status).toBe(404);
    expect(horsZone.body).toEqual(inconnu.body);
    expect(h.dernierReleveDuTroncon).not.toHaveBeenCalled();
  });

  it("un identifiant d'URL mal forme est refuse avant toute lecture", async () => {
    const r = await request(app).get("/api/v2/terrain/troncons/a%00b/dernier-releve");
    expect(r.status).toBe(400);
    expect(h.dernierReleveDuTroncon).not.toHaveBeenCalled();
  });
});

describe("actifs du troncon", () => {
  it("exige un type connu, borne la limite et passe le curseur", async () => {
    h.actifsDuTroncon.mockResolvedValue({ items: [], suivant: null });
    expect((await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve/actifs")).status).toBe(400);
    expect((await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve/actifs?type=ROUTE")).status).toBe(400);
    expect((await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve/actifs?type=OUVRAGE&limite=101")).status).toBe(400);
    expect((await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve/actifs?type=OUVRAGE&curseur=a%27%20OR%201=1")).status).toBe(400);
    const ok = await request(app).get("/api/v2/terrain/troncons/t-1/dernier-releve/actifs?type=OUVRAGE&limite=10&curseur=abc");
    expect(ok.status).toBe(200);
    expect(h.actifsDuTroncon).toHaveBeenCalledWith(expect.objectContaining({ tronconId: "t-1", type: "OUVRAGE", limite: 10, apres: "abc" }));
  });
});

describe("carte", () => {
  const url = "/api/v2/terrain/carte";
  it("exige une emprise valide et bornee", async () => {
    for (const bbox of ["", "1,2,3", "a,b,c,d", "-13.5,9.4,-13.8,9.8", "-30,0,0,1"]) {
      expect((await request(app).get(`${url}?bbox=${encodeURIComponent(bbox)}`)).status, bbox).toBe(400);
    }
    expect((await request(app).get(url)).status).toBe(400);
    expect(h.carte).not.toHaveBeenCalled();
  });

  it("refuse une fenetre dans le futur, un curseur forge, une limite hors bornes", async () => {
    const bbox = "bbox=-13.8,9.4,-13.5,9.8";
    expect((await request(app).get(`${url}?${bbox}&depuis=2999-01-01T00:00:00Z`)).status).toBe(400);
    expect((await request(app).get(`${url}?${bbox}&curseur=forge`)).status).toBe(400);
    expect((await request(app).get(`${url}?${bbox}&limite=501`)).status).toBe(400);
    expect((await request(app).get(`${url}?${bbox}&limite=0`)).status).toBe(400);
  });

  it("une requete valide appelle le service avec l'emprise, la fenetre par defaut et le compte", async () => {
    h.carte.mockResolvedValue({ epingles: [], traces: [] });
    const r = await request(app).get(`${url}?bbox=-13.8,9.4,-13.5,9.8`);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const arg = h.carte.mock.calls[0][0];
    expect(arg.emprise).toEqual({ ouest: -13.8, sud: 9.4, est: -13.5, nord: 9.8 });
    expect(arg.limite).toBe(200);
    expect(arg.compte).toMatchObject({ id: "chef-1" });
    expect(arg.depuis instanceof Date).toBe(true);
  });

  it("D-C1-6 : un LECTEUR lit les epingles de SES releves (la portee est dans la requete) ; un role hors liste : 403", async () => {
    h.compte = { id: "l-1", role: "LECTEUR" };
    expect((await request(app).get(`${url}?bbox=-13.8,9.4,-13.5,9.8`)).status).toBe(200);
    h.compte = { id: "v-1", role: "VISITEUR" };
    expect((await request(app).get(`${url}?bbox=-13.8,9.4,-13.5,9.8`)).status).toBe(403);
  });
});

describe("superposition", () => {
  const url = "/api/v2/terrain/superposition";
  it("ouverte a tout compte qui a le module (aucune photo, aucune description libre)", async () => {
    h.superposition.mockResolvedValue({ elements: [], suivant: null });
    h.compte = { id: "l-1", role: "LECTEUR" };
    expect((await request(app).get(url)).status).toBe(200);
  });

  it("un compte regional ne demande pas une autre region (403 HORS_PERIMETRE) ; la sienne passe", async () => {
    h.superposition.mockResolvedValue({ elements: [], suivant: null });
    h.regionsVisibles.mockImplementation(async () => [1]);
    const refus = await request(app).get(`${url}?regionId=2`);
    expect(refus.status).toBe(403);
    expect(refus.body.code).toBe("HORS_PERIMETRE");
    expect((await request(app).get(`${url}?regionId=1`)).status).toBe(200);
    expect(h.superposition).toHaveBeenCalledWith(expect.objectContaining({ regions: [1], regionId: 1 }));
  });

  it("refuse une emprise ou un curseur invalides", async () => {
    expect((await request(app).get(`${url}?bbox=1,2,3`)).status).toBe(400);
    expect((await request(app).get(`${url}?curseur=forge`)).status).toBe(400);
  });
});

describe("proposer une mise a jour", () => {
  const post = (corps: unknown) => request(app).post("/api/v2/terrain/mises-a-jour").send(corps as object);

  it("cree : 201 ; renvoi de la meme cle : 200, meme corps, sans doublon", async () => {
    h.proposerEnTransaction.mockResolvedValueOnce({ cree: true, miseAJour: { id: "m-1", statut: "A_VALIDER" } });
    const a = await post(proposition);
    expect(a.status).toBe(201);
    h.proposerEnTransaction.mockResolvedValueOnce({ cree: false, miseAJour: { id: "m-1", statut: "A_VALIDER" } });
    const b = await post(proposition);
    expect(b.status).toBe(200);
    expect(b.body).toEqual(a.body);
    expect(h.proposerEnTransaction.mock.calls[0][0]).toMatchObject({ clientOperationId: UUID_A, proposition: { champ: "etat", valeur: "MAUVAIS" } });
  });

  it("la cle d'idempotence est obligatoire et doit etre un UUID", async () => {
    const { clientOperationId: _c, ...sans } = proposition;
    void _c;
    expect((await post(sans)).status).toBe(400);
    expect((await post({ ...proposition, clientOperationId: "pas-un-uuid" })).status).toBe(400);
    expect(h.proposerEnTransaction).not.toHaveBeenCalled();
  });

  it("la liste blanche est tenue par le schema : geometrie, code, identifiant, statut, auteur, date refuses", async () => {
    for (const champ of ["geom", "code", "id", "regionId", "longueurKm"]) expect((await post({ ...proposition, champ })).status, champ).toBe(400);
    for (const extra of [{ statut: "VALIDE" }, { auteurId: "x" }, { constateLe: "2026-01-01T00:00:00Z" }, { decideParId: "x" }]) {
      expect((await post({ ...proposition, ...extra })).status, JSON.stringify(extra)).toBe(400);
    }
    expect((await post({ ...proposition, cible: { type: "OUVRAGE", id: "o" }, champ: "revetement", valeur: "BITUME" })).status).toBe(400);
    expect(h.proposerEnTransaction).not.toHaveBeenCalled();
  });

  it("les refus de regle gardent leur code et leur statut (422, 409, 404)", async () => {
    const cas: Array<[ErreurTerrain, number]> = [
      [new ErreurTerrain("RELEVE_NON_RATTACHE", "x"), 422],
      [new ErreurTerrain("VALEUR_NON_AUTORISEE", "x"), 422],
      [new ErreurTerrain("DATE_DE_CONSTAT_FUTURE", "x"), 422],
      [new ErreurTerrain("OFFICIEL_PLUS_RECENT", "x", { explication: "e" }), 409],
      [new ErreurTerrain("DEJA_PROPOSEE", "x", { miseAJourId: "m-0" }), 409],
      [new ErreurTerrain("CLE_REUTILISEE", "x"), 409],
      [new ErreurTerrain("INTROUVABLE", "x"), 404],
    ];
    for (const [e, statut] of cas) {
      h.proposerEnTransaction.mockRejectedValueOnce(e);
      const r = await post(proposition);
      expect(r.status, e.code).toBe(statut);
      expect(r.body.code, e.code).toBe(e.code);
    }
  });

  it("une erreur imprevue n'est pas deguisee en refus de regle : elle remonte (500)", async () => {
    h.proposerEnTransaction.mockRejectedValueOnce(new Error("base indisponible"));
    expect((await post(proposition)).status).toBe(500);
  });

  it("D-C1-6 : un LECTEUR propose (201, le service juge la visibilite du releve) ; un role hors liste : 403 sans appel du service", async () => {
    h.proposerEnTransaction.mockResolvedValue({ cree: true, miseAJour: { id: "m" } });
    h.compte = { id: "l-1", role: "LECTEUR" };
    expect((await post(proposition)).status).toBe(201);
    expect(h.proposerEnTransaction).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ id: "l-1", role: "LECTEUR" }), expect.anything());
    h.compte = { id: "a-1", role: "INSPECTEUR" };
    expect((await post(proposition)).status).toBe(201);
    h.proposerEnTransaction.mockClear();
    h.compte = { id: "v-1", role: "VISITEUR" };
    expect((await post(proposition)).status).toBe(403);
    expect(h.proposerEnTransaction).not.toHaveBeenCalled();
  });

  it("cible hors perimetre (ou inconnue) pour un compte regional : 404 masque, le service n'est pas appele", async () => {
    h.perimetre = { national: false, regions: new Set([1]) };
    h.regionsFiche.mockImplementation(async () => [2]);
    const r = await post(proposition);
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("INTROUVABLE");
    h.regionsFiche.mockImplementation(async () => []);
    expect((await post(proposition)).status).toBe(404);
    expect(h.proposerEnTransaction).not.toHaveBeenCalled();
  });
});

describe("valider et rejeter", () => {
  const valider = (corps: object = {}) => request(app).post(`/api/v2/terrain/mises-a-jour/${UUID_B}/valider`).send(corps);
  const rejeter = (corps: object = {}) => request(app).post(`/api/v2/terrain/mises-a-jour/${UUID_B}/rejeter`).send(corps);

  it("valider rend la mise a jour et ce que la colonne officielle a change", async () => {
    h.trancher.mockResolvedValue({ miseAJour: { id: UUID_B, statut: "VALIDE" }, officiel: { champ: "etat", avant: "BON", apres: "MAUVAIS" } });
    const r = await valider({ commentaire: "ok" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ statut: "VALIDE", officiel: { avant: "BON", apres: "MAUVAIS" } });
    expect(h.trancher).toHaveBeenCalledWith({ id: UUID_B, decision: "VALIDE", commentaire: "ok" }, expect.objectContaining({ id: "chef-1" }), expect.anything());
  });

  it("seuls ADMIN et GESTIONNAIRE tranchent : un INSPECTEUR et un LECTEUR recoivent 403 sans que le service soit appele", async () => {
    for (const role of ["INSPECTEUR", "LECTEUR"]) {
      h.compte = { id: "u", role };
      expect((await valider()).status, role).toBe(403);
      expect((await rejeter({ motif: "non" })).status, role).toBe(403);
    }
    expect(h.trancher).not.toHaveBeenCalled();
  });

  it("l'auto-validation est refusee en 403 (motif AUTO_VALIDATION), la delegation aussi", async () => {
    h.trancher.mockRejectedValueOnce(new ErreurTerrain("AUTO_VALIDATION", "Un objet ne peut pas être validé par la personne qui l'a produit.", { motif: "AUTO_VALIDATION" }));
    const a = await valider();
    expect(a.status).toBe(403);
    expect(a.body).toMatchObject({ code: "AUTO_VALIDATION", motif: "AUTO_VALIDATION" });
    h.trancher.mockRejectedValueOnce(new ErreurTerrain("HORS_DELEGATION", "x"));
    expect((await valider()).status).toBe(403);
  });

  it("une mise a jour plus ancienne que ce qui est officiel : 409 avec explication, jamais d'ecrasement muet", async () => {
    h.trancher.mockRejectedValueOnce(new ErreurTerrain("MISE_A_JOUR_PLUS_RECENTE_VALIDEE", "x", { explication: "Valider celle-ci écraserait une valeur plus récente", miseAJourId: "m-2" }));
    const r = await valider();
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE", miseAJourId: "m-2" });
    expect(r.body.explication).toContain("écraserait");
    h.trancher.mockRejectedValueOnce(new ErreurTerrain("OFFICIEL_PLUS_RECENT", "x", { explication: "e" }));
    expect((await valider()).status).toBe(409);
  });

  it("un rejet sans motif : le service est appele sans motif et rend 422 COMMENTAIRE_REQUIS", async () => {
    h.trancher.mockRejectedValueOnce(new ErreurTerrain("COMMENTAIRE_REQUIS", "Un refus ou une demande de correction doit indiquer ce qui doit être repris."));
    const r = await rejeter({});
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("COMMENTAIRE_REQUIS");
    expect(h.trancher).toHaveBeenCalledWith({ id: UUID_B, decision: "REJETE", commentaire: undefined }, expect.anything(), expect.anything());
  });

  it("un rejet avec motif rend la mise a jour rejetee, sans champ `officiel` (rien n'a ete ecrit)", async () => {
    h.trancher.mockResolvedValue({ miseAJour: { id: UUID_B, statut: "REJETE" } });
    const r = await rejeter({ motif: "Mesure non reproductible" });
    expect(r.status).toBe(200);
    expect(r.body.officiel).toBeUndefined();
  });

  it("les corps sont stricts : un champ inconnu est refuse", async () => {
    expect((await valider({ statut: "VALIDE" })).status).toBe(400);
    expect((await rejeter({ motif: "x", decideParId: "y" })).status).toBe(400);
  });

  it("mise a jour hors perimetre regional : 404 masque avant toute decision", async () => {
    h.perimetre = { national: false, regions: new Set([1]) };
    h.regionMiseAJour.mockImplementation(async () => 2);
    expect((await valider()).status).toBe(404);
    h.regionMiseAJour.mockImplementation(async () => undefined);
    expect((await rejeter({ motif: "x" })).status).toBe(404);
    expect(h.trancher).not.toHaveBeenCalled();
  });
});

describe("lister et lire", () => {
  it("la liste filtre dans la requete par les regions du compte et le compte lui-meme", async () => {
    h.lister.mockResolvedValue({ items: [], suivant: null });
    h.regionsVisibles.mockImplementation(async () => [1, 2]);
    const r = await request(app).get("/api/v2/terrain/mises-a-jour?statut=A_VALIDER&limite=10");
    expect(r.status).toBe(200);
    expect(h.lister).toHaveBeenCalledWith(expect.objectContaining({ statut: "A_VALIDER", limite: 10 }), expect.objectContaining({ id: "chef-1" }), [1, 2]);
  });

  it("filtres invalides : statut inconnu, cibleId sans cibleType, region etrangere", async () => {
    expect((await request(app).get("/api/v2/terrain/mises-a-jour?statut=A_CORRIGER")).status).toBe(400);
    expect((await request(app).get("/api/v2/terrain/mises-a-jour?cibleId=t-1")).status).toBe(400);
    h.regionsVisibles.mockImplementation(async () => [1]);
    expect((await request(app).get("/api/v2/terrain/mises-a-jour?regionId=2")).status).toBe(403);
  });

  it.each(["INSPECTEUR", "LECTEUR"])("le detail d'une proposition d'un autre n'est pas montre a un %s (meme 404 qu'une proposition inconnue) ; la sienne oui", async (role) => {
    h.detail.mockResolvedValue({ detail: { id: UUID_B }, regionId: 1, auteurId: "quelqu-un-d-autre" });
    h.compte = { id: "a-1", role };
    const refuse = await request(app).get(`/api/v2/terrain/mises-a-jour/${UUID_B}`);
    h.detail.mockResolvedValue(null);
    const inconnu = await request(app).get(`/api/v2/terrain/mises-a-jour/${UUID_B}`);
    expect(refuse.status).toBe(404);
    expect(refuse.body).toEqual(inconnu.body);
    h.detail.mockResolvedValue({ detail: { id: UUID_B }, regionId: 1, auteurId: "a-1" });
    expect((await request(app).get(`/api/v2/terrain/mises-a-jour/${UUID_B}`)).status).toBe(200);
  });
});
