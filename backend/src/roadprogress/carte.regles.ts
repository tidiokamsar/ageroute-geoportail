/**
 * Regles pures de la carte RoadProgress (Lot 2, docs/roadprogress/CONTRAT-LOT-02.md). Sans base, sans `.env` : testables seules.
 *
 * Trois regles du contrat vivent ici :
 *   - le CHEVAUCHEMENT d'une activite avec une periode, sans jamais dater ce qui ne l'est pas ;
 *   - le RESUME PAR ETAT d'une section : on compte, on ne fusionne pas (plusieurs activites ne deviennent pas une couleur) ;
 *   - la METHODE DE LOCALISATION d'une section et son motif quand aucune geometrie n'est servie.
 */

export const STATUTS_VALIDATION = ["A_VALIDER", "VALIDE", "A_CORRIGER", "REJETE"] as const;
export type StatutValidation = (typeof STATUTS_VALIDATION)[number];

export type ResumeEtats = Record<StatutValidation, number>;

export function resumeVide(): ResumeEtats {
  return { A_VALIDER: 0, VALIDE: 0, A_CORRIGER: 0, REJETE: 0 };
}

/** Compte les activites PAR ETAT. Un statut inconnu n'est pas range dans un autre : il est ignore (et n'existe pas en base). */
export function resumerEtats(activites: readonly { statutValidation: string }[]): ResumeEtats {
  const r = resumeVide();
  for (const a of activites) if ((STATUTS_VALIDATION as readonly string[]).includes(a.statutValidation)) r[a.statutValidation as StatutValidation] += 1;
  return r;
}

export interface Periode { du?: Date; au?: Date }

/**
 * Une activite chevauche-t-elle la periode ? Son intervalle documente est [debut, fin], une borne manquante prenant la valeur
 * de l'autre (une activite datee d'un seul jour vaut ce jour). Sans AUCUNE date, elle n'est dans aucune periode : le resultat
 * est « non datee », jamais « dedans » ni « dehors » -- l'appelant la compte a part.
 */
export function chevauchement(a: { debutLe: Date | null; finLe: Date | null }, p: Periode): "DEDANS" | "DEHORS" | "NON_DATEE" {
  if (!p.du && !p.au) return a.debutLe || a.finLe ? "DEDANS" : "NON_DATEE";
  const debut = a.debutLe ?? a.finLe;
  const fin = a.finLe ?? a.debutLe;
  if (!debut || !fin) return "NON_DATEE";
  if (p.au && debut > p.au) return "DEHORS";
  if (p.du && fin < p.du) return "DEHORS";
  return "DEDANS";
}

export interface FiltreActivites extends Periode {
  codes?: readonly string[];
  statuts?: readonly StatutValidation[];
}

export function filtreActif(f: FiltreActivites): boolean {
  return Boolean(f.du || f.au || (f.codes && f.codes.length) || (f.statuts && f.statuts.length));
}

/**
 * Filtre des activites : type, statut, periode. Rend les retenues et les compteurs de ce qui a ete ecarte FAUTE DE DATE,
 * pour que l'ecran puisse dire « n activites non datees ne sont pas dans cette periode ».
 */
export function filtrerActivites<A extends { debutLe: Date | null; finLe: Date | null; statutValidation: string; code: string }>(
  activites: readonly A[],
  f: FiltreActivites,
): { retenues: A[]; nonDatees: number } {
  const retenues: A[] = [];
  let nonDatees = 0;
  const avecPeriode = Boolean(f.du || f.au);
  for (const a of activites) {
    if (f.codes?.length && !f.codes.includes(a.code)) continue;
    if (f.statuts?.length && !(f.statuts as readonly string[]).includes(a.statutValidation)) continue;
    if (avecPeriode) {
      const c = chevauchement(a, f);
      if (c === "NON_DATEE") { nonDatees += 1; continue; }
      if (c === "DEHORS") continue;
    }
    retenues.push(a);
  }
  return { retenues, nonDatees };
}

export type MethodeLocalisation = "PORTION" | "INTERVALLE" | "TRONCON_ENTIER";

export const LIBELLES_METHODE: Record<MethodeLocalisation, string> = {
  PORTION: "Portion homogène du tronçon",
  INTERVALLE: "Intervalle en mètres depuis l'origine du tracé",
  TRONCON_ENTIER: "Tronçon entier",
};

export function methodeSection(s: { portionId: string | null; debutM: number | null; finM: number | null }): MethodeLocalisation {
  if (s.portionId) return "PORTION";
  if (s.debutM !== null && s.finM !== null) return "INTERVALLE";
  return "TRONCON_ENTIER";
}

export type MotifSansGeometrie = "TRONCON_SANS_TRACE" | "TRACE_INVALIDE" | "PORTION_SANS_GEOMETRIE";

export const LIBELLES_SANS_GEOMETRIE: Record<MotifSansGeometrie, string> = {
  TRONCON_SANS_TRACE: "Localisation non disponible : le tronçon n'a pas de tracé.",
  TRACE_INVALIDE: "Localisation non disponible : le tracé du tronçon est invalide.",
  PORTION_SANS_GEOMETRIE: "Localisation non disponible : la portion n'a pas de géométrie.",
};

/**
 * Pourquoi aucune geometrie n'est servie pour une section (null : une geometrie est servie). Lit les drapeaux calcules
 * en SQL (`tronconAvecTrace`, `traceValide`, `portionAvecGeom`).
 */
export function motifSansGeometrie(
  methode: MethodeLocalisation,
  d: { tronconAvecTrace: boolean; traceValide: boolean; portionAvecGeom: boolean },
): MotifSansGeometrie | null {
  if (methode === "PORTION") return d.portionAvecGeom ? null : "PORTION_SANS_GEOMETRIE";
  if (!d.tronconAvecTrace) return "TRONCON_SANS_TRACE";
  if (!d.traceValide) return "TRACE_INVALIDE";
  return null;
}

/**
 * Tolerance de simplification (degres) selon le zoom de la carte. Zoom 12 et plus : aucune simplification. Sans zoom : celle
 * du zoom national (on ne sert pas le detail a qui n'a rien demande).
 */
export function toleranceSimplification(zoom: number | undefined): number {
  const z = zoom ?? 7;
  if (z >= 12) return 0;
  if (z >= 10) return 0.0001;
  if (z >= 8) return 0.0005;
  return 0.001;
}

/** Bornes du contrat (section 6), completees par le Lot 1 (couches de reference) et le Lot 2 fiches (dossiers 360). */
export const BORNES = {
  projetsParDefaut: 300,
  projetsMax: 500,
  sectionsParProjet: 500,
  sectionsRetirees: 100,
  activitesParProjet: 2000,
  ouvragesParProjet: 300,
  ordresTravauxParOuvrage: 50,
  referentielParDefaut: 1000,
  referentielMax: 2500,
  ouvragesReferentielParDefaut: 500,
  ouvragesReferentielMax: 1500,
} as const;

/**
 * Classes REELLES du referentiel (enum Prisma `ClasseRoute`). Le cahier (5.2 et 5.3) parle de « RP » (routes prefectorales) :
 * AUCUNE classe RP n'existe en base ; les routes prefectorales sont portees par RR (route regionale). Le filtre et la couche
 * servent les classes reelles et ne traduisent jamais une classe dans une autre.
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
