import { hasModuleAccess } from "./modules";
import { libelleEtat } from "../features/geoportail/map/symbology";
import type { EtatPatrimoine } from "../types";

/**
 * Dernier relevé de terrain et mise à jour depuis un relevé (lot F2 : interface).
 *
 * Contrat : docs/terrain/CONTRAT-DERNIER-RELEVE.md. Ce fichier ne fait aucune requête : il porte les types du contrat,
 * les libellés et les règles d'affichage, que les écrans, les couches de carte et les tests partagent.
 *
 * TROIS RÈGLES QUI SE LISENT ICI ET QUE LE CODE NE DOIT JAMAIS CONTREDIRE
 *
 *   1. Le « constaté » est une SUPERPOSITION D'AFFICHAGE. Il n'est jamais la valeur officielle : l'écran dit toujours
 *      « non validé » tant qu'une AUTRE personne ne l'a pas validé.
 *   2. `constateNonValide` (ce lot) et `etatDeclare` (état importé, non vérifié, voir `affichageTroncon.ts`) sont deux
 *      drapeaux DISTINCTS qui ne disent pas la même chose. Aucune fonction d'ici ne les fusionne, aucun type ne les porte
 *      ensemble.
 *   3. L'état proposé est CHOISI par la personne qui relève. Aucune gravité n'est convertie en état : il n'existe pas de
 *      fonction `gravite -> etat` dans ce fichier, et le test `terrain.regles.test.ts` le vérifie sur le source.
 */

// ---------------------------------------------------------------------------------------------------------
// Types du contrat
// ---------------------------------------------------------------------------------------------------------

export type NatureReleve = "INSPECTION" | "OBSERVATION" | "DEFAUT" | "PORTION";
export type SourceReleve = "INSPECTION" | "OBSERVATION_TERRAIN" | "DEFAUT_TERRAIN" | "ROULAGE" | "SAISIE_PORTION";
export type ValidationReleve = "A_VALIDER" | "VALIDE" | "REJETE" | "A_CORRIGER" | null;
export type Rattachement = "CONFIRME" | "A_CONFIRMER";
export type StatutMiseAJour = "A_VALIDER" | "VALIDE" | "REJETE";
export type ChampMiseAJour = "etat" | "revetement";
export type CibleType = "TRONCON" | "OUVRAGE";
export type TypeActif = "OUVRAGE" | "POINT_NOIR" | "POSTE" | "CHANTIER" | "PORTION";

export interface PersonneRef { id: string; nom: string }

export interface GraviteReleve { echelle: "FAIBLE_MOYENNE_FORTE" | "UN_A_CINQ"; valeur: string | number }

export interface MiseAJourResumee { id: string; champ: ChampMiseAJour; valeur: string; statut: StatutMiseAJour }

export interface ReleveResume {
  nature: NatureReleve;
  id: string;
  constateLe: string;
  ecritLe?: string;
  auteur: PersonneRef | null;
  source: SourceReleve;
  libelle: string | null;
  gravite: GraviteReleve | null;
  validation: ValidationReleve;
  nbPhotos: number;
  vignette: { mediaId: string; fichier: string } | null;
  rattachement: Rattachement;
  dateFuture: boolean;
  distanceM?: number;
  misesAJour: MiseAJourResumee[];
}

export interface ConstatAffiche {
  miseAJourId: string;
  champ: ChampMiseAJour;
  valeurOfficielle: string | null;
  valeurConstatee: string;
  constateLe: string;
  constatePar: PersonneRef | null;
  /** `id` nul, comme `constatePar`, pour un compte qui n'est ni l'auteur de la proposition ni un responsable : rien n'est inventé. */
  source: { type: NatureReleve; id: string | null };
  validation: "A_VALIDER";
  autresPropositions: number;
}

/**
 * Provenance de l'état OFFICIEL (contrat, section 3.4). Les champs restent facultatifs : un serveur antérieur ne les rend pas, et
 * l'interface se comporte alors comme avant.
 */
export interface ProvenanceOfficielle {
  source?: string | null;
  methode?: string | null;
  observeLe?: string | null;
  observePar?: string | null;
  inspectionId?: string | null;
  validationInspection?: ValidationReleve;
  valideParUnTiers?: boolean | null;
  /** Phrase prête à afficher, par exemple pour un état écrit directement par une inspection et non validé par un tiers. */
  mention?: string | null;
}

