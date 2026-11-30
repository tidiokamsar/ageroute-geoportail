import { describe, expect, it } from "vitest";
import { arbitrageEnregistre, arbitrer, champsArbitresModifies, sansChampsArbitres, type CandidatServeur } from "./rattachement";
import { preparerPayloadObservationSync, type RattachementLocal } from "../field/observation-sync-payload";

/**
 * Arbitrage du rattachement local d'une observation (lot G1, contrat section 6). Le serveur fait foi : ces tests fixent ce qu'il
 * enregistre dans chaque cas, et qu'il n'invente jamais un troncon.
 *
 * Les candidats sont ceux que la couche geospatiale rendrait : distance au trace, orientation locale du trace.
 */

const c = (tronconId: string, distanceM: number, p: Partial<CandidatServeur> = {}): CandidatServeur => ({
  tronconId, code: `C-${tronconId}`, nom: null, classe: "RN", regionId: 1, distanceM, fraction: 0.5, longueurM: 1000,
  pkDebut: 0, pkFin: 1, capTronconDeg: 90, ...p,
});
const local = (p: Partial<RattachementLocal> = {}): RattachementLocal => ({ origine: "LOCAL_PROVISOIRE", tronconId: "A", capDeg: 90, vitesseKmH: 40, ...p });
const T0 = new Date("2026-11-29T10:00:00.000Z");

describe("le serveur designe franchement", () => {
  it("le meme troncon que le telephone : enregistre, sans ecart", () => {
    const a = arbitrer(local(), { precisionM: 8 }, [c("A", 3), c("B", 400)], 1, T0);
    expect(a).toMatchObject({ decision: "SERVEUR", tronconId: "A", ecart: false, motif: null });
    expect(a.confiance).toBeGreaterThanOrEqual(0.85);
    // PK du serveur : fraction 0,5 d'un troncon de PK 0 a 1.
    expect(a.pk).toBe(0.5);
    expect(a.detail).toMatchObject({ decision: "SERVEUR", ecart: false, local: { tronconId: "A" }, serveur: { issue: "PRESELECTION", premier: { tronconId: "A" } }, arbitreLe: T0.toISOString() });
  });

  it("un AUTRE troncon de la meme region : c'est celui du serveur qui est enregistre, et l'ecart est dit", () => {
    // Le telephone (pack ancien) proposait A ; sur la geometrie du serveur la position est a 3 m de B et a 300 m de A.
    const a = arbitrer(local(), { precisionM: 8 }, [c("B", 3), c("A", 300)], 1, T0);
    expect(a).toMatchObject({ decision: "SERVEUR", tronconId: "B", ecart: true });
    expect(a.detail).toMatchObject({ local: { tronconId: "A" }, tronconId: "B", ecart: true, serveur: { local: { rang: 2 } } });
  });

  it("un autre troncon d'une AUTRE region : pas adopte (le controle territorial a juge la region du troncon local)", () => {
    const a = arbitrer(local(), { precisionM: 8 }, [c("B", 3, { regionId: 2 }), c("A", 300)], 1, T0);
    // A est a 300 m : hors de portee. Rien n'est rattache, et le motif dit pourquoi le troncon du serveur n'a pas ete pris.
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_SERVEUR_AUTRE_REGION" });
  });
});

