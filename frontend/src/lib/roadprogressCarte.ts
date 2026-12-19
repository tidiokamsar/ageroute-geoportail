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
    /** Derniere mise a jour du projet dans son module source (fraicheur, §6.1) : date systeme, distincte des dates metier. */
    updatedAt: string | null;
  };
  provenance: { systeme: string; inventaire: Inventaire | null };
  emprise: Geometrie;
  sections: SectionCarte[];
  /** Sections RETIREES du chantier (§6.1) : liste avec motif, jamais dessinees. */
  sectionsRetirees: Section[];
  activitesHorsSection: Activite[];
  comptes: { sections: number; sectionsRetirees: number; sectionsSansGeometrie: number; activitesDocumentees: number; activitesRetenues: number; activitesNonDateesEcartees: number };
  tronque: { sections: boolean; sectionsRetirees: boolean; activites: boolean };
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

// ------------------------------------------------------------------ dossiers 360 (Lot 2 IQ : §6 du cahier)

/** Onglets de la fiche projet (§6.1) ; `mesures` reste « non disponible » (le modele arrive au Lot 5). */
export const ONGLETS_PROJET = [
  "synthese", "sections", "activites", "ouvrages", "mesures", "medias", "terrain", "documents", "chronologie", "qualite",
] as const;
export type OngletProjet = (typeof ONGLETS_PROJET)[number];

export const LIBELLES_ONGLET: Record<OngletProjet, string> = {
  synthese: "Synthèse",
  sections: "Carte et sections",
  activites: "Activités",
  ouvrages: "Ouvrages",
  mesures: "Mesures",
  medias: "Médias",
  terrain: "Inspections et observations",
  documents: "Documents",
  chronologie: "Chronologie",
  qualite: "Qualité des données",
};

/** Lit `onglet=` de l'adresse. Absent ou inconnu : Synthèse. */
export function lireOnglet(p: URLSearchParams): OngletProjet {
  const v = p.get("onglet");
  return v && (ONGLETS_PROJET as readonly string[]).includes(v) ? (v as OngletProjet) : "synthese";
}

export interface ValidationActivite {
  id: string;
  statutAvant: string | null;
  statutApres: string;
  decideA: string;
  decidePar: string | null;
  commentaire: string | null;
  source: string | null;
}

/** Fiche d'une activité (§6.4) : vue détaillée en lecture seule, avec l'historique de sa validation. */
export interface ReponseActivite {
  activite: Activite & { version: number };
  chantier: { id: string; intitule: string; statut: string; regionId: number };
  section: { id: string; debutM: number | null; finM: number | null; retireLe: string | null; troncon: { id: string; code: string; nom: string } } | null;
  validations: ValidationActivite[];
  pieces: { disponible: false; raison: string };
}

export interface OrdreOuvrage {
  id: string;
  numero: string;
  titre: string;
  typeIntervention: string;
  statut: string;
  priorite: string;
  dateEcheance: string | null;
  dateDebutReel: string | null;
  dateFinReelle: string | null;
  createdAt: string;
}

export interface ReponseOuvrageOrdres {
  ouvrage: { id: string; nom: string };
  ordres: OrdreOuvrage[];
  tronque: boolean;
}

/** Inspection d'un ouvrage servie par le module source (`GET /api/inspections?ouvrageId=`) : on ne type que ce que la fiche lit. */
export interface InspectionOuvrage {
  id: string;
  dateInspection: string;
  type: string | null;
  etatObserve: string;
  defautsConstates: string | null;
  recommandations: string | null;
  constatDefauts: string | null;
  methodeObservation: string | null;
  statutValidation: string | null;
  lat: number | null;
  lon: number | null;
  precisionM: number | null;
  photos: string[];
  inspecteur?: { nomComplet: string } | null;
  missionId?: string | null;
}

/** Détail d'une observation servie par le module source (`GET /api/v2/observations/:id`) : on ne type que ce que la fiche lit. */
export interface ObservationDetail {
  id: string;
  type: string;
  statut: string;
  gravite: string | null;
  description: string | null;
  observeA: string;
  valideeA: string | null;
  motifRejet: string | null;
  lat: number | null;
  lon: number | null;
  precisionM: number | null;
  pk: number | null;
  rattachementOrigine: string | null;
  mission?: { id: string; code: string; intitule: string } | null;
  agent?: { nomComplet: string } | null;
  medias?: { id: string; type: string }[];
  validations?: { id: string; statutAvant: string | null; statutApres: string; decideA: string; commentaire: string | null; decidePar?: { nomComplet: string } | null }[];
}

// ------------------------------------------------------------------ couches de reference (Lot 1 : unification)

/**
 * Classes REELLES du referentiel (enum `ClasseRoute` du schema). Le cahier parle de « RP » : aucune classe RP n'existe en
 * base, les routes prefectorales sont portees par RR. La couche sert les classes reelles, elle n'en invente pas.
 */
