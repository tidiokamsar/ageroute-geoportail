import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  ConstatAffiche, DernierReleveTroncon, ElementSuperposition, Epingle, MiseAJour, ReleveResume,
} from "../../lib/terrain";

/** Fixtures du dernier relevé. Aucune donnée réelle : noms et identifiants d'exemple. */

export const AGENT = { id: "u-agent", nom: "Agent Exemple" };
export const RESPONSABLE = { id: "u-resp", nom: "Responsable Exemple" };

export function releve(over: Partial<ReleveResume> = {}): ReleveResume {
  return {
    nature: "OBSERVATION", id: "obs-1", constateLe: "2026-11-03T08:12:00.000Z", ecritLe: "2026-11-03T14:40:12.000Z", auteur: AGENT,
    source: "OBSERVATION_TERRAIN", libelle: "DEGRADATION", gravite: { echelle: "FAIBLE_MOYENNE_FORTE", valeur: "FORTE" }, validation: "A_VALIDER",
    nbPhotos: 2, vignette: { mediaId: "m-1", fichier: "a1b2c3.jpg" }, rattachement: "CONFIRME", dateFuture: false, misesAJour: [], ...over,
  };
}

export function constat(over: Partial<ConstatAffiche> = {}): ConstatAffiche {
  return {
    miseAJourId: "maj-1", champ: "etat", valeurOfficielle: "BON", valeurConstatee: "MAUVAIS", constateLe: "2026-11-03T08:12:00.000Z",
    constatePar: AGENT, source: { type: "OBSERVATION", id: "obs-1" }, validation: "A_VALIDER", autresPropositions: 0, ...over,
  };
}

export function dernierReleve(over: Partial<DernierReleveTroncon> = {}): DernierReleveTroncon {
  return {
    genereLe: "2026-11-05T09:00:00.000Z",
    troncon: { id: "t-1", code: "GN N0001", nom: "RN1", regionId: 3, etatOfficiel: "BON", revetementOfficiel: "BITUME", dateDerniereEvaluation: null },
    dernierReleve: releve(), constats: { etat: constat(), revetement: null }, propositionsEnAttente: 1, aConfirmer: [],
    limites: { rayonAConfirmerM: 60, aConfirmerMax: 20, tronque: false }, ...over,
  };
}

export function miseAJour(over: Partial<MiseAJour> = {}): MiseAJour {
  return {
    id: "maj-1", clientOperationId: "c-1", cible: { type: "TRONCON", id: "t-1", code: "GN N0001" }, champ: "etat", valeurProposee: "MAUVAIS",
    valeurOfficielleAvant: "BON", releve: { type: "OBSERVATION", id: "obs-1" }, auteur: AGENT, constateLe: "2026-11-03T08:12:00.000Z",
    commentaire: "Affaissement sur 40 m", statut: "A_VALIDER", perimee: false, decision: null, creeLe: "2026-11-03T14:41:00.000Z", ...over,
  };
}

export function epingle(over: Partial<Epingle> = {}): Epingle {
  return {
    nature: "OBSERVATION", id: "obs-1", lat: 9.61, lon: -13.62, constateLe: "2026-11-03T08:12:00.000Z", auteur: AGENT, libelle: "DEGRADATION",
    gravite: { echelle: "FAIBLE_MOYENNE_FORTE", valeur: "FORTE" }, validation: "A_VALIDER", nbPhotos: 2, vignette: { mediaId: "m-1", fichier: "a1b2c3.jpg" },
    tronconId: "t-1", ouvrageId: null, rattachement: "CONFIRME", ...over,
  };
}

export function elementSuperposition(over: Partial<ElementSuperposition> = {}): ElementSuperposition {
  const c = constat();
  return {
    entite: "TRONCON", id: "t-1", code: "GN N0001", nom: "RN1", regionId: 3, etatOfficiel: "BON", etatConstate: "MAUVAIS", constateNonValide: true,
    champs: { etat: c, revetement: null }, ...over,
  };
}

/** Un client de requêtes neuf par rendu : aucun cache ne passe d'un test à l'autre. */
export function nouveauClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
}

export function rendre(ui: ReactElement, client: QueryClient = nouveauClient()) {
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}

/** Erreur HTTP telle qu'axios la rend. */
export function erreurHttp(status: number, data: Record<string, unknown>) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });
}
