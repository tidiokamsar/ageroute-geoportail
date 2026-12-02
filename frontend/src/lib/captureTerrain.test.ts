import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lots de photos automatiques dans la file existante (contrat G2, 3.4). Ce que ces tests défendent :
 *   - la première photo ouvre un lot : une observation AUTRE, sans gravité, marquée PHOTOS_AUTO, OUVERTE, avec position et
 *     rattachement de la première photo, et sa description dit « aucun constat » ;
 *   - les photos suivantes s'ajoutent au MÊME lot (pas de nouvelle observation), avec leur position, leur cap et leurs octets ;
 *   - un lot fermé ou introuvable n'est jamais rouvert : un nouveau lot commence ;
 *   - fermer un lot le rend à la synchronisation ; à l'ouverture de l'écran, les lots restés ouverts sont fermés ;
 *   - le décompte de la file ne compte que les lots de photos automatiques du compte.
 */
const h = vi.hoisted(() => ({ syncs: 0 }));
const file = new Map<string, Record<string, unknown>>();
vi.mock("./offlineDb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./offlineDb")>()),
  addPendingObservation: vi.fn(async (o: { localId: string }) => { file.set(o.localId, { ...o, ownerUserId: "u1" }); }),
  updatePendingObservation: vi.fn(async (o: { localId: string }) => { file.set(o.localId, { ...o }); }),
  getPendingObservation: vi.fn(async (id: string) => (file.has(id) ? { ...file.get(id) } : null)),
  getAllPendingObservations: vi.fn(async () => [...file.values()].map((o) => {
    const { photos, ...reste } = o as { photos?: unknown[] };
    return { ...reste, nbPhotos: photos?.length ?? 0 };
  })),
}));
vi.mock("./offlineSync", () => ({
  refreshPendingCount: vi.fn(async () => undefined),
  syncPendingOfflineData: vi.fn(async () => { h.syncs += 1; }),
}));

import { ajouterPhotoAuLot, compterFileCapture, descriptionLot, fermerLot, fermerLotsOuverts } from "./captureTerrain";

const SESSION = "abcdef12-0000-4000-8000-000000000000";
const T = "77777777-7777-4777-8777-777777777777";
const ctx = (p: Partial<Parameters<typeof ajouterPhotoAuLot>[2]> = {}) => ({
  userId: "u1", sessionId: SESSION, missionId: null, pasM: 100, envoiDiffere: false,
  rattachement: { origine: "LOCAL_PROVISOIRE" as const, tronconId: T, abscisseM: 120, distanceM: 4, confiance: 0.9, capDeg: 90, vitesseKmH: 40 },
  ...p,
});
const photo = (n: number, capDeg: number | null = 90) => ({
  blob: new Blob([`img-${n}-xxxxxxxx`], { type: "image/jpeg" }), capturedA: `2026-12-01T09:00:0${n}.000Z`, lat: 9.6 + n / 10_000, lon: -13.6, precisionM: 7, capDeg,
});

beforeEach(() => { file.clear(); h.syncs = 0; Object.defineProperty(navigator, "onLine", { value: true, configurable: true }); });