export const CLASSES_ROUTE = ["RN", "RR", "RU", "PISTE", "NON_CLASSEE"] as const;
export type ClasseRoute = (typeof CLASSES_ROUTE)[number];

export const LIBELLES_CLASSE: Record<ClasseRoute, string> = {
  RN: "Route nationale",
  RR: "Route régionale (préfectorale)",
  RU: "Route urbaine",
  PISTE: "Piste",
  NON_CLASSEE: "Non classée",
};

/** Style d'un troncon du referentiel : la classe se lit au TRAIT et a l'epaisseur, pas a la couleur seule. */
export function styleTroncon(classe: string): { couleur: string; poids: number; motif: string | undefined } {
  switch (classe) {
    case "RN": return { couleur: "#374151", poids: 3, motif: undefined };
    case "RR": return { couleur: "#4b5563", poids: 2.5, motif: "10 4" };
    case "RU": return { couleur: "#6b7280", poids: 2, motif: "4 4" };
    case "PISTE": return { couleur: "#92400e", poids: 1.5, motif: "2 5" };
    default: return { couleur: "#9ca3af", poids: 1.5, motif: "6 6" };
  }
}

export interface TronconCarte {
  id: string;
  code: string;
  nom: string;
  classe: string;
  regionId: number;
  region: string | null;
  prefecture: string | null;
  longueurKm: number;
  sourceType: string | null;
  sourceDetectedAt: string | null;
  geometrie: Geometrie;
}

export interface ReponseReferentiel {
  provenance: string;
  dateReference: string | null;
  troncons: TronconCarte[];
  total: number;
  sansTrace: number;
  tronque: boolean;
  limite: number;
  prefectures: string[];
}

export interface ReponseOuvragesReferentiel {
  provenance: string;
  dateReference: string | null;
  ouvrages: OuvrageProjet[];
  total: number;
  sansLocalisation: number;
  tronque: boolean;
  limite: number;
}

/** Cles des couches de la carte, dans l'ORDRE DE DESSIN (du fond vers le premier plan). */
export const CLEFS_COUCHES = ["voirie", "referentiel", "travaux", "ouvrages"] as const;
export type CleCouche = (typeof CLEFS_COUCHES)[number];

export interface DefCouche {
  cle: CleCouche;
  libelle: string;
  /** D'ou vient la donnee (RP-F-005), dit dans le panneau. */
  provenance: string;
  /** Activer par defaut ? */
  parDefaut: boolean;
  /** Opacite par defaut, en pourcent ; c'est aussi la valeur « non modifiee » qui ne s'ecrit pas dans l'adresse. */
  opaciteDefaut: number;
  /** La transparence se regle pour cette couche ? */
  avecTransparence: boolean;
}

export const COUCHES: Record<CleCouche, DefCouche> = {
  voirie: {
    cle: "voirie",
    libelle: "Voirie locale (RU, source externe)",
    provenance: "OpenStreetMap via l'import de voirie locale : donnée externe non validée par AGEROUTE, chargée par emprise (zoom 12 et plus).",
    parDefaut: false,
    opaciteDefaut: 60,
    avecTransparence: true,
  },
  referentiel: {
    cle: "referentiel",
    libelle: "Référentiel routier (tronçons)",
    provenance: "Module Tronçons : lecture du patrimoine ouverte aux comptes connectés, périmètre régional appliqué.",
    parDefaut: true,
    opaciteDefaut: 60,
    avecTransparence: true,
  },
  travaux: {
    cle: "travaux",
    libelle: "Travaux (chantiers et sections)",
    provenance: "Module Chantiers ; la provenance détaillée (inventaire du réseau national) est portée par chaque fiche de projet.",
    parDefaut: true,
    opaciteDefaut: 100,
    avecTransparence: true,
  },
  ouvrages: {
    cle: "ouvrages",
    libelle: "Ouvrages d'art",
    provenance: "Référentiel des ouvrages ; dans un projet, les ouvrages rattachés à ses tronçons selon la règle servie par sa fiche.",
    parDefaut: true,
    opaciteDefaut: 100,
    avecTransparence: true,
  },
};

export type EtatCouches = Record<CleCouche, boolean>;
export type Opacites = Record<CleCouche, number>;

export function couchesParDefaut(): EtatCouches {
  return { voirie: COUCHES.voirie.parDefaut, referentiel: COUCHES.referentiel.parDefaut, travaux: COUCHES.travaux.parDefaut, ouvrages: COUCHES.ouvrages.parDefaut };
}

export function opacitesParDefaut(): Opacites {
  return { voirie: COUCHES.voirie.opaciteDefaut, referentiel: COUCHES.referentiel.opaciteDefaut, travaux: COUCHES.travaux.opaciteDefaut, ouvrages: COUCHES.ouvrages.opaciteDefaut };
}

