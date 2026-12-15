/**
 * Regles du dernier releve de terrain et de la mise a jour depuis un releve (lot F1), SANS base de donnees.
 *
 * Contrat : docs/terrain/CONTRAT-DERNIER-RELEVE.md. Ce fichier est le noyau : tout ce qui se decide ici se teste sans PostgreSQL
 * (`regles.test.ts`) ; les services (`mises-a-jour.service.ts`, `dernier-releve.service.ts`, `superposition.service.ts`) ne font que
 * lire l'etat, appeler ces fonctions et ecrire ce qu'elles disent.
 *
 * LE PRINCIPE QUI COMMANDE LE LOT
 *
 * L'application immediate d'un releve est une SUPERPOSITION D'AFFICHAGE, pas une ecriture de la colonne officielle. `troncons.etat`,
 * `troncons.revetement` et `ouvrages.etat` ne changent qu'a la validation. L'API publique, le RCI, la programmation, les KPI, les
 * exports et les rapports bailleur lisent ces colonnes : y ecrire un constat non valide les contaminerait.
 *
 * UNE VALEUR N'EST JAMAIS DEDUITE. Aucune gravite d'observation n'est convertie en etat de patrimoine (ce serait inventer une valeur) :
 * l'etat propose est CHOISI par la personne qui releve, parmi l'enumeration existante. `NON_EVALUE` et `NON_RENSEIGNE` ne sont pas des
 * constats et sont refuses.
 */

import { autoValidationAdmin, estSuperAdmin } from "../governance/super-admin";
import { z } from "zod";
import { validationPermise, EXPLICATIONS, type RefusValidation } from "../governance/validation";

// ------------------------------------------------------------------ liste blanche

export const TYPES_CIBLE = ["TRONCON", "OUVRAGE"] as const;
export type TypeCible = (typeof TYPES_CIBLE)[number];

export const CHAMPS = ["etat", "revetement"] as const;
export type Champ = (typeof CHAMPS)[number];

export const TYPES_RELEVE = ["OBSERVATION", "DEFAUT", "INSPECTION", "PORTION"] as const;
export type TypeReleve = (typeof TYPES_RELEVE)[number];

/** Nom d'entite en base (`mises_a_jour_terrain.entityType`, `audit_logs.entityType`) pour chaque type de cible. */
export const ENTITE_DE_CIBLE: Record<TypeCible, "Troncon" | "Ouvrage"> = { TRONCON: "Troncon", OUVRAGE: "Ouvrage" };
export const CIBLE_DE_ENTITE: Record<string, TypeCible> = { Troncon: "TRONCON", Ouvrage: "OUVRAGE" };
/** Nom du modele en base pour chaque type de releve (`mises_a_jour_terrain.releveType`). */
export const RELEVE_DE_TYPE: Record<TypeReleve, "Observation" | "Defaut" | "Inspection" | "Portion"> = {
  OBSERVATION: "Observation", DEFAUT: "Defaut", INSPECTION: "Inspection", PORTION: "Portion",
};
export const TYPE_DE_RELEVE: Record<string, TypeReleve> = { Observation: "OBSERVATION", Defaut: "DEFAUT", Inspection: "INSPECTION", Portion: "PORTION" };

/**
 * Ce qu'un releve peut modifier. Pas de geometrie, pas d'identifiant, pas de code : seulement ce qu'un constat visuel peut
 * raisonnablement dire (l'etat, le revetement), et le revetement d'un troncon seulement.
 */
export const CHAMPS_PAR_CIBLE: Record<TypeCible, readonly Champ[]> = {
  TRONCON: ["etat", "revetement"],
  OUVRAGE: ["etat"],
};

/** Valeurs proposables. `NON_EVALUE` et `NON_RENSEIGNE` en sont ABSENTES : ce ne sont pas des constats. */
export const VALEURS_PAR_CHAMP: Record<Champ, readonly string[]> = {
  etat: ["BON", "MOYEN", "MAUVAIS", "CRITIQUE"],
  revetement: ["BITUME", "TERRE", "LATERITE", "PAVE"],
};

