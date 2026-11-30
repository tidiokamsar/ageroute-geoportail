import { describe, expect, it } from "vitest";
import { arbitrer, type CandidatServeur } from "./rattachement";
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