describe("ajouterPhotoAuLot", () => {
  it("la première photo ouvre un lot : AUTRE, sans gravité, PHOTOS_AUTO, ouvert, rattaché, « aucun constat »", async () => {
    const r = await ajouterPhotoAuLot(null, photo(1), ctx());
    expect(r).toMatchObject({ nbPhotos: 1, nouveauLot: true });
    const lot = file.get(r.lotId) as { payload: Record<string, unknown>; captureOuverte: boolean; photos: Array<Record<string, unknown>>; octetsCapture: number; envoiDiffere: boolean };
    expect(lot.payload).toMatchObject({ type: "AUTRE", capture: { nature: "PHOTOS_AUTO" }, tronconId: T, lat: photo(1).lat, lon: -13.6, precisionM: 7 });
    expect(lot.payload).not.toHaveProperty("gravite");
    expect(String(lot.payload.description)).toMatch(/aucun constat/);
    expect(lot.payload.rattachement).toMatchObject({ origine: "LOCAL_PROVISOIRE", tronconId: T });
    expect(lot.captureOuverte).toBe(true);
    expect(lot.envoiDiffere).toBe(false);
    expect(lot.photos[0]).toMatchObject({ auto: true, cap: 90, precisionM: 7, name: expect.stringMatching(/^auto-.*\.jpg$/) });
    expect(lot.octetsCapture).toBe(photo(1).blob.size);
  });

  it("les suivantes s'ajoutent au MÊME lot ; un cap inconnu n'est pas joint", async () => {
    const a = await ajouterPhotoAuLot(null, photo(1), ctx());
    const b = await ajouterPhotoAuLot(a.lotId, photo(2, null), ctx());
    expect(b).toMatchObject({ lotId: a.lotId, nbPhotos: 2, nouveauLot: false });
    expect(file.size).toBe(1);
    const lot = file.get(a.lotId) as { photos: Array<Record<string, unknown>>; octetsCapture: number };
    expect(lot.photos[1]).not.toHaveProperty("cap");
    expect(lot.octetsCapture).toBe(photo(1).blob.size + photo(2).blob.size);
  });

  it("un lot FERMÉ n'est jamais rouvert : un nouveau lot commence", async () => {
    const a = await ajouterPhotoAuLot(null, photo(1), ctx());
    await fermerLot(a.lotId);
    const b = await ajouterPhotoAuLot(a.lotId, photo(2), ctx());
    expect(b.nouveauLot).toBe(true);
    expect(b.lotId).not.toBe(a.lotId);
    expect((file.get(a.lotId) as { photos: unknown[] }).photos).toHaveLength(1);
  });

  it("sans tronçon désigné mais avec une mission : le lot porte la mission, pas de rattachement", async () => {
    const r = await ajouterPhotoAuLot(null, photo(1), ctx({ rattachement: null, missionId: "88888888-8888-4888-8888-888888888888" }));
    const lot = file.get(r.lotId) as { payload: Record<string, unknown> };
    expect(lot.payload).toMatchObject({ missionId: "88888888-8888-4888-8888-888888888888" });
    expect(lot.payload).not.toHaveProperty("rattachement");
    expect(lot.payload).not.toHaveProperty("tronconId");
  });
});

describe("fermeture", () => {
  it("fermer rend le lot à la synchronisation (et l'envoie si l'envoi n'est pas différé)", async () => {
    const a = await ajouterPhotoAuLot(null, photo(1), ctx());
    expect(await fermerLot(a.lotId)).toBe(true);
    expect((file.get(a.lotId) as { captureOuverte: boolean }).captureOuverte).toBe(false);
    expect(h.syncs).toBe(1);
    expect(await fermerLot(a.lotId)).toBe(false);
  });

  // CONTRAT MODIFIE (D-C1-3 « collecte », 01/12/2026) : l'ancien « envoi différé » n'a plus d'effet ; la fermeture lance la synchronisation,
  // qui applique elle-même la règle du réseau (photos en Wi-Fi seulement par défaut : offlineSync.capture.test.ts le prouve).
  it("ancien drapeau « envoi différé » : sans effet, la fermeture lance la synchronisation (qui décide selon le réseau)", async () => {
    const a = await ajouterPhotoAuLot(null, photo(1), ctx({ envoiDiffere: true }));
    await fermerLot(a.lotId);
    expect(h.syncs).toBe(1);
  });

  it("à l'ouverture de l'écran, les lots restés ouverts de CE compte sont fermés", async () => {
    const a = await ajouterPhotoAuLot(null, photo(1), ctx());
    const b = await ajouterPhotoAuLot(null, photo(2), ctx());
    file.set("autre", { localId: "autre", ownerUserId: "u2", captureOuverte: true, payload: { capture: { nature: "PHOTOS_AUTO" } }, photos: [] });
    expect(await fermerLotsOuverts("u1")).toBe(2);
    expect((file.get(a.lotId) as { captureOuverte: boolean }).captureOuverte).toBe(false);
    expect((file.get(b.lotId) as { captureOuverte: boolean }).captureOuverte).toBe(false);
    expect((file.get("autre") as { captureOuverte: boolean }).captureOuverte).toBe(true);
  });
});

describe("compterFileCapture", () => {
  it("ne compte que les lots de photos automatiques du compte", async () => {
    const a = await ajouterPhotoAuLot(null, photo(1), ctx());
    await ajouterPhotoAuLot(a.lotId, photo(2), ctx());
    file.set("constat", { localId: "constat", ownerUserId: "u1", payload: { type: "DEGRADATION" }, photos: [{}, {}] });
    file.set("autre", { localId: "autre", ownerUserId: "u2", payload: { capture: { nature: "PHOTOS_AUTO" } }, photos: [{}], octetsCapture: 99 });
    expect(await compterFileCapture("u1")).toEqual({ photosEnFile: 2, octetsEnFile: photo(1).blob.size + photo(2).blob.size });
  });

  it("descriptionLot : la session (8 caractères) et le pas", () => {
    expect(descriptionLot(SESSION, 100)).toBe("Photos automatiques en roulant, aucun constat (session abcdef12, pas de 100 m).");
  });
});