describe("revue du lot G1 : un choix de l'agent ne tient pas contre une designation franche (M3), motif du troncon inconnu (m3), region de la saisie (M1)", () => {
  it("M3 : l'agent a choisi A (a 30 m), le serveur designe FRANCHEMENT B (a 3 m) d'une AUTRE region : rien n'est rattache, et l'ecart est DIT", () => {
    // La sonde de la revue. Avant : CHOIX_AGENT_RETENU, A, ecart false. L'origine est declaree par l'appareil : elle ne protege que
    // d'une hesitation du serveur, jamais d'une designation franche, que le troncon designe soit adoptable ou non.
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 8 }, [c("B", 3, { regionId: 2 }), c("A", 30)], 1, T0);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_SERVEUR_AUTRE_REGION", confiance: null, pk: null });
    expect(a.detail).toMatchObject({ decision: "NON_RATTACHE", ecart: true, local: { tronconId: "A" }, serveur: { issue: "PRESELECTION", premier: { tronconId: "B" }, local: { rang: 2 } } });
  });

  it("M3 : meme position, origine LOCAL_PROVISOIRE : meme issue (l'origine declaree ne change rien a une designation franche)", () => {
    const a = arbitrer(local(), { precisionM: 8 }, [c("B", 3, { regionId: 2 }), c("A", 30)], 1, T0);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_SERVEUR_AUTRE_REGION" });
  });

  it("M3 : dans la MEME region, le serveur franc sur B l'emporte sur le choix de l'agent, avec l'ecart", () => {
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 8 }, [c("B", 3), c("A", 30)], 1, T0);
    expect(a).toMatchObject({ decision: "SERVEUR", tronconId: "B", ecart: true });
  });

  it("M3 : `ecart` n'est faux que si le troncon enregistre est celui du telephone ; non rattachee, il est toujours vrai", () => {
    const cas: Array<[Partial<RattachementLocal>, CandidatServeur[], number | null, number]> = [
      [{ origine: "CHOISI_PAR_L_AGENT" }, [c("B", 3, { regionId: 2 }), c("A", 30)], 1, 8],
      [{ origine: "CHOISI_PAR_L_AGENT" }, [c("B", 3, { regionId: 2 }), c("A", 4)], 1, 8],
      [{ origine: "CHOISI_PAR_L_AGENT" }, [c("B", 12), c("A", 18)], 1, 10],
      [{}, [c("B", 3, { regionId: 2 }), c("A", 300)], 1, 8],
      [{ tronconId: "FANTOME" }, [c("B", 3)], null, 8],
    ];
    for (const [l, candidats, region, precisionM] of cas) {
      const a = arbitrer(local(l), { precisionM }, candidats, region, T0);
      expect(a.ecart).toBe(a.tronconId !== (l.tronconId ?? "A"));
      if (a.decision === "NON_RATTACHE") expect(a.ecart).toBe(true);
      if (a.decision === "CHOIX_AGENT_RETENU" || a.decision === "LOCAL_RETENU") expect((a.detail as { serveur: { issue: string } }).serveur.issue).not.toBe("PRESELECTION");
    }
  });

  it("m3 : troncon local INCONNU du serveur, serveur franc sur B : le motif dit que le troncon local est inconnu, pas « autre region »", () => {
    const a = arbitrer(local({ tronconId: "FANTOME" }), { precisionM: 8 }, [c("B", 3, { regionId: 2 })], null, T0);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_LOCAL_HORS_PORTEE" });
  });

  it("M1 : non rattachee, l'arbitrage rend la REGION DE LA SAISIE (celle du troncon propose, que le controle territorial a jugee)", () => {
    // Hors de portee (300 m), devance, precision insuffisante, serveur d'une autre region : la region reste celle du troncon propose.
    expect(arbitrer(local(), { precisionM: 10 }, [c("A", 300)], 7, T0).regionSaisieId).toBe(7);
    expect(arbitrer(local(), { precisionM: 10 }, [c("B", 12, { regionId: 7 }), c("A", 18, { regionId: 7 })], 7, T0)).toMatchObject({ decision: "NON_RATTACHE", regionSaisieId: 7 });
    expect(arbitrer(local(), { precisionM: 80 }, [c("A", 1, { regionId: 7 })], 7, T0)).toMatchObject({ decision: "NON_RATTACHE", regionSaisieId: 7 });
    expect(arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 8 }, [c("B", 3, { regionId: 2 }), c("A", 30, { regionId: 7 })], 7, T0)).toMatchObject({ decision: "NON_RATTACHE", regionSaisieId: 7 });
    // Jamais la region du troncon que le serveur voit : elle n'a pas ete jugee par le controle territorial.
    expect(arbitrer(local(), { precisionM: 8 }, [c("B", 3, { regionId: 2 }), c("A", 300, { regionId: 7 })], 7, T0).regionSaisieId).toBe(7);
  });

  it("M1 : aucune region inventee : troncon propose inconnu, la region de la saisie est nulle ; observation rattachee, elle est nulle aussi (le troncon porte la region)", () => {
    expect(arbitrer(local({ tronconId: "FANTOME" }), { precisionM: 10 }, [c("B", 20), c("D", 22)], null, T0)).toMatchObject({ decision: "NON_RATTACHE", regionSaisieId: null });
    expect(arbitrer(local(), { precisionM: 8 }, [c("A", 3), c("B", 400)], 1, T0)).toMatchObject({ decision: "SERVEUR", regionSaisieId: null });
    expect(arbitrer(local({ tronconPrecedentId: "A" }), { precisionM: 10 }, [c("A", 2), c("B", 2, { capTronconDeg: 0 })], 1, T0)).toMatchObject({ decision: "LOCAL_RETENU", regionSaisieId: null });
    expect(arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 10 }, [c("B", 12), c("A", 18)], 1, T0)).toMatchObject({ decision: "CHOIX_AGENT_RETENU", regionSaisieId: null });
  });
});

