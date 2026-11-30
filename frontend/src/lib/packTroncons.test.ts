// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("./api", () => ({ api: h }));

import { creerCoffre, stockageEnMemoire, sha256WebCrypto } from "../session/coffreSession";
import { empreinteCompte, nomBaseOffline, nomBasePack } from "../session/compteLocal";
import { fermerCompte, ouvrirCompte } from "./compteCourant";
import { DB_VERSION } from "./offlineDb";
import {
  PEREMPTION_MS, RESUME_ABSENT, chargerIndexPack, etatPack, messageRefusPack, resumerPack, supprimerPackDuCompte, surChangementPack,
  tailleLisible, telechargerPack, verifierFraicheurPack, type MetaPack,
} from "./packTroncons";
import { supprimerStockageDuCompte } from "./effacementLocal";
import { encoderPolyligne } from "../terrainDirect/polyligne";
import type { EnTetePack, OuvragePack, TronconPack } from "../terrainDirect/types";

/**
 * Pack geographique sur l'appareil, contre un vrai moteur IndexedDB (fake-indexeddb). Ce que ces tests defendent : une base SEPAREE
 * (la base des saisies reste en version 5), rien dans localStorage, un pack complet jamais remplace par un pack partiel, un compte qui
 * ne lit jamais le pack d'un autre, et l'effacement a la deconnexion comme a l'effacement local.
 */

const T0 = Date.parse("2026-11-30T08:00:00.000Z");
const troncon = (id: string): TronconPack => ({
  id, code: `GN ${id}`, nom: `Route ${id}`, classe: "RN", revetement: "BITUME", etat: "BON", etatDeclare: false, longueurM: 1097, longueurKm: 1.1,
  regionId: 3, pkDebut: 0, pkFin: 1.1, evalueLe: null, trace: encoderPolyligne([[9.5, -13.5], [9.5, -13.49]]),
});
const ouvrage: OuvragePack = { id: "o1", nom: "Pont", type: "PONT", etat: "MOYEN", tronconId: "t1", regionId: 3, lat: 9.5, lon: -13.495, abscisseM: 548, pk: null };
const enTete = (p: Partial<EnTetePack> = {}): EnTetePack => ({
  version: 1, genereLe: "2026-11-30T08:00:00.000Z", empreinte: "e1",
  perimetre: { regions: [{ id: 3, nom: "Kindia" }], mission: null, corridor: null, reseau: "reference" },
  simplification: { toleranceM: 5, methode: "ST_SimplifyPreserveTopology", encodage: "polyline5" },
  totaux: { troncons: 3, ouvrages: 1 }, ...p,
});
const page = (ids: string[], suivant: string | null, p: Partial<EnTetePack> = {}, avecOuvrages = true) => ({
  data: { ...enTete(p), page: { limite: 1000, suivant }, troncons: ids.map(troncon), ouvrages: avecOuvrages ? [ouvrage] : [], ouvragesTronques: false },
});
const refus = (status: number, code: string) => Object.assign(new Error("refus"), { response: { status, data: { code } } });

async function ouvrir(compteId: string): Promise<string> {
  const coffre = await creerCoffre({
    stockage: stockageEnMemoire(), compteId, appareilId: "tel", pin: "246810", maintenantMs: T0, iterations: 1000, iterationsDeTest: true,
    profil: { userId: compteId, nom: compteId, role: "INSPECTEUR", modules: [], regions: [] },
  });
  const empreinte = await empreinteCompte(compteId, sha256WebCrypto);
  ouvrirCompte({ compteId, empreinte, chiffreur: coffre });
  return empreinte;
}
const bases = async () => (await indexedDB.databases()).map((d) => d.name as string).sort();

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  h.get.mockReset();
  fermerCompte();
});

