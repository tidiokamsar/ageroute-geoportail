import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lot G2 dans la file hors ligne EXISTANTE (contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, 3.4, 3.6 et 6.3). Ce que ces tests défendent :
 *   - un lot de photos automatiques encore OUVERT ne part pas (la capture y écrit encore) ;
 *   - D-C1-3 « collecte » (01/12/2026) : les photos partent en Wi-Fi seulement par défaut, l'entité part sur tout réseau, un lot (qui n'est
 *     que des photos) attend en entier ; type de réseau inconnu = pas Wi-Fi ; le réglage par compte est la seule issue, bouton compris ;
 *   - une photo part avec son CAP quand il est connu, sans cap sinon (jamais inventé) ;
 *   - une note vocale part par `/audio` dans le champ `audio`, après l'observation, comme une photo ;
 *   - une photo AUTOMATIQUE n'est retirée sur un 409 QUE si le serveur confirme le doublon (code `PHOTO_DEJA_RATTACHEE`) ; le 409 du plafond
 *     de médias la laisse sur le téléphone (revue G2, MOYEN 1) ; une photo prise à la main garde la règle d'avant.
 * Montage de `offlineSync.observations.photos.test.ts` : api et base locale simulées.
 */
const h = vi.hoisted(() => ({
  doublons: new Set<string>(),
  plafond: new Set<string>(),
  mobiles: false,
  lecturesEntieres: 0,
  ajoutConcurrent: false,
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
        if (h.doublons.has(nom)) throw Object.assign(new Error("Conflit"), { response: { status: 409, data: { code: "PHOTO_DEJA_RATTACHEE", message: "déjà rattachée" } } });
        if (h.plafond.has(nom)) throw Object.assign(new Error("Conflit"), { response: { status: 409, data: { motif: "PLAFOND_PAR_OBJET", dejaPresentes: 30 } } });
        return { data: { id: `m${h.envois.length}` } };
      }
      return { data: {} };
    }),
  },
}));

vi.mock("./parametresCollecte", () => ({ photosEnDonneesMobiles: () => h.mobiles }));

const observations = new Map<string, Record<string, unknown>>();
vi.mock("./offlineDb", () => ({
  getAllPendingMisesAJour: vi.fn(async () => []),
  getPendingMiseAJour: vi.fn(async () => null),
  updatePendingMiseAJour: vi.fn(async () => undefined),
  removePendingMiseAJour: vi.fn(async () => undefined),
  getAllPending: vi.fn(async () => []),
  getAllPendingDefauts: vi.fn(async () => []),
  getAllPendingPortions: vi.fn(async () => []),
  getAllPendingObservations: vi.fn(async (options?: { sansPhotos?: boolean }) => [...observations.values()].map((o) => (options?.sansPhotos
    ? { ...o, photos: undefined, nbPhotos: (o.photos as unknown[] | undefined)?.length ?? 0 }
    : { ...o }))),
  getPendingObservation: vi.fn(async (id: string) => {
    h.lecturesEntieres += 1;
    const o = observations.get(id);
    const copie = o ? { ...o, photos: [...((o.photos as unknown[]) ?? [])] } : null;
    // Simule une capture qui ajoute une photo ENTRE la lecture légère et la lecture entière.
    if (o && h.ajoutConcurrent) { observations.set(id, { ...o, photos: [...(o.photos as unknown[]), { name: "auto-9.jpg" }], octetsCapture: 99 }); h.ajoutConcurrent = false; }
    return copie;
  }),
  updatePendingInspection: vi.fn(async () => undefined),
  updatePendingDefaut: vi.fn(async () => undefined),
  updatePendingPortion: vi.fn(async () => undefined),
  updatePendingObservation: vi.fn(async (item: { localId: string }) => { observations.set(item.localId, item as Record<string, unknown>); }),
  removePendingInspection: vi.fn(async () => undefined),
  removePendingDefaut: vi.fn(async () => undefined),
  removePendingPortion: vi.fn(async () => undefined),
  removePendingObservation: vi.fn(async (localId: string) => { observations.delete(localId); }),
}));

