import { api } from "./api";

/**
 * Referentiel du reseau routier national et situation des travaux (mandat du 14/12/2026) : contrat client commun a la couche de
 * carte, aux filtres, a la fiche et aux exports. Serveur : backend/src/api-v2/reseau-national.routes.ts.
 */

export const SITUATIONS = [
  "CONSTRUCTION_EN_COURS", "RECONSTRUCTION_EN_COURS", "MARCHE_ATTRIBUE", "EN_PROJET",
  "ACHEVE_CONFIRME", "SITUATION_PARTICULIERE", "A_VERIFIER", "SANS_INFORMATION",
] as const;
export type Situation = (typeof SITUATIONS)[number];

export const CORRESPONDANCES = ["EXACTE", "FORTE", "PARTIELLE", "A_VERIFIER", "SANS_CORRESPONDANCE"] as const;
export type Correspondance = (typeof CORRESPONDANCES)[number];

/** Couleur et libelle de chaque situation (charte : rouge, violet, orange, bleu, vert, jaune, gris). Le trait « a verifier »
 * est en tirets : la couleur n'est jamais la seule information. */
export const STYLE_SITUATION: Record<Situation, { libelle: string; couleur: string; tirets?: string }> = {
  CONSTRUCTION_EN_COURS: { libelle: "Construction en cours", couleur: "#d62828" },
  RECONSTRUCTION_EN_COURS: { libelle: "Reconstruction en cours", couleur: "#7b2cbf" },
  MARCHE_ATTRIBUE: { libelle: "Marché attribué, non démarré", couleur: "#f77f00" },
  EN_PROJET: { libelle: "En projet", couleur: "#1d70b8" },
  ACHEVE_CONFIRME: { libelle: "Achevé et confirmé", couleur: "#2b9348" },
  SITUATION_PARTICULIERE: { libelle: "Situation particulière", couleur: "#e9c46a", tirets: "6 4" },
  A_VERIFIER: { libelle: "À vérifier", couleur: "#e9c46a", tirets: "2 4" },
  SANS_INFORMATION: { libelle: "Pas de travaux signalés", couleur: "#9aa0a6" },
};

export const LIBELLE_CORRESPONDANCE: Record<Correspondance, string> = {
  EXACTE: "Exacte", FORTE: "Forte", PARTIELLE: "Partielle", A_VERIFIER: "À vérifier", SANS_CORRESPONDANCE: "Sans correspondance",
};

export interface SectionReseau {
  id: string;
  route: string;
  rang: number;
  origine: string | null;
  extremite: string | null;
  revetementSource: string | null;
  distanceKm: number | null;
  mention: string | null;
  situation: Situation;
  situationMotif: string | null;
  correspondance: Correspondance;
  confiance: number | null;
  longueurTronconsKm: number | null;
  criteres: Record<string, unknown>;
  ligneSource: number;
  tronconIds: string[];
  regions: string[];
  source: string;
  dateReference: string;
  /** GeoJSON MultiLineString des troncons rapproches, ou null (sans correspondance). */
  geometrie: { type: "MultiLineString"; coordinates: number[][][] } | null;
}

export interface FiltresReseau {
  situation?: Situation[];
  correspondance?: Correspondance[];
  route?: string;
  recherche?: string;
  region?: number;
  revetement?: "RB" | "RT";
}

export interface SyntheseReseau {
  importActif: { id: string; source: string; dateReference: string; createdAt: string; nbSections: number } | null;
  parSituation: { situation: Situation; sections: number; distanceSourceKm: number; lineaireFiableKm: number; sectionsLineaireNonFiable: number }[];
  parCorrespondance: { correspondance: Correspondance; sections: number }[];
  routes: number;
}

/** Parametres de requete : listes en « a,b » (le serveur accepte aussi la repetition). */
export function parametres(f: FiltresReseau, extra: Record<string, string> = {}): Record<string, string> {
  const p: Record<string, string> = { ...extra };
  if (f.situation?.length) p.situation = f.situation.join(",");
  if (f.correspondance?.length) p.correspondance = f.correspondance.join(",");
  if (f.route) p.route = f.route;
  if (f.recherche && f.recherche.trim().length >= 2) p.recherche = f.recherche.trim();
  if (f.region) p.region = String(f.region);
  if (f.revetement) p.revetement = f.revetement;
  return p;
}

export async function lireSections(f: FiltresReseau = {}, geometrie = true): Promise<SectionReseau[]> {
  return (await api.get<{ sections: SectionReseau[] }>("/v2/reseau-national/sections", { params: parametres(f, geometrie ? {} : { geometrie: "0" }) })).data.sections;
}

