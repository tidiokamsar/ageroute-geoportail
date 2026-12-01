import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { appliquerPortionSync, refusDefinitif } from "./portions.sync";
import { deriveGeomFromTroncon, deriveGeomFromTronconAbscisse, setPointGeom, synchroniserGeomObservation } from "../lib/geo";
import { logAuditTransactionnelle } from "../utils/audit";
import { preparerDefautSync, type PreparationDefautSync } from "./defauts.sync";
import { preparerPayloadObservationSync, estRoleCollecte, schemaCapture, schemaRattachement } from "./observation-sync-payload";
import { arbitrageEnregistre, arbitrerRattachement, champsArbitresModifies, type Arbitrage } from "../terrain-direct/rattachement";
import { ecrireEmprise } from "./defauts.emprise";
import { decider, delaiAvantReessai, type Decision, type OperationEntrante } from "./sync";
import { ecrireSessionRoulage, preparerSessionRoulage, type PreparationSession } from "../roulage/session.service";
import { proposer } from "../terrain/mises-a-jour.service";
import { ErreurTerrain, schemaProposition } from "../terrain/regles";

/**
 * Application des operations remontees du terrain.
 *
 * La DECISION vit dans `sync.ts` et se teste sans base. Ce fichier-ci ne fait que
 * l'executer : lire l'etat, appeler `decider`, ecrire ce qu'elle dit. La separation
 * n'est pas cosmetique — c'est elle qui rend les six cas de la section 15 verifiables.
 *
 * TYPES ET OPERATIONS PRIS EN CHARGE
 *
 * Observation garde son cycle actuel. Defaut accepte CREATE hors ligne : sa validation
 * et ses transitions d'etat passent par les routes metier dediees. Le payload de
 * creation est valide et projete par `defauts.sync.ts`; aucun statut ni auteur fourni
 * par le telephone n'est applique.
 */

/** Types que `push` sait appliquer. La liste grandira avec les services. */
export const TYPES_ACCEPTES = new Set(["Observation", "Defaut", "Portion", "SessionRoulage", "MiseAJourTerrain"]);

/** Operations actuellement prises en charge par type, exposees aux clients terrain. */
export const OPERATIONS_ACCEPTEES: Record<string, readonly string[]> = {
  Observation: ["CREATE", "UPDATE", "DELETE"],
  Defaut: ["CREATE"],
  // CREATE seul, comme Defaut. Le decoupage, la fusion et la requalification passent par
  // les routes metier : ce sont des arbitrages sur l'etat du reseau, et les faire arriver
  // d'une file hors ligne demanderait de resoudre les conflits de bornes a l'aveugle.
  Portion: ["CREATE"],
  // Une session de roulage (paragraphe 7.13) arrive EN UNE OPERATION : trace, marqueurs, evenements
  // lineaires. CREATE seul : une session terminee ne se modifie pas, elle se rejoue a l'identique.
  SessionRoulage: ["CREATE"],
  // Une PROPOSITION de mise a jour depuis un releve (lot F1) : CREATE seul. Valider et rejeter sont des decisions EN LIGNE d'un responsable.
  // Elle n'ecrit aucune colonne officielle : superposition d'affichage (docs/terrain/CONTRAT-DERNIER-RELEVE.md, section 6).
  MiseAJourTerrain: ["CREATE"],
};

export interface ResultatOperation {
  operationId: string;
  statut: "SYNCHRONISE" | "REJOUEE" | "CONFLIT" | "REJETE";
  entityId?: string;
  version?: number;
  motif?: string;
  /** Present sur un conflit : la ligne a arbitrer. */
  conflitId?: string;
  /** Present sur un rejet temporaire : quand reessayer. */
  reessayerDansMs?: number;
  /** Present sur un refus de droits (`DROITS_MODIFIES`) : ce qui a ete refuse (`MODULE_RETIRE`, `HORS_PERIMETRE`, `REGION_INCONNUE`). */
  cause?: string;
  /**
   * Present (et vrai) sur un refus de droits : le refus est definitif POUR CES DROITS. Le client ne le rejoue pas
   * tout seul ; il le met en quarantaine et ne le renvoie que sur action explicite apres un changement de droits.
   */
  definitif?: boolean;
  /**
   * Present a la CREATION d'une observation qui portait un rattachement local (lot G1) : ce que le serveur a decide. `tronconId` est
   * le troncon ENREGISTRE (`null` : non rattachee) ; `ecart` dit qu'il differe de celui que le telephone proposait.
   */
  rattachement?: { decision: string; tronconId: string | null; ecart: boolean; motif: string | null };
}

/**
 * REFUS DE DROITS, distinct d'un refus de DONNEE (`PAYLOAD_INVALIDE`, `REFERENCE_INCONNUE`, `TYPE_NON_SUPPORTE`...).
 *
 * Un refus de donnee dit que l'operation est mal formee ; un refus de droits dit que l'AGENT n'a plus (ou n'a
 * jamais eu) le droit de la faire : module retire, region sortie du perimetre. La reponse n'est pas la meme pour
 * l'agent (il doit demander un acces, pas corriger sa saisie) ni pour l'administrateur qui relit `operations_sync`.
 *
 * Forme stockee dans `operations_sync.derniereErreur` : `DROITS_MODIFIES:<cause>`, comme `REFERENCE_INCONNUE:<champ>`.
 * Forme rendue au client : `motif: "DROITS_MODIFIES"` et `cause` a part, pour que le motif reste stable.
 */
export const MOTIF_DROITS_MODIFIES = "DROITS_MODIFIES";

/** Motifs de la famille « droits ». `MISSION_NON_AUTORISEE` garde son motif historique (contrat de la collecte de roulage). */
export function estRefusDeDroits(motif: string | null | undefined): boolean {
  if (!motif) return false;
  return motif === MOTIF_DROITS_MODIFIES || motif.startsWith(`${MOTIF_DROITS_MODIFIES}:`) || motif === "MISSION_NON_AUTORISEE";
}

/** Controle de droits evalue PAR OPERATION, apres l'idempotence : `null` = permis, sinon la cause du refus. */
export interface OptionsAppliquer {
  controleDroits?: () => Promise<{ cause: string } | null>;
  /**
   * Faux : un refus de droits est RENDU au client (meme motif, meme cause) mais n'ecrit aucune ligne `operations_sync`
   * (budget de traces epuise, voir `creerBudgetTraces`). Absent ou vrai : le refus est trace, comme avant.
   */
  tracerRefusDroits?: boolean;
}

