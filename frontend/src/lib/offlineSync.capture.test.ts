import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lot G2 dans la file hors ligne EXISTANTE (contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, 3.4, 3.6 et 6.3). Ce que ces tests défendent :
 *   - un lot de photos automatiques encore OUVERT ne part pas (la capture y écrit encore) ;
 *   - un lot à envoi DIFFÉRÉ ne part qu'au geste « Synchroniser », pas au retour automatique du réseau ;
 *   - une photo part avec son CAP quand il est connu, sans cap sinon (jamais inventé) ;
 *   - une note vocale part par `/audio` dans le champ `audio`, après l'observation, comme une photo ;
 *   - une photo AUTOMATIQUE que le serveur dit déjà enregistrée (409) est retirée et le lot continue ; une photo prise à la main garde la
 *     règle d'avant (le lot s'arrête, rien n'est retiré).
 * Montage de `offlineSync.observations.photos.test.ts` : api et base locale simulées.
 */
const h = vi.hoisted(() => ({
  doublons: new Set<string>(),
  envois: [] as Array<{ url: string; champs: Record<string, string> }>,
}));

vi.mock("./api", () => ({
  api: {
    post: vi.fn(async (url: string, corps?: unknown) => {
      if (url === "/v2/devices") return { data: { id: "device-u1" } };
      if (url === "/v2/sync/push") {
        const op = (corps as { operations: Array<{ entityId: string }> }).operations[0];
        return { data: { resultats: [{ statut: "SYNCHRONISE", entityId: op.entityId }] } };
      }
      if (/^\/v2\/observations\/[^/]+\/(photos|audio)$/.test(url)) {
        const champs: Record<string, string> = {};
        const f = corps as FormData;
        for (const [k, v] of f.entries()) champs[k] = typeof v === "string" ? v : `fichier:${(v as File).name}`;
        h.envois.push({ url, champs });
        const nom = (champs.photo ?? champs.audio ?? "").replace("fichier:", "");
        if (h.doublons.has(nom)) throw Object.assign(new Error("Conflit"), { response: { status: 409, data: { message: "déjà rattachée" } } });
        return { data: { id: `m${h.envois.length}` } };
      }
      return { data: {} };
    }),
  },
}));

const observations = new Map<string, Record<string, unknown>>();
vi.mock("./offlineDb", () => ({
  getAllPendingMisesAJour: vi.fn(async () => []),
  getPendingMiseAJour: vi.fn(async () => null),
  updatePendingMiseAJour: vi.fn(async () => undefined),
  removePendingMiseAJour: vi.fn(async () => undefined),
  getAllPending: vi.fn(async () => []),
  getAllPendingDefauts: vi.fn(async () => []),
  getAllPendingPortions: vi.fn(async () => []),
  getAllPendingObservations: vi.fn(async () => [...observations.values()].map((o) => ({ ...o }))),
  updatePendingInspection: vi.fn(async () => undefined),
  updatePendingDefaut: vi.fn(async () => undefined),
  updatePendingPortion: vi.fn(async () => undefined),
  updatePendingObservation: vi.fn(async (item: { localId: string }) => { observations.set(item.localId, item as Record<string, unknown>); }),
  removePendingInspection: vi.fn(async () => undefined),
  removePendingDefaut: vi.fn(async () => undefined),
  removePendingPortion: vi.fn(async () => undefined),
  removePendingObservation: vi.fn(async (localId: string) => { observations.delete(localId); }),
}));

import { configurerUtilisateurSync, synchroniserManuellement, syncPendingOfflineData } from "./offlineSync";

const LOT = "55555555-5555-4555-8555-555555555555";
const OBS = "66666666-6666-4666-8666-666666666666";

const photoAuto = (n: number, cap?: number) => ({
  name: `auto-${n}.jpg`, blob: new Blob([`img-${n}`], { type: "image/jpeg" }), lat: 9.64, lon: -13.6 + n / 1000, precisionM: 6, capturedA: `2026-12-01T09:0${n}:00.000Z`, auto: true,
  ...(cap === undefined ? {} : { cap }),
});

function deposerLot(o: { ouvert?: boolean; differe?: boolean; photos?: unknown[] } = {}) {
  observations.set(LOT, {
    localId: LOT, ownerUserId: "u1", status: "pending", createdAt: "2026-12-01T09:00:00.000Z",
    payload: { type: "AUTRE", description: "Photos automatiques en roulant, aucun constat", lat: 9.64, lon: -13.6, observeA: "2026-12-01T09:00:00.000Z", capture: { nature: "PHOTOS_AUTO" } },
    photos: o.photos ?? [photoAuto(1, 87), photoAuto(2)],
    captureOuverte: o.ouvert === true, envoiDiffere: o.differe === true, octetsCapture: 10,
  });
}

