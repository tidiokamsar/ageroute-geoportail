import { describe, expect, it } from "vitest";
import {
  choisirFormatNote, dimensionsReduites, extensionNote, imageUniforme, lieuCapturable, MARGE_ESPACE_OCTETS, motifFermetureLot,
  PHOTOS_PAR_LOT, verdictNote, verdictPlafond,
} from "./plafonds";

/** Plafonds et règles de lot de la capture (contrat G2, 3.4, 3.5, 6.1). */
describe("verdictPlafond (D-C1-2 « collecte » : capacité adaptée au stockage réel)", () => {
  // Borne absolue haute ici : ces cas éprouvent le quota du navigateur ; la borne a son propre cas plus bas.
  const seuils = { stockage: { alertePct: 70, critiquePct: 85 }, capaciteIndicative: { photos: 400, mo: 120 }, capaciteMaxMo: 100_000 };
  const Go = 1024 * 1024 * 1024;
  const avec = (usage: number, quota = 10 * Go, photos = 0, octets = 0) => ({ photosEnFile: photos, octetsEnFile: octets, stockage: { usageOctets: usage, quotaOctets: quota } });

  it("stockage connu : 400 photos n'est PAS un plafond ; sous l'alerte, la capture continue et la capacité restante est estimée", () => {
    const v = verdictPlafond(avec(1 * Go, 10 * Go, 1200, 1200 * 250 * 1024), seuils);
    expect(v).toMatchObject({ ok: true, alerte: null, partPct: 10 });
    if (v.ok) expect(v.capaciteRestantePhotos).toBeGreaterThan(20_000);
  });
  it("au seuil d'alerte (70 %) : alerte dite, la capture continue", () => {
    const v = verdictPlafond(avec(7 * Go), seuils);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.alerte).toMatch(/70 %/);
  });
  it("au seuil critique (85 %) : arrêt, et le message dit que rien n'est effacé", () => {
    const v = verdictPlafond(avec(8.5 * Go), seuils);
    expect(v).toMatchObject({ ok: false, motif: "CRITIQUE" });
    if (!v.ok) expect(v.message).toMatch(/rien n'est effacé/);
  });
  it("les seuils viennent des paramètres administrés (jamais figés) : 60/75 arrêtent plus tôt", () => {
    expect(verdictPlafond(avec(7.6 * Go), { ...seuils, stockage: { alertePct: 60, critiquePct: 75 } })).toMatchObject({ ok: false, motif: "CRITIQUE" });
    expect(verdictPlafond(avec(7.6 * Go), seuils).ok).toBe(true);
  });
  it("moins de 50 Mo libres pour le site : arrêt, même sous le seuil critique", () => {
    expect(verdictPlafond(avec(100 * 1024 * 1024 - (MARGE_ESPACE_OCTETS - 1), 100 * 1024 * 1024), { ...seuils, stockage: { alertePct: 98, critiquePct: 99 } })).toMatchObject({ ok: false, motif: "ESPACE" });
  });
  it("revue du lot (MOYEN 3) : même avec un grand quota, la borne absolue administrée borne la capacité (minimum des deux)", () => {
    const borne = { ...seuils, capaciteMaxMo: 2048 };
    // 1,8 Go occupés sur un quota de 10 Go (18 %) : sous la borne de 2 Go, c'est 87,9 % : arrêt.
    expect(verdictPlafond(avec(1.8 * Go), borne)).toMatchObject({ ok: false, motif: "CRITIQUE" });
    const v = verdictPlafond(avec(1.5 * Go), borne);
    expect(v.ok).toBe(true);
    // 1,5 Go sur la borne de 2 Go : 75 %, au-dessus de l'alerte (70 %) ; sur le quota de 10 Go ce ne serait que 15 %.
    expect(v).toMatchObject({ ok: true, partPct: 75 });
    if (v.ok) expect(v.alerte).toMatch(/75 %/);
    // Quota plus petit que la borne : le quota décide.
    expect(verdictPlafond(avec(0.9 * Go, 1 * Go), borne)).toMatchObject({ ok: false, motif: "CRITIQUE" });
  });
  it("stockage inconnu : repli prudent sur la capacité indicative administrée (400 photos, 120 Mo)", () => {
    const base = { photosEnFile: 0, octetsEnFile: 0, stockage: null };
    expect(verdictPlafond({ ...base, photosEnFile: 399 }, seuils)).toMatchObject({ ok: true, capaciteRestantePhotos: 1 });
    expect(verdictPlafond({ ...base, photosEnFile: 400 }, seuils)).toMatchObject({ ok: false, motif: "PHOTOS" });
    expect(verdictPlafond({ ...base, octetsEnFile: 120 * 1024 * 1024 }, seuils)).toMatchObject({ ok: false, motif: "OCTETS" });
    expect(verdictPlafond({ ...base, photosEnFile: 400 }, { ...seuils, capaciteIndicative: { photos: 800, mo: 240 } }).ok).toBe(true);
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
