import { describe, expect, it } from "vitest";
import { phraseRattachementDirect } from "./rattachementDirect";
import { construireObservation, nettoyerRattachement } from "./observationsTerrain";
import { lieuDepuis } from "./saisieDirecte";
import type { Identification } from "../terrainDirect/identification";

/**
 * Le rattachement d'une saisie directe, de bout en bout cote appareil : ce qui part (jamais le troncon sans la position, l'origine
 * toujours dite, rien hors des bornes du schema strict du serveur) et ce que le validateur en lit.
 */

const trouve = (motif: "FRANC" | "CONTINUITE" | "CHOISI_PAR_L_AGENT"): Identification => ({
  issue: "TROUVE", motif, candidats: [], precedentId: "t-avant",
  troncon: { tronconId: "t-1", code: "GN N0001", nom: "Conakry - Coyah", classe: "RN", revetement: "BITUME", etat: "BON", etatDeclare: false, longueurM: 1000, regionId: 1, evalueLe: null, abscisseM: 412.34, distanceM: 3.21, confiance: 0.93, pk: null, sens: 1 },
});
const POSITION = { lat: 9.61, lon: -13.62, precisionM: 8, capDeg: 87, vitesseKmH: 42.26, tMs: 1 };

describe("le lieu d'une saisie", () => {
  it("troncon TROUVE et position : les deux, avec l'origine, le contexte du noyau et le pack", () => {
    const l = lieuDepuis(trouve("CONTINUITE"), POSITION, { version: 1, empreinte: "e1" });
    expect(l.troncon).toEqual({ tronconId: "t-1", code: "GN N0001", nom: "Conakry - Coyah", abscisseM: 412.34, origine: "LOCAL_PROVISOIRE" });
    expect(l.rattachement).toEqual({
      origine: "LOCAL_PROVISOIRE", tronconId: "t-1", abscisseM: 412.34, distanceM: 3.21, confiance: 0.93, capDeg: 87, vitesseKmH: 42.26,
      tronconPrecedentId: "t-avant", pack: { version: 1, empreinte: "e1" },
    });
  });

  it("troncon choisi par l'agent : l'origine le dit", () => {
    expect(lieuDepuis(trouve("CHOISI_PAR_L_AGENT"), POSITION, null).rattachement?.origine).toBe("CHOISI_PAR_L_AGENT");
  });

  it.each([
    ["ambigu", { issue: "AMBIGU", candidats: [], dernier: null }],
    ["hors reseau", { issue: "HORS_RESEAU", plusProcheM: 70, dernier: null }],
    ["precision insuffisante", { issue: "PRECISION_INSUFFISANTE", precisionM: 80, dernier: null }],
    ["pack absent", { issue: "PACK_ABSENT" }],
  ] as [string, Identification][])("%s : la position SEULE, aucun troncon ni rattachement", (_nom, identification) => {
    expect(lieuDepuis(identification, POSITION, null)).toEqual({ position: POSITION, troncon: null, rattachement: null });
  });

  it("troncon trouve mais plus de position : ni l'un ni l'autre (jamais le troncon sans la position)", () => {
    expect(lieuDepuis(trouve("FRANC"), null, null)).toEqual({ position: null, troncon: null, rattachement: null });
  });
});