/**
 * PLAFOND DE REFUS DE DROITS TRACES PAR APPEL DE `push` (D9, point 4). PROVISOIRE : 20, sans mesure de production.
 *
 * LE DEFAUT : un compte dont le module de collecte est retire, ou dont le perimetre a change, ecrivait UNE ligne
 * `operations_sync` par operation refusee, soit 100 lignes par appel (le plafond d'un lot), et un appel peut etre
 * repete a volonte avec des identifiants d'operation neufs : un canal d'ecriture dans la base ouvert a un compte
 * qui n'a justement plus de droits. 20 lignes par appel suffisent a un administrateur pour comprendre l'incident
 * (quel compte, quel appareil, quelle cause, a quelle heure) ; les autres refus sont rendus au client avec le meme
 * motif et la meme cause, comptes dans `refusNonTraces`, mais sans trace durable. Rien n'est perdu pour l'agent : un
 * refus de droits est definitif pour ces droits et ne contient que des operations a renvoyer apres leur retablissement.
 *
 * Ce que cela change pour le client : rien (`definitif: true` partout). Ce que cela change pour l'administrateur : le
 * nombre de lignes de `operations_sync` n'est plus le nombre d'operations refusees ; `refusNonTraces` dans la
 * reponse, et le compteur `refusDroits`, disent l'ecart.
 */
export const REFUS_DROITS_TRACES_MAX_PAR_LOT = 20;

/**
 * Budget de traces d'un appel de `push`. `peutTracer()` avant chaque operation, `compter(resultat, avaitTrace)` apres :
 * seuls les resultats `REJETE DROITS_MODIFIES` consomment le budget (un rejeu, un conflit, un refus de donnee ne
 * creent pas de ligne de refus de droits).
 */
export function creerBudgetTraces(plafond: number = REFUS_DROITS_TRACES_MAX_PAR_LOT) {
  let traces = 0;
  let nonTraces = 0;
  return {
    peutTracer: () => traces < plafond,
    compter(resultat: { statut: string; motif?: string }, avaitTrace: boolean) {
      if (resultat.statut !== "REJETE" || resultat.motif !== MOTIF_DROITS_MODIFIES) return;
      if (avaitTrace) traces++; else nonTraces++;
    },
    get refusNonTraces() { return nonTraces; },
  };
}

function resultatDroits(operationId: string, cause: string): ResultatOperation {
  return { operationId, statut: "REJETE", motif: MOTIF_DROITS_MODIFIES, cause, definitif: true };
}

/** Version courante, tombstone compris : un CREATE ne doit pas reutiliser un id archive. */
async function versionEntite(entityType: string, entityId: string): Promise<number | null> {
  if (entityType === "Observation") {
    const observation = await prisma.observation.findUnique({ where: { id: entityId }, select: { version: true } });
    return observation?.version ?? null;
  }
  /**
   * PORTION N'A PAS DE COLONNE `version`, ET C'EST TRAITE EXPLICITEMENT.
   *
   * Sans ce branchement, une operation Portion tombait dans la requete `defaut` ci-dessous
   * et rendait `null` parce qu'aucun defaut ne porte cet identifiant. La reponse etait
   * juste PAR ACCIDENT, et fausse dans un cas : si un defaut portait le meme identifiant
   * client — les deux sont generes par l'appareil — `decider` aurait lu la version d'une
   * autre entite et traite le CREATE comme un rejeu.
   *
   * Une portion ne se concurrence pas par version : son idempotence vient de
   * `clientOperationId`, unique en base, et ses transitions passent par les routes metier.
   */
  if (entityType === "Portion") return null;
  // Meme raison : une session n'a pas de version, son idempotence vient de `clientOperationId` (unique
  // en base) et de l'identifiant de session, controle avant `decider` dans `appliquer`.
  if (entityType === "SessionRoulage") return null;
  // Une proposition n'a pas de version : son idempotence vient de `clientOperationId` (unique en base). Une proposition qui existe deja sous
  // CET identifiant et une operation NEUVE est un conflit (deux appareils, meme identifiant), comme pour les autres CREATE.
  if (entityType === "MiseAJourTerrain") {
    const m = await prisma.miseAJourTerrain.findUnique({ where: { id: entityId }, select: { id: true } });
    return m ? 1 : null;
  }

  const defaut = await prisma.defaut.findUnique({ where: { id: entityId }, select: { version: true } });
  return defaut?.version ?? null;
}

/**
 * Un refus enregistre peut-il etre reevalue quand le telephone renvoie la meme operation ?
 *
 * OUI pour ce qui peut changer sans que l'operation change : la modification d'une entite qui
 * n'existe pas ENCORE (elle a pu arriver avant sa creation, ordre inverse d'un lot ou de deux
 * appareils), et un refus de portion que `refusDefinitif` ne declare pas definitif.
 *
 * NON pour tout le reste : un payload invalide, une operation non supportee ou une mission non
 * autorisee ne changeront pas en reessayant. Les rendre tels quels evite une reevaluation inutile.
 *
 * POURQUOI CETTE DISTINCTION EXISTE : sans elle, toute operation refusee etait rendue
 * `REJOUEE` au second envoi, c'est-a-dire comme un SUCCES. Le telephone la retirait de sa file
 * et la saisie etait perdue pour de bon, sans erreur nulle part (banc `sync.integration.mts`, A7.4).
 */
export function rejetRetentable(entityType: string, motif: string | null): boolean {
  if (motif === "ENTITE_INTROUVABLE") return true;
  // Une reference inconnue peut arriver plus tard (vocabulaire ajoute, observation de la meme file en retard).
  if (motif !== null && motif.startsWith("REFERENCE_INCONNUE")) return true;
  // Un refus de droits peut etre leve par un changement de droits : un renvoi EXPLICITE est reevalue (le client ne
  // renvoie pas de lui-meme, voir `definitif`). Le contenu n'est pas conserve ; l'operation arrive de nouveau.
  if (motif !== null && (motif === MOTIF_DROITS_MODIFIES || motif.startsWith(`${MOTIF_DROITS_MODIFIES}:`))) return true;
  // Un releve que le responsable peut encore rattacher : le refus est reevalue quand le telephone renvoie la meme operation.
  if (entityType === "MiseAJourTerrain" && motif === "MISE_A_JOUR_REFUSEE:RELEVE_NON_RATTACHE") return true;
  return entityType === "Portion" && motif !== null && !refusDefinitif(motif);
}

/**
 * Ce que l'on rend pour une operation DEJA enregistree, ou null si elle doit etre reevaluee.
 *
 * LE RESULTAT PRECEDENT EST RENDU FIDELEMENT. Un succes reste `REJOUEE`. Un conflit reste un
 * conflit, avec le meme identifiant : le renvoyer comme un succes ferait croire au telephone que
 * sa version a ete retenue alors qu'un responsable doit encore trancher. Un refus definitif reste
 * un refus, avec son motif.
 */
