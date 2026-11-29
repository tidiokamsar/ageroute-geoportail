import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("./api", () => ({ api: h }));

import {
  chargerActifs, chargerCarte, chargerDernierReleve, chargerMiseAJour, chargerMisesAJour, chargerSuperposition, estAnnulation,
  proposerMiseAJour, rejeterMiseAJour, validerMiseAJour,
} from "./terrainApi";
import { elementSuperposition, epingle, miseAJour } from "../components/terrain/terrain.testutil";

/**
 * Appels de l'API terrain : routes, paramètres, pagination par curseur, annulation. Le contrat fait foi
 * (docs/terrain/CONTRAT-DERNIER-RELEVE.md) ; ces tests défendent la forme des requêtes que l'interface envoie.
 */

const BBOX = [-13.8, 9.4, -13.5, 9.8] as const;
beforeEach(() => { h.get.mockReset(); h.post.mockReset(); });

describe("Carte : épingles et traces", () => {
  it("demande l'emprise, la fenêtre et la limite, sur /v2/terrain/carte", async () => {
    h.get.mockResolvedValue({ data: { epingles: [epingle()], suivant: null, traces: [], tracesTronquees: false } });
    await chargerCarte({ bbox: BBOX, depuis: "2026-10-04T00:00:00.000Z" });
    expect(h.get).toHaveBeenCalledWith("/v2/terrain/carte", expect.objectContaining({ params: { bbox: "-13.8000,9.4000,-13.5000,9.8000", depuis: "2026-10-04T00:00:00.000Z", limite: 200 } }));
  });
  it("suit le curseur jusqu'à la dernière page, et ne garde que les traces de la première", async () => {
    h.get
      .mockResolvedValueOnce({ data: { epingles: [epingle({ id: "a" })], suivant: "c1", traces: [{ sessionId: "s1" }], tracesTronquees: true } })
      .mockResolvedValueOnce({ data: { epingles: [epingle({ id: "b" })], suivant: null, traces: [{ sessionId: "s1" }, { sessionId: "s2" }], tracesTronquees: false } });
    const r = await chargerCarte({ bbox: BBOX, depuis: "x" });
    expect(h.get).toHaveBeenCalledTimes(2);
    expect(h.get.mock.calls[1][1].params.curseur).toBe("c1");
    expect(r.epingles.map((e) => e.id)).toEqual(["a", "b"]);
    expect(r.traces).toEqual([{ sessionId: "s1" }]);
    expect(r.tracesTronquees).toBe(true);
    expect(r.partiel).toBe(false);
  });
  it("s'arrête au plafond de pages et dit que la vue est partielle", async () => {
    h.get.mockResolvedValue({ data: { epingles: [epingle()], suivant: "encore", traces: [], tracesTronquees: false } });
    const r = await chargerCarte({ bbox: BBOX, depuis: "x" });
    expect(h.get).toHaveBeenCalledTimes(3);
    expect(r.partiel).toBe(true);
  });
  it("transmet le signal d'annulation à chaque requête ; une annulation est reconnue", async () => {
    const ctrl = new AbortController();
    h.get.mockResolvedValue({ data: { epingles: [], suivant: null, traces: [], tracesTronquees: false } });
    await chargerCarte({ bbox: BBOX, depuis: "x", signal: ctrl.signal });
    expect(h.get.mock.calls[0][1].signal).toBe(ctrl.signal);
    expect(estAnnulation(Object.assign(new Error("x"), { code: "ERR_CANCELED" }))).toBe(true);
    expect(estAnnulation(new Error("autre"))).toBe(false);
  });
});

describe("Superposition", () => {
  it("lit /v2/terrain/superposition (jamais /troncons/geo), page par page, avec la région éventuelle", async () => {
    h.get
      .mockResolvedValueOnce({ data: { elements: [elementSuperposition({ id: "a" })], suivant: "c1" } })
      .mockResolvedValueOnce({ data: { elements: [elementSuperposition({ id: "b" })], suivant: null } });
    const r = await chargerSuperposition({ regionId: 3 });
    expect(h.get.mock.calls.map((c) => c[0])).toEqual(["/v2/terrain/superposition", "/v2/terrain/superposition"]);
    expect(h.get.mock.calls[0][1].params).toEqual({ limite: 500, regionId: 3 });
    expect(h.get.mock.calls[1][1].params.curseur).toBe("c1");
    expect(r.elements.map((e) => e.id)).toEqual(["a", "b"]);
    expect(r.partiel).toBe(false);
  });
});