/** Ce que le relevé d'origine est devenu depuis la proposition, relu par le serveur à chaque lecture (contrat, section 3.3). */
export interface EtatReleveVue {
  validation?: ValidationReleve;
  retenu?: boolean;
  motif?: string | null;
  explication?: string | null;
}

export interface DernierReleveTroncon {
  genereLe: string;
  troncon: {
    id: string; code: string; nom: string; regionId: number | null;
    etatOfficiel: EtatPatrimoine; revetementOfficiel: string | null; dateDerniereEvaluation: string | null;
    etatProvenance?: ProvenanceOfficielle | null;
  };
  dernierReleve: ReleveResume | null;
  constats: { etat: ConstatAffiche | null; revetement: ConstatAffiche | null };
  propositionsEnAttente: number;
  aConfirmer: ReleveResume[];
  limites: { rayonAConfirmerM: number; aConfirmerMax: number; tronque: boolean };
}

export interface ActifReleve {
  id: string;
  code: string | null;
  libelle: string | null;
  etatOfficiel: EtatPatrimoine | null;
  dernierReleve: ReleveResume | null;
  motifAbsence: string | null;
  constat: ConstatAffiche | null;
  etatProvenance?: ProvenanceOfficielle | null;
  aConfirmer: ReleveResume[];
}

export interface ReponseActifs {
  tronconId: string;
  type: TypeActif;
  genereLe: string;
  items: ActifReleve[];
  suivant: string | null;
}

export interface Epingle {
  nature: NatureReleve;
  id: string;
  lat: number;
  lon: number;
  constateLe: string;
  auteur: PersonneRef | null;
  libelle: string | null;
  gravite: GraviteReleve | null;
  validation: ValidationReleve;
  nbPhotos: number;
  vignette: { mediaId: string; fichier: string } | null;
  tronconId: string | null;
  ouvrageId: string | null;
  rattachement: Rattachement;
}

export interface TraceRoulage {
  sessionId: string;
  debutA: string;
  finA: string;
  agent: PersonneRef | null;
  nbPoints: number;
  geometrie: { type: "MultiLineString" | "LineString"; coordinates: number[][][] | number[][] };
  simplifiee: boolean;
}

export interface ReponseCarte {
  genereLe: string;
  bbox: [number, number, number, number];
  depuis: string;
  epingles: Epingle[];
  suivant: string | null;
  traces: TraceRoulage[];
  tracesTronquees: boolean;
}

export interface ElementSuperposition {
  entite: CibleType;
  id: string;
  code: string | null;
  nom: string | null;
  regionId: number | null;
  etatOfficiel: EtatPatrimoine | null;
  etatConstate: EtatPatrimoine | null;
  /** Toujours vrai dans cette réponse. Distinct de `etatDeclare` (état importé non vérifié) : ne jamais les fusionner. */
  constateNonValide: boolean;
  /** Facultatif : d'où vient la valeur officielle affichée (voir `ProvenanceOfficielle`). */
  etatOfficielProvenance?: ProvenanceOfficielle | null;
  champs: { etat?: ConstatAffiche | null; revetement?: ConstatAffiche | null };
}

export interface ReponseSuperposition {
  genereLe: string;
  elements: ElementSuperposition[];
  suivant: string | null;
}

export interface DecisionMiseAJour {
  par: PersonneRef;
  le: string;
  motif: string | null;
  valeurOfficielleALaDecision: string | null;
}

export interface EvenementMiseAJour {
  type: "PROPOSEE" | "VALIDEE" | "REJETEE";
  acteur: PersonneRef | null;
  le: string;
  statutAvant: StatutMiseAJour | null;
  statutApres: StatutMiseAJour;
  valeurAvant?: string | null;
  valeurApres?: string | null;
  motif?: string | null;
}

export interface MiseAJour {
  id: string;
  clientOperationId: string;
  cible: { type: CibleType; id: string; code: string | null };
  champ: ChampMiseAJour;
  valeurProposee: string;
  valeurOfficielleAvant: string | null;
  /** Valeur officielle d'AUJOURD'HUI (colonne). Peut différer de celle de la proposition, même sans refus du serveur. Facultative. */
  valeurOfficielleCourante?: string | null;
  releve: { type: NatureReleve; id: string; etat?: EtatReleveVue | null };
  auteur: PersonneRef;
  constateLe: string;
  commentaire: string | null;
  statut: StatutMiseAJour;
  perimee: boolean;
  decision: DecisionMiseAJour | null;
  creeLe: string;
  historique?: EvenementMiseAJour[];
  officiel?: { champ: ChampMiseAJour; avant: string | null; apres: string | null };
}