async function resultatPrecedent(
  operationId: string,
  trace: { entityId: string; entityType: string; statut: string; derniereErreur: string | null; operation: string; userId: string },
): Promise<ResultatOperation | null> {
  switch (trace.statut) {
    case "CONFLIT": {
      const conflit = await prisma.conflitSync.findFirst({ where: { operationId }, select: { id: true }, orderBy: { createdAt: "asc" } });
      return { operationId, statut: "CONFLIT", motif: trace.derniereErreur ?? undefined, conflitId: conflit?.id };
    }
    case "REJETE":
      if (rejetRetentable(trace.entityType, trace.derniereErreur)) return null;
      return { operationId, statut: "REJETE", motif: trace.derniereErreur ?? "REJET_ANTERIEUR" };
    default: {
      const resultat: ResultatOperation = { operationId, statut: "REJOUEE", entityId: trace.entityId };
      /**
       * LE REJEU REND L'ARBITRAGE (lot G1, revue m2). La reponse d'une creation peut se perdre en zone blanche : au renvoi, l'appareil
       * recevait `REJOUEE` sans la decision du serveur, et l'ecart n'etait jamais montre a l'agent. On relit ce qui a ete ENREGISTRE a
       * la creation (rien n'est rejoue), pour la seule creation d'une observation, et seulement si elle est bien celle de ce compte.
       */
      if (trace.entityType === "Observation" && trace.operation === "CREATE" && trace.statut === "SYNCHRONISE") {
        const o = await prisma.observation.findUnique({ where: { id: trace.entityId }, select: { agentId: true, rattachementOrigine: true, rattachementDetail: true } });
        const rattachement = o && o.agentId === trace.userId && o.rattachementOrigine !== null ? arbitrageEnregistre(o.rattachementDetail) : null;
        if (rattachement) resultat.rattachement = rattachement;
      }
      return resultat;
    }
  }
}

/**
 * Applique une operation, en absorbant la course entre deux envois simultanes de la meme operation.
 *
 * Deux requetes qui portent la meme operation (reponse perdue puis renvoi, deux appareils du meme
 * agent) peuvent lire « pas encore traitee » toutes les deux. L'unicite en base, cle d'idempotence
 * ou identifiant de l'entite, empeche le doublon, mais la perdante echouait en erreur et FAISAIT
 * ECHOUER TOUT SON LOT. On reessaie donc UNE fois : la seconde lecture voit le travail de la
 * premiere et rend REJOUEE, ou CONFLIT si deux operations distinctes visaient la meme entite.
 */
export async function appliquer(
  op: OperationEntrante,
  contexte: { appareilId: string; userId: string },
  options: OptionsAppliquer = {},
): Promise<ResultatOperation> {
  try {
    return await appliquerUneFois(op, contexte, options);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return appliquerUneFois(op, contexte, options);
    }
    const champ = champReferenceInconnue(err);
    if (champ !== undefined) return rejeterReferenceInconnue(op, contexte, champ);
    throw err;
  }
}

/**
 * Une operation qui nomme une reference que la base ne connait pas : un vocabulaire absent du
 * referentiel (revetement, etat, praticabilite), un troncon, une mission ou une observation qui n'existent
 * pas (ENCORE). Prisma rend P2003 (ou P2010 / 23503 en SQL brut). Renvoie le nom du champ, ou `undefined`
 * si l'erreur n'est pas de cette famille.
 */
export function champReferenceInconnue(err: unknown): string | undefined {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return undefined;
  const sql = err.code === "P2010" && (err.meta as { code?: string } | undefined)?.code === "23503";
  if (err.code !== "P2003" && !sql) return undefined;
  const contrainte = String((err.meta as { field_name?: string; constraint?: string } | undefined)?.field_name ?? "");
  // `portions_revetement_fkey (index)` -> `revetement` ; `observations_tronconId_fkey` -> `tronconId`.
  return /^[a-z_]+?_([A-Za-z]+)_fkey/.exec(contrainte)?.[1] ?? "";
}

/**
 * LE REFUS PLUTOT QUE LA PANNE. Avant, une reference inconnue faisait repondre 500 a tout le lot : la
 * requete n'enregistrait rien, les operations suivantes n'etaient pas traitees, et le telephone reessayait
 * a l'identique. L'operation est maintenant REFUSEE avec son motif, tracee, et RETENTABLE (la reference peut
 * arriver plus tard : un vocabulaire ajoute au referentiel, l'observation d'une file arrivee dans le desordre).
 * La transaction a ete annulee par la base : la trace s'ecrit donc HORS de celle-ci, sans payload.
 */
async function rejeterReferenceInconnue(
  op: OperationEntrante,
  contexte: { appareilId: string; userId: string },
  champ: string,
): Promise<ResultatOperation> {
  const motif = champ ? `REFERENCE_INCONNUE:${champ}` : "REFERENCE_INCONNUE";
  const donnees = {
    appareilId: contexte.appareilId, entityId: op.entityId, operation: op.operation,
    payload: { redacted: true } as never, baseVersion: op.baseVersion ?? null,
    statut: "REJETE" as never, derniereErreur: motif, traiteeA: new Date(),
  };
  await prisma.operationSync.upsert({
    where: { operationId: op.operationId },
    create: { operationId: op.operationId, userId: contexte.userId, entityType: op.entityType, ...donnees },
    update: { ...donnees, tentatives: { increment: 1 } },
  });
  return { operationId: op.operationId, statut: "REJETE", motif, reessayerDansMs: delaiAvantReessai(3) };
}

/**
 * Ecrit (ou met a jour) la ligne `operations_sync` d'un refus de droits. Le contenu de l'operation n'est PAS conserve
 * (`payload` caviarde) : une operation refusee n'a pas a laisser sa donnee dans la base, seulement ce qu'il faut pour
 * comprendre le refus (type, entite, operation, appareil, compte, motif, nombre d'essais).
 */
async function tracerRefusDroits(
  op: OperationEntrante,
  contexte: { appareilId: string; userId: string },
  cause: string,
): Promise<ResultatOperation> {
  const donnees = {
    appareilId: contexte.appareilId, entityId: op.entityId, operation: op.operation,
    payload: { redacted: true } as never, baseVersion: op.baseVersion ?? null,
    statut: "REJETE" as never, derniereErreur: `${MOTIF_DROITS_MODIFIES}:${cause}`, traiteeA: new Date(),
  };
  await prisma.operationSync.upsert({
    where: { operationId: op.operationId },
    create: { operationId: op.operationId, userId: contexte.userId, entityType: op.entityType, ...donnees },
    update: { ...donnees, tentatives: { increment: 1 } },
  });
  return resultatDroits(op.operationId, cause);
}

/**
 * Refuse une operation pour une raison de DROITS decidee en amont de `appliquer` (aujourd'hui : le module de collecte
 * retire a un compte, evalue une fois pour tout le lot). Memes regles que `appliquer` : une operation deja appliquee ou
 * en conflit rend son resultat precedent ; celle d'un autre compte n'est pas lue ; un refus de droits anterieur est mis
 * a jour, pas duplique.
 */
