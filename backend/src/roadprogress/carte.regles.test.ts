import { describe, expect, it } from "vitest";
import {
  chevauchement, filtreActif, filtrerActivites, methodeSection, motifSansGeometrie, resumerEtats, toleranceSimplification,
} from "./carte.regles";

const j = (s: string) => new Date(`${s}T00:00:00Z`);

describe("chevauchement d'une activite avec une periode", () => {
  const p = { du: j("2026-03-01"), au: j("2026-03-31") };
  it("intervalle documente qui touche la periode : dedans", () => {
    expect(chevauchement({ debutLe: j("2026-02-15"), finLe: j("2026-03-02") }, p)).toBe("DEDANS");
    expect(chevauchement({ debutLe: j("2026-03-31"), finLe: null }, p)).toBe("DEDANS");
  });
  it("une seule borne vaut ce jour-la, sans etirer l'activite", () => {
    expect(chevauchement({ debutLe: null, finLe: j("2026-02-28") }, p)).toBe("DEHORS");
    expect(chevauchement({ debutLe: j("2026-04-01"), finLe: null }, p)).toBe("DEHORS");
  });
  it("sans aucune date : NON_DATEE, jamais placee dans la periode", () => {
    expect(chevauchement({ debutLe: null, finLe: null }, p)).toBe("NON_DATEE");
    expect(chevauchement({ debutLe: null, finLe: null }, {})).toBe("NON_DATEE");
  });
  it("periode ouverte d'un cote", () => {
    expect(chevauchement({ debutLe: j("2026-01-01"), finLe: j("2026-01-10") }, { du: j("2026-01-05") })).toBe("DEDANS");
    expect(chevauchement({ debutLe: j("2026-01-01"), finLe: j("2026-01-10") }, { au: j("2025-12-31") })).toBe("DEHORS");
  });
});

describe("filtre des activites", () => {
  const acts = [
    { id: "1", code: "TERRASSEMENT", statutValidation: "VALIDE", debutLe: j("2026-03-05"), finLe: null },
    { id: "2", code: "REVETEMENT", statutValidation: "A_VALIDER", debutLe: null, finLe: null },
    { id: "3", code: "TERRASSEMENT", statutValidation: "A_VALIDER", debutLe: j("2025-01-01"), finLe: j("2025-02-01") },
  ];
  it("par type et par statut", () => {
    expect(filtrerActivites(acts, { codes: ["TERRASSEMENT"] }).retenues.map((a) => a.id)).toEqual(["1", "3"]);
    expect(filtrerActivites(acts, { statuts: ["A_VALIDER"] }).retenues.map((a) => a.id)).toEqual(["2", "3"]);
  });
  it("par periode : la non datee est ecartee ET comptee", () => {
    const r = filtrerActivites(acts, { du: j("2026-01-01"), au: j("2026-12-31") });
    expect(r.retenues.map((a) => a.id)).toEqual(["1"]);
    expect(r.nonDatees).toBe(1);
  });
  it("sans filtre, tout est retenu, y compris la non datee", () => {
    expect(filtrerActivites(acts, {}).retenues).toHaveLength(3);
    expect(filtreActif({})).toBe(false);
    expect(filtreActif({ codes: ["X"] })).toBe(true);
  });
});

describe("resume par etat : on compte, on ne fusionne pas", () => {
  it("compte chaque etat separement", () => {
    expect(resumerEtats([{ statutValidation: "VALIDE" }, { statutValidation: "A_VALIDER" }, { statutValidation: "VALIDE" }]))
      .toEqual({ A_VALIDER: 1, VALIDE: 2, A_CORRIGER: 0, REJETE: 0 });
  });
});

describe("methode de localisation et motif sans geometrie", () => {
  it("portion, intervalle, troncon entier", () => {
    expect(methodeSection({ portionId: "p", debutM: null, finM: null })).toBe("PORTION");
    expect(methodeSection({ portionId: null, debutM: 0, finM: 10 })).toBe("INTERVALLE");
    expect(methodeSection({ portionId: null, debutM: null, finM: null })).toBe("TRONCON_ENTIER");
  });
  it("motifs", () => {
    const ok = { tronconAvecTrace: true, traceValide: true, portionAvecGeom: true };
    expect(motifSansGeometrie("TRONCON_ENTIER", ok)).toBeNull();
    expect(motifSansGeometrie("INTERVALLE", { ...ok, tronconAvecTrace: false })).toBe("TRONCON_SANS_TRACE");
    expect(motifSansGeometrie("TRONCON_ENTIER", { ...ok, traceValide: false })).toBe("TRACE_INVALIDE");
    expect(motifSansGeometrie("PORTION", { ...ok, portionAvecGeom: false })).toBe("PORTION_SANS_GEOMETRIE");
  });
  it("simplification : aucune a partir du zoom 12", () => {
    expect(toleranceSimplification(12)).toBe(0);
    expect(toleranceSimplification(undefined)).toBeGreaterThan(0);
  });
});