export interface PageMisesAJour { items: MiseAJour[]; suivant: string | null }

// ---------------------------------------------------------------------------------------------------------
// Valeurs et libellés
// ---------------------------------------------------------------------------------------------------------

/** Valeurs d'état qu'un relevé peut proposer. `NON_EVALUE` n'est pas un constat : le serveur le refuse (422). */
export const ETATS_PROPOSABLES = ["BON", "MOYEN", "MAUVAIS", "CRITIQUE"] as const satisfies readonly EtatPatrimoine[];
export type EtatProposable = (typeof ETATS_PROPOSABLES)[number];
export const REVETEMENTS_PROPOSABLES = ["BITUME", "TERRE", "LATERITE", "PAVE"] as const;
export type RevetementProposable = (typeof REVETEMENTS_PROPOSABLES)[number];

export const LIBELLE_REVETEMENT: Record<string, string> = {
  BITUME: "Bitume", TERRE: "Terre", LATERITE: "Latérite", PAVE: "Pavé", NON_RENSEIGNE: "Non renseigné",
};

export const LIBELLE_NATURE: Record<NatureReleve, string> = {
  INSPECTION: "Inspection", OBSERVATION: "Observation", DEFAUT: "Défaut", PORTION: "Portion de roulage",
};

export const LIBELLE_SOURCE: Record<SourceReleve, string> = {
  INSPECTION: "Inspection de terrain",
  OBSERVATION_TERRAIN: "Observation de terrain",
  DEFAUT_TERRAIN: "Défaut relevé sur le terrain",
  ROULAGE: "Relevé en roulant",
  SAISIE_PORTION: "Portion saisie sur le terrain",
};

export const LIBELLE_VALIDATION_RELEVE: Record<string, string> = {
  A_VALIDER: "À valider", VALIDE: "Validé", REJETE: "Rejeté", A_CORRIGER: "À corriger",
};

export const LIBELLE_STATUT_MAJ: Record<StatutMiseAJour, string> = {
  A_VALIDER: "À valider", VALIDE: "Validée", REJETE: "Rejetée",
};

export const LIBELLE_ACTIF: Record<TypeActif, string> = {
  OUVRAGE: "Ouvrages", POINT_NOIR: "Points noirs", POSTE: "Péages et pesages", CHANTIER: "Chantiers", PORTION: "Portions courantes",
};

export const LIBELLE_ECHELLE_GRAVITE = { FAIBLE_MOYENNE_FORTE: "gravité", UN_A_CINQ: "gravité sur 5" } as const;

const MOTIF_ABSENCE: Record<string, string> = {
  AUCUN_RELEVE: "Aucun relevé sur cet actif.",
  AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE: "Le modèle de données ne relie aucun relevé à ce type d'actif : les relevés proches sont proposés ci-dessous, à confirmer.",
  PORTION_NON_ISSUE_DU_TERRAIN: "Cette portion ne vient pas du terrain.",
};
export function libelleMotifAbsence(motif: string | null): string {
  if (!motif) return "Aucun relevé.";
  return MOTIF_ABSENCE[motif] ?? "Aucun relevé.";
}

export function libelleValeur(champ: ChampMiseAJour, valeur: string | null | undefined): string {
  if (valeur == null || valeur === "") return "non renseigné";
  return champ === "etat" ? libelleEtat(valeur as EtatPatrimoine) : (LIBELLE_REVETEMENT[valeur] ?? valeur);
}

export function libelleChamp(champ: ChampMiseAJour, cible: CibleType): string {
  if (champ === "revetement") return "Revêtement";
  return cible === "OUVRAGE" ? "État de l'ouvrage" : "État du tronçon";
}

export function libelleGravite(g: GraviteReleve | null): string | null {
  if (!g) return null;
  const mots: Record<string, string> = { FAIBLE: "faible", MOYENNE: "moyenne", FORTE: "forte" };
  const valeur = g.echelle === "UN_A_CINQ" ? `${g.valeur} sur 5` : (mots[String(g.valeur)] ?? String(g.valeur));
  return `gravité ${valeur}`;
}

// ---------------------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------------------

/** La Guinée est à GMT toute l'année : un constat du matin ne change pas de jour selon le poste qui l'affiche. */
const FUSEAU = "UTC";

