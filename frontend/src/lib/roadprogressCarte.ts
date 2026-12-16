/**
 * RoadProgress, Lot 2 (carte et fiches) : types de l'API de lecture `/api/v2/roadprogress` et regles d'affichage pures.
 * Contrat : docs/roadprogress/CONTRAT-LOT-02.md.
 *
 * ETATS VISUELS : l'etat d'une activite est son statut de validation (gouvernance commune). Il se lit par un SYMBOLE, un LIBELLE et un
 * MOTIF DE TRAIT, jamais par la seule couleur (cahier 9, WCAG 1.4.1). Plusieurs activites d'une section ne sont jamais fusionnees en un
 * etat : on les compte par etat, et la fiche les liste une a une.
 */

export const STATUTS_VALIDATION = ["A_VALIDER", "VALIDE", "A_CORRIGER", "REJETE"] as const;
export type StatutValidation = (typeof STATUTS_VALIDATION)[number];
export type ResumeEtats = Record<StatutValidation, number>;

export interface EtatVisuel {
  libelle: string;
  symbole: string;
  couleur: string;
  /** Motif du trait (dashArray Leaflet) ; undefined = continu. */
  trait: string | undefined;
}

export const ETATS_VISUELS: Record<StatutValidation, EtatVisuel> = {
  A_VALIDER: { libelle: "Déclarée, à valider", symbole: "?", couleur: "#b45309", trait: "2 6" },
  VALIDE: { libelle: "Validée", symbole: "✓", couleur: "#15803d", trait: undefined },
  A_CORRIGER: { libelle: "Renvoyée en correction", symbole: "!", couleur: "#c2410c", trait: "12 6" },
  REJETE: { libelle: "Rejetée", symbole: "✗", couleur: "#b91c1c", trait: "1 4" },
};

export function etatVisuel(statut: string): EtatVisuel {
  return ETATS_VISUELS[statut as StatutValidation] ?? { libelle: `Statut inconnu (${statut})`, symbole: "·", couleur: "#4b5563", trait: "4 4" };
}

/** Phrase du resume par etat, pour les lecteurs d'ecran et les infobulles : « 2 validées, 1 déclarée, à valider ». */
export function phraseEtats(r: ResumeEtats | undefined): string {
  if (!r) return "Aucune activité documentée";
  const morceaux = STATUTS_VALIDATION.filter((s) => r[s] > 0).map((s) => `${r[s]} ${ETATS_VISUELS[s].libelle.toLowerCase()}`);
  return morceaux.length ? morceaux.join(", ") : "Aucune activité documentée";
}

export function totalEtats(r: ResumeEtats | undefined): number {
  return r ? STATUTS_VALIDATION.reduce((n, s) => n + r[s], 0) : 0;
}

export const STATUTS_CHANTIER = ["PLANIFIE", "EN_COURS", "SUSPENDU", "TERMINE"] as const;
export type StatutChantier = (typeof STATUTS_CHANTIER)[number];

/** Statut d'un chantier : couleur ET motif de trait ET libelle (jamais la couleur seule). Couleurs du geoportail (CHANTIER_COLORS). */
export const STATUTS_CHANTIER_VISUELS: Record<StatutChantier, { libelle: string; couleur: string; trait: string | undefined }> = {
  PLANIFIE: { libelle: "Planifié", couleur: "#6b7280", trait: "2 6" },
  EN_COURS: { libelle: "En cours", couleur: "#d97706", trait: "10 6" },
  SUSPENDU: { libelle: "Suspendu", couleur: "#dc2626", trait: "1 5" },
  TERMINE: { libelle: "Terminé", couleur: "#16a34a", trait: undefined },
};

export function statutChantierVisuel(s: string) {
  return STATUTS_CHANTIER_VISUELS[s as StatutChantier] ?? { libelle: s, couleur: "#4b5563", trait: "4 4" };
}