import { configurerUtilisateurSync, surChangementReseau, synchroniserManuellement, syncPendingOfflineData } from "./offlineSync";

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
  h.plafond.clear();
  h.mobiles = false;
  Object.defineProperty(navigator, "connection", { configurable: true, writable: true, value: { type: "wifi" } });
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

  it("D-C1-3 : en Wi-Fi, un lot part au retour automatique du réseau, même marqué de l'ancien « envoi différé » (sans effet désormais)", async () => {
    deposerLot({ differe: true });
    await syncPendingOfflineData();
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

  it("une photo AUTOMATIQUE que le serveur confirme déjà sauvegardée (409 PHOTO_DEJA_RATTACHEE) est retirée et le lot continue", async () => {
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

describe("revue G2, MOYEN 1 : un 409 qui n'est pas le doublon confirmé ne libère rien", () => {
  it("409 du plafond de médias (PLAFOND_PAR_OBJET) sur une photo AUTOMATIQUE : la photo reste sur le téléphone, la saisie en erreur", async () => {
    deposerLot({ photos: [photoAuto(1), photoAuto(2), photoAuto(3)] });
    h.plafond.add("auto-2.jpg");
    await syncPendingOfflineData();
    const reste = observations.get(LOT);
    expect(reste?.photos).toHaveLength(2);
    expect((reste?.photos as Array<{ name: string }>).map((p) => p.name)).toEqual(["auto-2.jpg", "auto-3.jpg"]);
    expect(reste?.status).toBe("error");
  });
});

describe("D-C1-3 « collecte » : les photos en Wi-Fi seulement par défaut", () => {
  const ordinaire = () => observations.set(OBS, {
    localId: OBS, ownerUserId: "u1", status: "pending", createdAt: "2026-12-01T09:00:00.000Z",
    payload: { type: "DEGRADATION", observeA: "2026-12-01T09:00:00.000Z", lat: 9.64, lon: -13.6 },
    photos: [
      { name: "main.jpg", blob: new Blob(["x"], { type: "image/jpeg" }), capturedA: "2026-12-01T09:00:00.000Z" },
      { name: "note.webm", blob: new Blob(["n"], { type: "audio/webm" }), capturedA: "2026-12-01T09:00:00.000Z", nature: "AUDIO" },
    ],
  });
  const reseau = (type: string | undefined) => Object.defineProperty(navigator, "connection", { configurable: true, writable: true, value: type === undefined ? undefined : { type } });

  // CONTRAT MODIFIE (revue du lot, mineur 1 ; contrat 14.4) : la note vocale part sur tout réseau, même placée après une photo retenue.
  it("réseau mobile : l'observation part (sync/push), sa NOTE VOCALE aussi, sa photo reste sur le téléphone sans erreur ni tentative ; le lot attend en entier", async () => {
    reseau("cellular");
    ordinaire();
    deposerLot();
    await syncPendingOfflineData();
    expect(h.envois.map((e) => e.url)).toEqual([`/v2/observations/${OBS}/audio`]);
    const o = observations.get(OBS);
    expect(o?.serverId).toBe(OBS);
    expect((o?.photos as Array<{ name: string }>).map((m) => m.name)).toEqual(["main.jpg"]);
    expect(o?.status).toBe("pending");
    expect(o?.tentatives ?? 0).toBe(0);
    expect(observations.get(LOT)?.photos).toHaveLength(2);
    expect(observations.get(LOT)?.serverId).toBeUndefined();
  });

  it("le bouton « Synchroniser » suit la même règle (type inconnu = pas Wi-Fi)", async () => {
    reseau(undefined);
    deposerLot();
    await synchroniserManuellement();
    expect(h.envois).toHaveLength(0);
    expect(observations.has(LOT)).toBe(true);
  });

  it("le réglage « photos en données mobiles » du compte est l'issue : tout part, photos et note", async () => {
    reseau("cellular");
    h.mobiles = true;
    ordinaire();
    deposerLot();
    await syncPendingOfflineData();
    expect(h.envois.map((e) => e.url).filter((u) => u.includes(LOT))).toHaveLength(2);
    expect(observations.size).toBe(0);
  });

  it("retour au Wi-Fi : les photos retenues partent, la saisie quitte la file", async () => {
    reseau("cellular");
    ordinaire();
    await syncPendingOfflineData();
    // La note vocale est déjà partie (donnée légère) ; la photo attend.
    expect(h.envois.map((e) => e.url)).toEqual([`/v2/observations/${OBS}/audio`]);
    reseau("wifi");
    await syncPendingOfflineData();
    expect(h.envois.map((e) => e.url)).toEqual([`/v2/observations/${OBS}/audio`, `/v2/observations/${OBS}/photos`]);
    expect(observations.has(OBS)).toBe(false);
  });
});

describe("revue du lot (02/12/2026)", () => {
  const reseau = (type: string | undefined) => Object.defineProperty(navigator, "connection", { configurable: true, writable: true, value: type === undefined ? undefined : { type } });
  const verrouLibre = () => Object.defineProperty(navigator, "locks", { configurable: true, writable: true, value: { request: async (_n: string, _o: unknown, fn: (v: unknown) => Promise<unknown>) => fn({}) } });
  afterEach(() => { Object.defineProperty(navigator, "locks", { configurable: true, writable: true, value: undefined }); h.ajoutConcurrent = false; });

  it("MOYEN 1 : un lot orphelin (aucune capture ne tient le verrou) est fermé puis envoyé, ses photos intactes", async () => {
    verrouLibre();
    deposerLot({ ouvert: true });
    await syncPendingOfflineData();
    expect(h.envois).toHaveLength(2);
    expect(observations.has(LOT)).toBe(false);
  });

  it("MOYEN 1 : un lot qui change entre la lecture et l'écriture (photo ajoutée) n'est PAS réécrit : la photo ajoutée n'est jamais retirée", async () => {
    verrouLibre();
    deposerLot({ ouvert: true });
    h.ajoutConcurrent = true;
    await syncPendingOfflineData();
    const lot = observations.get(LOT);
    expect(lot?.captureOuverte).toBe(true);
    expect((lot?.photos as Array<{ name: string }>).map((p) => p.name)).toEqual(["auto-1.jpg", "auto-2.jpg", "auto-9.jpg"]);
    expect(h.envois).toHaveLength(0);
  });

  it("mineur 6 : l'évènement `change` ne relance un cycle que quand les photos DEVIENNENT permises (passage au Wi-Fi)", async () => {
    reseau("cellular");
    surChangementReseau();
    expect(surChangementReseau()).toBe(false);
    reseau("cellular");
    expect(surChangementReseau()).toBe(false);
    reseau("wifi");
    deposerLot();
    expect(surChangementReseau()).toBe(true);
    await vi.waitFor(() => expect(observations.has(LOT)).toBe(false));
    reseau("wifi");
    expect(surChangementReseau()).toBe(false);
  });

  it("mineur 6 : une demande pendant un cycle en cours (passage au Wi-Fi) relance UN cycle après lui", async () => {
    reseau("cellular");
    deposerLot();
    const premier = syncPendingOfflineData();
    reseau("wifi");
    await syncPendingOfflineData({ relancerApres: true });
    await premier;
    await vi.waitFor(() => expect(observations.has(LOT)).toBe(false));
    expect(h.envois).toHaveLength(2);
  });
});