export function jour(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "date inconnue";
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: FUSEAU });
}

/** « 03/11 » : le jour et le mois, pour les infobulles. */
export function jourMois(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "date inconnue";
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: FUSEAU });
}

export function jourHeure(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "date inconnue";
  return `${jour(iso)} à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: FUSEAU })}`;
}

// ---------------------------------------------------------------------------------------------------------
// Fenêtre temporelle, emprise, zoom
// ---------------------------------------------------------------------------------------------------------

export const FENETRES_JOURS = [7, 30, 90] as const;
export type FenetreJours = (typeof FENETRES_JOURS)[number];
export const FENETRE_PAR_DEFAUT: FenetreJours = 30;

export function depuisIso(jours: number, maintenant: Date = new Date()): string {
  return new Date(maintenant.getTime() - jours * 86_400_000).toISOString();
}

/** Sous ce zoom, l'emprise dépasse ce que le serveur accepte (12 degrés de côté) : rien ne se charge. */
export const ZOOM_MINIMUM_RELEVES = 8;
/** Étendue maximale acceptée par `GET /v2/terrain/carte`, en degrés. */
export const ETENDUE_MAX_DEGRES = 12;
/** Pages suivies automatiquement avant de dire que la vue est trop chargée (200 épingles par page, 500 au plus). */
export const PAGES_MAX_CARTE = 3;
export const LIMITE_PAGE_CARTE = 200;

export type Bbox = readonly [ouest: number, sud: number, est: number, nord: number];

/** Quatre décimales (environ 11 m) : de menus déplacements ne relancent pas la requête. */
export function formaterBbox(b: Bbox): string {
  return b.map((v) => v.toFixed(4)).join(",");
}

export function etendueAcceptable(b: Bbox): boolean {
  return b[2] - b[0] <= ETENDUE_MAX_DEGRES && b[3] - b[1] <= ETENDUE_MAX_DEGRES && b[2] > b[0] && b[3] > b[1];
}

// ---------------------------------------------------------------------------------------------------------
// Droits d'affichage (le serveur reste la référence ; ces règles évitent de proposer un bouton qui sera refusé)
// ---------------------------------------------------------------------------------------------------------

type Compte = { id?: string; role?: string; modulesAutorises?: string[] } | null | undefined;
/**
 * DÉCISION D-C1-6 DE L'UTILISATEUR (01/12/2026) : le LECTEUR lit ses relevés et propose une correction depuis eux, comme un INSPECTEUR
 * (le serveur restreint la portée aux siens et à ceux de ses missions). Trancher reste ADMIN et GESTIONNAIRE (`peutValiderMiseAJour`).
 */
const ROLES_RELEVES = ["ADMIN", "GESTIONNAIRE", "INSPECTEUR", "LECTEUR"];

/** Lire les relevés (carte, dernier relevé) : un des quatre rôles ET le module `inspections`. */
export function peutVoirReleves(c: Compte): boolean {
  return !!c?.role && ROLES_RELEVES.includes(c.role) && hasModuleAccess(c.modulesAutorises, c.role, "inspections");
}

/** La superposition est ouverte à tout compte qui a le module (elle ne porte ni photo ni texte libre). */
export function peutVoirSuperposition(c: Compte): boolean {
  return !!c?.role && hasModuleAccess(c.modulesAutorises, c.role, "inspections");
}

/** Proposer une mise à jour : ADMIN, GESTIONNAIRE, INSPECTEUR et LECTEUR (D-C1-6) avec le module, depuis un relevé qu'il voit. */
export function peutProposerMiseAJour(c: Compte, auteurDuReleveId?: string | null): boolean {
  if (!peutVoirReleves(c)) return false;
  // D-C1-6 (contrat de capture 14.7, mineur 4) : un LECTEUR ne propose que depuis SON releve ; le serveur refuse le reste.
  // Sans auteur connu, l'ecran ne le promet pas au LECTEUR.
  if (c?.role === "LECTEUR") return !!auteurDuReleveId && auteurDuReleveId === c.id;
  return true;
}

/** Trancher une proposition : ADMIN et GESTIONNAIRE seulement. */
export function peutValiderMiseAJour(c: Compte): boolean {
  return !!c?.role && (c.role === "ADMIN" || c.role === "GESTIONNAIRE") && hasModuleAccess(c.modulesAutorises, c.role, "inspections");
}