describe("ce qui part au serveur", () => {
  const rattachement = { origine: "LOCAL_PROVISOIRE" as const, tronconId: "t-1", abscisseM: 412.34, distanceM: 3.21, confiance: 0.93, capDeg: 87, vitesseKmH: 42.26, tronconPrecedentId: null, pack: { version: 1, empreinte: "e1" } };

  it("l'observation porte le troncon du rattachement ET la position", () => {
    const r = construireObservation({ type: "CHAUSSEE", lat: 9.61, lon: -13.62, precisionM: 8, rattachement }, { userId: "u", maintenant: new Date("2026-11-30T09:00:00.000Z"), identifiant: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11" });
    expect(r.ok && r.observation.payload).toEqual({
      type: "CHAUSSEE", observeA: "2026-11-30T09:00:00.000Z", lat: 9.61, lon: -13.62, precisionM: 8, tronconId: "t-1",
      rattachement: { origine: "LOCAL_PROVISOIRE", tronconId: "t-1", abscisseM: 412.3, distanceM: 3.2, confiance: 0.93, capDeg: 87, vitesseKmH: 42.3, tronconPrecedentId: null, pack: { version: 1, empreinte: "e1" } },
    });
  });

  it("refuse un rattachement sans position, et un troncon d'observation different de celui du rattachement", () => {
    const sans = construireObservation({ type: "CHAUSSEE", rattachement }, { userId: "u" });
    expect(sans.ok).toBe(false);
    expect(!sans.ok && sans.erreurs.join(" ")).toMatch(/exige la position GPS/);
    const autre = construireObservation({ type: "CHAUSSEE", lat: 9.61, lon: -13.62, tronconId: "t-2", rattachement }, { userId: "u" });
    expect(!autre.ok && autre.erreurs.join(" ")).toMatch(/diffèrent/);
  });

  it("une valeur hors des bornes du schema strict du serveur est OMISE, jamais envoyee (elle ferait refuser toute l'observation)", () => {
    const r = nettoyerRattachement({ origine: "CHOISI_PAR_L_AGENT", tronconId: "t-1", abscisseM: -3, distanceM: Number.NaN, confiance: 1.4, capDeg: 400, vitesseKmH: -1, tronconPrecedentId: "", pack: { version: 0, empreinte: "" } });
    expect(r).toEqual({ origine: "CHOISI_PAR_L_AGENT", tronconId: "t-1" });
    // Cap et vitesse inconnus : dits comme tels (null), pas omis ni mis a zero.
    expect(nettoyerRattachement({ origine: "LOCAL_PROVISOIRE", tronconId: "t-1", capDeg: null, vitesseKmH: null })).toEqual({ origine: "LOCAL_PROVISOIRE", tronconId: "t-1", capDeg: null, vitesseKmH: null });
  });

  it("sans rattachement, la charge est celle d'avant, a la cle pres", () => {
    const r = construireObservation({ type: "DEGRADATION", description: "x", tronconId: "t-9" }, { userId: "u", maintenant: new Date("2026-11-30T09:00:00.000Z"), identifiant: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11" });
    expect(r.ok && r.observation.payload).toEqual({ type: "DEGRADATION", observeA: "2026-11-30T09:00:00.000Z", description: "x", tronconId: "t-9" });
  });
});

describe("ce que le validateur lit", () => {
  // Contre-revue (C5) : après un rattachement confirmé par un responsable, la phrase ne dit plus « rattachée à aucun tronçon ».
  it("rattachement confirmé par un responsable : c'est lui qui est dit, avec ce que le serveur avait décidé à l'envoi", () => {
    const p = phraseRattachementDirect({
      rattachementOrigine: "LOCAL_PROVISOIRE",
      rattachementDetail: { decision: "NON_RATTACHE", ecart: true, motif: "TRONCON_SERVEUR_AUTRE_REGION", confirmation: { tronconId: "t-1", tronconAvant: null, parId: "chef", le: "2026-11-30T10:00:00.000Z" } },
    });
    expect(p).toMatch(/Rattachée ensuite par un responsable/);
    expect(p).toMatch(/À l'envoi, le serveur ne l'avait rattachée à aucun tronçon/);
    expect(p).not.toMatch(/Proposez-en un/);
  });

  it("confirmation après un rattachement du serveur : le responsable a confirmé ou changé le tronçon, c'est dit", () => {
    const p = phraseRattachementDirect({
      rattachementOrigine: "CHOISI_PAR_L_AGENT",
      rattachementDetail: { decision: "CHOIX_AGENT_RETENU", ecart: false, confirmation: { tronconId: "t-2", tronconAvant: "t-1" } },
    });
    expect(p).toMatch(/Rattachée ensuite par un responsable/);
    expect(p).toMatch(/À l'envoi, le serveur avait gardé le tronçon choisi par l'agent/);
  });

  it("rien a dire pour une observation saisie par formulaire", () => {
    expect(phraseRattachementDirect({})).toBeNull();
    expect(phraseRattachementDirect({ rattachementOrigine: null, rattachementDetail: null })).toBeNull();
  });

  it.each([
    [{ rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: { decision: "SERVEUR", ecart: false } }, /identifié sur le téléphone de l'agent, confirmé par le serveur/],
    [{ rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: { decision: "SERVEUR", ecart: true } }, /proposait un AUTRE tronçon : le serveur a enregistré le sien/],
    [{ rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: { decision: "LOCAL_RETENU", ecart: false } }, /ne tranchait pas seul.*premier candidat/],
    // Contre-revue (C3) : le choix n'est gardé que si le serveur hésitait lui-même entre des candidats, dont celui-ci.
    [{ rattachementOrigine: "CHOISI_PAR_L_AGENT", rattachementDetail: { decision: "CHOIX_AGENT_RETENU", ecart: false } }, /choisi par l'agent parmi plusieurs candidats.*Le serveur hésitait lui-même entre plusieurs tronçons, dont celui-ci, et a gardé ce choix/],
    [{ rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: { decision: "NON_RATTACHE", ecart: true, motif: "TRONCON_LOCAL_DEVANCE" } }, /n'a pas retenu \(un autre tronçon est plus plausible.*rattachée à aucun tronçon/],
    [{ rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: { decision: "NON_RATTACHE", ecart: true, motif: "INCONNU" } }, /n'a pas retenu : l'observation n'est rattachée à aucun tronçon/],
    // Revue du lot (M3) : un tronçon déclaré « choisi par l'agent » ne tient pas contre une désignation franche du serveur.
    [{ rattachementOrigine: "CHOISI_PAR_L_AGENT", rattachementDetail: { decision: "NON_RATTACHE", ecart: true, motif: "TRONCON_SERVEUR_AUTRE_REGION" } }, /n'a pas retenu \(le serveur désigne un autre tronçon, situé dans une autre région\).*rattachée à aucun tronçon/],
    // Revue du lot (m3) : le même motif couvre un tronçon que le serveur ne connaît plus.
    [{ rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: { decision: "NON_RATTACHE", ecart: true, motif: "TRONCON_LOCAL_HORS_PORTEE" } }, /à plus de 50 m de ce tronçon sur la géométrie du serveur, ou ce tronçon n'y existe plus/],
    [{ rattachementOrigine: "LOCAL_PROVISOIRE", rattachementDetail: "illisible" }, /n'est pas lisible/],
  ])("dit l'origine et la decision du serveur (%#)", (o, attendu) => {
    expect(phraseRattachementDirect(o)).toMatch(attendu);
  });
});
