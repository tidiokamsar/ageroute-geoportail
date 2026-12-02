import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classePrecision, lireValeurs, VALEURS_COLLECTE_DEFAUT } from "./parametres";

/** D-C1-4 « collecte » (01/12/2026) : seuils administrés ; le code n'en porte que le défaut, identique à celui du serveur. */
describe("paramètres de collecte (appareil)", () => {
  it("le défaut de l'appareil est celui du serveur (profil DEFAUT), à la valeur près", () => {
    const serveur = readFileSync(join(__dirname, "../../../backend/src/field/parametres-collecte.noyau.ts"), "utf8");
    expect(serveur).toContain(`espacementPhotoM: ${VALEURS_COLLECTE_DEFAUT.espacementPhotoM},`);
    const p = VALEURS_COLLECTE_DEFAUT.precisionGps, s = VALEURS_COLLECTE_DEFAUT.stockage, c = VALEURS_COLLECTE_DEFAUT.capaciteIndicative;
    expect(serveur).toContain(`precisionGps: { souhaiteeM: ${p.souhaiteeM}, acceptableM: ${p.acceptableM}, degradeeMaxM: ${p.degradeeMaxM} },`);
    expect(serveur).toContain(`stockage: { alertePct: ${s.alertePct}, critiquePct: ${s.critiquePct} },`);
    expect(serveur).toContain(`capaciteIndicative: { photos: ${c.photos}, mo: ${c.mo} },`);
    expect(serveur).toContain(`capaciteMaxMo: ${VALEURS_COLLECTE_DEFAUT.capaciteMaxMo},`);
    expect(VALEURS_COLLECTE_DEFAUT).toEqual({ espacementPhotoM: 100, precisionGps: { souhaiteeM: 10, acceptableM: 20, degradeeMaxM: 50 }, stockage: { alertePct: 70, critiquePct: 85 }, capaciteIndicative: { photos: 400, mo: 120 }, capaciteMaxMo: 2048 });
  });

  it("classe une précision : ≤ 10 souhaitée, ≤ 20 acceptable, ≤ 50 dégradée, au-delà non fiable ; seuils administrés", () => {
    const s = VALEURS_COLLECTE_DEFAUT.precisionGps;
    expect([5, 10, 15, 20, 35, 50, 51].map((m) => classePrecision(m, s))).toEqual(["SOUHAITEE", "SOUHAITEE", "ACCEPTABLE", "ACCEPTABLE", "DEGRADEE", "DEGRADEE", "NON_FIABLE"]);
    expect(classePrecision(null, s)).toBe("INCONNUE");
    expect(classePrecision(25, { souhaiteeM: 5, acceptableM: 10, degradeeMaxM: 20 })).toBe("NON_FIABLE");
  });

  it("un jeu reçu illisible ou incohérent est refusé (null) : jamais un seuil inventé", () => {
    expect(lireValeurs(VALEURS_COLLECTE_DEFAUT)).toEqual(VALEURS_COLLECTE_DEFAUT);
    expect(lireValeurs(null)).toBeNull();
    expect(lireValeurs({ ...VALEURS_COLLECTE_DEFAUT, espacementPhotoM: 5 })).toBeNull();
    expect(lireValeurs({ ...VALEURS_COLLECTE_DEFAUT, stockage: { alertePct: 90, critiquePct: 80 } })).toBeNull();
    expect(lireValeurs({ ...VALEURS_COLLECTE_DEFAUT, precisionGps: { souhaiteeM: 30, acceptableM: 20, degradeeMaxM: 50 } })).toBeNull();
  });
});