/** Module du référentiel que la VALIDATION exige en plus (403 `MODULE_NON_AUTORISE`). Le rejet ne l'exige pas. */
export function moduleDeLaCible(cible: CibleType): { cle: "troncons" | "ouvrages"; libelle: string } {
  return cible === "OUVRAGE" ? { cle: "ouvrages", libelle: "Ouvrages d'art" } : { cle: "troncons", libelle: "Tronçons routiers" };
}

export function aLeModuleDeLaCible(c: Compte, cible: CibleType): boolean {
  return !!c?.role && hasModuleAccess(c.modulesAutorises, c.role, moduleDeLaCible(cible).cle);
}

/** Vrai si ce compte a lui-même fait la proposition : le bouton « Valider » ne lui est pas proposé. */
export function estAuteurDeLaProposition(m: Pick<MiseAJour, "auteur">, userId: string | undefined): boolean {
  return !!userId && m.auteur.id === userId;
}

// ---------------------------------------------------------------------------------------------------------
// Phrases d'affichage
// ---------------------------------------------------------------------------------------------------------

/**
 * « État officiel : Bon ; constaté le 03/11 par Agent Exemple : Mauvais (non validé) ».
 *
 * Les deux valeurs sont toujours dites ensemble : une carte qui n'afficherait que la valeur constatée la ferait lire comme
 * officielle. Une personne inconnue est dite telle quelle, jamais inventée.
 */
export function phraseConstate(c: ConstatAffiche): string {
  const tete = c.champ === "revetement" ? "Revêtement officiel" : "État officiel";
  const par = c.constatePar?.nom ? ` par ${c.constatePar.nom}` : "";
  return `${tete} : ${libelleValeur(c.champ, c.valeurOfficielle)} ; constaté le ${jourMois(c.constateLe)}${par} : ${libelleValeur(c.champ, c.valeurConstatee)} (non validé)`;
}

export const MENTION_INSPECTION_NON_VALIDEE = "Écrit directement par une inspection, non validé par un tiers";

/**
 * La mention à afficher à côté d'un état officiel. Quand le serveur dit `valideParUnTiers: false`, elle est TOUJOURS affichée, même s'il
 * n'envoie pas la phrase : un état écrit sans validation ne doit pas se lire comme un état contrôlé.
 */
export function mentionProvenance(p: ProvenanceOfficielle | null | undefined): string | null {
  if (!p) return null;
  return p.mention ?? (p.valideParUnTiers === false ? MENTION_INSPECTION_NON_VALIDEE : null);
}

const MOTIF_RELEVE: Record<string, string> = {
  RELEVE_REJETE: "Le relevé d'origine a été rejeté.",
  RELEVE_SUPPRIME: "Le relevé d'origine a été supprimé.",
  PORTION_REMPLACEE: "La portion d'origine a été remplacée.",
  RELEVE_BROUILLON: "Le relevé d'origine est redevenu un brouillon.",
  RELEVE_A_CORRIGER: "Le relevé d'origine a été renvoyé en correction.",
  RELEVE_RATTACHE_AILLEURS: "Le relevé d'origine est désormais rattaché ailleurs.",
  NON_ISSU_DU_TERRAIN: "La portion d'origine n'est pas un relevé de terrain.",
  RELEVE_INTROUVABLE: "Le relevé d'origine n'existe plus.",
};

/** Vrai quand le relevé d'origine ne fonde plus la proposition : elle n'est plus affichée sur la carte et ne peut qu'être rejetée. */
export function releveEcarte(m: Pick<MiseAJour, "releve">): boolean {
  return m.releve.etat?.retenu === false;
}

/** Pourquoi le relevé n'est plus retenu : l'explication du serveur, sinon la phrase de son motif. */
export function explicationReleveEcarte(m: Pick<MiseAJour, "releve">): string {
  const e = m.releve.etat;
  return e?.explication ?? (e?.motif ? MOTIF_RELEVE[e.motif] : undefined) ?? "Le relevé d'origine ne fonde plus cette proposition.";
}

/** Une phrase par champ constaté d'un élément de la superposition (état puis revêtement). */
export function phrasesSuperposition(e: ElementSuperposition): string[] {
  const out: string[] = [];
  if (e.champs.etat) out.push(phraseConstate(e.champs.etat));
  if (e.champs.revetement) out.push(phraseConstate(e.champs.revetement));
  // L'état « officiel » peut lui-même n'avoir été validé par aucun tiers (écrit directement par une inspection) : on le dit.
  const mention = mentionProvenance(e.etatOfficielProvenance);
  if (mention) out.push(`État officiel : ${mention}`);
  return out;
}