// ------------------------------------------------------------------ types de l'API

export type Geometrie = { type: string; coordinates: unknown } | null;

export interface ProjetCarte {
  id: string;
  intitule: string;
  statut: string;
  regionId: number;
  region: string | null;
  referenceReseauNational: string | null;
  pkDebut: number | null;
  pkFin: number | null;
  methodeEmprise: "GEOMETRIE_CHANTIER" | "SECTIONS" | null;
  geometrie: Geometrie;
  sectionsEnVigueur: number;
  etatsActivites: ResumeEtats;
}

export interface ReponseCarteProjets {
  projets: ProjetCarte[];
  total: number;
  nonLocalises: number;
  tronque: boolean;
  limite: number;
  note: string;
}

export interface Activite {
  id: string;
  sectionId: string | null;
  code: string;
  libelle: string;
  ordre: number;
  debutLe: string | null;
  finLe: string | null;
  source: string;
  notes: string | null;
  statutValidation: string;
  auteur: string | null;
  documenteeLe: string;
}

export interface Section {
  id: string;
  chantierId: string;
  troncon: { id: string; code: string; nom: string };
  portionId: string | null;
  portionRemplacee: boolean | null;
  debutM: number | null;
  finM: number | null;
  methode: "PORTION" | "INTERVALLE" | "TRONCON_ENTIER";
  methodeLibelle: string;
  geometrie: Geometrie;
  repere: { type: "Point"; coordinates: [number, number] } | null;
  longueurM: number | null;
  longueurTraceM: number | null;
  bornesAuDelaDuTrace: boolean;
  sansGeometrie: string | null;
  commentaire: string | null;
  creeLe: string;
  retireLe: string | null;
  motifRetrait: string | null;
}

export interface SectionCarte extends Section {
  activites: Activite[];
  etats: ResumeEtats;
  activitesDocumentees: number;
}

export interface Inventaire {
  reference: string;
  sectionId: string | null;
  situation: string | null;
  situationMotif: string | null;
  mention: string | null;
  dateReference: string | null;
  source: string | null;
}

export interface ReponseCarteProjet {
  projet: {
    id: string; intitule: string; regionId: number; tronconId: string | null; pkDebut: number | null; pkFin: number | null;
    avancementSaisi: number; statut: string; statutLocalisation: string; statutValidation: string | null;
    dateDebutPrevue: string | null; dateFinPrevue: string | null; dateDebutReelle: string | null; dateFinReelle: string | null;
    referenceReseauNational: string | null; region: { id: number; nom: string } | null;
  };
  provenance: { systeme: string; inventaire: Inventaire | null };
  emprise: Geometrie;
  sections: SectionCarte[];
  activitesHorsSection: Activite[];
  comptes: { sections: number; sectionsSansGeometrie: number; activitesDocumentees: number; activitesRetenues: number; activitesNonDateesEcartees: number };
  tronque: { sections: boolean; activites: boolean };
}

export interface OuvrageProjet {
  id: string; nom: string; type: string; etat: string; pk: number | null; code: string | null; tronconId: string | null; tronconCode: string | null;
  lat: number | null; lon: number | null; ligne: Geometrie; repris: boolean; derniereInspectionDate: string | null; localise: boolean;
}

export interface ReponseOuvrages { methode: string; ouvrages: OuvrageProjet[]; tronque: boolean }

export interface ReponseFicheSection {
  section: Section;
  chantier: { id: string; intitule: string; statut: string; region: string | null; referenceReseauNational: string | null };
  portion: { id: string; debutM: number; finM: number; revetement: string | null; etat: string | null; praticabilite: string | null; observeeLe: string | null; statutValidation: string; remplaceeLe: string | null; source: string | null } | null;
  activites: Activite[];
  etats: ResumeEtats;
  inventaire: Inventaire | null;
}

export interface EntreeCatalogue { code: string; libelle: string; description: string | null; ordre: number; actif: boolean }