export const champAutorise = (cible: TypeCible, champ: string): champ is Champ =>
  (CHAMPS_PAR_CIBLE[cible] as readonly string[]).includes(champ);

export const valeurAutorisee = (champ: Champ, valeur: string): boolean => VALEURS_PAR_CHAMP[champ].includes(valeur);

/** Une portion ne decrit qu'un troncon. */
export const releveCompatible = (cible: TypeCible, releve: TypeReleve): boolean => !(releve === "PORTION" && cible === "OUVRAGE");

// ------------------------------------------------------------------ schema de la proposition (route ET synchronisation)

const identifiant = z.string().min(1).max(128);

const sansNul = (s: string) => !s.includes(String.fromCharCode(0));
const MESSAGE_NUL = { message: "Caractère nul interdit dans un texte." };

/** Texte libre borne. L'octet NUL est refuse (400) : PostgreSQL ne le stocke pas dans un `text` (revue F1, m6, 500 auparavant). */
export const texteLibre = (max: number) => z.string().max(max).refine(sansNul, MESSAGE_NUL);

/**
 * Corps d'une proposition, SANS la cle d'idempotence (que la route lit dans le corps et que la synchronisation lit dans
 * `operationId`). `.strict()` partout : un champ inconnu est refuse, jamais ignore (un telephone ne glisse pas `statut` ou `auteurId`).
 */
export const schemaProposition = z.object({
  cible: z.object({ type: z.enum(TYPES_CIBLE), id: identifiant }).strict(),
  champ: z.enum(CHAMPS),
  valeur: z.string().min(1).max(32),
  releve: z.object({ type: z.enum(TYPES_RELEVE), id: identifiant }).strict(),
  commentaire: z.string().trim().max(1000).refine(sansNul, MESSAGE_NUL).optional(),
}).strict().superRefine((p, ctx) => {
  if (!champAutorise(p.cible.type, p.champ)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["champ"], message: `Le champ « ${p.champ} » n'est pas modifiable sur un ${p.cible.type === "TRONCON" ? "tronçon" : "ouvrage"}.` });
  }
  if (!releveCompatible(p.cible.type, p.releve.type)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["releve", "type"], message: "Une portion ne décrit qu'un tronçon." });
  }
});

export type Proposition = z.infer<typeof schemaProposition>;

// ------------------------------------------------------------------ erreurs

/** Codes stables du contrat (section 5). Le texte peut changer ; le code, jamais. */
export type CodeErreurTerrain =
  | "PARAMETRES_INVALIDES"
  | "INTROUVABLE"
  | "RELEVE_NON_RATTACHE"
  | "RELEVE_NON_RETENU"
  | "RELEVE_PLUS_RETENU"
  | "CIBLE_SUPPRIMEE"
  | "OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION"
  | "MODULE_NON_AUTORISE"
  | "VALEUR_NON_AUTORISEE"
  | "DATE_DE_CONSTAT_FUTURE"
  | "OFFICIEL_PLUS_RECENT"
  | "MISE_A_JOUR_PLUS_RECENTE_VALIDEE"
  | "DEJA_PROPOSEE"
  | "CLE_REUTILISEE"
  | "OPERATION_NON_AUTORISEE"
  | "DECISION_CONCURRENTE"
  | RefusValidation;

