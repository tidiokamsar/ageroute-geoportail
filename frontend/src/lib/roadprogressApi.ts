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
    missions: number | null;
    observations: Record<string, number> | null;
    mediasObservation: number | null;
    photosOrdresTravaux: number | null;
  };
}

export type EvenementRp =
  | { type: "ACTIVITE"; date: string | null; id: string; activite: string; code: string; sectionId: string | null; statutValidation?: StatutValidationRp; debutLe?: string | null; finLe?: string | null }
  | { type: "OBSERVATION"; date: string; id: string; statut: string; nature: string; missionId?: string | null; missionCode?: string | null; missionIntitule?: string | null; agent?: string | null }
  | { type: "PHOTO"; date: string | null; deposeLe?: string; mimeType?: string; mediaId: string; fichier: string; observationId: string; lat?: number | null; lon?: number | null; precisionM?: number | null; cap?: number | null }
  | { type: "AUDIO"; date: string | null; deposeLe: string; mimeType: string; mediaId: string; fichier: string; observationId: string; lat?: number | null; lon?: number | null; precisionM?: number | null }
  | { type: "PHOTO_OT"; date: string; mediaId: string; fichier: string; prise: string; otId: string; lat?: number | null; lon?: number | null }
  | { type: "DOCUMENT"; date: string; documentId: string; titre: string; categorie: string; annee: number | null; mimeType: string; tronconId: string; troncon: string }
  | { type: "TRANSITION_OT"; date: string; otId: string; action: string; de: string | null; vers: string | null }
  | { type: "MISSION"; date: string | null; id: string; code: string; intitule?: string };

export interface ChronologieRp {
  bornes: { debut: string | null; fin: string | null };
  evenements: EvenementRp[];
  sansDate: { activites: number; photos: number; audios?: number; missions: number };
  tronqueDocuments?: boolean;
  note: string;
}

// ------------------------------------------------------------------ preuves (Lot 3 IQ : §8 du cahier)

/** Un média de l'index des preuves : MÉTADONNES seulement, le fichier passe par /api/photos/:fichier. */
export interface PreuveRp {
  id: string;
  source: "OBSERVATION" | "DEFAUT" | "ORDRE_TRAVAUX" | "DOCUMENT" | "OUVRAGE";
  type: "PHOTO" | "AUDIO" | "PHOTO_OT" | "DEFAUT" | "PIECE" | "OUVRAGE";
  fichier: string;
  moduleSource: "inspections" | "ordres-travaux" | "documents" | "ouvrages";
  vignette: string | null;
  identite: { mimeType: string | null; tailleOctets: number | null; sha256: string | null; format: string | null };
  temps: { captureLe: string | null; deposeLe: string | null; valideLe: string | null };
  position: { lat: number | null; lon: number | null; precisionM: number | null; cap: number | null; source: string | null };
  auteur: string | null;
  rattachement: {
    typeLien: "CONFIRME";
    detail: string;
    observationId?: string;
    defautId?: string;
    otId?: string;
    documentId?: string;
    ouvrageId?: string | null;
    tronconId?: string;
  };
  etatConstat: { statut: string; date: string | null; decidePar: string | null } | null;
}

export interface ReponsePreuvesRp {
  medias: PreuveRp[];
  comptes: { observations: number; defauts: number; ordresTravaux: number; documents: number; ouvrages: number; total: number };
  tronque: { observations: boolean; defauts: boolean; ordresTravaux: boolean; documents: boolean; ouvrages: boolean };
  modules: { inspections: boolean; "ordres-travaux": boolean; documents: boolean; ouvrages: boolean };
  capacites: {
    vignettes: { disponible: boolean; raison: string };
    video: { disponible: boolean; raison: string };
    liensProposes: { disponible: boolean; raison: string };
  };
  note: string;
}

export interface FiltresPreuves {
  type?: string;
  captureDu?: string;
  captureAu?: string;
  deposeDu?: string;
  deposeAu?: string;
  statut?: string;
  ouvrage?: string;
}

export async function lirePreuvesProjet(id: string, filtres: FiltresPreuves = {}): Promise<ReponsePreuvesRp> {
  try {
    return (await api.get<ReponsePreuvesRp>(`/v2/roadprogress/projets/${id}/medias`, { params: filtres })).data;
  } catch (e) {
    return extraireErreur(e);
  }
}

export interface SceneRp {
  id: string;
  ordre: number;
  titre: string;
  commentaire: string | null;
  vue: {
    centre: [number, number];
    zoom: number;
    fond?: import("../components/decision/carte/fonds").CleFond;
    filtres?: import("./roadprogressCarte").FiltresExplorer;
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

export interface RechercheRoadprogress {
  projets: { id: string; intitule: string; regionId: number; statut: string }[];
  documents: { id: string; titre: string; annee: number | null; createdAt: string;
    troncon: { code: string; chantiers: { id: string; intitule: string }[] } | null }[];
  pageSuivante: number | null;
  note: string;
}

export async function rechercherRoadprogress(texte: string, page: number): Promise<RechercheRoadprogress> {
  return (await api.get<RechercheRoadprogress>("/v2/roadprogress/recherche", { params: { texte, page } })).data;
}

export async function lireProjets(params: { regionId?: number; statut?: string; limite?: number } = {}): Promise<{ projets: ProjetRp[]; curseurSuivant: string | null }> {
  try {
    return (await api.get<{ projets: ProjetRp[]; curseurSuivant: string | null }>("/v2/roadprogress/projets", { params })).data;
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
