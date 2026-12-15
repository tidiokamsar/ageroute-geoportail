/**
 * Presentations : qui peut en creer, qui peut en modifier, qui ne fait que projeter.
 *
 * LE PERIMETRE REPRODUIT CELUI DES MISSIONS
 *
 * Un compte non responsable ne voit que ce qu'il a cree : un INSPECTEUR prepare ses
 * propres scenes, un LECTEUR ne fait que consulter et projeter (cahier v1.1, section 5 :
 * la Direction generale consulte et presente, les directions techniques preparent).
 * ADMIN et GESTIONNAIRE voient et arretent tout : ce sont eux qui corrigent les
 * presentations des autres, exactement comme les missions.
 *
 * POURQUOI LES PRESENTATIONS NE PASSENT PAS PAR LA VALIDATION METIER
 *
 * Une presentation ne contient AUCUNE donnee metier : des identifiants stables et des
 * libelles resolus au figage. Elle ne peut donc pas rendre officielle quoi que ce soit,
 * et la separer des roles de validation n'aurait rien a separer.
 */

/** Roles qui peuvent creer et editer des presentations. Le LECTEUR consulte et projette. */
export const ROLES_EDITION_PRESENTATION = new Set(["ADMIN", "GESTIONNAIRE", "INSPECTEUR"]);

/** Roles qui voient toutes les presentations, pas seulement les leurs. */
export const ROLES_VOIR_TOUTES = new Set(["ADMIN", "GESTIONNAIRE"]);

export type RefusPresentation = "ROLE_INSUFFISANT" | "PAS_LE_CREATEUR";

export function peutCreerPresentation(role: string): boolean {
  return ROLES_EDITION_PRESENTATION.has(role);
}

/** Le perimetre de LECTURE : les siennes, ou tout pour un responsable. */
export function perimetrePresentations(user: { id: string; role: string }): {
  deletedAt: null;
  createurId?: string;
} {
  if (ROLES_VOIR_TOUTES.has(user.role)) return { deletedAt: null };
  return { deletedAt: null, createurId: user.id };
}

/**
 * Le perimetre d'ECRITURE : un responsable arrete tout, un INSPECTEUR corrige les
 * siennes, un LECTEUR rien -- projeter n'est pas modifier.
 */
export function peutModifierPresentation(
  user: { id: string; role: string },
  presentation: { createurId: string },
): { permis: true } | { permis: false; motif: RefusPresentation } {
  if (!ROLES_EDITION_PRESENTATION.has(user.role)) {
    return { permis: false, motif: "ROLE_INSUFFISANT" };
  }
  if (user.role !== "ADMIN" && user.role !== "GESTIONNAIRE" && user.id !== presentation.createurId) {
    return { permis: false, motif: "PAS_LE_CREATEUR" };
  }
  return { permis: true };
}

/** Message destine a un agent, et non a un developpeur. */
export const EXPLICATIONS: Record<RefusPresentation, string> = {
  ROLE_INSUFFISANT: "La préparation de scènes relève d'un inspecteur, d'un gestionnaire ou d'un administrateur.",
  PAS_LE_CREATEUR: "Seul le créateur de cette présentation (ou un responsable) peut la modifier.",
};
