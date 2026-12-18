/**
 * Client du module RoadProgress (Lot 2). La seule API que la page Explorer connait :
 * les types ci-dessous reproduisent EXACTEMENT ce que sert /api/v2/roadprogress -- le
 * contrat est backend/src/api-v2/roadprogress.routes.ts, et AUCUN champ financier n'y
 * existe. Ces types ne peuvent donc pas en contenir : le jour ou quelqu'un en ajoute
 * « pour la fiche complete », le select du routeur doit d'abord changer, et son test
 * tombera avant le frontend.
 */
import { api } from "./api";
import type { Role } from "../types";

export type StatutChantierRp = "PLANIFIE" | "EN_COURS" | "SUSPENDU" | "TERMINE";
export type StatutValidationRp = "A_VALIDER" | "VALIDE" | "REJETE" | "A_CORRIGER";

/** Un chantier tel que le visualiseur le voit. Aucun champ financier, par construction. */
export interface ProjetRp {
  id: string;
  intitule: string;
  regionId: number;
  tronconId: string | null;
  pkDebut: number | null;
  pkFin: number | null;
  avancementPct: number;
  statut: StatutChantierRp;
  statutLocalisation: string;
  statutValidation: StatutValidationRp | null;
  dateDebutPrevue: string | null;
  dateFinPrevue: string | null;
  dateDebutReelle: string | null;
  dateFinReelle: string | null;
  cartographie?: boolean;
}

export interface IndicateursRp {
  indicateurs: {
    projetsReferences: number;
    projetsCartographies: number;
    projetsAvecSections: number;
    activitesDocumentees: number;
    ouvragesReferences: number;
    mediasDisponibles: number;
    projetsAvecHistorique: number;
  };
  methodes: Record<string, string>;
  avertissement: string;
}

export interface SectionRp {
  id: string;
  troncon: { id: string; code: string; nom: string };
  portion: { id: string; debutM: number; finM: number } | null;
  debutM: number | null;
  finM: number | null;
}

export interface ActiviteRp {
  id: string;
  catalogue: { code: string; libelle: string; ordre: number };
  debutLe: string | null;
  finLe: string | null;
  source: string;
  statutValidation: StatutValidationRp;
  notes: string | null;
  section: { id: string } | null;
}

export interface FicheProjetRp {
  projet: ProjetRp & { region: { id: number; nom: string } };
  sections: SectionRp[];
  activites: ActiviteRp[];
  comptages: {
    // Null = « pas dans votre perimetre de modules », pas « aucun » (convention serveur).
    missions: number | null;
    observations: Record<string, number>;
    mediasObservation: number;
    photosOrdresTravaux: number | null;
  };
}

export type EvenementRp =
  | { type: "ACTIVITE"; date: string | null; id: string; activite: string; code: string; sectionId: string | null; statutValidation?: StatutValidationRp; debutLe?: string | null; finLe?: string | null }
  | { type: "OBSERVATION"; date: string; id: string; statut: string; nature: string }
  | { type: "PHOTO"; date: string | null; mediaId: string; fichier: string; observationId: string; lat?: number | null; lon?: number | null }
  | { type: "PHOTO_OT"; date: string; mediaId: string; fichier: string; prise: string; otId: string }
  | { type: "TRANSITION_OT"; date: string; otId: string; action: string; de: string | null; vers: string | null }
  | { type: "MISSION"; date: string | null; id: string; code: string; intitule?: string };

export interface ChronologieRp {
  bornes: { debut: string | null; fin: string | null };
  evenements: EvenementRp[];
  sansDate: { activites: number; photos: number; missions: number };
  note: string;
}

export interface SceneRp {
  id: string;
  ordre: number;
  titre: string;
  commentaire: string | null;
  vue: {
    centre: [number, number];
    zoom: number;
    dateReference?: string | null;
    couches?: Record<string, boolean | undefined>;
    selection?: { type: string; id: string } | null;
    mediaId?: string | null;
  };
}

export interface PresentationRp {
  id: string;
  titre: string;
  description: string | null;
  createurId: string;
  chantierId: string | null;
  deletedAt: string | null;
  scenes?: SceneRp[];
}

export interface VersionPresentationRp {
  id: string;
  numero: number;
  figeeA: string;
}

/** Refus serveur porte son motif : l'ecrit dit au lieu d'un generique. */
export class ErreurRoadprogress extends Error {
  constructor(message: string, public motif?: string, public statut?: number) {
    super(message);
  }
}

async function extraireErreur(e: unknown): Promise<never> {
  if (typeof e === "object" && e !== null && "response" in e) {
    const r = e as { response?: { status?: number; data?: { message?: string; motif?: string } } };
    throw new ErreurRoadprogress(
      r.response?.data?.message ?? "La demande a été refusée.",
      r.response?.data?.motif,
      r.response?.status,
    );
  }
  throw e;
}

