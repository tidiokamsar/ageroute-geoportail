import { describe, expect, it } from "vitest";
import { construireObservation, motifRefusAudio } from "./observationsTerrain";

/** Lot G2 : ce que la construction locale refuse AVANT le serveur (lot de photos automatiques, note vocale, constat d'ouvrage). */
const T0 = new Date("2026-12-01T09:00:00.000Z");
const construire = (s: Parameters<typeof construireObservation>[0]) => construireObservation(s, { userId: "u1", maintenant: T0, identifiant: "99999999-9999-4999-8999-999999999999" });
const note = (type = "audio/webm;codecs=opus", taille = 1000) => ({ name: "note.webm", blob: new Blob([new Uint8Array(taille)], { type }), capturedA: T0.toISOString(), nature: "AUDIO" as const });

describe("lot de photos automatiques", () => {
  it("un type qualifié ou une gravité : refusé (une photo n'est jamais un constat)", () => {
    expect(construire({ type: "DEGRADATION", lat: 9.6, lon: -13.6, capture: { nature: "PHOTOS_AUTO" } }).ok).toBe(false);
    expect(construire({ type: "AUTRE", gravite: "FORTE", lat: 9.6, lon: -13.6, capture: { nature: "PHOTOS_AUTO" } }).ok).toBe(false);
  });
  it("AUTRE sans gravité : le marqueur part dans la charge", () => {
    const r = construire({ type: "AUTRE", lat: 9.6, lon: -13.6, capture: { nature: "PHOTOS_AUTO" } });
    expect(r.ok && r.observation.payload.capture).toEqual({ nature: "PHOTOS_AUTO" });
  });
  it("sans capture, la charge est celle d'avant (aucune clé `capture`)", () => {
    const r = construire({ type: "CHAUSSEE", lat: 9.6, lon: -13.6 });
    expect(r.ok && "capture" in r.observation.payload).toBe(false);
  });
});

describe("note vocale", () => {
  it("acceptée comme média, avec son type ; cinq médias au plus, note comprise", () => {
    const r = construire({ type: "AUTRE", lat: 9.6, lon: -13.6, photos: [note()] });
    expect(r.ok && r.observation.photos?.[0]).toMatchObject({ nature: "AUDIO" });
    const six = construire({ type: "AUTRE", lat: 9.6, lon: -13.6, photos: Array.from({ length: 6 }, () => note()) });
    expect(six.ok).toBe(false);
  });
  it("une note n'est pas jugée comme une photo, et une photo pas comme une note", () => {
    expect(motifRefusAudio(note())).toBeNull();
    expect(motifRefusAudio(note("audio/mp4"))).toBeNull();
    expect(motifRefusAudio(note("image/jpeg"))).toMatch(/format/);
    expect(motifRefusAudio(note("audio/webm", 5 * 1024 * 1024 + 1))).toMatch(/5 Mo/);
    expect(motifRefusAudio(note("audio/webm", 0))).toMatch(/vide/);
    const photoDeclareeAudio = construire({ type: "AUTRE", lat: 9.6, lon: -13.6, photos: [{ ...note("image/jpeg") }] });
    expect(photoDeclareeAudio.ok).toBe(false);
  });
});

describe("constat d'ouvrage", () => {
  it("porte l'ouvrage et la position ; un identifiant vide est refusé", () => {
    const r = construire({ type: "OUVRAGE", gravite: "MOYENNE", ouvrageId: "ouv-1", lat: 9.6, lon: -13.6 });
    expect(r.ok && r.observation.payload).toMatchObject({ type: "OUVRAGE", gravite: "MOYENNE", ouvrageId: "ouv-1", lat: 9.6 });
    expect(construire({ type: "OUVRAGE", ouvrageId: "", lat: 9.6, lon: -13.6 }).ok).toBe(false);
  });
});
