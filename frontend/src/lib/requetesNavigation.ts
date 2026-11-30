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
