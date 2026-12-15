/**
 * ADMIN SUPER-UTILISATEUR : LE PREDICAT UNIQUE (decision de l'utilisateur du 15/12/2026).
 *
 * « En tant qu'ADMIN on doit avoir tous les droits et valider tout. La regle s'applique aux autres comptes, pas a ADMIN. ADMIN est le
 * super-utilisateur : il valide tout, modifie tout, fait tout ce qui est possible dans tous les modules et a acces a tout. »
 * (docs/terrain/DECISIONS-RELEVE-ET-VISION.md, docs/projets-voirie/DECISIONS-DSI.md section 9, docs/securite/CONTROLE-ACCES.md section 4.3)
 *
 * CE QUE LE PREDICAT LEVE, POUR L'ADMIN SEUL
 *
 *   - la separation des taches (« nul ne valide, n'approuve, ne tranche ce qu'il a produit », « un autre ADMIN que l'auteur »,
 *     « un beneficiaire autre que celui qui accorde ») ;
 *   - la restriction par delegation de validation (`HORS_DELEGATION`).
 *
 * Elle reste en vigueur, inchangee, pour GESTIONNAIRE, INSPECTEUR et LECTEUR.
 *
 * CE QU'IL NE LEVE PAS, MEME POUR L'ADMIN (regles imperatives d'AGENTS.md, non levees par l'utilisateur)
 *
 *   - toute ecriture est auditee, et l'audit DIT quand un ADMIN a tranche sa propre production (`autoValidationAdmin: true`) ;
 *   - suppression logique seulement ; migrations versionnees ; aucune donnee existante modifiee par ce changement ;
 *   - les controles de coherence : transitions d'etat, versions concurrentes, valeurs valides, justifications minimales.
 *
 * Toute regle de separation du depot passe par ce predicat : une exception ecrite ailleurs finirait par diverger.
 */

/** Le role super-utilisateur. Un seul : ADMIN. */
export const ROLE_SUPER_ADMIN = "ADMIN";

/** Vrai si ce role est exempte de la separation des taches et de la delegation. */
export function estSuperAdmin(role: string | null | undefined): boolean {
  return role === ROLE_SUPER_ADMIN;
}

/**
 * Vrai si un ADMIN tranche ici sa PROPRE production : il est l'un des auteurs. C'est la valeur du marqueur `autoValidationAdmin`
 * ecrit dans l'audit (et en base, pour les contraintes qui ne connaissent pas le role). Faux pour tout autre role, et faux quand
 * l'ADMIN n'est pas l'auteur (rien n'a ete leve).
 */
export function autoValidationAdmin(
  role: string | null | undefined,
  acteurId: string,
  auteursIds: readonly (string | null | undefined)[],
): boolean {
  return estSuperAdmin(role) && auteursIds.some((id) => id != null && id === acteurId);
}

/**
 * Texte ecrit dans une colonne de DEROGATION que la base exige quand le decideur est l'auteur (`cpd_separation`, `rpv_separation`) :
 * pour un ADMIN qui n'en donne pas, la colonne dit pourquoi il est passe. 10 caracteres au moins (JUSTIFICATION_MIN).
 */
export const DEROGATION_AUTO_ADMIN =
  "Auto-validation par un administrateur (décision du 15/12/2026 : l'ADMIN est exempté de la séparation des tâches).";

/**
 * Fragment a etaler dans le `after` (ou les details) d'une ligne d'audit : `{ autoValidationAdmin: true }` quand un ADMIN a tranche sa
 * propre production, rien sinon (l'audit des autres roles est inchange, octet pour octet).
 */
export function marqueAutoValidationAdmin(auto: boolean | undefined): { autoValidationAdmin?: true } {
  return auto ? { autoValidationAdmin: true } : {};
}

/**
 * Autorite inscrite dans l'historique d'une validation (`validations.source`, `<origine>:<autorite>`) : le motif de delegation, sauf quand un
 * ADMIN non designe sur un domaine resserre est passe par l'exemption du 15/12/2026. On ecrit alors `ADMIN_SUPER_UTILISATEUR`, jamais
 * `HORS_DELEGATION` (qui ferait croire a une validation refusee) ni `DELEGATION_COUVRANTE` (qui serait faux).
 */
export function autoriteDeValidation(motifDelegation: string, verdict: { delegationLeveeAdmin?: true }): string {
  return verdict.delegationLeveeAdmin ? "ADMIN_SUPER_UTILISATEUR" : motifDelegation;
}
