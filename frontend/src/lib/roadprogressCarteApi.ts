import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import {
  parametresApi, parametresReferentiel, type EntreeCatalogue, type FiltresExplorer, type ReponseCarteProjet,
  type ReponseCarteProjets, type ReponseFicheSection, type ReponseOuvrages, type ReponseOuvragesReferentiel,
  type ReponseReferentiel,
} from "./roadprogressCarte";

/** Lectures de la carte RoadProgress (Lot 2 ; Lot 1 pour les couches de reference). Toutes en GET ; le serveur recalcule droits et perimetre a chaque appel. */

const BASE = "/v2/roadprogress";

export function useCatalogueActivites() {
  return useQuery({
    queryKey: ["roadprogress", "catalogue"],
    queryFn: async ({ signal }) => (await api.get<{ activites: EntreeCatalogue[] }>(`${BASE}/catalogue-activites`, { signal })).data.activites,
    staleTime: 10 * 60_000,
  });
}

export function useRegions() {
  return useQuery({
    queryKey: ["regions"],
    queryFn: async ({ signal }) => (await api.get<{ id: number; nom: string }[]>("/regions", { signal })).data,
    staleTime: 30 * 60_000,
  });
}

export function useCarteProjets(f: FiltresExplorer) {
  const params = parametresApi(f);
  return useQuery({
    queryKey: ["roadprogress", "carte", params],
    queryFn: async ({ signal }) => (await api.get<ReponseCarteProjets>(`${BASE}/carte/projets`, { params: { ...params, zoom: 9 }, signal })).data,
  });
}

/** Couche du referentiel routier (troncons par classe), au zoom national. Chargee seulement quand la couche est activee. */
export function useReferentielCarte(f: FiltresExplorer, active: boolean) {
  const params = parametresReferentiel(f);
  return useQuery({
    queryKey: ["roadprogress", "referentiel", params],
    enabled: active,
    queryFn: async ({ signal }) => (await api.get<ReponseReferentiel>(`${BASE}/carte/referentiel`, { params: { ...params, zoom: 9 }, signal })).data,
  });
}

/** Couche des ouvrages du referentiel (vue nationale). Chargee seulement quand la couche est activee. */
export function useOuvragesReferentiel(f: FiltresExplorer, active: boolean) {
  const params: Record<string, string> = f.regionId ? { regionId: String(f.regionId) } : {};
  return useQuery({
    queryKey: ["roadprogress", "ouvrages-referentiel", params],
    enabled: active,
    queryFn: async ({ signal }) => (await api.get<ReponseOuvragesReferentiel>(`${BASE}/carte/ouvrages`, { params: { ...params, zoom: 9 }, signal })).data,
  });
}

export function useCarteProjet(id: string | null, f: FiltresExplorer) {
  const params = parametresApi(f, false);
  return useQuery({
    queryKey: ["roadprogress", "projet", id, params],
    enabled: id !== null,
    queryFn: async ({ signal }) => (await api.get<ReponseCarteProjet>(`${BASE}/carte/projets/${encodeURIComponent(id!)}`, { params, signal })).data,
  });
}

export function useOuvragesProjet(id: string | null) {
  return useQuery({
    queryKey: ["roadprogress", "ouvrages", id],
    enabled: id !== null,
    queryFn: async ({ signal }) => (await api.get<ReponseOuvrages>(`${BASE}/carte/projets/${encodeURIComponent(id!)}/ouvrages`, { signal })).data,
  });
}

export function useFicheSection(id: string | null) {
  return useQuery({
    queryKey: ["roadprogress", "section", id],
    enabled: id !== null,
    queryFn: async ({ signal }) => (await api.get<ReponseFicheSection>(`${BASE}/sections/${encodeURIComponent(id!)}`, { signal })).data,
  });
}

/** Message d'erreur lisible : 403 = droit, 404 = introuvable pour ce compte, reste = erreur. */
export function messageErreur(e: unknown): { genre: "droit" | "introuvable" | "erreur"; message: string } {
  const statut = (e as { response?: { status?: number } })?.response?.status;
  if (statut === 403) return { genre: "droit", message: "Accès refusé : ces données relèvent du module Chantiers, absent de vos modules." };
  if (statut === 404) return { genre: "introuvable", message: "Introuvable : cet objet n'existe pas ou n'est pas dans votre périmètre." };
  return { genre: "erreur", message: "Le chargement a échoué. Vérifiez la connexion puis réessayez." };
}
