import { describe, expect, it } from "vitest";
import {
  METRES_PAR_DEGRE, decoderCurseur, encoderCurseur, resoudrePerimetre, toleranceEnDegres, type MissionPack,
} from "./pack.noyau";

/**
 * Perimetre d'un pack geographique (lot G1). Ce que ces tests defendent : un compte regional ne recoit RIEN hors de ses regions, meme
 * par le corridor d'une mission ; un compte national ne recoit jamais le pays par defaut.
 */

const mission = (p: Partial<MissionPack> = {}): MissionPack => ({ id: "m1", code: "M-1", regionId: 3, corridorDefini: true, ...p });

describe("compte regional", () => {
  it("sans rien demander : ses regions, et rien d'autre ne sera rendu", () => {
    const r = resoudrePerimetre([3, 5], {}, undefined);
    expect(r).toEqual({ ok: true, perimetre: { regions: [3, 5], avecCorridor: false, restreintA: [3, 5], repli: null } });
  });

  it("une de ses regions : celle-la seule, toujours restreint a ses regions", () => {
    const r = resoudrePerimetre([5, 3], { regionId: 5 }, undefined);
    expect(r).toEqual({ ok: true, perimetre: { regions: [5], avecCorridor: false, restreintA: [3, 5], repli: null } });
  });

  it("une region qui n'est pas la sienne : 403, jamais un pack vide qui laisserait croire qu'elle est vide", () => {
    const r = resoudrePerimetre([3], { regionId: 7 }, undefined);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.refus).toMatchObject({ code: "HORS_PERIMETRE", status: 403 });
  });

  it("avec une mission : le corridor s'AJOUTE a ses regions, et la restriction a ses regions demeure", () => {
    const r = resoudrePerimetre([3], { missionId: "m1" }, mission());
    expect(r).toEqual({ ok: true, perimetre: { regions: [3], avecCorridor: true, restreintA: [3], repli: null } });
  });

  it("mission sans itineraire : repli sur la region de la mission, sans doublon", () => {
    const r = resoudrePerimetre([3], { missionId: "m1" }, mission({ corridorDefini: false, regionId: 3 }));
    expect(r).toEqual({ ok: true, perimetre: { regions: [3], avecCorridor: false, restreintA: [3], repli: "REGION_DE_LA_MISSION" } });
  });
});

describe("compte national", () => {
  it("sans region ni mission : 400, jamais tout le pays", () => {
    const r = resoudrePerimetre(null, {}, undefined);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.refus).toMatchObject({ code: "PERIMETRE_REQUIS", status: 400 });
  });

  it("une region : elle seule, sans restriction regionale", () => {
    expect(resoudrePerimetre(null, { regionId: 4 }, undefined)).toEqual({ ok: true, perimetre: { regions: [4], avecCorridor: false, restreintA: null, repli: null } });
  });

  it("une mission seule : son corridor, aucune region entiere", () => {
    expect(resoudrePerimetre(null, { missionId: "m1" }, mission())).toEqual({ ok: true, perimetre: { regions: [], avecCorridor: true, restreintA: null, repli: null } });
  });

  it("une region ET une mission : l'union", () => {
    expect(resoudrePerimetre(null, { regionId: 4, missionId: "m1" }, mission())).toEqual({ ok: true, perimetre: { regions: [4], avecCorridor: true, restreintA: null, repli: null } });
  });

  it("mission sans itineraire mais avec une region : repli sur cette region", () => {
    expect(resoudrePerimetre(null, { missionId: "m1" }, mission({ corridorDefini: false, regionId: 6 }))).toEqual({ ok: true, perimetre: { regions: [6], avecCorridor: false, restreintA: null, repli: "REGION_DE_LA_MISSION" } });
  });

  it("mission sans itineraire ni region : 422, le pack ne s'invente pas un perimetre", () => {
    const r = resoudrePerimetre(null, { missionId: "m1" }, mission({ corridorDefini: false, regionId: null }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.refus).toMatchObject({ code: "CORRIDOR_INDEFINI", status: 422 });
  });

  it("mission sans itineraire ni region, mais une region demandee : la region demandee suffit", () => {
    expect(resoudrePerimetre(null, { regionId: 2, missionId: "m1" }, mission({ corridorDefini: false, regionId: null }))).toEqual({ ok: true, perimetre: { regions: [2], avecCorridor: false, restreintA: null, repli: null } });
  });
});

describe("tolerance et curseur", () => {
  it("la tolerance en degres ne depasse jamais la tolerance en metres demandee", () => {
    expect(toleranceEnDegres(0)).toBe(0);
    expect(toleranceEnDegres(-3)).toBe(0);
    // 5 m en degres de latitude ; en longitude a 10 degres nord, le meme angle vaut moins de 5 m.
    expect(toleranceEnDegres(5) * METRES_PAR_DEGRE).toBeCloseTo(5, 9);
    expect(toleranceEnDegres(5) * METRES_PAR_DEGRE * Math.cos((10 * Math.PI) / 180)).toBeLessThan(5);
  });

  it("le curseur fait l'aller-retour et refuse ce que le serveur n'a pas rendu", () => {
    const id = "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11";
    expect(decoderCurseur(encoderCurseur(id))).toBe(id);
    expect(decoderCurseur("")).toBeNull();
    expect(decoderCurseur("pas un curseur !")).toBeNull();
    expect(decoderCurseur("a".repeat(300))).toBeNull();
    // Base64 non canonique : ne se reencode pas a l'identique.
    expect(decoderCurseur("YR")).toBeNull();
    expect(decoderCurseur(encoderCurseur("a\u0000b"))).toBeNull();
  });
});
