import { useSyncExternalStore } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  chargerActifs, chargerDernierReleve, chargerMiseAJour, chargerMisesAJour, chargerSuperposition,
  rejeterMiseAJour, validerMiseAJour, type CorpsProposition,
} from "./terrainApi";
import { api } from "./api";
import { normaliserReleveSource, type CibleType, type NatureReleve, type ReleveSource, type StatutMiseAJour, type TypeActif } from "./terrain";

/**
 * Hooks React Query du dernier relevé de terrain. Toutes les clés commencent par `["terrain", ...]` : une décision
 * (validation, rejet) ou une proposition invalide tout le préfixe, plus les lectures OFFICIELLES de la carte et des fiches
 * (`troncons`, `ouvrages`, `troncon`), pour que l'état officiel se rafraîchisse à l'écran après une validation.
 */

export const CLE_TERRAIN = ["terrain"] as const;

/** Rafraîchit tout ce qu'une décision change : le constaté, l'officiel de la carte, les fiches. */
export function invaliderApresDecision(qc: ReturnType<typeof useQueryClient>): Promise<unknown> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: CLE_TERRAIN }),
    qc.invalidateQueries({ queryKey: ["troncons"] }),
    qc.invalidateQueries({ queryKey: ["ouvrages"] }),
    qc.invalidateQueries({ queryKey: ["troncon"] }),
    qc.invalidateQueries({ queryKey: ["dashboard"] }),
  ]);
}

export function useSuperposition(opts: { actif: boolean; regionId?: number }) {
  return useQuery({
    queryKey: [...CLE_TERRAIN, "superposition", opts.regionId ?? "toutes"],
    queryFn: ({ signal }) => chargerSuperposition({ regionId: opts.regionId, signal }),
    enabled: opts.actif,
    staleTime: 30_000,
    retry: false,
  });
}

export function useDernierReleve(tronconId: string | undefined, actif = true) {
  return useQuery({
    queryKey: [...CLE_TERRAIN, "dernier-releve", tronconId],
    queryFn: ({ signal }) => chargerDernierReleve(tronconId!, signal),
    enabled: actif && !!tronconId,
    staleTime: 20_000,
    retry: false,
  });
}

export function useActifs(tronconId: string | undefined, type: TypeActif, actif: boolean) {
  return useInfiniteQuery({
    queryKey: [...CLE_TERRAIN, "actifs", tronconId, type],
    queryFn: ({ pageParam, signal }) => chargerActifs(tronconId!, type, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (derniere) => derniere.suivant,
    enabled: actif && !!tronconId,
    staleTime: 20_000,
    retry: false,
  });
}

export function useMisesAJour(opts: { statut?: StatutMiseAJour; cibleType?: CibleType; cibleId?: string; actif?: boolean }) {
  return useInfiniteQuery({
    queryKey: [...CLE_TERRAIN, "mises-a-jour", opts.statut ?? "toutes", opts.cibleType ?? "", opts.cibleId ?? ""],
    queryFn: ({ pageParam, signal }) => chargerMisesAJour({ statut: opts.statut, cibleType: opts.cibleType, cibleId: opts.cibleId, curseur: pageParam, signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (derniere) => derniere.suivant,
    enabled: opts.actif ?? true,
    staleTime: 10_000,
    retry: false,
  });
}

export function useMiseAJour(id: string | undefined) {
  return useQuery({
    queryKey: [...CLE_TERRAIN, "mise-a-jour", id],
    queryFn: ({ signal }) => chargerMiseAJour(id!, signal),
    enabled: !!id,
    retry: false,
  });
}

export function useValiderMiseAJour() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, commentaire, confirmerEcart }: { id: string; commentaire?: string; confirmerEcart?: boolean }) => validerMiseAJour(id, commentaire, confirmerEcart),
    // Après un refus (409 « plus récente déjà validée », 403) la liste est quand même relue : elle a peut-être changé.
    onSettled: () => invaliderApresDecision(qc),
  });
}

export function useRejeterMiseAJour() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, motif }: { id: string; motif: string }) => rejeterMiseAJour(id, motif),
    onSettled: () => invaliderApresDecision(qc),
  });
}

/** Après une proposition (en ligne ou rendue par la file hors ligne) : le constaté affiché doit se mettre à jour. */
export function useInvaliderTerrain() {
  const qc = useQueryClient();
  return () => invaliderApresDecision(qc);
}

export type { CorpsProposition };

function abonnerReseau(rappel: () => void): () => void {
  window.addEventListener("online", rappel);
  window.addEventListener("offline", rappel);
  return () => { window.removeEventListener("online", rappel); window.removeEventListener("offline", rappel); };
}

/** Vrai tant que le navigateur croit avoir du réseau. Une coupure réelle se voit aussi aux requêtes qui échouent sans réponse. */
export function useEnLigne(): boolean {
  return useSyncExternalStore(abonnerReseau, () => navigator.onLine, () => true);
}

/**
 * Toutes les photos d'un relevé, par les routes EXISTANTES de chaque nature (le contrat du dernier relevé ne rend que la
 * première, en vignette). Lue à la demande seulement. Une portion de roulage n'a pas de photo propre.
 */
export function useFichiersPhotos(nature: NatureReleve, id: string, actif: boolean) {
  return useQuery({
    queryKey: [...CLE_TERRAIN, "photos", nature, id],
    enabled: actif && nature !== "PORTION",
    retry: false,
    queryFn: async ({ signal }): Promise<string[]> => {
      if (nature === "INSPECTION") return ((await api.get<{ photos?: string[] }>(`/inspections/${encodeURIComponent(id)}`, { signal })).data.photos) ?? [];
      const chemin = nature === "DEFAUT" ? "defauts" : "observations";
      const { data } = await api.get<{ medias?: { chemin: string }[] }>(`/v2/${chemin}/${encodeURIComponent(id)}`, { signal });
      return (data.medias ?? []).map((m) => m.chemin);
    },
  });
}

/** Le relevé d'origine d'une proposition, à la demande (écran de validation). Une portion de roulage n'a pas de route de lecture propre. */
export function useReleveSource(nature: NatureReleve, id: string, actif: boolean) {
  return useQuery({
    queryKey: [...CLE_TERRAIN, "releve-source", nature, id],
    enabled: actif && nature !== "PORTION",
    retry: false,
    queryFn: async ({ signal }): Promise<ReleveSource> => {
      const chemin = nature === "INSPECTION" ? `/inspections/${encodeURIComponent(id)}` : `/v2/${nature === "DEFAUT" ? "defauts" : "observations"}/${encodeURIComponent(id)}`;
      const { data } = await api.get<Record<string, unknown>>(chemin, { signal });
      return normaliserReleveSource(nature, data);
    },
  });
}