export async function lireSection(id: string): Promise<SectionReseau> {
  return (await api.get<{ section: SectionReseau }>(`/v2/reseau-national/sections/${id}`)).data.section;
}

/** Modification d'une section depuis sa fiche (ADMIN, GESTIONNAIRE) : les chantiers suivent cote serveur. */
export async function modifierSection(id: string, champs: { situation?: Situation; mention?: string | null; situationMotif?: string | null }): Promise<SectionReseau> {
  return (await api.patch<{ section: SectionReseau }>(`/v2/reseau-national/sections/${id}`, champs)).data.section;
}

export async function lireSynthese(): Promise<SyntheseReseau> {
  return (await api.get<SyntheseReseau>("/v2/reseau-national/synthese")).data;
}

/** Telecharge un export serveur (xlsx, csv, geojson) avec les filtres courants. */
export async function telechargerExport(format: "xlsx" | "csv" | "geojson", f: FiltresReseau = {}): Promise<void> {
  const r = await api.get<Blob>(`/v2/reseau-national/export.${format}`, { params: parametres(f), responseType: "blob" });
  const url = URL.createObjectURL(r.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = `reseau-routier-national-${new Date().toISOString().slice(0, 10)}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Linéaire fiable : seulement pour une correspondance exacte ou forte. */
export const lineaireFiable = (s: Pick<SectionReseau, "correspondance">) => s.correspondance === "EXACTE" || s.correspondance === "FORTE";

/** Mention obligatoire a cote de toute situation affichee : la situation vient du fichier source, pas d'un constat. */
export const MENTION_NON_VERIFIE = "d'après le fichier source, non vérifié sur le terrain";

/** Correspondance dont le trace n'est pas sur : la section est dessinee attenuee et sa fiche le dit. */
export const correspondanceIncertaine = (c: Correspondance) => c === "PARTIELLE" || c === "A_VERIFIER";

/**
 * Etat de la couche « Situation des routes et travaux » (carte, rubrique laterale, et a disposition de l'export) : couche affichee,
 * situations cochees (filtrees cote client, sans recharger les geometries), filtres envoyes au serveur.
 */
export interface EtatCoucheReseau {
  actif: boolean;
  situations: Situation[];
  filtres: Omit<FiltresReseau, "situation">;
}

/** Par defaut : couche affichee, toutes les situations sauf « sans information » (sinon tout le reseau serait gris). */
export const ETAT_INITIAL_COUCHE_RESEAU: EtatCoucheReseau = {
  actif: true,
  situations: SITUATIONS.filter((s) => s !== "SANS_INFORMATION"),
  filtres: {},
};

/** « 1 », « rn 1 », « RN01 » donnent « RN1 » (le serveur compare a l'egalite) ; une saisie sans chiffre est ignoree. */
export function normaliserRoute(saisie: string): string | undefined {
  const m = saisie.trim().toUpperCase().replace(/\s+/g, "").match(/^(?:RN)?0*(\d{1,3})$/);
  return m ? `RN${Number(m[1])}` : undefined;
}

/**
 * Style Leaflet d'une section : couleur de la situation, tirets pour « a verifier » et « situation particuliere », trait plus epais
 * que les troncons classes (4). Une correspondance partielle ou a verifier est attenuee : la situation reste lisible, le trace est
 * signale comme incertain (deux axes distincts, la fiche les nomme separement).
 */
export function styleSection(s: Pick<SectionReseau, "situation" | "correspondance">): { color: string; weight: number; opacity: number; dashArray?: string } {
  const st = STYLE_SITUATION[s.situation] ?? STYLE_SITUATION.SANS_INFORMATION;
  return {
    color: st.couleur,
    weight: 7,
    opacity: correspondanceIncertaine(s.correspondance) ? 0.45 : 0.9,
    ...(st.tirets ? { dashArray: st.tirets } : {}),
  };
}

/** Positions Leaflet ([lat, lon]) d'une MultiLineString GeoJSON ([lon, lat]) ; vide si la section n'a pas de trace. */
export function positionsSection(s: Pick<SectionReseau, "geometrie">): [number, number][][] {
  if (!s.geometrie || s.geometrie.type !== "MultiLineString" || !Array.isArray(s.geometrie.coordinates)) return [];
  return s.geometrie.coordinates
    .map((ligne) => ligne.filter((p) => p.length >= 2).map(([lon, lat]) => [lat, lon] as [number, number]))
    .filter((l) => l.length >= 2);
}