// ------------------------------------------------------------------ filtres et adresse

export interface FiltresExplorer {
  regionId?: number;
  statut?: string[];
  activite?: string[];
  statutValidation?: string[];
  du?: string;
  au?: string;
}

const liste = (v: string | null) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : undefined);

/** Les filtres vivent dans l'ADRESSE : un lien partage rouvre la meme vue, et le mode Presenter (Lot 5) la reprendra sans perte. */
export function lireFiltres(p: URLSearchParams): FiltresExplorer {
  const region = Number(p.get("region"));
  return {
    regionId: Number.isInteger(region) && region > 0 ? region : undefined,
    statut: liste(p.get("statut"))?.filter((s) => (STATUTS_CHANTIER as readonly string[]).includes(s)),
    activite: liste(p.get("activite")),
    statutValidation: liste(p.get("etat"))?.filter((s) => (STATUTS_VALIDATION as readonly string[]).includes(s)),
    du: /^\d{4}-\d{2}-\d{2}$/.test(p.get("du") ?? "") ? p.get("du")! : undefined,
    au: /^\d{4}-\d{2}-\d{2}$/.test(p.get("au") ?? "") ? p.get("au")! : undefined,
  };
}

export function ecrireFiltres(p: URLSearchParams, f: FiltresExplorer): URLSearchParams {
  const n = new URLSearchParams(p);
  const poser = (cle: string, v: string | undefined) => (v ? n.set(cle, v) : n.delete(cle));
  poser("region", f.regionId ? String(f.regionId) : undefined);
  poser("statut", f.statut?.length ? f.statut.join(",") : undefined);
  poser("activite", f.activite?.length ? f.activite.join(",") : undefined);
  poser("etat", f.statutValidation?.length ? f.statutValidation.join(",") : undefined);
  poser("du", f.du);
  poser("au", f.au);
  return n;
}

/** Parametres de requete de l'API (noms du serveur). */
export function parametresApi(f: FiltresExplorer, avecProjet = true): Record<string, string> {
  const r: Record<string, string> = {};
  if (avecProjet && f.regionId) r.regionId = String(f.regionId);
  if (avecProjet && f.statut?.length) r.statut = f.statut.join(",");
  if (f.activite?.length) r.activite = f.activite.join(",");
  if (f.statutValidation?.length) r.statutValidation = f.statutValidation.join(",");
  if (f.du) r.du = f.du;
  if (f.au) r.au = f.au;
  return r;
}

export function filtresActivitesActifs(f: FiltresExplorer): boolean {
  return Boolean(f.activite?.length || f.statutValidation?.length || f.du || f.au);
}

// ------------------------------------------------------------------ formats

export function dateCourte(iso: string | null | undefined): string {
  if (!iso) return "Non renseignée";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Non renseignée" : d.toLocaleDateString("fr-FR", { timeZone: "UTC" });
}

/** Periode documentee d'une activite. Une seule date n'est pas etiree en periode. */
export function periodeActivite(a: { debutLe: string | null; finLe: string | null }): string {
  if (!a.debutLe && !a.finLe) return "Dates non renseignées";
  if (a.debutLe && a.finLe) return `du ${dateCourte(a.debutLe)} au ${dateCourte(a.finLe)}`;
  return a.debutLe ? `début le ${dateCourte(a.debutLe)} (fin non renseignée)` : `fin le ${dateCourte(a.finLe)} (début non renseigné)`;
}

export function metres(m: number | null | undefined): string {
  if (m === null || m === undefined) return "Non renseignée";
  return m >= 1000 ? `${(m / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} km` : `${Math.round(m).toLocaleString("fr-FR")} m`;
}

