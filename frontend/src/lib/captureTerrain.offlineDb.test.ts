// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lot G2 sur le VRAI magasin chiffré de la file (fake-indexeddb, coffre réel) : un lot de photos automatiques dépasse le plafond de
 * cinq photos d'une saisie CRÉÉE (le plafond ne s'applique qu'à la création), garde ses champs propres dans la charge chiffrée, se lit
 * en lecture légère avec le bon nombre de photos, et se ferme. Harnais de `offlineDb.test.ts`.
 */
vi.mock("./offlineSync", () => ({ refreshPendingCount: vi.fn(async () => undefined), syncPendingOfflineData: vi.fn(async () => undefined) }));

import { creerCoffre, stockageEnMemoire, sha256WebCrypto } from "../session/coffreSession";
import { empreinteCompte } from "../session/compteLocal";
import { fermerCompte, ouvrirCompte } from "./compteCourant";
import { getAllPendingObservations, getPendingObservation } from "./offlineDb";
import { ajouterPhotoAuLot, compterFileCapture, fermerLot } from "./captureTerrain";

function fauxLocalStorage() {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(),
  };
}

async function ouvrir(compteId: string) {
  const coffre = await creerCoffre({
    stockage: stockageEnMemoire(), compteId, appareilId: "telephone-1", pin: "246810", maintenantMs: Date.now(), iterations: 1000, iterationsDeTest: true,
    profil: { userId: compteId, nom: compteId, role: "INSPECTEUR", modules: [], regions: [] },
  });
  ouvrirCompte({ compteId, empreinte: await empreinteCompte(compteId, sha256WebCrypto), chiffreur: coffre });
}

const jpeg = (graine: number, taille = 3000) => {
  const o = new Uint8Array(taille);
  o.set([0xff, 0xd8, 0xff, 0xe0]);
  let x = graine;
  for (let i = 4; i < taille; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; o[i] = x & 0xff; }
  return new Blob([o], { type: "image/jpeg" });
};
const photo = (n: number) => ({ blob: jpeg(n + 1), capturedA: `2026-12-01T09:00:${String(n).padStart(2, "0")}.000Z`, lat: 9.6 + n / 10_000, lon: -13.6, precisionM: 7, capDeg: 90 });
const ctx = { userId: "agent-A", sessionId: "abcdef12-0000-4000-8000-000000000000", missionId: "88888888-8888-4888-8888-888888888888", rattachement: null, pasM: 100, envoiDiffere: true };

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("localStorage", fauxLocalStorage());
  fermerCompte();
});
afterEach(() => { vi.restoreAllMocks(); fermerCompte(); });

describe("lot de photos automatiques dans la file chiffrée", () => {
  it("dix photos dans un lot (au-delà des cinq d'une saisie créée), champs du lot gardés, lecture légère juste, puis fermeture", async () => {
    await ouvrir("agent-A");
    let lotId: string | null = null;
    for (let i = 0; i < 10; i++) lotId = (await ajouterPhotoAuLot(lotId, photo(i), ctx)).lotId;

    const legers = await getAllPendingObservations({ sansPhotos: true });
    expect(legers).toHaveLength(1);
    expect(legers[0]).toMatchObject({ nbPhotos: 10, captureOuverte: true, envoiDiffere: true, payload: { type: "AUTRE", capture: { nature: "PHOTOS_AUTO" } } });
    expect(legers[0].octetsCapture).toBe(10 * 3000);
    expect(await compterFileCapture("agent-A")).toEqual({ photosEnFile: 10, octetsEnFile: 30_000 });

    const complet = await getPendingObservation(lotId!);
    expect(complet?.photos).toHaveLength(10);
    expect(complet?.photos?.[9]).toMatchObject({ auto: true, cap: 90, precisionM: 7 });
    expect(new Uint8Array(await complet!.photos![9].blob.arrayBuffer())).toEqual(new Uint8Array(await jpeg(10).arrayBuffer()));

    expect(await fermerLot(lotId!)).toBe(true);
    const ferme = (await getAllPendingObservations({ sansPhotos: true }))[0];
    expect(ferme).toMatchObject({ captureOuverte: false, nbPhotos: 10 });
  });
});