describe("Fiche du tronçon", () => {
  it("dernier relevé du tronçon, puis des actifs d'un type, paginé", async () => {
    h.get.mockResolvedValue({ data: {} });
    await chargerDernierReleve("t 1");
    expect(h.get.mock.calls[0][0]).toBe("/v2/terrain/troncons/t%201/dernier-releve");
    await chargerActifs("t-1", "OUVRAGE", "cur");
    expect(h.get.mock.calls[1][0]).toBe("/v2/terrain/troncons/t-1/dernier-releve/actifs");
    expect(h.get.mock.calls[1][1].params).toEqual({ type: "OUVRAGE", limite: 50, curseur: "cur" });
  });
  it("liste des mises à jour : filtres facultatifs, 25 par page, curseur", async () => {
    h.get.mockResolvedValue({ data: { items: [], suivant: null } });
    await chargerMisesAJour({ statut: "A_VALIDER", cibleType: "TRONCON", cibleId: "t-1", curseur: "c" });
    expect(h.get.mock.calls[0][0]).toBe("/v2/terrain/mises-a-jour");
    expect(h.get.mock.calls[0][1].params).toEqual({ statut: "A_VALIDER", cibleType: "TRONCON", cibleId: "t-1", limite: 25, curseur: "c" });
    await chargerMisesAJour({});
    expect(h.get.mock.calls[1][1].params).toEqual({ limite: 25 });
    await chargerMiseAJour("m 1");
    expect(h.get.mock.calls[2][0]).toBe("/v2/terrain/mises-a-jour/m%201");
  });
});

describe("Écritures", () => {
  it("la proposition envoie le corps du contrat ; 201 = créée, 200 = renvoi d'une même clé (sans doublon)", async () => {
    const corps = {
      clientOperationId: "11111111-1111-4111-8111-111111111111", cible: { type: "TRONCON" as const, id: "t-1" }, champ: "etat" as const, valeur: "MAUVAIS",
      releve: { type: "OBSERVATION" as const, id: "obs-1" }, commentaire: "Affaissement",
    };
    h.post.mockResolvedValueOnce({ status: 201, data: miseAJour() }).mockResolvedValueOnce({ status: 200, data: miseAJour() });
    expect((await proposerMiseAJour(corps)).creee).toBe(true);
    expect((await proposerMiseAJour(corps)).creee).toBe(false);
    expect(h.post).toHaveBeenCalledWith("/v2/terrain/mises-a-jour", corps);
  });
  it("valider envoie le commentaire facultatif ; rejeter envoie le motif", async () => {
    h.post.mockResolvedValue({ data: miseAJour() });
    await validerMiseAJour("m-1");
    expect(h.post).toHaveBeenLastCalledWith("/v2/terrain/mises-a-jour/m-1/valider", {});
    await validerMiseAJour("m-1", "ok");
    expect(h.post).toHaveBeenLastCalledWith("/v2/terrain/mises-a-jour/m-1/valider", { commentaire: "ok" });
    await validerMiseAJour("m-1", "ok", undefined);
    expect(h.post).toHaveBeenLastCalledWith("/v2/terrain/mises-a-jour/m-1/valider", { commentaire: "ok" }); // jamais envoyé de lui-même
    await validerMiseAJour("m-1", undefined, { courante: "CRITIQUE" });
    expect(h.post).toHaveBeenLastCalledWith("/v2/terrain/mises-a-jour/m-1/valider", { confirmerEcart: true, valeurCouranteConfirmee: "CRITIQUE" });
    await validerMiseAJour("m-1", undefined, { courante: null });
    expect(h.post).toHaveBeenLastCalledWith("/v2/terrain/mises-a-jour/m-1/valider", { confirmerEcart: true, valeurCouranteConfirmee: null });
    await rejeterMiseAJour("m-1", "Constat trop ancien");
    expect(h.post).toHaveBeenLastCalledWith("/v2/terrain/mises-a-jour/m-1/rejeter", { motif: "Constat trop ancien" });
  });
});