describe("contre-revue du lot G1 (C3) : l'origine declaree ne decide pas seule quand le serveur hesite", () => {
  type Vu = { serveur: { issue: string; local: { rang: number; qualite: number } | null } };
  const vu = (a: { detail: unknown }) => (a.detail as Vu).serveur;
  // S1 et S2 de la contre-revue : carrefour (B suivi a 2 m, D en travers a 2 m), le troncon du telephone A est a 45 m, rang 3,
  // qualite 0. Le noyau ne trouve AUCUN candidat credible (confiance insuffisante) : ce n'est pas une ambiguite entre candidats.
  const carrefour = () => [c("B", 2), c("D", 2, { capTronconDeg: 0 }), c("A", 45)];

  it("S1 : « choisi par l'agent », rang 3, qualite 0 : PAS garde ; non rattachee, l'ecart est enregistre", () => {
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 8 }, carrefour(), 1, T0);
    expect(vu(a)).toMatchObject({ issue: "NON_RATTACHE", local: { rang: 3, qualite: 0 } });
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_LOCAL_DEVANCE" });
  });

  it("S2 : la meme position en LOCAL_PROVISOIRE donne EXACTEMENT la meme issue que S1 : l'origine declaree n'y change rien", () => {
    const choisi = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 8 }, carrefour(), 1, T0);
    const provisoire = arbitrer(local(), { precisionM: 8 }, carrefour(), 1, T0);
    expect(provisoire).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_LOCAL_DEVANCE" });
    for (const k of ["decision", "tronconId", "ecart", "motif", "confiance", "pk", "regionSaisieId"] as const) expect(choisi[k]).toEqual(provisoire[k]);
  });

  it("S3 : choix A a 20 m, B (autre region) a 3 m, C (autre region) a 4 m : le serveur classe A deuxieme, qualite 0,25 : PAS garde", () => {
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 8 }, [c("B", 3, { regionId: 2 }), c("C", 4, { regionId: 2, capTronconDeg: 0 }), c("A", 20)], 1, T0);
    expect(vu(a).local).toMatchObject({ rang: 2 });
    expect(vu(a).local!.qualite).toBeLessThan(0.35);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_LOCAL_DEVANCE", regionSaisieId: 1 });
  });

  it("garde : le choix est garde quand le NOYAU propose lui-meme une liste a trancher (CHOIX_AGENT) et que le candidat y est credible", () => {
    // B a 12 m (qualite 0,9), A a 18 m (qualite 0,6), precision 10 : le noyau ne preselectionne pas (confiance 0,54) et rend la
    // liste des candidats a trancher, comme le telephone. L'agent a choisi A : c'est son role.
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 10 }, [c("B", 12), c("A", 18)], 1, T0);
    expect(vu(a).issue).toBe("CHOIX_AGENT");
    expect(a).toMatchObject({ decision: "CHOIX_AGENT_RETENU", tronconId: "A", ecart: false });
  });

  it("garde : le choix est garde quand il est le PREMIER rang du serveur, credible, meme sans preselection (carrefour suivi)", () => {
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT", tronconPrecedentId: "A" }), { precisionM: 10 }, [c("A", 2), c("B", 2, { capTronconDeg: 0 })], 1, T0);
    expect(vu(a)).toMatchObject({ issue: "NON_RATTACHE", local: { rang: 1 } });
    expect(a).toMatchObject({ decision: "CHOIX_AGENT_RETENU", tronconId: "A", ecart: false });
  });

  it("dans une liste a trancher, un candidat NON credible (qualite sous 0,35) n'est pas garde, meme choisi", () => {
    // B et D a 12 et 18 m : le noyau rend une liste a trancher. A est a 40 m, que l'agent declare avoir choisi.
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 10 }, [c("B", 12), c("D", 18), c("A", 40)], 1, T0);
    expect(vu(a).issue).toBe("CHOIX_AGENT");
    expect(vu(a).local!.qualite).toBeLessThan(0.35);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true });
  });

  it("propriete : un choix de l'agent n'est garde que s'il est au premier rang du serveur ou dans sa liste a trancher, et credible ; sinon l'ecart est enregistre", () => {
    let graine = 20261130;
    const hasard = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
    let gardes = 0, refuses = 0;
    for (let i = 0; i < 400; i++) {
      const n = 1 + Math.floor(hasard() * 4);
      const ids = ["A", "B", "C", "D"].slice(0, n);
      const cs = ids.map((id) => c(id, 1 + hasard() * 60, { capTronconDeg: hasard() < 0.3 ? 0 : 90, regionId: hasard() < 0.2 ? 2 : 1 }));
      const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 3 + hasard() * 20 }, cs, 1, T0);
      const v = vu(a);
      if (a.decision === "CHOIX_AGENT_RETENU") {
        gardes++;
        expect(a.ecart).toBe(false);
        expect(v.local!.qualite).toBeGreaterThanOrEqual(0.35);
        expect(v.local!.rang === 1 || v.issue === "CHOIX_AGENT").toBe(true);
      } else if (a.tronconId !== "A") {
        refuses++;
        expect(a.ecart).toBe(true);
      }
    }
    expect(gardes).toBeGreaterThan(10);
    expect(refuses).toBeGreaterThan(10);
  });
});