beforeEach(() => {
  observations.clear();
  h.doublons.clear();
  h.envois = [];
  localStorage.clear();
  configurerUtilisateurSync("u1");
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

describe("lots de photos automatiques", () => {
  it("un lot OUVERT ne part pas, même sur un geste de l'agent", async () => {
    deposerLot({ ouvert: true });
    await synchroniserManuellement();
    expect(h.envois).toHaveLength(0);
    expect(observations.has(LOT)).toBe(true);
  });

  it("un lot fermé à envoi DIFFÉRÉ reste sur le téléphone au retour automatique du réseau, et part au geste « Synchroniser »", async () => {
    deposerLot({ differe: true });
    await syncPendingOfflineData();
    expect(h.envois).toHaveLength(0);
    expect(observations.has(LOT)).toBe(true);
    await synchroniserManuellement();
    expect(h.envois).toHaveLength(2);
    expect(observations.has(LOT)).toBe(false);
  });

  it("un lot fermé sans envoi différé part comme toute observation ; le cap part quand il est connu, jamais inventé sinon", async () => {
    deposerLot();
    await syncPendingOfflineData();
    expect(h.envois.map((e) => e.url)).toEqual([`/v2/observations/${LOT}/photos`, `/v2/observations/${LOT}/photos`]);
    expect(h.envois[0].champs).toMatchObject({ cap: "87", lat: "9.64", precisionM: "6" });
    expect(h.envois[1].champs).not.toHaveProperty("cap");
    expect(observations.has(LOT)).toBe(false);
  });

  it("une photo AUTOMATIQUE que le serveur a déjà (409) est retirée et le lot continue : rien n'est perdu", async () => {
    deposerLot({ photos: [photoAuto(1), photoAuto(2), photoAuto(3)] });
    h.doublons.add("auto-2.jpg");
    await syncPendingOfflineData();
    expect(h.envois).toHaveLength(3);
    expect(observations.has(LOT)).toBe(false);
  });

  it("une photo prise À LA MAIN en 409 garde la règle d'avant : le lot s'arrête, la photo reste en file", async () => {
    observations.set(OBS, {
      localId: OBS, ownerUserId: "u1", status: "pending", createdAt: "2026-12-01T09:00:00.000Z",
      payload: { type: "DEGRADATION", observeA: "2026-12-01T09:00:00.000Z", lat: 9.64, lon: -13.6 },
      photos: [{ name: "main.jpg", blob: new Blob(["x"], { type: "image/jpeg" }), capturedA: "2026-12-01T09:00:00.000Z" }],
    });
    h.doublons.add("main.jpg");
    await syncPendingOfflineData();
    expect(observations.get(OBS)?.photos).toHaveLength(1);
    expect(observations.get(OBS)?.status).toBe("error");
  });
});

describe("note vocale", () => {
  it("part par /audio, dans le champ « audio », avec position et date, après l'observation ; sans cap", async () => {
    observations.set(OBS, {
      localId: OBS, ownerUserId: "u1", status: "pending", createdAt: "2026-12-01T09:00:00.000Z",
      payload: { type: "AUTRE", description: "Note vocale (à écouter)", observeA: "2026-12-01T09:00:00.000Z", lat: 9.64, lon: -13.6 },
      photos: [
        { name: "p.jpg", blob: new Blob(["p"], { type: "image/jpeg" }), capturedA: "2026-12-01T09:00:00.000Z" },
        { name: "note.webm", blob: new Blob(["son"], { type: "audio/webm" }), capturedA: "2026-12-01T09:00:01.000Z", nature: "AUDIO", dureeMs: 4000, lat: 9.64, lon: -13.6, cap: 12 },
      ],
    });
    await syncPendingOfflineData();
    expect(h.envois.map((e) => e.url)).toEqual([`/v2/observations/${OBS}/photos`, `/v2/observations/${OBS}/audio`]);
    expect(h.envois[1].champs).toMatchObject({ audio: "fichier:note.webm", capturedA: "2026-12-01T09:00:01.000Z", lat: "9.64", lon: "-13.6" });
    expect(h.envois[1].champs).not.toHaveProperty("photo");
    expect(h.envois[1].champs).not.toHaveProperty("cap");
    expect(observations.has(OBS)).toBe(false);
  });
});