export async function lirePortefeuille(): Promise<IndicateursRp> {
  try {
    return (await api.get<IndicateursRp>("/v2/roadprogress/portefeuille")).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function lireProjets(params: { regionId?: number; statut?: string; limite?: number } = {}): Promise<{ projets: ProjetRp[]; curseurSuivant: string | null }> {
  try {
    return (await api.get<{ projets: ProjetRp[]; curseurSuivant: string | null }>("/v2/roadprogress/projets", { params })).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

/**
 * Traces des projets georeferences -- LA source du visualiseur. L'agregateur v2 sert
 * le meme perimetre que la liste (regions du compte) et ne PEUT PAS servir un champ
 * financier : le select du serveur n'en demande aucun (teste). La v1 /chantiers/geo,
 * elle, les sert aux comptes qui ont le droit financier : le visualiseur ne l'appelle
 * plus.
 */
export async function lireGeoProjets(): Promise<GeoJSON.FeatureCollection> {
  try {
    return (await api.get<GeoJSON.FeatureCollection>("/v2/roadprogress/projets/geo")).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function lireFicheProjet(id: string): Promise<FicheProjetRp> {
  try {
    return (await api.get<FicheProjetRp>(`/v2/roadprogress/projets/${id}`)).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function lireChronologie(id: string, bornes?: { debut?: string; fin?: string }): Promise<ChronologieRp> {
  try {
    return (await api.get<ChronologieRp>(`/v2/roadprogress/projets/${id}/chronologie`, { params: bornes })).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export interface MediaProjetRp {
  id: string;
  fichier: string;
  type: string;
  captureLe: string | null;
  deposeLe: string;
  lat: number | null;
  lon: number | null;
  precisionM: number | null;
  cap: number | null;
  observationId: string;
  source: "observation";
}

export interface PhotoOtRp {
  id: string;
  fichier: string;
  prise: "AVANT" | "PENDANT" | "APRES";
  captureLe: string;
  lat: number | null;
  lon: number | null;
  otId: string;
  source: "ordre_travaux";
}

export interface MediasProjetRp {
  photos: MediaProjetRp[];
  photosOrdresTravaux: PhotoOtRp[];
  ordresTravauxVisibles: boolean;
  note: string;
}

export async function lireMediasProjet(
  projetId: string,
  params: { prise?: "AVANT" | "PENDANT" | "APRES"; limite?: number } = {},
): Promise<MediasProjetRp> {
  try {
    return (await api.get<MediasProjetRp>(`/v2/roadprogress/projets/${projetId}/medias`, { params })).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function documenterActivite(
  projetId: string,
  corps: { catalogueCode: string; sectionId?: string; debutLe?: string; finLe?: string; source: string; notes?: string },
): Promise<ActiviteRp> {
  try {
    return (await api.post<ActiviteRp>(`/v2/roadprogress/projets/${projetId}/activites`, corps)).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function deciderActivite(id: string, corps: { decision: "VALIDE" | "REJETE" | "A_CORRIGER"; commentaire?: string }): Promise<unknown> {
  try {
    return (await api.post(`/v2/roadprogress/activites/${id}/decision`, corps)).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function lirePresentations(): Promise<{ presentations: PresentationRp[] }> {
  try {
    return (await api.get<{ presentations: PresentationRp[] }>("/v2/roadprogress/presentations")).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function lirePresentation(id: string): Promise<{ presentation: PresentationRp; scenes: SceneRp[]; versions: VersionPresentationRp[] }> {
  try {
    return (await api.get(`/v2/roadprogress/presentations/${id}`)).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function creerPresentation(corps: { titre: string; description?: string; chantierId?: string }): Promise<PresentationRp> {
  try {
    return (await api.post<PresentationRp>("/v2/roadprogress/presentations", corps)).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function ajouterScene(presentationId: string, corps: { titre: string; ordre?: number; commentaire?: string; vue: SceneRp["vue"] }): Promise<SceneRp> {
  try {
    return (await api.post<SceneRp>(`/v2/roadprogress/presentations/${presentationId}/scenes`, corps)).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export async function figerPresentation(presentationId: string): Promise<{ numero: number }> {
  try {
    return (await api.post<{ numero: number }>(`/v2/roadprogress/presentations/${presentationId}/figer`)).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

/** Le meme perimetre que les missions (presentations.regles.ts) : qui peut preparer. */
export function peutPreparer(role: Role | undefined): boolean {
  return role === "ADMIN" || role === "GESTIONNAIRE" || role === "INSPECTEUR";
}
