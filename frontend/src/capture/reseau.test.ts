import { describe, expect, it } from "vitest";
import { messageAttentePhotos, politiqueEnvoiPhotos } from "./reseau";

/** D-C1-3 « collecte » (01/12/2026) : photos en Wi-Fi seulement par défaut ; type inconnu = pas Wi-Fi ; le réglage est la seule issue. */
describe("politiqueEnvoiPhotos", () => {
  it("Wi-Fi ou filaire : les photos partent, réglage ou non", () => {
    for (const type of ["wifi", "ethernet"]) {
      expect(politiqueEnvoiPhotos({ type }, false)).toEqual({ permis: true });
      expect(politiqueEnvoiPhotos({ type }, true)).toEqual({ permis: true });
    }
  });
  it("réseau mobile : les photos attendent, sauf réglage « données mobiles »", () => {
    expect(politiqueEnvoiPhotos({ type: "cellular" }, false)).toEqual({ permis: false, raison: "DONNEES_MOBILES" });
    expect(politiqueEnvoiPhotos({ type: "cellular" }, true)).toEqual({ permis: true });
  });
  it("type inconnu, API absente, ou seulement un débit (effectiveType) : prudence, « pas Wi-Fi »", () => {
    for (const c of [undefined, null, {}, { type: "unknown" }, { type: "other" }, { type: "mixed" }, { effectiveType: "4g" } as { type?: unknown }]) {
      expect(politiqueEnvoiPhotos(c, false)).toEqual({ permis: false, raison: "RESEAU_INCONNU" });
      expect(politiqueEnvoiPhotos(c, true)).toEqual({ permis: true });
    }
  });
  it("les messages disent pourquoi et donnent l'issue (le réglage)", () => {
    expect(messageAttentePhotos("DONNEES_MOBILES")).toMatch(/données mobiles/);
    expect(messageAttentePhotos("RESEAU_INCONNU")).toMatch(/inconnu/);
  });
});