describe("etat du pack (regle pure)", () => {
  const meta = (p: Partial<MetaPack> = {}): MetaPack => ({
    cle: "pack", enTete: enTete(), demande: {}, complet: true, troncons: 3, ouvrages: 1, ouvragesTronques: false, octets: 2048,
    telechargeLe: new Date(T0).toISOString(), perimeServeur: false, verifieLe: null, ...p,
  });

  it("rien sur l'appareil : ABSENT", () => expect(resumerPack(null, T0)).toEqual(RESUME_ABSENT));
  it("version de format inconnue : ABSENT, le pack n'est pas interprete au hasard", () => expect(resumerPack(meta({ enTete: enTete({ version: 2 }) }), T0).etat).toBe("ABSENT"));
  it("complet et recent : COMPLET, avec taille, date, regions et empreinte", () => {
    expect(resumerPack(meta(), T0 + 3600_000)).toMatchObject({ etat: "COMPLET", troncons: 3, tronconsAttendus: 3, ouvrages: 1, octets: 2048, regions: ["Kindia"], empreinte: "e1", motifPerime: null });
  });
  it("telechargement interrompu : INCOMPLET, avec ce qui est la et ce qui etait attendu", () => {
    expect(resumerPack(meta({ complet: false, troncons: 1 }), T0)).toMatchObject({ etat: "INCOMPLET", troncons: 1, tronconsAttendus: 3 });
  });
  it("plus de 7 jours : PERIME pour son age ; a 7 jours moins une minute : encore COMPLET", () => {
    expect(resumerPack(meta(), T0 + PEREMPTION_MS + 1)).toMatchObject({ etat: "PERIME", motifPerime: "AGE" });
    expect(resumerPack(meta(), T0 + PEREMPTION_MS - 60_000).etat).toBe("COMPLET");
  });
  it("empreinte differente sur le serveur : PERIME, meme recent", () => expect(resumerPack(meta({ perimeServeur: true }), T0)).toMatchObject({ etat: "PERIME", motifPerime: "SERVEUR" }));
  it("incomplet ET ancien : INCOMPLET l'emporte (il peut faire dire « route non referencee » a tort)", () => {
    expect(resumerPack(meta({ complet: false }), T0 + 2 * PEREMPTION_MS)).toMatchObject({ etat: "INCOMPLET", motifPerime: null });
  });
});