export async function refuserPourDroits(
  op: OperationEntrante,
  contexte: { appareilId: string; userId: string },
  cause: string,
  options: { tracer?: boolean } = {},
): Promise<ResultatOperation> {
  // Un type d'entite inconnu n'est PAS un refus de droits : c'est un refus de donnee, rendu comme `appliquer` le rend, SANS
  // ecriture. Sans cette garde, le `entityType` libre du client (64 caracteres, balises comprises) etait persiste dans
  // `operations_sync` par ce chemin (D9, point 4).
  if (!TYPES_ACCEPTES.has(op.entityType)) {
    return { operationId: op.operationId, statut: "REJETE", motif: `TYPE_NON_SUPPORTE:${op.entityType}` };
  }
  const faire = async (): Promise<ResultatOperation> => {
    const dejaTraitee = await prisma.operationSync.findUnique({
      where: { operationId: op.operationId },
      select: { entityId: true, entityType: true, statut: true, userId: true, derniereErreur: true, operation: true },
    });
    if (dejaTraitee) {
      if (dejaTraitee.userId !== contexte.userId) {
        return { operationId: op.operationId, statut: "REJETE", motif: "OPERATION_NON_AUTORISEE" };
      }
      const precedent = await resultatPrecedent(op.operationId, dejaTraitee);
      if (precedent) return precedent;
    }
    // Budget de traces epuise : le meme refus est rendu, sans ligne durable.
    if (options.tracer === false) return resultatDroits(op.operationId, cause);
    return tracerRefusDroits(op, contexte, cause);
  };
  try {
    return await faire();
  } catch (err) {
    // Course entre deux envois du meme refus : la seconde lecture voit la ligne de la premiere.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return faire();
    throw err;
  }
}

/**
 * Applique une operation, ou enregistre pourquoi elle ne l'a pas ete.
 *
 * TOUT SE JOUE DANS UNE SEULE TRANSACTION
 *
 * L'ecriture metier, la trace de l'operation et, le cas echeant, le conflit. Les
 * separer laisserait exister un etat ou l'entite est modifiee sans que l'operation
 * soit marquee traitee : le client reessaierait, et l'idempotence ne jouerait pas
 * puisque rien n'aurait ete enregistre. Le doublon reviendrait par la porte que ce
 * protocole est cense fermer.
 */