describe("le serveur ne tranche pas seul", () => {
  it("carrefour : le trace suivi est le premier candidat, un trace perpendiculaire est aussi proche, le troncon local est garde", () => {
    // A est suivi (cap 90, trace oriente 90) ; B le croise (oriente 0) a 2 m. La separation par la distance est nulle : le noyau ne
    // conclut pas (confiance insuffisante), mais A reste son premier candidat par la qualite.
    const a = arbitrer(local({ tronconPrecedentId: "A" }), { precisionM: 10 }, [c("A", 2), c("B", 2, { capTronconDeg: 0 })], 1, T0);
    expect(a).toMatchObject({ decision: "LOCAL_RETENU", tronconId: "A", ecart: false });
    expect(a.detail).toMatchObject({ serveur: { issue: "NON_RATTACHE", motif: "CONFIANCE_INSUFFISANTE", local: { rang: 1 } } });
  });

  it("le troncon local est a portee mais DEVANCE par un autre : NON rattachee, le serveur ne garde pas un troncon qu'il classe second", () => {
    // Deux routes paralleles : la position est plus pres de B (12 m) que de A (18 m) sur la geometrie du serveur, sans que B soit
    // franc. Garder A sur la foi du telephone en ferait un lien ordinaire : une proposition d'etat passerait sur une route douteuse.
    const a = arbitrer(local(), { precisionM: 10 }, [c("B", 12), c("A", 18)], 1, T0);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_LOCAL_DEVANCE" });
    expect(a.detail).toMatchObject({ local: { tronconId: "A" }, serveur: { premier: { tronconId: "B" }, local: { rang: 2 } } });
  });

  it("premier candidat mais de qualite insuffisante (en travers du trace) : NON rattachee", () => {
    // Seul candidat a portee, mais le deplacement est perpendiculaire au trace : le facteur de cap annule la qualite.
    const a = arbitrer(local({ capDeg: 0 }), { precisionM: 10 }, [c("A", 4)], 1, T0);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, motif: "QUALITE_INSUFFISANTE" });
  });

  it("l'agent a choisi parmi des candidats : son choix est garde s'il est a portee", () => {
    const a = arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 10 }, [c("B", 12), c("A", 18)], 1, T0);
    expect(a).toMatchObject({ decision: "CHOIX_AGENT_RETENU", tronconId: "A", ecart: false });
    // Un choix de l'agent ne vaut pas hors de portee. A 60 m du trace choisi et a 12 m d'un autre, le serveur designe FRANCHEMENT
    // l'autre : c'est lui qui est enregistre, et l'ecart est dit. Seul a 60 m, rien n'est rattache.
    expect(arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 10 }, [c("B", 12), c("A", 60)], 1, T0)).toMatchObject({ decision: "SERVEUR", tronconId: "B", ecart: true });
    expect(arbitrer(local({ origine: "CHOISI_PAR_L_AGENT" }), { precisionM: 10 }, [c("A", 60)], 1, T0)).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, motif: "TRONCON_LOCAL_HORS_PORTEE" });
  });
});