describe("telechargement et stockage", () => {
  it("sans compte ouvert : rien n'est demande ni ecrit", async () => {
    const r = await telechargerPack({});
    expect(r).toMatchObject({ ok: false, code: "AUCUN_COMPTE" });
    expect(h.get).not.toHaveBeenCalled();
    expect(await bases()).toEqual([]);
    expect(await etatPack(T0)).toEqual(RESUME_ABSENT);
  });

  it("suit le curseur, range tout dans SA base, et rend un index utilisable", async () => {
    const empreinte = await ouvrir("agent-A");
    h.get.mockResolvedValueOnce(page(["t1", "t2"], "c1")).mockResolvedValueOnce(page(["t3"], null, {}, false));
    const progression: [number, number | null][] = [];
    const r = await telechargerPack({ regionId: 3 }, { maintenant: () => T0, surProgression: (n, total) => progression.push([n, total]) });

    expect(r).toMatchObject({ ok: true, resume: { etat: "COMPLET", troncons: 3, ouvrages: 1, regions: ["Kindia"] } });
    expect(h.get).toHaveBeenCalledTimes(2);
    expect(h.get.mock.calls[0][0]).toBe("/v2/field/pack-troncons");
    expect(h.get.mock.calls[0][1].params).toEqual({ regionId: 3, limite: 1000 });
    expect(h.get.mock.calls[1][1].params).toEqual({ regionId: 3, limite: 1000, curseur: "c1" });
    expect(progression).toEqual([[2, 3], [3, 3]]);
    // Une seule base : celle du pack de CE compte. La base des saisies n'a pas ete creee, donc pas montee non plus.
    expect(await bases()).toEqual([nomBasePack(empreinte)]);

    const charge = await chargerIndexPack(T0);
    expect(charge?.index.troncons.map((t) => t.pack.id).sort()).toEqual(["t1", "t2", "t3"]);
    expect(charge?.index.ouvragesParTroncon.get("t1")?.[0].id).toBe("o1");
    expect(charge?.resume.etat).toBe("COMPLET");
  });

  it("la mission et le reseau demandes partent en parametres ; rien n'est ecrit dans localStorage", async () => {
    const poses: string[] = [];
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: (k: string) => { poses.push(k); }, removeItem: () => undefined, key: () => null, length: 0 });
    try {
      await ouvrir("agent-A");
      h.get.mockResolvedValueOnce(page(["t1", "t2", "t3"], null));
      await telechargerPack({ missionId: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11", reseau: "tout" }, { maintenant: () => T0 });
      expect(h.get.mock.calls[0][1].params).toEqual({ missionId: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11", reseau: "tout", limite: 1000 });
      await chargerIndexPack(T0);
      await verifierFraicheurPack(T0).catch(() => undefined);
      expect(poses).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("coupure en route SANS pack precedent : ce qui est recu est garde, dit INCOMPLET", async () => {
    await ouvrir("agent-A");
    h.get.mockResolvedValueOnce(page(["t1", "t2"], "c1")).mockRejectedValueOnce(new Error("Network Error"));
    const r = await telechargerPack({}, { maintenant: () => T0 });
    expect(r).toMatchObject({ ok: false, code: "HORS_LIGNE", resume: { etat: "INCOMPLET", troncons: 2, tronconsAttendus: 3 } });
    expect((await chargerIndexPack(T0))?.index.troncons).toHaveLength(2);
  });

  it("coupure en route AVEC un pack complet : le pack complet reste intact, il n'est jamais remplace par un pack partiel", async () => {
    await ouvrir("agent-A");
    h.get.mockResolvedValueOnce(page(["t1", "t2", "t3"], null));
    await telechargerPack({}, { maintenant: () => T0 });
    h.get.mockResolvedValueOnce(page(["t9"], "c1", { empreinte: "e2" })).mockRejectedValueOnce(new Error("Network Error"));
    const r = await telechargerPack({}, { maintenant: () => T0 + 1000 });
    expect(r).toMatchObject({ ok: false, resume: { etat: "COMPLET", troncons: 3, empreinte: "e1" } });
    expect((await chargerIndexPack(T0))?.index.troncons.map((t) => t.pack.id).sort()).toEqual(["t1", "t2", "t3"]);
  });

  it("l'empreinte change entre deux pages : le telechargement recommence une fois, et ne melange jamais deux etats du reseau", async () => {
    await ouvrir("agent-A");
    h.get
      .mockResolvedValueOnce(page(["t1", "t2"], "c1"))
      .mockResolvedValueOnce(page(["t3"], null, { empreinte: "e2" }, false))
      .mockResolvedValueOnce(page(["t1", "t2", "t4"], null, { empreinte: "e2" }));
    const r = await telechargerPack({}, { maintenant: () => T0 });
    expect(r).toMatchObject({ ok: true, resume: { etat: "COMPLET", empreinte: "e2", troncons: 3 } });
    expect(h.get.mock.calls[2][1].params.curseur).toBeUndefined();
    expect((await chargerIndexPack(T0))?.index.troncons.map((t) => t.pack.id).sort()).toEqual(["t1", "t2", "t4"]);
  });

  it.each([
    [400, "PERIMETRE_REQUIS", /choisissez une région ou une mission/],
    [403, "HORS_PERIMETRE", /hors de votre périmètre/],
    [404, "INTROUVABLE", /introuvable/],
    [422, "PACK_TROP_GRAND", /trop de tronçons/],
    [504, "PACK_TROP_LONG", /trop de temps/],
  ])("refus %i %s : dit en francais, rien n'est ecrit", async (statut, code, phrase) => {
    await ouvrir("agent-A");
    h.get.mockRejectedValueOnce(refus(statut, code));
    const r = await telechargerPack({}, { maintenant: () => T0 });
    expect(r).toMatchObject({ ok: false, code, resume: { etat: "ABSENT" } });
    expect(r.ok === false && r.message).toMatch(phrase);
  });

  it("pack d'une version que l'application ne sait pas lire : refuse, rien n'est ecrit", async () => {
    await ouvrir("agent-A");
    h.get.mockResolvedValueOnce(page(["t1"], null, { version: 2 }));
    expect(await telechargerPack({}, { maintenant: () => T0 })).toMatchObject({ ok: false, code: "VERSION_INCONNUE", resume: { etat: "ABSENT" } });
  });

  it("le compte change pendant le telechargement : rien n'est ecrit, ni chez l'un ni chez l'autre", async () => {
    const a = await ouvrir("agent-A");
    h.get.mockImplementationOnce(async () => { fermerCompte(); await ouvrir("agent-B"); return page(["t1", "t2", "t3"], null); });
    const r = await telechargerPack({}, { maintenant: () => T0 });
    expect(r).toMatchObject({ ok: false, code: "COMPTE_CHANGE" });
    expect(await etatPack(T0)).toEqual(RESUME_ABSENT);
    fermerCompte(); ouvrirCompte({ compteId: "agent-A", empreinte: a, chiffreur: { estDeverrouille: () => false } as never });
    expect(await etatPack(T0)).toEqual(RESUME_ABSENT);
  });

  it("le pack se lit SANS la cle du coffre : un compte verrouille garde son bandeau", async () => {
    const empreinte = await ouvrir("agent-A");
    h.get.mockResolvedValueOnce(page(["t1", "t2", "t3"], null));
    await telechargerPack({}, { maintenant: () => T0 });
    fermerCompte();
    ouvrirCompte({ compteId: "agent-A", empreinte, chiffreur: { estDeverrouille: () => false } as never });
    expect((await chargerIndexPack(T0))?.index.troncons).toHaveLength(3);
  });
});

describe("cloisonnement, fraicheur et effacement", () => {
  async function telechargerPour(compte: string, ids: string[]) {
    const empreinte = await ouvrir(compte);
    h.get.mockResolvedValueOnce(page(ids, null, { totaux: { troncons: ids.length, ouvrages: 1 } }));
    await telechargerPack({}, { maintenant: () => T0 });
    return empreinte;
  }

  it("deux comptes sur le meme telephone : chacun sa base, aucun ne lit le pack de l'autre", async () => {
    const a = await telechargerPour("agent-A", ["t1", "t2"]);
    fermerCompte();
    const b = await ouvrir("agent-B");
    expect(await etatPack(T0)).toEqual(RESUME_ABSENT);
    expect(await chargerIndexPack(T0)).toBeNull();
    expect(a).not.toBe(b);
    expect(await bases()).toEqual([nomBasePack(a)]);
  });

  it("fraicheur : meme empreinte sur le serveur, le pack reste COMPLET ; empreinte differente, il devient PERIME et les abonnes sont prevenus", async () => {
    await telechargerPour("agent-A", ["t1", "t2", "t3"]);
    let annonces = 0;
    const retirer = surChangementPack(() => { annonces += 1; });
    h.get.mockResolvedValueOnce({ data: { empreinte: "e1" } });
    expect((await verifierFraicheurPack(T0 + 1000)).etat).toBe("COMPLET");
    expect(h.get.mock.calls[1][1].params).toEqual({ resume: 1 });
    expect(annonces).toBe(0);
    h.get.mockResolvedValueOnce({ data: { empreinte: "autre" } });
    expect(await verifierFraicheurPack(T0 + 2000)).toMatchObject({ etat: "PERIME", motifPerime: "SERVEUR" });
    expect(annonces).toBe(1);
    // Sans reseau, la verification ne change rien et ne leve pas.
    h.get.mockRejectedValueOnce(new Error("Network Error"));
    expect((await verifierFraicheurPack(T0 + 3000)).etat).toBe("PERIME");
    retirer();
  });

  it("deconnexion demandee par l'agent : le pack de CE compte est supprime, celui d'un autre compte reste", async () => {
    const a = await telechargerPour("agent-A", ["t1"]);
    fermerCompte();
    const b = await telechargerPour("agent-B", ["t2"]);
    expect(await supprimerPackDuCompte(a)).toBe(true);
    expect(await bases()).toEqual([nomBasePack(b)]);
    expect((await chargerIndexPack(T0))?.index.troncons.map((t) => t.pack.id)).toEqual(["t2"]);
    // Une empreinte mal formee ne supprime rien et ne leve pas.
    expect(await supprimerPackDuCompte("*")).toBe(false);
    expect(await bases()).toEqual([nomBasePack(b)]);
  });

  it("effacement local du compte : la base du pack part avec les autres", async () => {
    const a = await telechargerPour("agent-A", ["t1"]);
    fermerCompte();
    const bilan = await supprimerStockageDuCompte(a);
    expect(bilan.bases).toContain(nomBasePack(a));
    expect(await bases()).toEqual([]);
  });

  it("la base des saisies n'est pas touchee : apres usage du pack, elle s'ouvre encore dans SA version (retour arriere sans casse)", async () => {
    const a = await telechargerPour("agent-A", ["t1"]);
    await chargerIndexPack(T0);
    expect(DB_VERSION).toBe(5);
    const version = await new Promise<number>((resolve, reject) => {
      const req = indexedDB.open(nomBaseOffline(a), DB_VERSION);
      req.onsuccess = () => { const v = req.result.version; req.result.close(); resolve(v); };
      req.onerror = () => reject(req.error);
    });
    expect(version).toBe(5);
  });
});

describe("textes", () => {
  it("taille lisible", () => {
    expect(tailleLisible(300)).toBe("1 ko");
    expect(tailleLisible(36 * 1024)).toBe("36 ko");
    expect(tailleLisible(1_300_000)).toBe("1,2 Mo");
  });
  it("un refus sans code ni reponse dit qu'il faut du reseau", () => {
    expect(messageRefusPack(undefined, undefined)).toMatch(/réseau/);
    expect(messageRefusPack(undefined, 403)).toMatch(/module Inspections/);
  });
});