/** Nom court d'un élément de la superposition pour une infobulle ou un libellé accessible. */
export function nomElement(e: Pick<ElementSuperposition, "code" | "nom">): string {
  return [e.code, e.nom].filter(Boolean).join(" ") || "élément sans nom";
}

/**
 * Libellé accessible d'une épingle. La nature est dite en toutes lettres (jamais seulement par la forme ou la couleur).
 */
export function libelleEpingle(e: Pick<Epingle, "nature" | "libelle" | "constateLe" | "validation" | "nbPhotos" | "rattachement">): string {
  const morceaux = [
    LIBELLE_NATURE[e.nature],
    e.libelle ? e.libelle.toLowerCase().replaceAll("_", " ") : null,
    `constaté le ${jour(e.constateLe)}`,
    e.validation === "A_VALIDER" ? "à valider" : null,
    e.nbPhotos > 0 ? `${e.nbPhotos} photo${e.nbPhotos > 1 ? "s" : ""}` : null,
    e.rattachement === "A_CONFIRMER" ? "tronçon à confirmer" : null,
  ];
  return morceaux.filter(Boolean).join(", ");
}

// ---------------------------------------------------------------------------------------------------------
// Erreurs : les codes du contrat (section 7), en français, avec ce que la personne peut faire
// ---------------------------------------------------------------------------------------------------------

export interface ErreurTerrain {
  /** Phrase prête à afficher. */
  message: string;
  statut: number | null;
  code: string | null;
  /** Vrai si le renvoi peut réussir plus tard (réseau, indisponibilité) : le brouillon est conservé. */
  retentable: boolean;
  /** 409 `OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION` : les deux valeurs à comparer avant une confirmation EXPLICITE. */
  ecart?: { auMomentDeLaProposition: string | null; courante: string | null };
}

const MESSAGES_CODE: Record<string, string> = {
  PARAMETRES_INVALIDES: "La demande est incomplète ou invalide. Vérifiez la saisie ou rechargez l'écran.",
  INTROUVABLE: "Cet élément n'existe plus ou n'est pas dans votre périmètre.",
  VALEUR_NON_AUTORISEE: "Cette valeur n'est pas un constat : choisissez Bon, Moyen, Mauvais ou Critique.",
  RELEVE_NON_RATTACHE: "Ce relevé n'est pas rattaché à cette cible. Un responsable doit d'abord confirmer le rattachement du relevé.",
  RELEVE_NON_RETENU: "Ce relevé a été rejeté, remplacé ou n'est qu'un brouillon : il ne peut pas servir de base à une mise à jour.",
  DATE_DE_CONSTAT_FUTURE: "La date de constat de ce relevé est dans le futur (horloge de l'appareil ?). Faites corriger le relevé avant de proposer.",
  OFFICIEL_PLUS_RECENT: "Une valeur officielle plus récente existe déjà pour ce champ : la proposition n'a plus d'objet.",
  DEJA_PROPOSEE: "Ce relevé a déjà une mise à jour proposée sur ce champ.",
  CLE_REUTILISEE: "Cette demande a déjà été envoyée avec un contenu différent. Recommencez la proposition.",
  OPERATION_NON_AUTORISEE: "Cette opération appartient à un autre compte.",
  ROLE_INSUFFISANT: "Votre rôle ne permet pas cette action.",
  AUTO_VALIDATION: "Vous ne pouvez pas trancher une mise à jour que vous avez proposée, ni issue d'un relevé que vous avez fait. Un autre responsable doit s'en charger.",
  HORS_DELEGATION: "Un autre validateur est désigné pour ce domaine : seul lui peut trancher.",
  HORS_PERIMETRE: "Cet élément est hors de votre périmètre territorial.",
  TRANSITION_INTERDITE: "Cette mise à jour a déjà été tranchée par quelqu'un d'autre. Rechargez la liste.",
  MISE_A_JOUR_PLUS_RECENTE_VALIDEE: "Une mise à jour plus récente a déjà été validée pour ce champ : celle-ci ne peut plus l'être. Vous pouvez la rejeter avec un motif.",
  DECISION_CONCURRENTE: "Un autre responsable vient de trancher cette mise à jour. Rechargez la liste.",
  COMMENTAIRE_REQUIS: "Le motif est obligatoire pour rejeter.",
  DEJA_EXISTANTE: "Une proposition existe déjà sur le serveur sous cet identifiant : cette saisie n'a pas été envoyée.",
  // Revue du backend F1 (contrat, sections 5.2 et 10).
  RELEVE_PLUS_RETENU: "Le relevé d'origine ne fonde plus cette mise à jour : elle ne peut plus être validée. Vous pouvez la rejeter avec un motif.",
  CIBLE_SUPPRIMEE: "La cible a été supprimée depuis la proposition : elle ne peut plus être validée. Vous pouvez la rejeter avec un motif.",
  OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION: "La valeur officielle a changé depuis la proposition, sans trace qui l'explique. La valider écraserait la valeur courante.",
  MODULE_NON_AUTORISE: "La validation exige le module nécessaire (Tronçons routiers ou Ouvrages d'art), qui n'est pas ouvert sur votre compte. Vous pouvez rejeter.",
};

