import { api } from "./api";
import {
  LIMITE_PAGE_CARTE, PAGES_MAX_CARTE, formaterBbox,
  type Bbox, type DernierReleveTroncon, type ElementSuperposition, type Epingle, type MiseAJour, type PageMisesAJour,
  type ReponseActifs, type ReponseCarte, type ReponseSuperposition, type StatutMiseAJour, type TraceRoulage, type TypeActif,
  type CibleType, type ChampMiseAJour, type NatureReleve,
} from "./terrain";

/**
 * Appels de l'API `/api/v2/terrain` (contrat : docs/terrain/CONTRAT-DERNIER-RELEVE.md).
 *
 * L'écran carte principal lit le constaté ICI (`/v2/terrain/superposition`) et jamais dans `/troncons/geo` : ce dernier reste le
 * contrat de l'API publique. Un test statique (`terrain.regles.test.ts`) vérifie que la page ne lit pas `etatConstate` ailleurs.
 */

const BASE = "/v2/terrain";

export interface ResultatCarte {
  epingles: Epingle[];
  traces: TraceRoulage[];
  tracesTronquees: boolean;
  /** Vrai si le serveur a encore des épingles au-delà des pages suivies : « rapprochez la vue ». */
  partiel: boolean;
}

/**
 * Épingles et traces d'une emprise, en suivant le curseur jusqu'à `PAGES_MAX_CARTE` pages.
 *
 * `signal` annule la requête en cours quand la carte bouge : une réponse tardive d'une vue abandonnée n'écrase jamais la vue
 * courante. Une annulation lève l'erreur d'annulation d'axios, que l'appelant reconnaît avec `estAnnulation`.
 */
export async function chargerCarte(opts: { bbox: Bbox; depuis: string; signal?: AbortSignal; pagesMax?: number }): Promise<ResultatCarte> {
  const pagesMax = opts.pagesMax ?? PAGES_MAX_CARTE;
  const epingles: Epingle[] = [];
  let traces: TraceRoulage[] = [];
  let tracesTronquees = false;
  let curseur: string | null = null;
  let pages = 0;
  do {
    const { data }: { data: ReponseCarte } = await api.get<ReponseCarte>(`${BASE}/carte`, {
      params: { bbox: formaterBbox(opts.bbox), depuis: opts.depuis, limite: LIMITE_PAGE_CARTE, ...(curseur ? { curseur } : {}) },
      signal: opts.signal,
    });
    epingles.push(...data.epingles);
    // Les traces sont rendues avec la première page seulement : `suivant` ne pagine que les épingles.
    if (pages === 0) { traces = data.traces; tracesTronquees = data.tracesTronquees; }
    curseur = data.suivant;
    pages += 1;
  } while (curseur && pages < pagesMax);
  return { epingles, traces, tracesTronquees, partiel: curseur !== null };
}

export function estAnnulation(e: unknown): boolean {
  const x = e as { code?: string; name?: string } | null;
  return x?.code === "ERR_CANCELED" || x?.name === "CanceledError" || x?.name === "AbortError";
}

/** Plafond de pages suivies pour la superposition (500 éléments par page). Les constats non validés sont rares. */
const PAGES_MAX_SUPERPOSITION = 10;

export async function chargerSuperposition(opts: { regionId?: number; signal?: AbortSignal } = {}): Promise<{ elements: ElementSuperposition[]; partiel: boolean }> {
  const elements: ElementSuperposition[] = [];
  let curseur: string | null = null;
  let pages = 0;
  do {
    const { data }: { data: ReponseSuperposition } = await api.get<ReponseSuperposition>(`${BASE}/superposition`, {
      params: { limite: 500, ...(opts.regionId != null ? { regionId: opts.regionId } : {}), ...(curseur ? { curseur } : {}) },
      signal: opts.signal,
    });
    elements.push(...data.elements);
    curseur = data.suivant;
    pages += 1;
  } while (curseur && pages < PAGES_MAX_SUPERPOSITION);
  return { elements, partiel: curseur !== null };
}

export async function chargerDernierReleve(tronconId: string, signal?: AbortSignal): Promise<DernierReleveTroncon> {
  return (await api.get<DernierReleveTroncon>(`${BASE}/troncons/${encodeURIComponent(tronconId)}/dernier-releve`, { signal })).data;
}

export async function chargerActifs(tronconId: string, type: TypeActif, curseur?: string | null, signal?: AbortSignal): Promise<ReponseActifs> {
  return (await api.get<ReponseActifs>(`${BASE}/troncons/${encodeURIComponent(tronconId)}/dernier-releve/actifs`, {
    params: { type, limite: 50, ...(curseur ? { curseur } : {}) }, signal,
  })).data;
}

export async function chargerMisesAJour(
  opts: { statut?: StatutMiseAJour; cibleType?: CibleType; cibleId?: string; curseur?: string | null; limite?: number; signal?: AbortSignal },
): Promise<PageMisesAJour> {
  const { statut, cibleType, cibleId, curseur, limite, signal } = opts;
  return (await api.get<PageMisesAJour>(`${BASE}/mises-a-jour`, {
    params: { ...(statut ? { statut } : {}), ...(cibleType ? { cibleType } : {}), ...(cibleId ? { cibleId } : {}), limite: limite ?? 25, ...(curseur ? { curseur } : {}) },
    signal,
  })).data;
}

export async function chargerMiseAJour(id: string, signal?: AbortSignal): Promise<MiseAJour> {
  return (await api.get<MiseAJour>(`${BASE}/mises-a-jour/${encodeURIComponent(id)}`, { signal })).data;
}

/** Corps de `POST /v2/terrain/mises-a-jour` (contrat, section 5.1). */
export interface CorpsProposition {
  clientOperationId: string;
  cible: { type: CibleType; id: string };
  champ: ChampMiseAJour;
  valeur: string;
  releve: { type: NatureReleve; id: string };
  commentaire?: string;
}

export async function proposerMiseAJour(corps: CorpsProposition): Promise<{ miseAJour: MiseAJour; creee: boolean }> {
  const r = await api.post<MiseAJour>(`${BASE}/mises-a-jour`, corps);
  // 201 à la création, 200 au renvoi d'une même clé (réponse perdue) : dans les deux cas la proposition existe, sans doublon.
  return { miseAJour: r.data, creee: r.status === 201 };
}

/**
 * `confirmerEcart` n'est envoyé que sur une confirmation EXPLICITE de la personne, après un 409
 * `OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION` : jamais de lui-même.
 */
export async function validerMiseAJour(id: string, commentaire?: string, ecartVu?: { courante: string | null }): Promise<MiseAJour> {
  return (await api.post<MiseAJour>(`${BASE}/mises-a-jour/${encodeURIComponent(id)}/valider`, {
    ...(commentaire ? { commentaire } : {}),
    // La confirmation ne vaut que pour la valeur que la personne a vue : si elle a encore changé, le serveur refuse de nouveau.
    ...(ecartVu ? { confirmerEcart: true, valeurCouranteConfirmee: ecartVu.courante } : {}),
  })).data;
}

export async function rejeterMiseAJour(id: string, motif: string): Promise<MiseAJour> {
  return (await api.post<MiseAJour>(`${BASE}/mises-a-jour/${encodeURIComponent(id)}/rejeter`, { motif })).data;
}
