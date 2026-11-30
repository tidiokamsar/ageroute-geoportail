/**
 * Ce que disent les traces de fraicheur d'un champ officiel (lot F1) : calculs SANS base, sur des lignes deja lues.
 *
 * Une TRACE est une ligne `valeurs_qualite` OBSERVED, avec, pour celles ecrites par une inspection, le resume des inspections de la
 * meme date sur la meme cible. Une seule lecture sert a deux besoins : la fraicheur (une proposition plus ancienne n'ecrase pas) et la
 * provenance affichee (revue F1, M3 minimal). La regle est ecrite ici une seule fois.
 */

import { TOLERANCE_FUTUR_MS, type OfficielObserve } from "./regles";

export interface TraceEtat {
  entityType: string;
  entityId: string;
  champ: string;
  source: string | null;
  methode: string | null;
  observedAt: Date | null;
  observedById: string | null;
  /** Inspections non supprimees, d'etat evalue, de cette date sur cette cible (source INSPECTION_TERRAIN seulement, sinon 0). */
  nInspections: number;
  nRejetees: number;
  /** L'inspection de reference : celle qui a un avis VALIDE, sinon la plus recemment ecrite. */
  inspectionId: string | null;
  validationInspection: "A_VALIDER" | "VALIDE" | "REJETE" | "A_CORRIGER" | null;
}

/** Une inspection dont TOUS les avis sont REJETE n'est plus une reference de fraicheur (revue F1, M3). */
const toutesRejetees = (t: TraceEtat) => t.source === "INSPECTION_TERRAIN" && t.nInspections > 0 && t.nRejetees === t.nInspections;

/**
 * La trace qui sert de reference de fraicheur : pas posterieure a demain (horloge fausse, M4), pas issue d'inspections toutes rejetees.
 * `null` : rien d'officiel et de date ne s'oppose a une proposition.
 */
export function referenceDeFraicheur(t: TraceEtat, maintenant: Date): OfficielObserve | null {
  if (!t.observedAt || t.observedAt.getTime() > maintenant.getTime() + TOLERANCE_FUTUR_MS) return null;
  if (toutesRejetees(t)) return null;
  return { observedAt: t.observedAt, source: t.source };
}

// ------------------------------------------------------------------ provenance affichee

/**
 * D'ou vient la valeur officielle de l'etat : une inspection, une validation, une decision de corridor. Une valeur ecrite DIRECTEMENT par
 * une inspection n'a ete validee par aucun tiers : la superposition et le dernier releve le disent, au lieu de la presenter comme officielle
 * au meme titre qu'une valeur validee.
 */
export interface ProvenanceOfficielle {
  source: string | null;
  methode: string | null;
  observeLe: string | null;
  observePar: string | null;
  inspectionId: string | null;
  /** Avis d'un responsable sur l'inspection qui a ecrit la valeur (route `/v2/inspections/:id/validation`). */
  validationInspection: "A_VALIDER" | "VALIDE" | "REJETE" | "A_CORRIGER" | null;
  /** `true` : un tiers a valide (mise a jour validee, avis d'inspection VALIDE) ; `false` : ecrit sans validation ; `null` : non determinable. */
  valideParUnTiers: boolean | null;
  mention: string | null;
}

export const MENTION_INSPECTION_NON_VALIDEE = "Écrit directement par une inspection, non validé par un tiers";

export function provenanceDe(t: TraceEtat): ProvenanceOfficielle {
  const inspection = t.source === "INSPECTION_TERRAIN";
  const validation = inspection ? t.validationInspection : null;
  return {
    source: t.source,
    methode: t.methode,
    observeLe: t.observedAt?.toISOString() ?? null,
    observePar: t.observedById,
    inspectionId: inspection ? t.inspectionId : null,
    validationInspection: validation,
    valideParUnTiers: t.source === "RELEVE_TERRAIN_VALIDE" ? true : inspection ? validation === "VALIDE" : null,
    mention: inspection && validation !== "VALIDE" ? MENTION_INSPECTION_NON_VALIDEE : null,
  };
}

/** Provenance de l'ETAT de chaque cible, par cle `entityType:entityId`. */
export function provenancesDepuis(traces: readonly TraceEtat[]): Map<string, ProvenanceOfficielle> {
  return new Map(traces.filter((t) => t.champ === "etat").map((t) => [`${t.entityType}:${t.entityId}`, provenanceDe(t)]));
}