/** Statut HTTP de chaque code. Un 403 ne se corrige pas en reessayant ; un 409 dit un etat ; un 422 dit un contenu. */
export const STATUT_HTTP: Record<CodeErreurTerrain, number> = {
  PARAMETRES_INVALIDES: 400,
  INTROUVABLE: 404,
  RELEVE_NON_RATTACHE: 422,
  RELEVE_NON_RETENU: 422,
  // A la VALIDATION : le releve ou la cible ont change depuis la proposition (409 : un etat, pas un contenu).
  RELEVE_PLUS_RETENU: 409,
  CIBLE_SUPPRIMEE: 409,
  OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION: 409,
  MODULE_NON_AUTORISE: 403,
  VALEUR_NON_AUTORISEE: 422,
  DATE_DE_CONSTAT_FUTURE: 422,
  OFFICIEL_PLUS_RECENT: 409,
  MISE_A_JOUR_PLUS_RECENTE_VALIDEE: 409,
  DEJA_PROPOSEE: 409,
  CLE_REUTILISEE: 409,
  OPERATION_NON_AUTORISEE: 409,
  DECISION_CONCURRENTE: 409,
  // Refus de gouvernance : memes motifs et memes statuts que `/v2/observations/:id/validate`, sauf le commentaire manquant,
  // qui est un probleme de contenu (422) et non d'etat.
  ENTITE_NON_VALIDABLE: 409,
  ROLE_INSUFFISANT: 403,
  AUTO_VALIDATION: 403,
  HORS_DELEGATION: 403,
  TRANSITION_INTERDITE: 409,
  COMMENTAIRE_REQUIS: 422,
};

export class ErreurTerrain extends Error {
  readonly status: number;
  constructor(
    readonly code: CodeErreurTerrain,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ErreurTerrain";
    this.status = STATUT_HTTP[code];
  }
}

/** Corps JSON d'une erreur, forme du contrat (section 7). */
export const corpsErreur = (e: ErreurTerrain): Record<string, unknown> => ({ error: e.message, code: e.code, ...e.details });

// ------------------------------------------------------------------ statut de validation d'un releve

/**
 * Statut de validation, dans le vocabulaire commun, d'un releve. `null` : le releve n'est pas passe par le circuit (une inspection
 * n'y est pas obligee). Une observation : PROPOSEE donne A_VALIDER, VALIDEE et CONVERTIE donnent VALIDE.
 */
export function validationDuReleve(type: TypeReleve, statutBrut: string | null): "A_VALIDER" | "VALIDE" | "REJETE" | "A_CORRIGER" | null {
  if (statutBrut === null) return null;
  if (type === "OBSERVATION") {
    switch (statutBrut) {
      case "PROPOSEE": return "A_VALIDER";
      case "VALIDEE":
      case "CONVERTIE": return "VALIDE";
      case "REJETEE": return "REJETE";
      default: return null; // BROUILLON : pas encore soumise
    }
  }
  return statutBrut === "A_VALIDER" || statutBrut === "VALIDE" || statutBrut === "REJETE" || statutBrut === "A_CORRIGER" ? statutBrut : null;
}

export interface EtatReleve {
  type: TypeReleve;
  /** Statut brut du modele (`StatutObservation`, `StatutValidation`...). */
  statutBrut: string | null;
  supprime: boolean;
  /** Une portion remplacee par une version plus recente est de l'historique. */
  remplace?: boolean;
}

/**
 * Un releve rejete, un brouillon, un releve supprime ou une portion remplacee ne sont JAMAIS le « dernier releve » : un rejet le
 * retire. Un releve A_CORRIGER reste visible (il existe, il est a reprendre), mais ne peut pas fonder une proposition.
 */
export function releveAffichable(r: EtatReleve): boolean {
  if (r.supprime || r.remplace) return false;
  if (r.type === "OBSERVATION" && (r.statutBrut === "BROUILLON" || r.statutBrut === null)) return false;
  return validationDuReleve(r.type, r.statutBrut) !== "REJETE";
}

export function releveProposable(r: EtatReleve): boolean {
  return releveAffichable(r) && validationDuReleve(r.type, r.statutBrut) !== "A_CORRIGER";
}

// ------------------------------------------------------------------ le releve d'origine, relu a la decision

/** Ce que l'on sait d'un releve au moment de decider : de quoi dire s'il fonde encore une mise a jour. */
export interface ReleveEtat {
  type: TypeReleve;
  statutBrut: string | null;
  supprime: boolean;
  remplace: boolean;
  tronconId: string | null;
  ouvrageId: string | null;
  chantierId: string | null;
  /** Portion : une portion importee ou decoupee n'est pas un releve de terrain. Observation : un lot de photos automatiques (G2) non plus. */
  deTerrain: boolean;
}