describe("le serveur ne rattache rien, et n'invente rien", () => {
  it("troncon local a plus de 50 m sur la geometrie du serveur : non rattachee", () => {
    const a = arbitrer(local(), { precisionM: 10 }, [c("A", 52)], 1, T0);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, ecart: true, confiance: null, pk: null });
  });

  it("precision au-dela de 50 m : non rattachee, meme a un metre du trace, meme sur un choix de l'agent", () => {
    for (const origine of ["LOCAL_PROVISOIRE", "CHOISI_PAR_L_AGENT"] as const) {
      const a = arbitrer(local({ origine }), { precisionM: 80 }, [c("A", 1)], 1, T0);
      expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, motif: "PRECISION_INSUFFISANTE" });
    }
  });

  it("troncon local inconnu du serveur (supprime, ou pack d'un autre referentiel) : non rattachee", () => {
    const a = arbitrer(local({ tronconId: "FANTOME" }), { precisionM: 10 }, [c("B", 20), c("D", 22)], null, T0);
    expect(a).toMatchObject({ decision: "NON_RATTACHE", tronconId: null, motif: "TRONCON_LOCAL_HORS_PORTEE" });
  });

  it("aucun candidat : non rattachee", () => {
    expect(arbitrer(local(), { precisionM: 10 }, [], 1, T0)).toMatchObject({ decision: "NON_RATTACHE", tronconId: null });
  });

  it("precision absente : le pire cas plausible (15 m), pas une position exacte", () => {
    // A 40 m avec 15 m d'incertitude : l'ecart au trace (0,17) laisse la qualite sous 0,35. Avec une position exacte, A serait garde.
    expect(arbitrer(local(), { precisionM: null }, [c("A", 40)], 1, T0)).toMatchObject({ decision: "NON_RATTACHE", tronconId: null });
    // A 20 m avec 15 m supposes : qualite 0,83, seul candidat. Le noyau ne designe pas franchement (sous 0,85), A est garde.
    expect(arbitrer(local(), { precisionM: null }, [c("A", 20)], 1, T0)).toMatchObject({ decision: "LOCAL_RETENU", tronconId: "A" });
  });
});