/** Lit `couches=` (CSV de cles). Parametre absent : les couches par defaut ; present : EXACTEMENT celles liste actives. */
export function lireCouches(p: URLSearchParams): EtatCouches {
  const brut = p.get("couches");
  if (brut === null) return couchesParDefaut();
  const actives = new Set(brut.split(",").map((x) => x.trim()).filter((x): x is CleCouche => (CLEFS_COUCHES as readonly string[]).includes(x)));
  return Object.fromEntries(CLEFS_COUCHES.map((c) => [c, actives.has(c)])) as EtatCouches;
}

export function ecrireCouches(p: URLSearchParams, etat: EtatCouches): URLSearchParams {
  const n = new URLSearchParams(p);
  const defaut = couchesParDefaut();
  const actives = CLEFS_COUCHES.filter((c) => etat[c]);
  if (CLEFS_COUCHES.every((c) => etat[c] === defaut[c])) n.delete("couches");
  else n.set("couches", actives.join(","));
  return n;
}

/** Lit `opacite=cle:pourcent,...` ; seule une valeur DIFFERENTE du defaut est ecrite. Une valeur illisible retombe au defaut. */
export function lireOpacites(p: URLSearchParams): Opacites {
  const base = opacitesParDefaut();
  const brut = p.get("opacite");
  if (!brut) return base;
  for (const morceau of brut.split(",")) {
    const [cle, valeur] = morceau.split(":");
    if (!(cle in base) || !/^\d{1,3}$/.test(valeur ?? "")) continue;
    const pct = Number(valeur);
    if (pct >= 5 && pct <= 100) base[cle as CleCouche] = pct;
  }
  return base;
}

export function ecrireOpacites(p: URLSearchParams, opacites: Opacites): URLSearchParams {
  const n = new URLSearchParams(p);
  const defaut = opacitesParDefaut();
  const modifiees = CLEFS_COUCHES.filter((c) => opacites[c] !== defaut[c]).map((c) => `${c}:${opacites[c]}`);
  if (modifiees.length === 0) n.delete("opacite");
  else n.set("opacite", modifiees.join(","));
  return n;
}

/** Opacite Leaflet (0 a 1) d'une couche, avec un plancher pour qu'une couche reste perceptible. */
export function opaciteFeuille(opacites: Opacites, cle: CleCouche): number {
  return Math.max(0.05, opacites[cle] / 100);
}

// ------------------------------------------------------------------ filtres et adresse

export interface FiltresExplorer {
  regionId?: number;
  statut?: string[];
  /** Categories de reseau touchees (RP-F-002) : chantiers concernes et troncons de la couche referentiel. */
  classe?: ClasseRoute[];
  /** Troncon designe (RP-F-002) : chantiers dont le troncon principal ou une section en vigueur le porte. */
  tronconId?: string;
  /** Prefecture du referentiel (RP-F-002, « si le referentiel la porte ») : elle ne filtre que la couche referentiel. */
  prefecture?: string;
  activite?: string[];
  statutValidation?: string[];
  du?: string;
  au?: string;
}

const liste = (v: string | null) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : undefined);

/** Les filtres vivent dans l'ADRESSE : un lien partage rouvre la meme vue, et le mode Presenter (Lot 5) la reprendra sans perte. */
export function lireFiltres(p: URLSearchParams): FiltresExplorer {
  const region = Number(p.get("region"));
  const classes = liste(p.get("classe"))?.filter((c): c is ClasseRoute => (CLASSES_ROUTE as readonly string[]).includes(c));
  const troncon = p.get("troncon") ?? undefined;
  return {
    regionId: Number.isInteger(region) && region > 0 ? region : undefined,
    statut: liste(p.get("statut"))?.filter((s) => (STATUTS_CHANTIER as readonly string[]).includes(s)),
    classe: classes?.length ? classes : undefined,
    tronconId: troncon && troncon.length <= 64 ? troncon : undefined,
    prefecture: p.get("prefecture") || undefined,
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
  poser("classe", f.classe?.length ? f.classe.join(",") : undefined);
  poser("troncon", f.tronconId);
  poser("prefecture", f.prefecture);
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
  if (avecProjet && f.classe?.length) r.classe = f.classe.join(",");
  if (avecProjet && f.tronconId) r.troncon = f.tronconId;
  if (f.activite?.length) r.activite = f.activite.join(",");
  if (f.statutValidation?.length) r.statutValidation = f.statutValidation.join(",");
  if (f.du) r.du = f.du;
  if (f.au) r.au = f.au;
  return r;
}

/** Parametres des couches de reference : region choisie, categories, prefecture (la periode d'activite ne s'y applique pas). */
export function parametresReferentiel(f: FiltresExplorer): Record<string, string> {
  const r: Record<string, string> = {};
  if (f.regionId) r.regionId = String(f.regionId);
  if (f.classe?.length) r.classe = f.classe.join(",");
  if (f.prefecture) r.prefecture = f.prefecture;
  return r;
}

/** Nombre de filtres actifs de categorie (le bouton « Effacer » les prend en compte). */
export function filtresReferentielActifs(f: FiltresExplorer): boolean {
  return Boolean(f.classe?.length || f.tronconId || f.prefecture);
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