export type MotifReleve =
  | "RELEVE_INTROUVABLE" | "RELEVE_SUPPRIME" | "PORTION_REMPLACEE" | "RELEVE_REJETE" | "RELEVE_BROUILLON"
  | "RELEVE_A_CORRIGER" | "RELEVE_RATTACHE_AILLEURS" | "NON_ISSU_DU_TERRAIN";

export type DiagnosticReleve = { retenu: true } | { retenu: false; motif: MotifReleve; explication: string };

/** Un releve d'actif (ouvrage, chantier) ne decrit pas le troncon lui-meme. */
export function releveRattacheA(r: Pick<ReleveEtat, "tronconId" | "ouvrageId" | "chantierId">, cible: TypeCible, id: string): boolean {
  return cible === "TRONCON" ? r.tronconId === id && r.ouvrageId === null && r.chantierId === null : r.ouvrageId === id;
}

/**
 * LE RELEVE FONDE-T-IL ENCORE LA MISE A JOUR ?
 *
 * Le releve est controle a la PROPOSITION, mais il peut changer ensuite : rejete par un responsable, supprime, remplace, rattache a un
 * autre troncon. Sans cette relecture, une valeur officielle serait ecrite sur la foi d'un releve qu'un responsable a ecarte. La meme
 * regle gouverne la validation (409), la superposition (le constat ne s'affiche plus) et `perimee`.
 */
export function diagnosticReleve(r: ReleveEtat | null, cible: TypeCible, cibleId: string): DiagnosticReleve {
  const non = (motif: MotifReleve, explication: string): DiagnosticReleve => ({ retenu: false, motif, explication });
  if (r === null) return non("RELEVE_INTROUVABLE", "Le relevé d'origine n'existe plus.");
  if (r.supprime) return non("RELEVE_SUPPRIME", "Le relevé d'origine a été supprimé depuis la proposition.");
  if (r.remplace) return non("PORTION_REMPLACEE", "La portion d'origine a été remplacée par une version plus récente.");
  if (!r.deTerrain) {
    return non("NON_ISSU_DU_TERRAIN", r.type === "OBSERVATION"
      ? "Le relevé d'origine est un lot de photos automatiques, pas un constat."
      : "La portion d'origine n'est pas un relevé de terrain.");
  }
  const v = validationDuReleve(r.type, r.statutBrut);
  if (v === "REJETE") return non("RELEVE_REJETE", "Le relevé d'origine a été rejeté par un responsable depuis la proposition.");
  if (r.type === "OBSERVATION" && (r.statutBrut === "BROUILLON" || r.statutBrut === null)) return non("RELEVE_BROUILLON", "Le relevé d'origine est redevenu un brouillon.");
  if (v === "A_CORRIGER") return non("RELEVE_A_CORRIGER", "Le relevé d'origine a été renvoyé en correction.");
  if (!releveRattacheA(r, cible, cibleId)) return non("RELEVE_RATTACHE_AILLEURS", "Le relevé d'origine n'est plus rattaché à cette cible.");
  return { retenu: true };
}

// ------------------------------------------------------------------ dates

/** Au-dela, une date de constat est consideree comme dans le futur : l'horloge de l'appareil est fausse. */
export const TOLERANCE_FUTUR_MS = 24 * 3600 * 1000;

export const estDansLeFutur = (constateLe: Date, maintenant: Date): boolean =>
  constateLe.getTime() > maintenant.getTime() + TOLERANCE_FUTUR_MS;

/**
 * Rang d'un releve (revue F1, m1) : les dates PLAUSIBLES d'abord (les plus recentes en tete), puis celles qui depassent maintenant de plus
 * d'un jour. Un telephone dont l'horloge est en 2030 ne prend JAMAIS le rang d'un releve reellement passe (l'ancienne regle le classait
 * « comme maintenant », donc devant tous les autres). Il reste rendu, avec `dateFuture`, quand il n'y a rien d'autre. Meme ordre que le
 * SQL (`ordreDeClassement`).
 */
export const rangDeClassement = (constateLe: Date, maintenant: Date): { futur: boolean; t: number } => ({
  futur: estDansLeFutur(constateLe, maintenant), t: constateLe.getTime(),
});