async function appliquerUneFois(
  op: OperationEntrante,
  contexte: { appareilId: string; userId: string },
  options: OptionsAppliquer = {},
): Promise<ResultatOperation> {
  if (!TYPES_ACCEPTES.has(op.entityType)) {
    return { operationId: op.operationId, statut: "REJETE", motif: `TYPE_NON_SUPPORTE:${op.entityType}` };
  }

  const dejaTraitee = await prisma.operationSync.findUnique({
    where: { operationId: op.operationId },
    select: { entityId: true, entityType: true, statut: true, userId: true, derniereErreur: true, operation: true },
  });

  // Rejeu : on ne touche a rien et on rend ce qui avait ete decide la premiere fois.
  if (dejaTraitee) {
    // operationId est unique globalement, mais le resultat appartient au compte qui
    // l'a initialement soumis. Une cle connue ne doit pas devenir un oracle d'IDs.
    if (dejaTraitee.userId !== contexte.userId) {
      return { operationId: op.operationId, statut: "REJETE", motif: "OPERATION_NON_AUTORISEE" };
    }
    const precedent = await resultatPrecedent(op.operationId, dejaTraitee);
    if (precedent) return precedent;
    // Sinon : un refus TEMPORAIRE. L'operation est reevaluee ci-dessous, et sa ligne de trace
    // est mise a jour (voir `trace`) au lieu d'etre recreee.
  }

  /**
   * LES DROITS, APRES L'IDEMPOTENCE ET AVANT TOUT TRAVAIL.
   *
   * L'ordre est la regle. Une operation deja appliquee puis rejouee apres un changement de perimetre doit rendre
   * son resultat precedent (ci-dessus), pas un refus qui ferait croire au telephone qu'elle n'a pas ete retenue.
   * Une operation neuve, ou un refus de droits renvoye, est jugee sur les droits d'AUJOURD'HUI.
   */
  if (options.controleDroits) {
    const refus = await options.controleDroits();
    if (refus) {
      return options.tracerRefusDroits === false ? resultatDroits(op.operationId, refus.cause) : tracerRefusDroits(op, contexte, refus.cause);
    }
  }

  if (!(OPERATIONS_ACCEPTEES[op.entityType] ?? []).includes(op.operation)) {
    const motif = `OPERATION_NON_SUPPORTEE:${op.entityType}:${op.operation}`;
    await prisma.operationSync.create({
      data: {
        operationId: op.operationId,
        appareilId: contexte.appareilId,
        userId: contexte.userId,
        entityType: op.entityType,
        entityId: op.entityId,
        operation: op.operation,
        payload: { redacted: true } as never,
        baseVersion: op.baseVersion ?? null,
        statut: "REJETE",
        derniereErreur: motif,
        traiteeA: new Date(),
      },
    });
    return { operationId: op.operationId, statut: "REJETE", motif };
  }

  if (op.entityType === "Observation") {
    const preparation = preparerPayloadObservationSync(op.operation, op.payload);
    if (!preparation.ok) {
      const motif = "PAYLOAD_INVALIDE:Observation";
      await prisma.operationSync.create({
        data: {
          operationId: op.operationId,
          appareilId: contexte.appareilId,
          userId: contexte.userId,
          entityType: op.entityType,
          entityId: op.entityId,
          operation: op.operation,
          payload: { redacted: true },
          baseVersion: op.baseVersion ?? null,
          statut: "REJETE",
          derniereErreur: motif,
          traiteeA: new Date(),
        },
      });
      return { operationId: op.operationId, statut: "REJETE", motif };
    }
    op = { ...op, payload: preparation.payload };
  }

  if (op.entityType === "Defaut" && op.operation === "CREATE") {
    // Le même identifiant peut avoir été traité par POST /defauts avant que le client
    // n'apprenne le résultat. Le retrouve via la clé métier et alimente aussi le journal
    // de sync, au lieu de produire un conflit avec l'objet qui vient d'être créé.
    const creeParLaMemeOperation = await prisma.defaut.findUnique({
      where: { clientOperationId: op.operationId },
      select: { id: true, version: true, constateParId: true },
    });
    if (creeParLaMemeOperation) {
      if (creeParLaMemeOperation.constateParId !== contexte.userId) {
        return { operationId: op.operationId, statut: "REJETE", motif: "OPERATION_NON_AUTORISEE" };
      }
      await prisma.operationSync.create({
        data: {
          operationId: op.operationId,
          appareilId: contexte.appareilId,
          userId: contexte.userId,
          entityType: op.entityType,
          entityId: creeParLaMemeOperation.id,
          operation: op.operation,
          payload: op.payload as never,
          baseVersion: op.baseVersion ?? null,
          statut: "SYNCHRONISE",
          traiteeA: new Date(),
        },
      });
      return {
        operationId: op.operationId,
        statut: "REJOUEE",
        entityId: creeParLaMemeOperation.id,
        version: creeParLaMemeOperation.version,
      };
    }
  }

  if (op.entityType === "SessionRoulage") {
    // Le meme identifiant de session sous un operationId NEUF n'est pas un rejeu (le rejeu est traite
    // plus haut, par l'operationId) : c'est un client qui a regenere sa cle, ou une collision. Dans les
    // deux cas rien n'est reecrit, et le refus est definitif.
    const existante = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "sessions_roulage" WHERE "id" = ${op.entityId}`;
    if (existante.length > 0) {
      const motif = "SESSION_DEJA_ENREGISTREE";
      await prisma.operationSync.create({
        data: {
          operationId: op.operationId,
          appareilId: contexte.appareilId,
          userId: contexte.userId,
          entityType: op.entityType,
          entityId: op.entityId,
          operation: op.operation,
          payload: { redacted: true } as never,
          baseVersion: null,
          statut: "REJETE",
          derniereErreur: motif,
          traiteeA: new Date(),
        },
      });
      return { operationId: op.operationId, statut: "REJETE", motif };
    }
  }

  const versionActuelle = await versionEntite(op.entityType, op.entityId);
  const decision = decider(op, { versionActuelle });
  if (decision.action === "REJOUEE") {
    return { operationId: op.operationId, statut: "REJOUEE", entityId: decision.entityId };
  }

  // Session de roulage : l'analyse (HMM, projections) est de la LECTURE et dure ; elle se fait avant
  // la transaction d'ecriture pour ne pas la tenir ouverte pendant ce temps.
  let preparationSession: PreparationSession | null = null;
  if (op.entityType === "SessionRoulage" && decision.action === "CREER") {
    preparationSession = await preparerSessionRoulage(op.payload, {
      userId: contexte.userId, appareilId: contexte.appareilId, operationId: op.operationId, entityId: op.entityId,
    });
  }

  const apresTransaction: { geometrieDefaut?: PreparationDefautSync } = {};
  const resultat = await prisma.$transaction(async (tx) => {
    /**
     * Une seule requete a la fois par operationId, puis RELECTURE de la trace. La lecture de « deja traitee »
     * plus haut et celle de la version de l'entite ne sont pas atomiques : un envoi simultane de la MEME
     * operation (deux appareils du meme agent, reponse perdue puis renvoi) pouvait valider entre les deux. La
     * perdante voyait alors l'entite existante sous un operationId qu'elle croyait neuf, declarait un conflit
     * DEJA_EXISTANTE et ECRASAIT la trace SYNCHRONISE de la gagnante (constat du banc `sync`, 1 passage sur 3).
     * Le verrou est de transaction : il tombe au commit ou a l'annulation.
     */
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${op.operationId}))`;
    const concurrente = await tx.operationSync.findUnique({
      where: { operationId: op.operationId },
      select: { entityId: true, entityType: true, statut: true, userId: true, derniereErreur: true, operation: true },
    });
    if (concurrente && concurrente.userId === contexte.userId) {
      const precedent = await resultatPrecedent(op.operationId, concurrente);
      if (precedent) return precedent;
    }

    /**
     * UPSERT, et non create : une operation refusee TEMPORAIREMENT (voir `rejetRetentable`) est
     * reevaluee quand le telephone la renvoie sous la MEME cle. Sa ligne existe deja ; la
     * recreer violerait l'unicite de `operationId`, et la laisser telle quelle ferait rendre
     * « deja traitee » a une operation qui n'a jamais ete appliquee.
     */
    const trace = async (
      statut: string,
      extra: Record<string, unknown> = {},
      payload: Record<string, unknown> = op.payload,
    ) => {
      const traiteeA = new Date();
      return tx.operationSync.upsert({
        where: { operationId: op.operationId },
        create: {
          operationId: op.operationId,
          appareilId: contexte.appareilId,
          userId: contexte.userId,
          entityType: op.entityType,
          entityId: op.entityId,
          operation: op.operation,
          payload: payload as never,
          baseVersion: op.baseVersion ?? null,
          statut: statut as never,
          traiteeA,
          ...extra,
        },
        update: {
          appareilId: contexte.appareilId,
          entityId: op.entityId,
          operation: op.operation,
          payload: payload as never,
          baseVersion: op.baseVersion ?? null,
          statut: statut as never,
          derniereErreur: (extra.derniereErreur as string | undefined) ?? null,
          traiteeA,
          tentatives: { increment: 1 },
        },
      });
    };

    if (decision.action === "REFUSER") {
      await trace("REJETE", { derniereErreur: decision.motif });
      return {
        operationId: op.operationId, statut: "REJETE" as const, motif: decision.motif,
        // Un refus definitif : reessayer ne changera rien tant que l'entite n'existe
        // pas. Le delai est donne pour que le client ne boucle pas a vide.
        reessayerDansMs: delaiAvantReessai(3),
      };
    }

    /**
     * L'APPAREIL NE DEFAIT PAS L'ARBITRAGE DU SERVEUR (lot G1, revue M2). Sur une observation ARBITREE, une modification venue de son
     * auteur ne change ni le troncon, ni la position, ni la precision, ni le PK (`CHAMPS_ARBITRES`). Le refus tombe ICI, AVANT les
     * deux branches de conflit : une version perimee creerait sinon un conflit dont la « version locale » porterait le troncon refuse
     * jusqu'a l'arbitrage d'un responsable. Refus DEFINITIF (rejouer la meme charge donnerait le meme verdict), trace sans contenu.
     * Une observation qui n'est pas de ce compte, ou supprimee, suit les regles d'avant (elles la refusent plus bas, sans rien dire
     * de son rattachement). Le rattachement par un responsable (`/observations/:id/appariement/confirmation`) reste la voie.
     */
    if (op.entityType === "Observation" && op.operation === "UPDATE" && (decision.action === "APPLIQUER" || decision.action === "CONFLIT")) {
      const arbitree = await tx.observation.findUnique({
        where: { id: op.entityId },
        select: { agentId: true, deletedAt: true, rattachementOrigine: true, tronconId: true, lat: true, lon: true, pk: true, precisionM: true },
      });
      if (arbitree && !arbitree.deletedAt && arbitree.agentId === contexte.userId && arbitree.rattachementOrigine !== null
        && champsArbitresModifies(arbitree, op.payload).length > 0) {
        const motif = "RATTACHEMENT_ARBITRE";
        await trace("REJETE", { derniereErreur: motif }, { redacted: true });
        return { operationId: op.operationId, statut: "REJETE" as const, motif };
      }
    }

    /**
     * UN LOT DE PHOTOS AUTOMATIQUES NE DEVIENT PAS UN CONSTAT PAR UNE MODIFICATION (contrat G2, section 8.3). Une operation `UPDATE` qui
     * pose une gravite ou un autre type que AUTRE sur un lot `PHOTOS_AUTO` est refusee ICI, avant les branches de conflit (un conflit
     * porterait sinon une gravite que la base refuserait a l'arbitrage). Refus definitif, trace sans contenu. La base le refuse aussi.
     */
    if (op.entityType === "Observation" && op.operation === "UPDATE" && (decision.action === "APPLIQUER" || decision.action === "CONFLIT")) {
      // Comme pour l'arbitrage G1 : seule une observation de ce compte, non supprimee ; les autres suivent les regles d'avant.
      const lot = await tx.observation.findUnique({ where: { id: op.entityId }, select: { natureCapture: true, agentId: true, deletedAt: true } });
      if (lot && !lot.deletedAt && lot.agentId === contexte.userId && lot.natureCapture === "PHOTOS_AUTO" && devientConstat(op.payload)) {
        const motif = "CAPTURE_AUTO_NON_CONSTAT";
        await trace("REJETE", { derniereErreur: motif }, { redacted: true });
        return { operationId: op.operationId, statut: "REJETE" as const, motif };
      }
    }

    if (decision.action === "CONFLIT" && op.entityType === "MiseAJourTerrain") {
      /**
       * PAS DE CONFLIT POUR UNE PROPOSITION (revue F1, M6). Une proposition ne se modifie pas et `sync/resolve` ne sait pas arbitrer ce
       * type : un conflit creerait une ligne PERMANENTE que personne ne peut clore, qu'un appareil pouvait multiplier a volonte (un
       * operationId neuf par envoi) jusqu'a repousser les conflits d'observations et de defauts hors de la liste d'arbitrage, et il
       * y stockerait la ligne COMPLETE d'une proposition qui n'est peut-etre pas du perimetre de l'appelant. Le CREATE sur un identifiant
       * deja pris est un refus DEFINITIF, sans instantane : rien du contenu n'est conserve (payload caviarde).
       */
      const motif = "MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE";
      await trace("REJETE", { derniereErreur: motif }, { redacted: true });
      return { operationId: op.operationId, statut: "REJETE" as const, motif };
    }

    if (decision.action === "CONFLIT") {
      // Les DEUX versions sont conservees. C'est la regle de la section 15 pour la
      // donnee patrimoniale, et on l'applique a tout : departager par l'horloge d'un
      // telephone n'est jamais acceptable.
      const serveur = op.entityType === "Observation"
        ? await tx.observation.findUnique({ where: { id: op.entityId } })
        : op.entityType === "MiseAJourTerrain"
          ? await tx.miseAJourTerrain.findUnique({ where: { id: op.entityId } })
          : await tx.defaut.findUnique({ where: { id: op.entityId } });
      const conflit = await tx.conflitSync.create({
        data: {
          operationId: op.operationId,
          entityType: op.entityType,
          entityId: op.entityId,
          payloadLocal: op.payload as never,
          payloadServeur: (serveur ?? {}) as never,
        },
      });
      await trace("CONFLIT", { derniereErreur: decision.motif });
      return { operationId: op.operationId, statut: "CONFLIT" as const, motif: decision.motif, conflitId: conflit.id };
    }

    if (decision.action === "CREER") {
      if (op.entityType === "Observation") {
        const missionId = op.payload.missionId;
        if (typeof missionId === "string") {
          const mission = await tx.mission.findFirst({
            where: {
              id: missionId,
              deletedAt: null,
              OR: [{ assigneId: contexte.userId }, { createurId: contexte.userId }],
            },
            select: { id: true },
          });
          if (!mission) {
            const motif = "MISSION_NON_AUTORISEE";
            await trace("REJETE", { derniereErreur: motif }, { redacted: true });
            return { operationId: op.operationId, statut: "REJETE" as const, motif };
          }
        }
        // `rattachement` (lot G1) n'est pas une colonne : c'est ce que le telephone PROPOSE. Il sort de la charge avant l'ecriture.
        // `capture` (lot G2) non plus : il devient la colonne `natureCapture`, apres le controle du role.
        const { rattachement: rattachementBrut, capture: captureBrute, ...observationPayload } = op.payload as Record<string, unknown>;
        const capture = captureBrute === undefined ? null : schemaCapture.safeParse(captureBrute);
        if (capture?.success) {
          /**
           * UN LOT DE PHOTOS AUTOMATIQUES EXIGE UN ROLE DE COLLECTE (contrat G2, 14.1, decision D-C1-6 du 01/12/2026 : le LECTEUR en est).
           * La liste est fermee : un role inconnu est refuse. Refus DEFINITIF : rejouer la meme charge avec le meme compte donnerait le
           * meme verdict.
           */
          const compte = await tx.user.findUnique({ where: { id: contexte.userId }, select: { role: true } });
          if (!compte || !estRoleCollecte(compte.role)) {
            const motif = "CAPTURE_REFUSEE:ROLE_INSUFFISANT";
            await trace("REJETE", { derniereErreur: motif }, { redacted: true });
            return { operationId: op.operationId, statut: "REJETE" as const, motif };
          }
          observationPayload.natureCapture = capture.data.nature;
        }
        if (typeof observationPayload.observeA === "string") {
          observationPayload.observeA = new Date(observationPayload.observeA);
        }
        /**
         * TRONCON IDENTIFIE SUR LE TELEPHONE : LE SERVEUR FAIT FOI (contrat du lot G1, section 6). Le rattachement local est provisoire
         * (trace simplifie, pack qui peut dater) : le serveur rejoue le noyau d'appariement sur sa geometrie et decide du troncon
         * enregistre. Ce que le telephone proposait et l'ecart sont conserves avec l'observation. Sans le bloc `rattachement`, rien ne
         * change : le `tronconId` saisi dans un formulaire est enregistre tel quel, comme avant.
         */
        let arbitrage: Arbitrage | null = null;
        const local = rattachementBrut === undefined ? null : schemaRattachement.safeParse(rattachementBrut);
        if (local?.success && typeof observationPayload.lat === "number" && typeof observationPayload.lon === "number") {
          arbitrage = await arbitrerRattachement(tx, local.data, {
            lat: observationPayload.lat, lon: observationPayload.lon,
            precisionM: typeof observationPayload.precisionM === "number" ? observationPayload.precisionM : null,
          });
          observationPayload.tronconId = arbitrage.tronconId;
          observationPayload.confianceAppariement = arbitrage.confiance;
          // Le PK est celui du serveur ; non rattachee, l'observation n'en porte pas (un PK sans troncon ne designe rien).
          observationPayload.pk = arbitrage.pk;
          observationPayload.rattachementOrigine = local.data.origine;
          observationPayload.rattachementDetail = arbitrage.detail;
          // NON rattachee : l'observation garde la region du troncon propose, celle que le controle territorial a jugee (revue M1).
          // Sans elle, un compte regional ecrirait une fiche de region inconnue (interdit, A10) et ne la reverrait jamais.
          observationPayload.regionSaisieId = arbitrage.regionSaisieId;
        }
        const cree = await tx.observation.create({
          data: {
            ...observationPayload,
            id: op.entityId,
            clientOperationId: op.operationId,
            agentId: contexte.userId,
            statut: "PROPOSEE",
          } as never,
        });
        // Le point de la carte derive de lat et lon, dans la meme transaction (defaut D1 : sans lui, aucune epingle).
        await synchroniserGeomObservation(tx as never, cree.id);
        await trace("SYNCHRONISE");
        await logAuditTransactionnelle(tx, {
          userId: contexte.userId, action: "CREATE", entityType: "Observation",
          entityId: cree.id, after: cree,
        });
        return {
          operationId: op.operationId, statut: "SYNCHRONISE" as const, entityId: cree.id, version: cree.version,
          ...(arbitrage ? { rattachement: { decision: arbitrage.decision, tronconId: arbitrage.tronconId, ecart: arbitrage.ecart, motif: arbitrage.motif } } : {}),
        };
      }

      if (op.entityType === "SessionRoulage") {
        // La charge est validee et analysee avant la transaction ; un refus est DEFINITIF (pas de
        // `reessayerDansMs`) : rejouer la meme charge donnerait le meme verdict.
        if (!preparationSession || !preparationSession.ok) {
          const motif = preparationSession && !preparationSession.ok ? preparationSession.motif : "PREPARATION_ABSENTE";
          await trace("REJETE", { derniereErreur: motif }, { redacted: true });
          return { operationId: op.operationId, statut: "REJETE" as const, motif };
        }
        const plan = preparationSession.plan;
        const r = await ecrireSessionRoulage(tx, plan, {
          userId: contexte.userId, appareilId: contexte.appareilId, operationId: op.operationId, entityId: op.entityId,
        });
        // La trace brute est dans `sessions_roulage` : operations_sync n'en garde que l'effectif.
        await trace("SYNCHRONISE", {}, { redacted: true, sessionId: r.sessionId, points: plan.payload.points.length, marqueurs: r.marqueurs, evenements: r.evenements });
        return { operationId: op.operationId, statut: "SYNCHRONISE" as const, entityId: r.sessionId };
      }

      if (op.entityType === "MiseAJourTerrain") {
        // Le MEME service que la route en ligne, dans CETTE transaction (voir `terrain/mises-a-jour.service.ts`). Il ne touche aucune colonne
        // officielle. Un refus de regle est RENDU, pas leve : lever ferait annuler la transaction et PERDRE la trace du refus.
        const proposition = schemaProposition.safeParse(op.payload);
        if (!proposition.success) {
          const motif = "PAYLOAD_INVALIDE:MiseAJourTerrain";
          await trace("REJETE", { derniereErreur: motif }, { redacted: true });
          return { operationId: op.operationId, statut: "REJETE" as const, motif };
        }
        const compte = await tx.user.findUnique({ where: { id: contexte.userId }, select: { id: true, role: true } });
        try {
          // D-C1-6 (01/12/2026) : un LECTEUR propose aussi (constat non valide) ; seuls ADMIN et GESTIONNAIRE tranchent, en ligne.
          if (!compte || !estRoleCollecte(compte.role)) throw new ErreurTerrain("ROLE_INSUFFISANT", "Rôle insuffisant pour proposer une mise à jour.");
          const r = await proposer(tx, { id: op.entityId, clientOperationId: op.operationId, proposition: proposition.data }, compte);
          await trace("SYNCHRONISE");
          return r.cree
            ? { operationId: op.operationId, statut: "SYNCHRONISE" as const, entityId: r.miseAJour.id }
            // La meme operation avait deja ete acceptee par la route en ligne : aucun doublon, l'identifiant serveur est rendu.
            : { operationId: op.operationId, statut: "REJOUEE" as const, entityId: r.miseAJour.id };
        } catch (err) {
          if (!(err instanceof ErreurTerrain)) throw err;
          // Cible ou releve inconnus (pas ENCORE : l'observation de la meme file peut arriver plus tard) : reference inconnue, retentable.
          const reference = typeof err.details.reference === "string" ? err.details.reference : "";
          const motif = err.code === "INTROUVABLE" ? `REFERENCE_INCONNUE:${reference}` : `MISE_A_JOUR_REFUSEE:${err.code}`;
          await trace("REJETE", { derniereErreur: motif }, { redacted: true });
          return {
            operationId: op.operationId, statut: "REJETE" as const, motif,
            ...(rejetRetentable("MiseAJourTerrain", motif) ? { reessayerDansMs: 60_000 } : {}),
          };
        }
      }

      if (op.entityType === "Portion") {
        // Delegue au MEME service que la route en ligne, dans CETTE transaction. Voir
        // `field/portions.sync.ts` pour pourquoi aucune regle n'est reimplementee ici.
        const r = await appliquerPortionSync(tx, op.payload, {
          userId: contexte.userId,
          operationId: op.operationId,
        });
        if (!r.ok) {
          // Un corps rejete peut contenir un champ imprevu : seul le motif est conserve.
          await trace("REJETE", { derniereErreur: r.motif }, { redacted: true });
          return {
            operationId: op.operationId,
            statut: "REJETE" as const,
            motif: r.motif,
            // Dit au telephone s'il doit renoncer ou reessayer. Sans cela, un refus
            // definitif revient a chaque retour de reseau et la file ne se vide jamais.
            ...(refusDefinitif(r.motif) ? {} : { reessayerDansMs: 60_000 }),
          };
        }
        await trace("SYNCHRONISE");
        // L'audit de la portion est pose par le depot, dans cette meme transaction : le
        // redoubler ici produirait deux lignes pour une seule ecriture.
        return { operationId: op.operationId, statut: "SYNCHRONISE" as const, entityId: r.portion.id };
      }

      const preparation = await preparerDefautSync(tx, {
        entityId: op.entityId,
        operationId: op.operationId,
        userId: contexte.userId,
        appareilId: contexte.appareilId,
      }, op.payload);
      if (!preparation.ok) {
        // Un corps rejeté peut contenir un champ imprévu avec des données sensibles.
        // Le motif suffit au diagnostic; conserver le payload brut transformerait
        // operation_sync en stockage durable de contenu non validé.
        await trace("REJETE", { derniereErreur: preparation.motif }, { redacted: true });
        return { operationId: op.operationId, statut: "REJETE" as const, motif: preparation.motif };
      }

      const cree = await tx.defaut.create({ data: preparation.preparation.data });
      const p = preparation.preparation;
      apresTransaction.geometrieDefaut = p;
      // Contour GPS (A5) : ecrit avec la quantite qu'il a fournie, dans la meme transaction.
      if (p.emprise) await ecrireEmprise(tx, cree.id, p.emprise.geojson, p.emprise.quantite);

      if (p.quantite !== null && p.methode !== null) {
        const statutQualite = p.methode === "SAISIE" || p.methode === "COMPTAGE" ? "OBSERVED" : "DERIVED";
        await tx.valeurQualite.upsert({
          where: {
            entityType_entityId_champ: {
              entityType: "Defaut", entityId: cree.id, champ: "quantite",
            },
          },
          create: {
            entityType: "Defaut", entityId: cree.id, champ: "quantite",
            statut: statutQualite, source: "saisie_defaut", methode: p.methode,
            observedAt: p.constateA, observedById: contexte.userId,
            confiance: statutQualite === "OBSERVED" ? "HIGH" : "MEDIUM",
            note: `Quantité ${p.quantite} ${p.unite}, obtenue par ${p.methode}.`,
          },
          update: {
            statut: statutQualite, source: "saisie_defaut", methode: p.methode,
            observedAt: p.constateA, observedById: contexte.userId,
            confiance: statutQualite === "OBSERVED" ? "HIGH" : "MEDIUM",
            note: `Quantité ${p.quantite} ${p.unite}, obtenue par ${p.methode}.`,
          },
        });
      }

      await trace("SYNCHRONISE");
      await logAuditTransactionnelle(tx, {
        userId: contexte.userId, action: "CREATE", entityType: "Defaut",
        entityId: cree.id,
        after: { code: cree.code, catalogue: p.codeCatalogue, quantite: cree.quantite },
      });
      return { operationId: op.operationId, statut: "SYNCHRONISE" as const, entityId: cree.id, version: cree.version };
    }

    // APPLIQUER. La version est posee explicitement et non incrementee a l'aveugle :
    // c'est `decider` qui l'a calculee a partir de l'etat lu, et deux operations
    // concurrentes ne peuvent donc pas aboutir au meme numero.
    const avant = await tx.observation.findUnique({ where: { id: op.entityId } });
    if (!avant || avant.deletedAt) {
      const motif = "ENTITE_INTROUVABLE";
      await trace("REJETE", { derniereErreur: motif });
      return { operationId: op.operationId, statut: "REJETE" as const, motif };
    }
    if (avant.agentId !== contexte.userId || !["BROUILLON", "PROPOSEE"].includes(avant.statut)) {
      const motif = "OPERATION_NON_AUTORISEE";
      await trace("REJETE", { derniereErreur: motif }, { redacted: true });
      return { operationId: op.operationId, statut: "REJETE" as const, motif };
    }

    const missionId = op.payload.missionId;
    if (typeof missionId === "string") {
      const mission = await tx.mission.findFirst({
        where: {
          id: missionId,
          deletedAt: null,
          OR: [{ assigneId: contexte.userId }, { createurId: contexte.userId }],
        },
        select: { id: true },
      });
      if (!mission) {
        const motif = "MISSION_NON_AUTORISEE";
        await trace("REJETE", { derniereErreur: motif }, { redacted: true });
        return { operationId: op.operationId, statut: "REJETE" as const, motif };
      }
    }

    const enregistrerConflit = async (serveur: unknown, motif: string) => {
      const conflit = await tx.conflitSync.create({
        data: {
          operationId: op.operationId,
          entityType: "Observation",
          entityId: op.entityId,
          payloadLocal: op.payload as never,
          payloadServeur: (serveur ?? {}) as never,
        },
      });
      await trace("CONFLIT", { derniereErreur: motif });
      return { operationId: op.operationId, statut: "CONFLIT" as const, motif, conflitId: conflit.id };
    };
    if (op.baseVersion == null || op.baseVersion !== avant.version) {
      return enregistrerConflit(avant, "VERSION_MODIFIEE");
    }

    const observee = { ...op.payload };
    if (typeof observee.observeA === "string") observee.observeA = new Date(observee.observeA);
    const donnees = op.operation === "DELETE"
      ? { deletedAt: new Date(), version: decision.versionSuivante }
      : { ...observee, version: decision.versionSuivante };
    const maj = await tx.observation.updateMany({
      where: {
        id: op.entityId,
        version: avant.version,
        agentId: contexte.userId,
        deletedAt: null,
        statut: { in: ["BROUILLON", "PROPOSEE"] },
      },
      data: donnees as never,
    });
    if (maj.count !== 1) {
      const courant = await tx.observation.findUnique({ where: { id: op.entityId } });
      if (!courant || courant.deletedAt || courant.agentId !== contexte.userId || !["BROUILLON", "PROPOSEE"].includes(courant.statut)) {
        const motif = "OPERATION_NON_AUTORISEE";
        await trace("REJETE", { derniereErreur: motif }, { redacted: true });
        return { operationId: op.operationId, statut: "REJETE" as const, motif };
      }
      return enregistrerConflit(courant, "VERSION_MODIFIEE");
    }
    // Une position corrigee deplace aussi son point sur la carte (defaut D1).
    await synchroniserGeomObservation(tx as never, op.entityId);
    const apres = await tx.observation.findUnique({ where: { id: op.entityId } });
    if (!apres) throw new Error("Observation absente après compare-et-échange.");
    await trace("SYNCHRONISE");
    await logAuditTransactionnelle(tx, {
      userId: contexte.userId, action: op.operation === "DELETE" ? "DELETE" : "UPDATE", entityType: "Observation",
      entityId: op.entityId, before: avant, after: apres,
    });
    return { operationId: op.operationId, statut: "SYNCHRONISE" as const, entityId: apres.id, version: apres.version };
  }, { timeout: 60_000 });

  const geometrieDefaut = apresTransaction.geometrieDefaut;
  const idDefautCree = resultat.statut === "SYNCHRONISE" ? resultat.entityId : undefined;
  if (geometrieDefaut && idDefautCree) {
    try {
      if (geometrieDefaut.lat !== null && geometrieDefaut.lon !== null) {
        await setPointGeom("defauts", idDefautCree, geometrieDefaut.lat, geometrieDefaut.lon);
      } else if (geometrieDefaut.tronconId && geometrieDefaut.abscisseM !== null) {
        await deriveGeomFromTronconAbscisse("defauts", idDefautCree, geometrieDefaut.tronconId, geometrieDefaut.abscisseM);
      } else if (geometrieDefaut.tronconId && geometrieDefaut.pk !== null) {
        await deriveGeomFromTroncon("defauts", idDefautCree, geometrieDefaut.tronconId, geometrieDefaut.pk);
      }
    } catch {
      // Le défaut et l'opération sync sont persistés. La géométrie pourra être rematchée.
    }
  }
  return resultat;
}

