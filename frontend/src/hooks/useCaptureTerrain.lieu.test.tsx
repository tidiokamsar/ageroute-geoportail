import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { VALEURS_COLLECTE_DEFAUT } from "../capture/parametres";
import type { PositionCapture } from "../capture/declenchement";

/**
 * Défaut trouvé par l'e2e 32 : le tronçon désigné arrive dans la capture UN RENDU APRÈS la position (le bandeau G1 le transmet par un
 * effet). Le pas était consommé au rendu de la position, et la capture sortait en silence faute de lieu : chaque photo était perdue, et
 * l'écran disait « capture en cours, 0 photo ». Règle : un pas atteint n'est jamais perdu en silence ; il est rejoué dès que le lieu arrive.
 */
const h = vi.hoisted(() => ({ ajouts: [] as Array<{ tronconId: string | null }> }));
vi.mock("../lib/captureTerrain", () => ({
  ajouterPhotoAuLot: vi.fn(async (_lot: unknown, _photo: unknown, ctx: { rattachement: { tronconId: string } | null }) => {
    h.ajouts.push({ tronconId: ctx.rattachement?.tronconId ?? null });
    return { lotId: "lot-1", nbPhotos: h.ajouts.length, nouveauLot: h.ajouts.length === 1 };
  }),
  compterFileCapture: vi.fn(async () => ({ photosEnFile: 0, octetsEnFile: 0 })),
  fermerLot: vi.fn(async () => true),
  fermerLotsOuverts: vi.fn(async () => 0),
}));
vi.mock("../lib/roulageHote", () => ({ estimerStockage: vi.fn(async () => null), demanderStockagePersistant: vi.fn(async () => true) }));
vi.mock("../lib/verrouCapture", () => ({
  prendreVerrouCapture: vi.fn(async () => () => undefined),
  siAucuneCapture: vi.fn(async () => "SANS_VERROU"),
  rendreApresEcritures: vi.fn(async () => undefined),
}));

import { usePhotosAuto, type ParamsPhotosAuto } from "./useCaptureTerrain";

const original = {
  getContext: HTMLCanvasElement.prototype.getContext,
  toBlob: HTMLCanvasElement.prototype.toBlob,
};
beforeAll(() => {
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1280 });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 720 });
  HTMLCanvasElement.prototype.getContext = (() => ({
    drawImage: () => undefined,
    // Image texturée : pas uniforme, donc gardée.
    getImageData: () => ({ data: Uint8ClampedArray.from({ length: 16 * 16 * 4 }, (_, i) => (i * 37) % 256) }),
  })) as never;
  HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(new Blob(["jpeg"], { type: "image/jpeg" })); };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = original.getContext;
  HTMLCanvasElement.prototype.toBlob = original.toBlob;
});
beforeEach(() => { h.ajouts = []; });

const pos = (tMs: number, dLonDeg: number): PositionCapture => ({ tMs, lat: 9.6, lon: -13.6 + dLonDeg, precisionM: 5, capDeg: 90, vitesseKmH: 43 });
const base = (o: Partial<ParamsPhotosAuto>): ParamsPhotosAuto => ({
  actif: true, userId: "u1", sessionId: "s1", missionId: null, tronconId: null, rattachement: null, position: null, pasM: 100,
  valeurs: VALEURS_COLLECTE_DEFAUT, ...o,
});
const ratt = { tronconId: "T1", origine: "AUTOMATIQUE" } as unknown as ParamsPhotosAuto["rattachement"];

async function monter() {
  const r = renderHook((p: ParamsPhotosAuto) => usePhotosAuto(p), { initialProps: base({}) });
  await waitFor(() => expect(r.result.current.camera).toBe("ACTIVE"));
  return r;
}

describe("photos automatiques : le tronçon arrive un rendu après la position (e2e 32)", () => {
  it("le pas atteint au rendu de la position est rejoué dès que le tronçon arrive : la photo est prise, rattachée au tronçon", async () => {
    const r = await monter();
    // Première position, tronçon désigné un rendu plus tard (comme le bandeau G1).
    r.rerender(base({ position: pos(0, 0) }));
    r.rerender(base({ position: pos(0, 0), tronconId: "T1", rattachement: ratt }));
    // Le pas est atteint (environ 120 m) à un rendu où le tronçon n'est pas encore là.
    r.rerender(base({ position: pos(10_000, 0.0011), tronconId: null, rattachement: null }));
    r.rerender(base({ position: pos(10_000, 0.0011), tronconId: "T1", rattachement: ratt }));
    await waitFor(() => expect(h.ajouts).toHaveLength(1));
    expect(h.ajouts[0].tronconId).toBe("T1");
    await waitFor(() => expect(r.result.current.photosSession).toBe(1));
  });

  it("sans lieu capturable, rien n'est pris ET l'écran le dit (jamais « capture en cours » muette)", async () => {
    const r = await monter();
    r.rerender(base({ position: pos(0, 0), tronconId: "T1", rattachement: ratt }));
    r.rerender(base({ position: pos(10_000, 0.0011), tronconId: null, rattachement: null }));
    await act(async () => { await Promise.resolve(); });
    expect(h.ajouts).toHaveLength(0);
    expect(r.result.current.suspension).toMatch(/tronçon désigné|mission/);
  });
});

describe("photo en attente puis nouveau pas avec le lieu revenu", () => {
  it("le pas en attente n'est pas écrasé : deux photos, la première à SA position", async () => {
    const r = await monter();
    r.rerender(base({ position: pos(0, 0), tronconId: "T1", rattachement: ratt }));
    r.rerender(base({ position: pos(10_000, 0.0011), tronconId: null, rattachement: null }));
    // Le tronçon revient AU MÊME rendu qu'un nouveau pas atteint.
    r.rerender(base({ position: pos(20_000, 0.0022), tronconId: "T1", rattachement: ratt }));
    await waitFor(() => expect(h.ajouts).toHaveLength(2));
  });
});