/** Le premier par rang de classement, puis par identifiant (ordre total, donc stable). */
export function plusRecent<T extends { constateLe: Date; id: string }>(liste: readonly T[], maintenant: Date): T | null {
  let meilleur: T | null = null;
  for (const x of liste) {
    if (meilleur === null) { meilleur = x; continue; }
    const a = rangDeClassement(x.constateLe, maintenant);
    const b = rangDeClassement(meilleur.constateLe, maintenant);
    const devant = a.futur !== b.futur ? !a.futur : a.t > b.t || (a.t === b.t && x.id > meilleur.id);
    if (devant) meilleur = x;
  }
  return meilleur;
}

// ------------------------------------------------------------------ fraicheur : jamais d'ecrasement muet

export interface ConstatValideConnu {
  /** Une mise a jour VALIDE du meme champ de la meme cible. */
  miseAJourId: string;
  constateLe: Date;
}

export interface OfficielObserve {
  /** `valeurs_qualite.observedAt` d'une ligne OBSERVED sur ce champ (une inspection, ou une validation precedente). */
  observedAt: Date;
  source: string | null;
}

export type VerdictFraicheur =
  | { ok: true }
  | { ok: false; code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE" | "OFFICIEL_PLUS_RECENT"; explication: string; miseAJourId?: string; constateLe: Date };

/**
 * Confirmation d'un ecart (comparaison-echange) : elle ne couvre que la valeur officielle que le responsable a VUE. Si la valeur a encore change
 * entre le refus et le renvoi, la confirmation est perimee et le serveur refuse de nouveau avec la valeur courante : jamais d'ecrasement muet.
 */
export function confirmationCouvre(demande: { confirmerEcart?: boolean; valeurCouranteConfirmee?: string | null }, courante: string | null): boolean {
  return demande.confirmerEcart === true && demande.valeurCouranteConfirmee !== undefined && (demande.valeurCouranteConfirmee ?? "") === (courante ?? "");
}

/**
 * UNE PROPOSITION PLUS ANCIENNE QUE CE QUI EST DEJA OFFICIEL NE PEUT PAS SE VALIDER EN SILENCE.
 *
 * Sans cette garde, valider un vieux constat apres un plus recent reecrirait la colonne officielle avec une valeur perimee, sans que
 * personne ne le voie : l'ecrasement muet que le protocole de synchronisation refuse partout ailleurs. L'egalite de date est
 * refusee aussi : a la meme date, laquelle est la plus recente est indecidable, et trancher serait deviner.
 *
 * Deux sources de fraicheur, parce qu'il y a deux chemins vers l'officiel : une mise a jour deja validee, et une valeur constatee par
 * une inspection (qui ecrit la colonne immediatement, voir `inspections.service.ts`). Le plus specifique passe d'abord.
 */
export function verdictFraicheur(
  proposition: { constateLe: Date },
  valideeRecente: ConstatValideConnu | null,
  officielObserve: OfficielObserve | null,
): VerdictFraicheur {
  if (valideeRecente && valideeRecente.constateLe.getTime() >= proposition.constateLe.getTime()) {
    return {
      ok: false, code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE", miseAJourId: valideeRecente.miseAJourId, constateLe: valideeRecente.constateLe,
      explication: "Une mise à jour validée du même champ repose sur un constat de même date ou plus récent. Valider celle-ci écraserait une valeur plus récente : rejetez-la avec un motif, ou constatez à nouveau.",
    };
  }
  if (officielObserve && officielObserve.observedAt.getTime() >= proposition.constateLe.getTime()) {
    return {
      ok: false, code: "OFFICIEL_PLUS_RECENT", constateLe: officielObserve.observedAt,
      explication: "La valeur officielle repose déjà sur un constat de même date ou plus récent (une inspection par exemple). Valider celle-ci écraserait une valeur plus récente : rejetez-la avec un motif, ou constatez à nouveau.",
    };
  }
  return { ok: true };
}

/**
 * Une inspection ECRIT l'etat avec `observedAt = dateInspection`. La proposition issue de CETTE meme inspection a la meme date de constat :
 * l'egalite la refusait (revue F1, m5), alors que le contrat dit qu'une inspection peut fonder une proposition. La trace laissee par
 * l'inspection elle-meme n'est donc pas une valeur plus recente que sa propre proposition.
 */
export function officielHorsReleve(officiel: OfficielObserve | null, releve: TypeReleve, constateLe: Date): OfficielObserve | null {
  if (officiel && releve === "INSPECTION" && officiel.source === "INSPECTION_TERRAIN" && officiel.observedAt.getTime() === constateLe.getTime()) return null;
  return officiel;
}

// ------------------------------------------------------------------ superposition : quel constat s'affiche

export interface PropositionAffichable {
  id: string;
  valeur: string;
  constateLe: Date;
  creeLe: Date;
  /** Nature du releve d'origine : une inspection ne se perime pas par sa propre trace (`officielHorsReleve`). */
  releve: TypeReleve;
}

/**
 * Parmi les propositions A_VALIDER d'un meme champ d'une meme cible, celle qui s'affiche comme « constate » : la plus recente par date
 * de constat (egalite : la plus recemment creee, puis l'identifiant, pour un ordre total). Les autres restent listees, comptees.
 *
 * Une proposition PERIMEE (un constat valide ou officiel de meme date ou plus recent existe) ne s'affiche jamais : afficher un vieux
 * constat par-dessus une valeur plus recente serait afficher du faux. Elle reste dans la liste des propositions, marquee `perimee`.
 */
export function choisirConstatAffiche<T extends PropositionAffichable>(
  propositions: readonly T[],
  fraicheur: { valideeRecente: ConstatValideConnu | null; officielObserve: OfficielObserve | null },
): { affiche: T | null; autres: number; perimees: number } {
  // Meme regle qu'a la proposition et a la validation.
  const vivantes = propositions.filter((p) => verdictFraicheur(p, fraicheur.valideeRecente, officielHorsReleve(fraicheur.officielObserve, p.releve, p.constateLe)).ok);
  const trie = [...vivantes].sort((a, b) =>
    b.constateLe.getTime() - a.constateLe.getTime()
    || b.creeLe.getTime() - a.creeLe.getTime()
    || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return { affiche: trie[0] ?? null, autres: Math.max(0, trie.length - 1), perimees: propositions.length - vivantes.length };
}

// ------------------------------------------------------------------ decision : la regle de gouvernance, plus celle du releve d'origine

export interface DemandeDecision {
  cible: TypeCible;
  statutActuel: string;
  auteurId: string;
  /** Auteur du releve d'origine : il ne decide pas non plus ce qui repose sur son propre releve. */
  releveAuteurId: string;
  decideurId: string;
  decideurRole: string;
  decision: "VALIDE" | "REJETE";
  commentaire?: string | null;
  delegation?: { permis: boolean };
}

export type VerdictDecision =
  | { permis: true; autoValidationAdmin?: true; delegationLeveeAdmin?: true }
  | { permis: false; motif: RefusValidation; explication: string };

/**
 * Decide si une personne peut trancher cette proposition. S'appuie sur `governance/validation.ts` (regle unique, jamais recopiee) et
 * y ajoute UNE regle propre a ce lot : l'auteur du releve d'origine ne decide pas non plus (sauf un ADMIN, decision du 15/12/2026). Sinon un gestionnaire qui releve, puis
 * fait proposer la mise a jour par un collegue, la validerait lui-meme : la separation des taches n'existerait que sur le papier.
 *
 * Le verdict d'auto-validation (releve) est rendu au meme rang que celui de la regle commune : avant la delegation et avant l'etat,
 * pour que le motif designe la VRAIE cause (voir `validationPermise`).
 */
export function verdictDecision(d: DemandeDecision): VerdictDecision {
  const entite = ENTITE_DE_CIBLE[d.cible];
  // Premier passage, sans la delegation : on veut connaitre le role et l'auto-validation d'abord.
  const commun = validationPermise({
    entityType: entite, statutActuel: d.statutActuel, auteurId: d.auteurId, validateurId: d.decideurId, validateurRole: d.decideurRole,
    decision: d.decision, commentaire: d.commentaire, delegation: d.delegation,
  });
  if (!commun.permis) return { permis: false, motif: commun.motif, explication: EXPLICATIONS[commun.motif] };
  // ADMIN SUPER-UTILISATEUR (decision du 15/12/2026, governance/super-admin.ts) : un ADMIN tranche aussi ce qui repose sur son
  // propre releve. Inchange pour tout autre role.
  if (d.releveAuteurId === d.decideurId && !estSuperAdmin(d.decideurRole)) {
    return { permis: false, motif: "AUTO_VALIDATION", explication: "Une mise à jour ne peut pas être tranchée par l'auteur du relevé sur lequel elle repose." };
  }
  const auto = autoValidationAdmin(d.decideurRole, d.decideurId, [d.auteurId, d.releveAuteurId]);
  return {
    permis: true,
    ...(auto ? { autoValidationAdmin: true as const } : {}),
    ...(commun.delegationLeveeAdmin ? { delegationLeveeAdmin: true as const } : {}),
  };
}

/** Message destine a un agent, pour un refus de gouvernance. */
export function erreurDeVerdict(v: Extract<VerdictDecision, { permis: false }>, statut: string): ErreurTerrain {
  return new ErreurTerrain(v.motif, v.explication, { motif: v.motif, explication: v.explication, statut });
}

// ------------------------------------------------------------------ pagination

export interface CurseurDate { t: string; id: string }

export function encoderCurseurDate(c: CurseurDate): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

/** `null` si le curseur est mal forme : un curseur forge est refuse (400), jamais interprete. */
export function decoderCurseurDate(texte: string): CurseurDate | null {
  try {
    if (texte.length > 256) return null;
    const v = JSON.parse(Buffer.from(texte, "base64url").toString("utf8")) as unknown;
    if (typeof v !== "object" || v === null) return null;
    const { t, id } = v as Record<string, unknown>;
    if (typeof t !== "string" || typeof id !== "string" || id.length === 0 || id.length > 128) return null;
    if (Number.isNaN(new Date(t).getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(t)) return null;
    return { t, id };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ emprise et fenetre

export interface Emprise { ouest: number; sud: number; est: number; nord: number }

/** Etendue maximale d'une emprise, en degres, de chaque cote : borne le volume lu par une requete de carte. */
export const ETENDUE_MAX_DEGRES = 12;

export function lireEmprise(texte: string): Emprise | null {
  const morceaux = texte.split(",");
  if (morceaux.length !== 4) return null;
  const nombres = morceaux.map((m) => (m.trim() === "" ? NaN : Number(m)));
  if (nombres.some((n) => !Number.isFinite(n))) return null;
  const [ouest, sud, est, nord] = nombres;
  if (ouest < -180 || est > 180 || sud < -90 || nord > 90) return null;
  if (!(ouest < est) || !(sud < nord)) return null;
  if (est - ouest > ETENDUE_MAX_DEGRES || nord - sud > ETENDUE_MAX_DEGRES) return null;
  return { ouest, sud, est, nord };
}

export const FENETRE_DEFAUT_JOURS = 30;
export const FENETRE_MAX_JOURS = 366;

/** Fenetre `depuis` : defaut 30 jours, plafonnee a 366. `null` si l'instant est invalide ou posterieur a maintenant. */
export function lireDepuis(texte: string | undefined, maintenant: Date): Date | null {
  if (texte === undefined) return new Date(maintenant.getTime() - FENETRE_DEFAUT_JOURS * 86_400_000);
  if (!/^\d{4}-\d{2}-\d{2}(T|$)/.test(texte)) return null;
  const d = new Date(texte);
  if (Number.isNaN(d.getTime()) || d.getTime() > maintenant.getTime()) return null;
  const plancher = maintenant.getTime() - FENETRE_MAX_JOURS * 86_400_000;
  return new Date(Math.max(d.getTime(), plancher));
}