/** Message affichable pour une réponse du serveur (400, 403, 404, 409, 422, 503) ou une coupure réseau. */
export function erreurTerrain(e: unknown): ErreurTerrain {
  const r = (e as { response?: { status?: number; data?: { error?: string; message?: string; code?: string; motif?: string; explication?: string } } })?.response;
  if (!r) {
    return { message: "Le serveur ne répond pas. Vérifiez le réseau ; votre saisie est conservée.", statut: null, code: null, retentable: true };
  }
  const statut = r.status ?? null;
  const code = r.data?.code ?? r.data?.motif ?? null;
  if (statut === 503 || statut === 502 || statut === 504) {
    return { message: "Le service est momentanément indisponible. Réessayez dans un instant ; votre saisie est conservée.", statut, code, retentable: true };
  }
  if (statut === 429) return { message: "Trop de demandes : patientez quelques secondes puis réessayez.", statut, code, retentable: true };
  if (code === "OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION") {
    const d = r.data as { valeurAuMomentDeLaProposition?: string | null; valeurCourante?: string | null };
    return { message: MESSAGES_CODE[code], statut, code, retentable: false, ecart: { auMomentDeLaProposition: d.valeurAuMomentDeLaProposition ?? null, courante: d.valeurCourante ?? null } };
  }
  // Un 404 peut préciser que c'est le relevé (et non la cible) qui manque.
  const reference = (r.data as { reference?: string } | undefined)?.reference;
  const connu = code === "INTROUVABLE" && reference === "releve"
    ? "Ce relevé n'existe plus ou n'est pas visible de votre compte."
    : code ? MESSAGES_CODE[code] : undefined;
  // L'explication du serveur (refus de gouvernance, 409 « plus récent ») est plus précise que notre phrase : on la garde en complément.
  const complement = r.data?.explication && connu !== r.data.explication ? ` ${r.data.explication}` : "";
  if (connu) return { message: `${connu}${complement}`, statut, code, retentable: false };
  const texte = r.data?.error ?? r.data?.message;
  const parStatut: Record<number, string> = {
    400: "La demande est invalide.", 401: "Votre session a expiré : reconnectez-vous.", 403: "Cette action vous est refusée.",
    404: "Cet élément n'existe plus ou n'est pas dans votre périmètre.", 409: "Conflit avec une donnée plus récente.", 422: "La demande ne respecte pas les règles du référentiel.",
  };
  return { message: texte ?? (statut ? parStatut[statut] : undefined) ?? "La demande a échoué.", statut, code, retentable: false };
}

/** Libellé d'un refus renvoyé par la synchronisation (`MISE_A_JOUR_REFUSEE:<code>`). */
export function messageRefusSynchro(motif: string | undefined): string {
  const code = motif?.startsWith("MISE_A_JOUR_REFUSEE:") ? motif.slice("MISE_A_JOUR_REFUSEE:".length) : undefined;
  if (code && MESSAGES_CODE[code]) return MESSAGES_CODE[code];
  return `Le serveur a refusé cette proposition${motif ? ` (${motif})` : ""}.`;
}

/** Vrai pour le refus de synchronisation qui équivaut à un SUCCÈS : la proposition existe déjà côté serveur (contrat, section 6). */
export function estDejaProposee(motif: string | undefined): boolean {
  return motif === "MISE_A_JOUR_REFUSEE:DEJA_PROPOSEE";
}

