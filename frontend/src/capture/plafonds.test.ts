import { describe, expect, it } from "vitest";
import {
  choisirFormatNote, dimensionsReduites, extensionNote, imageUniforme, lieuCapturable, MARGE_ESPACE_OCTETS, motifFermetureLot,
  PHOTOS_PAR_LOT, PLAFOND_OCTETS_AUTO, PLAFOND_PHOTOS_AUTO, verdictNote, verdictPlafond,
} from "./plafonds";

/** Plafonds et règles de lot de la capture (contrat G2, 3.4, 3.5, 6.1). */
describe("verdictPlafond", () => {
  const base = { photosEnFile: 0, octetsEnFile: 0, espaceRestantOctets: 10 * MARGE_ESPACE_OCTETS };
  it("sous tous les plafonds : la capture continue", () => {
    expect(verdictPlafond(base)).toEqual({ ok: true });
    expect(verdictPlafond({ ...base, photosEnFile: PLAFOND_PHOTOS_AUTO - 1 })).toEqual({ ok: true });
  });
  it("400 photos en file : arrêt, et le message dit que rien n'est effacé", () => {
    const v = verdictPlafond({ ...base, photosEnFile: PLAFOND_PHOTOS_AUTO });
    expect(v).toMatchObject({ ok: false, motif: "PHOTOS" });
    if (!v.ok) expect(v.message).toMatch(/rien n'est effacé/);
  });
  it("120 Mo en file : arrêt", () => {
    expect(verdictPlafond({ ...base, octetsEnFile: PLAFOND_OCTETS_AUTO })).toMatchObject({ ok: false, motif: "OCTETS" });
  });
  it("moins de 50 Mo libres : arrêt ; espace inconnu : on ne suppose rien", () => {
    expect(verdictPlafond({ ...base, espaceRestantOctets: MARGE_ESPACE_OCTETS - 1 })).toMatchObject({ ok: false, motif: "ESPACE" });
    expect(verdictPlafond({ ...base, espaceRestantOctets: null })).toEqual({ ok: true });
  });
});

describe("motifFermetureLot", () => {
  it("plein à 10 photos", () => {
    expect(motifFermetureLot({ nbPhotos: PHOTOS_PAR_LOT, tronconId: "A" }, { tronconId: "A" })).toBe("PLEIN");
    expect(motifFermetureLot({ nbPhotos: PHOTOS_PAR_LOT - 1, tronconId: "A" }, { tronconId: "A" })).toBeNull();
  });
  it("un lot ne porte qu'un tronçon : changement ou perte du tronçon désigné ferment le lot", () => {
    expect(motifFermetureLot({ nbPhotos: 3, tronconId: "A" }, { tronconId: "B" })).toBe("TRONCON_CHANGE");
    expect(motifFermetureLot({ nbPhotos: 3, tronconId: "A" }, { tronconId: null })).toBe("RATTACHEMENT_PERDU");
    // Lot ouvert sur la mission seule, puis un tronçon est désigné : un nouveau lot, rattaché, commence.
    expect(motifFermetureLot({ nbPhotos: 3, tronconId: null }, { tronconId: "A" })).toBe("TRONCON_CHANGE");
    expect(motifFermetureLot({ nbPhotos: 3, tronconId: null }, { tronconId: null })).toBeNull();
  });
});

describe("lieuCapturable", () => {
  it("un tronçon désigné OU une mission ; ni l'un ni l'autre : non (le serveur ne saurait pas ranger le lot)", () => {
    expect(lieuCapturable({ tronconId: "A", missionId: null })).toBe(true);
    expect(lieuCapturable({ tronconId: null, missionId: "m" })).toBe(true);
    expect(lieuCapturable({ tronconId: null, missionId: null })).toBe(false);
    expect(lieuCapturable({ tronconId: null, missionId: "" })).toBe(false);
  });
});

describe("note vocale", () => {
  it("choisit le premier format accepté par le navigateur, dans l'ordre du contrat ; aucun : null", () => {
    expect(choisirFormatNote(() => true)).toBe("audio/webm;codecs=opus");
    expect(choisirFormatNote((t) => t === "audio/mp4")).toBe("audio/mp4");
    expect(choisirFormatNote(() => false)).toBeNull();
  });
  it("extension d'après le type, paramètres ignorés", () => {
    expect(extensionNote("audio/webm;codecs=opus")).toBe("webm");
    expect(extensionNote("audio/mp4")).toBe("m4a");
    expect(extensionNote("audio/ogg; codecs=opus")).toBe("ogg");
  });
  it("trop courte ou vide : pas gardée ; plus de 5 Mo : refusée ; sinon gardée", () => {
    expect(verdictNote({ octets: 1000, dureeMs: 500 }).ok).toBe(false);
    expect(verdictNote({ octets: 0, dureeMs: 5000 }).ok).toBe(false);
    expect(verdictNote({ octets: 5 * 1024 * 1024 + 1, dureeMs: 60_000 }).ok).toBe(false);
    expect(verdictNote({ octets: 480_000, dureeMs: 120_000 })).toEqual({ ok: true });
  });
});

describe("image", () => {
  it("uniforme : tous les pixels égaux à 2 près ; une image sombre mais texturée n'est pas uniforme", () => {
    const noir = new Uint8ClampedArray(16 * 16 * 4).fill(0);
    expect(imageUniforme(noir)).toBe(true);
    const nuit = noir.map((_v, i) => (i % 4 === 3 ? 255 : (i * 7) % 23));
    expect(imageUniforme(nuit)).toBe(false);
  });
  it("réduite à 1 280 px au plus, proportions gardées, jamais agrandie", () => {
    expect(dimensionsReduites(1920, 1080)).toEqual({ largeur: 1280, hauteur: 720 });
    expect(dimensionsReduites(640, 480)).toEqual({ largeur: 640, hauteur: 480 });
    expect(dimensionsReduites(0, 480)).toEqual({ largeur: 0, hauteur: 0 });
  });
});
