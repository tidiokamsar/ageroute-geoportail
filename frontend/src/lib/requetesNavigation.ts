import { api } from "./api";
import type { AlertesData } from "../types";

/**
 * Requetes partagees entre une page et la navigation (cloche, compteurs « À valider »).
 *
 * La page et la navigation utilisent la MEME definition (cle et fonction) : TanStack Query partage alors le cache, et le chiffre
 * affiche dans le menu est exactement celui de la page. Ne jamais dupliquer une de ces requetes avec une autre fonction sous
 * la meme cle : deux formes de donnees sous une cle corrompent le cache.
 */

export const requeteAlertes = {
  queryKey: ["dashboard", "alertes"] as const,
  queryFn: async (): Promise<AlertesData> => (await api.get<AlertesData>("/dashboard/alertes")).data,
};

/** Nombre d'alertes : la somme des quatre listes que la page Alertes affiche. */
export function nombreAlertes(d: AlertesData): number {
  return d.ouvragesCritiques.length + d.chantiersEnRetard.length + d.tronconsCritiquesNonInspectes.length + d.tronconsJamaisInspectes.length;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// « À valider » : les listes des ecrans de validation, reprises telles quelles pour le compteur du menu.
// Les listes rendent au plus 100 elements et un curseur : au-dela, le compteur dit « 100+ », jamais un total invente.
// ---------------------------------------------------------------------------------------------------------------------------------

export interface PageCurseur { curseurSuivant: string | null }

export function requeteDefautsAValider<T = unknown>() {
  return {
    queryKey: ["rai-v2", "defauts", "validation"] as const,
    queryFn: async () => (await api.get<{ defauts: T[] } & PageCurseur>("/v2/defauts?statut=A_VALIDER&limite=100")).data,
  };
}

export function requeteObservationsAValider<T = unknown>() {
  return {
    queryKey: ["rai-v2", "observations", "validation"] as const,
    queryFn: async () => (await api.get<{ observations: T[] } & PageCurseur>("/v2/observations?statut=PROPOSEE&limite=100")).data,
  };
}

export function requetePortionsAValider<T = unknown>() {
  return {
    queryKey: ["portions", "a-valider"] as const,
    queryFn: async () => (await api.get<{ portions: T[] } & PageCurseur>("/v2/portions?statut=A_VALIDER&limite=100")).data,
  };
}

export function requeteConflits<T = unknown>() {
  return {
    queryKey: ["sync", "conflits"] as const,
    queryFn: async () => (await api.get<T>("/v2/sync/conflits?limite=100")).data,
  };
}

/** Un compte partiel : `n` elements lus, `plus` vrai si la liste a ete tronquee (curseur suivant). */
export interface Compte { n: number; plus: boolean }

export function additionner(comptes: Compte[]): Compte {
  return comptes.reduce((a, c) => ({ n: a.n + c.n, plus: a.plus || c.plus }), { n: 0, plus: false });
}

export function texteCompte(c: Compte): string {
  return `${c.n}${c.plus ? "+" : ""}`;
}