describe("revue du lot G1 : l'arbitrage ne se defait pas par une modification (M2), et se rend a un rejeu (m2)", () => {
  const enregistre = { tronconId: "B", lat: 9.64003, lon: -13.595, pk: 0.55, precisionM: 8, description: "avant" };

  it("M2 : changer le troncon, la position, le PK ou la precision est un changement d'un champ arbitre", () => {
    expect(champsArbitresModifies(enregistre, { tronconId: "A" })).toEqual(["tronconId"]);
    expect(champsArbitresModifies(enregistre, { lat: 9.63, lon: -13.59 })).toEqual(["lat", "lon"]);
    expect(champsArbitresModifies(enregistre, { pk: 1.9 })).toEqual(["pk"]);
    expect(champsArbitresModifies(enregistre, { precisionM: 2 })).toEqual(["precisionM"]);
    // Retirer le troncon (null) est aussi un changement ; le poser sur une observation non rattachee aussi.
    expect(champsArbitresModifies(enregistre, { tronconId: null })).toEqual(["tronconId"]);
    expect(champsArbitresModifies({ ...enregistre, tronconId: null, pk: null }, { tronconId: "A" })).toEqual(["tronconId"]);
  });

  it("M2 : renvoyer les valeurs enregistrees a l'identique, ou ne toucher qu'au texte, n'est pas un changement", () => {
    expect(champsArbitresModifies(enregistre, { description: "apres", gravite: "FORTE" })).toEqual([]);
    expect(champsArbitresModifies(enregistre, { tronconId: "B", lat: 9.64003, lon: -13.595, pk: 0.55, precisionM: 8, description: "apres" })).toEqual([]);
    // Nul et absent se valent : une observation non rattachee a qui l'on renvoie `tronconId: null` ne change pas.
    expect(champsArbitresModifies({ tronconId: null, lat: 1, lon: 2 }, { tronconId: null, pk: null })).toEqual([]);
  });

  it("M2 : la version locale d'un conflit s'applique SANS les champs arbitres", () => {
    expect(sansChampsArbitres({ tronconId: "A", lat: 1, lon: 2, pk: 3, precisionM: 4, description: "x", gravite: null })).toEqual({ description: "x", gravite: null });
  });

  it("m2 : l'arbitrage enregistre se relit pour un rejeu ; un detail qui n'a pas la forme attendue ne rend rien", () => {
    const a = arbitrer(local(), { precisionM: 8 }, [c("B", 3), c("A", 300)], 1, T0);
    expect(arbitrageEnregistre(JSON.parse(JSON.stringify(a.detail)))).toEqual({ decision: "SERVEUR", tronconId: "B", ecart: true, motif: null });
    const n = arbitrer(local(), { precisionM: 10 }, [c("A", 300)], 1, T0);
    expect(arbitrageEnregistre(JSON.parse(JSON.stringify(n.detail)))).toEqual({ decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_LOCAL_HORS_PORTEE" });
    for (const faux of [null, undefined, "x", [], {}, { decision: "INVENTEE", tronconId: null, ecart: true }, { decision: "SERVEUR", tronconId: 4, ecart: true }, { decision: "SERVEUR", tronconId: "B" }]) {
      expect(arbitrageEnregistre(faux)).toBeNull();
    }
  });
});

describe("la charge de synchronisation : extension additive", () => {
  const base = { type: "CHAUSSEE", observeA: "2026-11-29T10:00:00.000Z", lat: 9.6, lon: -13.6, precisionM: 8, tronconId: "A" };

  it("sans le bloc `rattachement`, la charge d'avant passe a l'identique", () => {
    const r = preparerPayloadObservationSync("CREATE", base);
    expect(r).toEqual({ ok: true, payload: base });
  });

  it("le bloc est accepte a la creation, avec ses deux origines", () => {
    for (const origine of ["LOCAL_PROVISOIRE", "CHOISI_PAR_L_AGENT"]) {
      const r = preparerPayloadObservationSync("CREATE", { ...base, rattachement: { origine, tronconId: "A", abscisseM: 120.5, distanceM: 4, confiance: 0.9, capDeg: 90, vitesseKmH: 40, tronconPrecedentId: null, pack: { version: 1, empreinte: "abc" } } });
      expect(r.ok).toBe(true);
    }
  });

  it("refuse une origine inconnue, une cle de trop, un troncon different de celui de l'observation, et l'absence de position", () => {
    const bloc = { origine: "LOCAL_PROVISOIRE", tronconId: "A" };
    expect(preparerPayloadObservationSync("CREATE", { ...base, rattachement: { ...bloc, origine: "CONFIRME_PAR_LE_SERVEUR" } }).ok).toBe(false);
    expect(preparerPayloadObservationSync("CREATE", { ...base, rattachement: { ...bloc, valide: true } }).ok).toBe(false);
    expect(preparerPayloadObservationSync("CREATE", { ...base, rattachement: { ...bloc, tronconId: "B" } }).ok).toBe(false);
    const { lat: _lat, lon: _lon, ...sansPosition } = base;
    expect(preparerPayloadObservationSync("CREATE", { ...sansPosition, rattachement: bloc }).ok).toBe(false);
  });

  it("refuse le bloc sur une modification : le rattachement local n'existe qu'a la creation", () => {
    expect(preparerPayloadObservationSync("UPDATE", { description: "x", rattachement: { origine: "LOCAL_PROVISOIRE", tronconId: "A" } }).ok).toBe(false);
  });
});