/** Bornes d'une section : ABSCISSES en metres le long du trace, jamais des PK (contrat 3.1). */
export function bornesSection(s: Pick<Section, "methode" | "debutM" | "finM">): string {
  if (s.methode === "INTERVALLE") return `de ${metres(s.debutM)} à ${metres(s.finM)} depuis l'origine du tracé`;
  if (s.methode === "PORTION") return "bornes de la portion homogène";
  return "tronçon entier";
}

export function pkDeclare(pk: number | null | undefined): string {
  return pk === null || pk === undefined ? "Non renseigné" : `PK ${pk.toLocaleString("fr-FR", { maximumFractionDigits: 3 })}`;
}

// ------------------------------------------------------------------ recherche par PK DECLARE (contrat 3.3)

export interface ResultatPk {
  dansIntervalle: boolean | null;
  message: string;
  ouvragesProches: OuvrageProjet[];
}

/**
 * Recherche sur les seuls PK DECLARES : intervalle PK saisi du chantier, PK saisi des ouvrages. Aucun PK n'est converti en position
 * sur le trace (calibration partielle, cahier 8) : on dit ce que les declarations disent, rien de plus.
 */
export function rechercherPk(valeur: number, projet: { pkDebut: number | null; pkFin: number | null }, ouvrages: readonly OuvrageProjet[]): ResultatPk {
  let dansIntervalle: boolean | null = null;
  let message: string;
  if (projet.pkDebut === null || projet.pkFin === null) {
    message = "L'intervalle PK du chantier n'est pas renseigné : impossible de dire si ce PK est dans le chantier.";
  } else {
    const [a, b] = projet.pkDebut <= projet.pkFin ? [projet.pkDebut, projet.pkFin] : [projet.pkFin, projet.pkDebut];
    dansIntervalle = valeur >= a && valeur <= b;
    message = dansIntervalle
      ? `${pkDeclare(valeur)} est dans l'intervalle déclaré du chantier (${pkDeclare(a)} à ${pkDeclare(b)}).`
      : `${pkDeclare(valeur)} est hors de l'intervalle déclaré du chantier (${pkDeclare(a)} à ${pkDeclare(b)}).`;
  }
  const avecPk = ouvrages.filter((o) => o.pk !== null);
  let ouvragesProches: OuvrageProjet[] = [];
  if (avecPk.length) {
    const ecart = Math.min(...avecPk.map((o) => Math.abs((o.pk as number) - valeur)));
    ouvragesProches = avecPk.filter((o) => Math.abs((o.pk as number) - valeur) === ecart);
  }
  return { dansIntervalle, message, ouvragesProches };
}

export const NOTE_PK = "Recherche sur les PK déclarés (chantier, ouvrages). Aucun PK n'est placé sur le tracé : la calibration PK du réseau est partielle.";

// ------------------------------------------------------------------ geometrie (lecture defensive)

type Point = [number, number];

/** Lignes [lat, lon] d'une geometrie GeoJSON (LineString, MultiLineString, GeometryCollection). Ce qui est illisible est ignore. */
export function lignesLatLng(g: Geometrie): Point[][] {
  if (!g) return [];
  const ligne = (c: unknown): Point[] =>
    Array.isArray(c) ? c.filter((p) => Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number").map((p) => [p[1], p[0]] as Point) : [];
  switch (g.type) {
    case "LineString": { const l = ligne(g.coordinates); return l.length >= 2 ? [l] : []; }
    case "MultiLineString": return Array.isArray(g.coordinates) ? (g.coordinates as unknown[]).map(ligne).filter((l) => l.length >= 2) : [];
    case "GeometryCollection": {
      const geoms = (g as unknown as { geometries?: Geometrie[] }).geometries ?? [];
      return geoms.flatMap((x) => lignesLatLng(x));
    }
    default: return [];
  }
}

export function limites(lignes: Point[][]): [[number, number], [number, number]] | null {
  const pts = lignes.flat();
  if (!pts.length) return null;
  const lats = pts.map((p) => p[0]);
  const lons = pts.map((p) => p[1]);
  return [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]];
}