// ---------------------------------------------------------------------------------------------------------
// Relevé source d'une proposition (écran de validation)
// ---------------------------------------------------------------------------------------------------------

/**
 * Ce que l'écran de validation montre du relevé d'origine, lu par les routes EXISTANTES de chaque nature (le contrat du dernier relevé
 * ne rend pas un relevé par identifiant). La gravité est rendue TELLE QU'ÉCRITE, jamais convertie en état. Le nom de l'auteur du relevé
 * n'est pas rendu par ces routes : on garde son identifiant, qui sert seulement à prévenir l'auto-validation.
 */
export interface ReleveSource {
  nature: NatureReleve;
  libelle: string | null;
  description: string | null;
  graviteTexte: string | null;
  constateLe: string | null;
  auteurId: string | null;
  fichiers: string[];
}

type Brut = Record<string, unknown>;
const texte = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : v == null ? null : String(v));

export function normaliserReleveSource(nature: NatureReleve, brut: Brut): ReleveSource {
  const medias = Array.isArray(brut.medias) ? (brut.medias as Brut[]).map((m) => m.chemin).filter((c): c is string => typeof c === "string") : [];
  switch (nature) {
    case "OBSERVATION":
      return {
        nature, libelle: texte(brut.type)?.toLowerCase().replaceAll("_", " ") ?? null, description: texte(brut.description),
        graviteTexte: texte(brut.gravite) ? `gravité ${texte(brut.gravite)!.toLowerCase()}` : null,
        constateLe: texte(brut.observeA), auteurId: texte(brut.agentId), fichiers: medias,
      };
    case "DEFAUT": {
      const cat = (brut.catalogue ?? {}) as Brut;
      return {
        nature, libelle: texte(cat.libelle) ?? texte(cat.code), description: texte(brut.description),
        graviteTexte: brut.gravite != null ? `gravité ${brut.gravite} sur 5` : null,
        constateLe: texte(brut.constateA), auteurId: texte(brut.constateParId), fichiers: medias,
      };
    }
    case "INSPECTION":
      return {
        nature, libelle: texte(brut.etatObserve) ? `état observé par l'inspecteur : ${libelleValeur("etat", texte(brut.etatObserve)).toLowerCase()}` : null,
        description: texte(brut.defautsConstates), graviteTexte: null, constateLe: texte(brut.dateInspection), auteurId: texte(brut.inspecteurId),
        fichiers: Array.isArray(brut.photos) ? (brut.photos as unknown[]).filter((p): p is string => typeof p === "string") : [],
      };
    default:
      return { nature, libelle: null, description: null, graviteTexte: null, constateLe: null, auteurId: null, fichiers: [] };
  }
}

// ---------------------------------------------------------------------------------------------------------
// Cible d'une proposition faite depuis une épingle
// ---------------------------------------------------------------------------------------------------------

export interface CibleDeReleve {
  type: CibleType;
  id: string;
  libelle: string;
  etatOfficiel?: EtatPatrimoine | null;
  revetementOfficiel?: string | null;
}

/**
 * La cible qu'un relevé de la carte peut mettre à jour. UNE SEULE : le serveur refuse (422 `RELEVE_NON_RATTACHE`) une mise à jour de
 * tronçon tirée d'un relevé qui porte un ouvrage : un relevé d'ouvrage appartient à l'ouvrage (contrat, sections 4.1 et 5.1). Un relevé
 * non rattaché n'a aucune cible. Limite : l'épingle ne dit pas si le relevé porte un CHANTIER ; le serveur le refuse alors, et le dit.
 */
export function ciblesProposables(
  e: Pick<Epingle, "tronconId" | "ouvrageId" | "rattachement">,
  troncon: { libelle: string; etat?: EtatPatrimoine | null; revetement?: string | null } | undefined,
  ouvrage: { libelle: string; etat?: EtatPatrimoine | null } | undefined,
): CibleDeReleve[] {
  if (e.rattachement !== "CONFIRME") return [];
  if (e.ouvrageId) return [{ type: "OUVRAGE", id: e.ouvrageId, libelle: ouvrage?.libelle ?? "cet ouvrage", etatOfficiel: ouvrage?.etat ?? null }];
  if (e.tronconId) {
    return [{ type: "TRONCON", id: e.tronconId, libelle: troncon?.libelle ?? "ce tronçon", etatOfficiel: troncon?.etat ?? null, revetementOfficiel: troncon?.revetement ?? null }];
  }
  return [];
}