/**
 * Etat de synchronisation d'un appareil.
 *
 * Les conflits sont comptes A PART des echecs. Un conflit n'est pas une panne : il
 * attend une decision humaine, et le confondre avec une erreur technique ferait
 * croire a un agent que reessayer suffira.
 */
export async function statutAppareil(appareilId: string) {
  const [parStatut, operationsEnConflit, derniere] = await Promise.all([
    prisma.operationSync.groupBy({ by: ["statut"], where: { appareilId }, _count: { _all: true } }),
    prisma.operationSync.findMany({
      where: { appareilId, statut: "CONFLIT" },
      select: { operationId: true },
    }),
    prisma.operationSync.findFirst({
      where: { appareilId }, orderBy: { createdAt: "desc" }, select: { createdAt: true },
    }),
  ]);
  const conflits = operationsEnConflit.length === 0 ? 0 : await prisma.conflitSync.count({
    where: { resolution: null, operationId: { in: operationsEnConflit.map((operation) => operation.operationId) } },
  });

  return {
    appareilId,
    operations: Object.fromEntries(parStatut.map((p) => [p.statut, p._count._all])),
    conflitsNonResolus: conflits,
    derniereOperationA: derniere?.createdAt ?? null,
  };
}

/** Pour les tests : expose la decision sans rejouer la lecture. */
export type { Decision };

/** Vrai si une modification ferait d'un lot de photos automatiques un constat : une gravite, ou un type autre que AUTRE. */
export function devientConstat(payload: Record<string, unknown>): boolean {
  return (payload.gravite !== undefined && payload.gravite !== null) || (payload.type !== undefined && payload.type !== "AUTRE");
}
