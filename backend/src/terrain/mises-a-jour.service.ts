/**
 * Mises a jour depuis un releve de terrain : proposer, trancher, lire (lot F1).
 *
 * Contrat : docs/terrain/CONTRAT-DERNIER-RELEVE.md. Regles : `regles.ts` (sans base). Ce fichier lit l'etat, appelle les regles, ecrit.
 *
 * LA REGLE QUI COMMANDE CE FICHIER : UNE PROPOSITION N'ECRIT RIEN D'OFFICIEL.
 *
 * `proposer` cree une ligne `mises_a_jour_terrain` A_VALIDER, une ligne d'historique et une ligne d'audit. Il ne touche NI `troncons`,
 * NI `ouvrages`, NI `valeurs_qualite`. La colonne officielle n'est ecrite que par `trancher(..., "VALIDE")`, dans la MEME transaction
 * que le statut, la ligne de qualite, l'historique et l'audit : tout part ensemble ou rien ne part.
 *
 * Aucune lecture de ce fichier ne sert un calcul : les services de lecture (`superposition.service.ts`, `dernier-releve.service.ts`)
 * sont consommes par l'interface seulement, jamais par l'API publique, le RCI, la programmation, les KPI, les exports ni les rapports
 * bailleur (`securite/non-contamination.test.ts` le verifie par le code source).
 */

import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logAuditTransactionnelle } from "../utils/audit";
import { verdictDelegation } from "../governance/delegation.service";
import {
  CIBLE_DE_ENTITE, ENTITE_DE_CIBLE, ErreurTerrain, RELEVE_DE_TYPE, TYPE_DE_RELEVE, erreurDeVerdict,
  estDansLeFutur, releveProposable, valeurAutorisee, verdictDecision, verdictFraicheur,
  type Champ, type ConstatValideConnu, type OfficielObserve, type Proposition, type TypeCible, type TypeReleve,
} from "./regles";

type Client = PrismaClient | Prisma.TransactionClient;

const INCLUDE = {
  auteur: { select: { id: true, nomComplet: true } },
  decidePar: { select: { id: true, nomComplet: true } },
  troncon: { select: { code: true, regionId: true, etat: true, revetement: true, dateDerniereEvaluation: true } },
  ouvrage: { select: { code: true, nom: true, regionId: true, etat: true } },
} satisfies Prisma.MiseAJourTerrainInclude;

type LigneMiseAJour = Prisma.MiseAJourTerrainGetPayload<{ include: typeof INCLUDE }>;

export interface MiseAJourVue {
  id: string;
  clientOperationId: string;
  cible: { type: TypeCible; id: string; code: string | null };
  champ: Champ;
  valeurProposee: string;
  valeurOfficielleAvant: string | null;
  /** Valeur officielle COURANTE (colonne), a cote de celle du moment de la proposition. */
  valeurOfficielleCourante: string | null;
  releve: { type: TypeReleve; id: string };
  auteur: { id: string; nom: string };
  constateLe: string;
  commentaire: string | null;
  statut: "A_VALIDER" | "VALIDE" | "REJETE";
  perimee: boolean;
  decision: { par: { id: string; nom: string }; le: string; motif: string | null; valeurOfficielleALaDecision: string | null } | null;
  creeLe: string;
}

// ------------------------------------------------------------------ vues

const champDe = (l: LigneMiseAJour): Champ => l.champ as Champ;

function valeurCourante(l: LigneMiseAJour): string | null {
  if (l.entityType === "Ouvrage") return l.ouvrage?.etat ?? null;
  return l.champ === "revetement" ? (l.troncon?.revetement ?? null) : (l.troncon?.etat ?? null);
}

export function regionDeLigne(l: Pick<LigneMiseAJour, "troncon" | "ouvrage">): number | null {
  return l.troncon?.regionId ?? l.ouvrage?.regionId ?? null;
}

function vue(l: LigneMiseAJour, perimee: boolean): MiseAJourVue {
  const type = CIBLE_DE_ENTITE[l.entityType] ?? "TRONCON";
  return {
    id: l.id,
    clientOperationId: l.clientOperationId,
    cible: { type, id: (l.tronconId ?? l.ouvrageId) as string, code: l.troncon?.code ?? l.ouvrage?.code ?? null },
    champ: champDe(l),
    valeurProposee: l.valeurProposee,
    valeurOfficielleAvant: l.valeurOfficielleAvant,
    valeurOfficielleCourante: valeurCourante(l),
    releve: { type: TYPE_DE_RELEVE[l.releveType] ?? "OBSERVATION", id: l.releveId },
    auteur: { id: l.auteur.id, nom: l.auteur.nomComplet },
    constateLe: l.constateLe.toISOString(),
    commentaire: l.commentaire,
    statut: l.statut as MiseAJourVue["statut"],
    perimee,
    decision: l.statut === "A_VALIDER" || !l.decidePar || !l.decideLe ? null : {
      par: { id: l.decidePar.id, nom: l.decidePar.nomComplet },
      le: l.decideLe.toISOString(),
      motif: l.motifDecision,
      valeurOfficielleALaDecision: l.valeurOfficielleALaDecision,
    },
    creeLe: l.createdAt.toISOString(),
  };
}

// ------------------------------------------------------------------ fraicheur (jamais d'ecrasement muet)

export interface Fraicheur { valideeRecente: ConstatValideConnu | null; officielObserve: OfficielObserve | null }
export const cleCible = (entityType: string, id: string, champ: string): string => `${entityType}:${id}:${champ}`;

/**
 * Pour un ensemble de (cible, champ), ce qui est deja OFFICIEL et DATE : la derniere mise a jour validee, et la ligne de qualite
 * OBSERVED (une inspection, ou une validation precedente). Deux requetes quel que soit le nombre de cibles.
 */
export async function fraicheurPour(
  client: Client,
  cibles: ReadonlyArray<{ entityType: string; id: string; champ: string }>,
): Promise<Map<string, Fraicheur>> {
  const sortie = new Map<string, Fraicheur>();
  for (const c of cibles) sortie.set(cleCible(c.entityType, c.id, c.champ), { valideeRecente: null, officielObserve: null });
  if (cibles.length === 0) return sortie;
  const troncons = [...new Set(cibles.filter((c) => c.entityType === "Troncon").map((c) => c.id))];
  const ouvrages = [...new Set(cibles.filter((c) => c.entityType === "Ouvrage").map((c) => c.id))];

  const [validees, qualites] = await Promise.all([
    client.miseAJourTerrain.findMany({
      where: {
        statut: "VALIDE",
        OR: [
          ...(troncons.length ? [{ tronconId: { in: troncons } }] : []),
          ...(ouvrages.length ? [{ ouvrageId: { in: ouvrages } }] : []),
        ],
      },
      select: { id: true, tronconId: true, ouvrageId: true, champ: true, constateLe: true },
      orderBy: { constateLe: "desc" },
    }),
    client.valeurQualite.findMany({
      where: {
        statut: "OBSERVED",
        observedAt: { not: null },
        OR: [
          ...(troncons.length ? [{ entityType: "Troncon", entityId: { in: troncons } }] : []),
          ...(ouvrages.length ? [{ entityType: "Ouvrage", entityId: { in: ouvrages } }] : []),
        ],
      },
      select: { entityType: true, entityId: true, champ: true, observedAt: true, source: true },
    }),
  ]);
  for (const v of validees) {
    const cle = cleCible(v.tronconId ? "Troncon" : "Ouvrage", (v.tronconId ?? v.ouvrageId) as string, v.champ);
    const f = sortie.get(cle);
    if (f && (!f.valideeRecente || f.valideeRecente.constateLe < v.constateLe)) f.valideeRecente = { miseAJourId: v.id, constateLe: v.constateLe };
  }
  for (const q of qualites) {
    const f = sortie.get(cleCible(q.entityType, q.entityId, q.champ));
    if (f && q.observedAt) f.officielObserve = { observedAt: q.observedAt, source: q.source };
  }
  return sortie;
}

// ------------------------------------------------------------------ releve d'origine

interface ReleveLu {
  type: TypeReleve;
  id: string;
  auteurId: string;
  /** Date du constat, ou `null` quand le releve n'en porte pas (portion sans date d'observation). */
  constateLe: Date | null;
  statutBrut: string | null;
  supprime: boolean;
  remplace: boolean;
  tronconId: string | null;
  ouvrageId: string | null;
  /** Lien a un chantier : un releve de chantier n'est pas un releve du troncon proprement dit. */
  chantierId: string | null;
  missionId: string | null;
  /** Portion seulement : une portion importee n'est pas un releve de terrain. */
  deTerrain: boolean;
}

async function lireReleve(client: Client, type: TypeReleve, id: string): Promise<ReleveLu | null> {
  switch (type) {
    case "OBSERVATION": {
      const o = await client.observation.findUnique({
        where: { id },
        select: { id: true, agentId: true, observeA: true, statut: true, deletedAt: true, tronconId: true, ouvrageId: true, chantierId: true, missionId: true },
      });
      return o && { type, id: o.id, auteurId: o.agentId, constateLe: o.observeA, statutBrut: o.statut, supprime: o.deletedAt !== null, remplace: false, tronconId: o.tronconId, ouvrageId: o.ouvrageId, chantierId: o.chantierId, missionId: o.missionId, deTerrain: true };
    }
    case "DEFAUT": {
      const d = await client.defaut.findUnique({
        where: { id },
        select: { id: true, constateParId: true, constateA: true, statutValidation: true, deletedAt: true, tronconId: true, ouvrageId: true, missionId: true },
      });
      return d && { type, id: d.id, auteurId: d.constateParId, constateLe: d.constateA, statutBrut: d.statutValidation, supprime: d.deletedAt !== null, remplace: false, tronconId: d.tronconId, ouvrageId: d.ouvrageId, chantierId: null, missionId: d.missionId, deTerrain: true };
    }
    case "INSPECTION": {
      const i = await client.inspection.findUnique({
        where: { id },
        select: { id: true, inspecteurId: true, dateInspection: true, statutValidation: true, deletedAt: true, tronconId: true, ouvrageId: true, missionId: true },
      });
      return i && { type, id: i.id, auteurId: i.inspecteurId, constateLe: i.dateInspection, statutBrut: i.statutValidation, supprime: i.deletedAt !== null, remplace: false, tronconId: i.tronconId, ouvrageId: i.ouvrageId, chantierId: null, missionId: i.missionId, deTerrain: true };
    }
    case "PORTION": {
      const p = await client.portion.findUnique({
        where: { id },
        select: { id: true, creeParId: true, observeeLe: true, statutValidation: true, deletedAt: true, remplaceeLe: true, tronconId: true, origine: true },
      });
      return p && { type, id: p.id, auteurId: p.creeParId, constateLe: p.observeeLe, statutBrut: p.statutValidation, supprime: p.deletedAt !== null, remplace: p.remplaceeLe !== null, tronconId: p.tronconId, ouvrageId: null, chantierId: null, missionId: null, deTerrain: p.origine === "SAISIE_TERRAIN" };
    }
  }
}

/** Un INSPECTEUR ne voit que ses releves et ceux de ses missions (meme regle que `/v2/observations` et `/v2/defauts`). */
async function releveVisible(client: Client, r: ReleveLu, user: { id: string; role: string }): Promise<boolean> {
  if (user.role === "ADMIN" || user.role === "GESTIONNAIRE") return true;
  if (r.auteurId === user.id) return true;
  if (!r.missionId) return false;
  const m = await client.mission.findFirst({
    where: { id: r.missionId, deletedAt: null, OR: [{ assigneId: user.id }, { createurId: user.id }] },
    select: { id: true },
  });
  return m !== null;
}

/** Le releve vise-t-il bien cette cible ? Un releve d'actif (ouvrage, chantier) ne decrit pas le troncon lui-meme. */
function releveRattache(r: ReleveLu, cible: TypeCible, id: string): boolean {
  if (cible === "TRONCON") return r.tronconId === id && r.ouvrageId === null && r.chantierId === null;
  return r.ouvrageId === id;
}

// ------------------------------------------------------------------ proposer

export interface EntreeProposition {
  /** Identifiant de la proposition. Genere par l'appareil en synchronisation, par le serveur sur la route. */
  id: string;
  clientOperationId: string;
  proposition: Proposition;
}

export interface ResultatProposition { miseAJour: MiseAJourVue; cree: boolean }

const memeContenu = (l: LigneMiseAJour, p: Proposition): boolean =>
  CIBLE_DE_ENTITE[l.entityType] === p.cible.type && (l.tronconId ?? l.ouvrageId) === p.cible.id && l.champ === p.champ
  && l.valeurProposee === p.valeur && TYPE_DE_RELEVE[l.releveType] === p.releve.type && l.releveId === p.releve.id;

/**
 * Cree une proposition. Dans la transaction `tx` de l'appelant (la route, ou la synchronisation, qui y ajoute sa propre trace).
 *
 * Ne touche JAMAIS une colonne officielle. Lance `ErreurTerrain` avec un code du contrat (section 5.1) ; l'appelant le traduit
 * (statut HTTP pour la route, motif `MISE_A_JOUR_REFUSEE:<code>` pour la synchronisation).
 */
export async function proposer(
  tx: Prisma.TransactionClient,
  entree: EntreeProposition,
  user: { id: string; role: string },
  options: { maintenant?: Date; ip?: string } = {},
): Promise<ResultatProposition> {
  const maintenant = options.maintenant ?? new Date();
  const p = entree.proposition;

  // 1. Idempotence : la reponse perdue en zone blanche rend ce qui a ete cree, sans doublon.
  const deja = await tx.miseAJourTerrain.findUnique({ where: { clientOperationId: entree.clientOperationId }, include: INCLUDE });
  if (deja) {
    if (deja.auteurId !== user.id) throw new ErreurTerrain("OPERATION_NON_AUTORISEE", "Cette clé d'opération appartient à un autre compte.");
    if (!memeContenu(deja, p)) throw new ErreurTerrain("CLE_REUTILISEE", "Cette clé d'opération a déjà servi pour une autre proposition.", { miseAJourId: deja.id });
    return { miseAJour: vue(deja, false), cree: false };
  }

  // 2. La cible. Introuvable, supprimee : 404 (le masque territorial est pose par la route, avant).
  const cibleEntite = ENTITE_DE_CIBLE[p.cible.type];
  let valeurOfficielleAvant: string;
  if (p.cible.type === "TRONCON") {
    const t = await tx.troncon.findFirst({ where: { id: p.cible.id, deletedAt: null }, select: { etat: true, revetement: true } });
    if (!t) throw new ErreurTerrain("INTROUVABLE", "Cible introuvable.", { reference: "cible" });
    valeurOfficielleAvant = p.champ === "revetement" ? t.revetement : t.etat;
  } else {
    const o = await tx.ouvrage.findFirst({ where: { id: p.cible.id, deletedAt: null }, select: { etat: true } });
    if (!o) throw new ErreurTerrain("INTROUVABLE", "Cible introuvable.", { reference: "cible" });
    valeurOfficielleAvant = o.etat;
  }

  // 3. Le releve : existe, visible du compte, rattache a cette cible.
  const releve = await lireReleve(tx, p.releve.type, p.releve.id);
  if (!releve || !(await releveVisible(tx, releve, user))) throw new ErreurTerrain("INTROUVABLE", "Relevé introuvable.", { reference: "releve" });
  if (!releveRattache(releve, p.cible.type, p.cible.id)) {
    throw new ErreurTerrain("RELEVE_NON_RATTACHE", "Ce relevé n'est pas rattaché à cette cible : un responsable doit d'abord confirmer le rattachement.", { releve: p.releve });
  }
  if (!releve.deTerrain) throw new ErreurTerrain("RELEVE_NON_RETENU", "Cette portion n'est pas un relevé de terrain (import ou découpe) : elle ne peut pas fonder une mise à jour.");
  if (!releveProposable({ type: p.releve.type, statutBrut: releve.statutBrut, supprime: releve.supprime, remplace: releve.remplace })) {
    throw new ErreurTerrain("RELEVE_NON_RETENU", "Ce relevé est rejeté, brouillon, à corriger, supprimé ou remplacé : il ne peut pas fonder une mise à jour.", { statut: releve.statutBrut });
  }
  if (releve.constateLe === null) throw new ErreurTerrain("RELEVE_NON_RETENU", "Ce relevé n'a pas de date de constat : une mise à jour ne peut pas être datée.");
  if (estDansLeFutur(releve.constateLe, maintenant)) {
    throw new ErreurTerrain("DATE_DE_CONSTAT_FUTURE", "La date de constat de ce relevé est dans le futur (horloge de l'appareil ?) : une mise à jour ne peut pas reposer dessus.", { constateLe: releve.constateLe.toISOString() });
  }

  // 4. La valeur : choisie dans l'enumeration, jamais deduite.
  if (!valeurAutorisee(p.champ, p.valeur)) {
    throw new ErreurTerrain("VALEUR_NON_AUTORISEE", `La valeur « ${p.valeur} » n'est pas un constat valable pour le champ ${p.champ}.`, { champ: p.champ });
  }

  // 5. Fraicheur : un constat plus ancien que l'officiel n'est pas propose.
  const f = (await fraicheurPour(tx, [{ entityType: cibleEntite, id: p.cible.id, champ: p.champ }])).get(cleCible(cibleEntite, p.cible.id, p.champ));
  const fraicheur = verdictFraicheur({ constateLe: releve.constateLe }, f?.valideeRecente ?? null, f?.officielObserve ?? null);
  if (!fraicheur.ok) {
    throw new ErreurTerrain(fraicheur.code, fraicheur.explication, { explication: fraicheur.explication, miseAJourId: fraicheur.miseAJourId, constateLe: fraicheur.constateLe.toISOString() });
  }

  // 6. Une proposition non rejetee par releve, champ et cible.
  const doublon = await tx.miseAJourTerrain.findFirst({
    where: {
      entityType: cibleEntite, champ: p.champ, releveType: RELEVE_DE_TYPE[p.releve.type], releveId: p.releve.id, statut: { not: "REJETE" },
      ...(p.cible.type === "TRONCON" ? { tronconId: p.cible.id } : { ouvrageId: p.cible.id }),
    },
    select: { id: true },
  });
  if (doublon) throw new ErreurTerrain("DEJA_PROPOSEE", "Ce relevé a déjà une mise à jour proposée sur ce champ.", { miseAJourId: doublon.id });

  const cree = await tx.miseAJourTerrain.create({
    data: {
      id: entree.id,
      clientOperationId: entree.clientOperationId,
      entityType: cibleEntite,
      ...(p.cible.type === "TRONCON" ? { tronconId: p.cible.id } : { ouvrageId: p.cible.id }),
      champ: p.champ,
      valeurProposee: p.valeur,
      valeurOfficielleAvant,
      releveType: RELEVE_DE_TYPE[p.releve.type],
      releveId: p.releve.id,
      releveAuteurId: releve.auteurId,
      auteurId: user.id,
      constateLe: releve.constateLe,
      commentaire: p.commentaire ?? null,
      statut: "A_VALIDER",
    },
    include: INCLUDE,
  });
  await tx.miseAJourTerrainHistorique.create({
    data: { miseAJourId: cree.id, evenement: "PROPOSEE", statutAvant: null, statutApres: "A_VALIDER", acteurId: user.id, valeurProposee: p.valeur, valeurOfficielle: valeurOfficielleAvant, motif: p.commentaire ?? null },
  });
  await logAuditTransactionnelle(tx, {
    userId: user.id, action: "CREATE", entityType: "MiseAJourTerrain", entityId: cree.id,
    after: { cible: { type: p.cible.type, id: p.cible.id }, champ: p.champ, valeurProposee: p.valeur, valeurOfficielleAvant, releve: p.releve, constateLe: cree.constateLe.toISOString(), statut: "A_VALIDER" },
    ipAddress: options.ip,
  });
  return { miseAJour: vue(cree, false), cree: true };
}

/** Version autonome, avec sa propre transaction. Une course sur la cle d'idempotence est rejouee UNE fois : la seconde lecture voit la premiere. */
export async function proposerEnTransaction(
  entree: EntreeProposition,
  user: { id: string; role: string },
  options: { maintenant?: Date; ip?: string } = {},
): Promise<ResultatProposition> {
  const executer = () => prisma.$transaction((tx) => proposer(tx, entree, user, options), { timeout: 30_000 });
  try {
    return await executer();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return executer();
    throw err;
  }
}

// ------------------------------------------------------------------ trancher

export interface DemandeTrancher {
  id: string;
  decision: "VALIDE" | "REJETE";
  commentaire?: string | null;
}

export interface ResultatDecision {
  miseAJour: MiseAJourVue;
  /** Present a la validation : ce que la colonne officielle a change. */
  officiel?: { champ: Champ; avant: string | null; apres: string };
}

const noteQualite = (l: LigneMiseAJour, validateurId: string): string =>
  `Constat du ${l.constateLe.toISOString().slice(0, 10)} (relevé ${l.releveType} ${l.releveId}), proposé par ${l.auteurId}, validé par ${validateurId}.`;

/**
 * Valide ou rejette. A la validation SEULEMENT, ecrit la colonne officielle, dans la meme transaction que le statut.
 *
 * Verrou : la cible est verrouillee (`FOR UPDATE`) avant la verification de fraicheur, pour que deux validations concurrentes sur le
 * meme champ se serialisent et que la seconde voie la premiere. Comparer-et-echanger sur le statut ferme le reste : un autre
 * responsable qui a tranche pendant ce temps rend `DECISION_CONCURRENTE`.
 */
export async function trancher(
  demande: DemandeTrancher,
  user: { id: string; role: string },
  options: { ip?: string } = {},
): Promise<ResultatDecision> {
  const ligne = await prisma.miseAJourTerrain.findUnique({ where: { id: demande.id }, include: INCLUDE });
  if (!ligne) throw new ErreurTerrain("INTROUVABLE", "Mise à jour introuvable.");
  const cible = (CIBLE_DE_ENTITE[ligne.entityType] ?? "TRONCON") as TypeCible;

  // La delegation se lit hors transaction (lecture seule, comme les autres routes de validation).
  const delegation = await verdictDelegation({
    domaine: cible === "TRONCON" ? "TRONCON" : "OUVRAGE", regionId: regionDeLigne(ligne), validateurId: user.id,
  });
  const verdict = verdictDecision({
    cible, statutActuel: ligne.statut, auteurId: ligne.auteurId, releveAuteurId: ligne.releveAuteurId,
    decideurId: user.id, decideurRole: user.role, decision: demande.decision, commentaire: demande.commentaire, delegation,
  });
  if (!verdict.permis) throw erreurDeVerdict(verdict, ligne.statut);

  return prisma.$transaction(async (tx) => {
    // Le verrou de la cible serialise les decisions sur un meme champ.
    if (cible === "TRONCON") await tx.$queryRaw`SELECT "id" FROM "troncons" WHERE "id" = ${ligne.tronconId} FOR UPDATE`;
    else await tx.$queryRaw`SELECT "id" FROM "ouvrages" WHERE "id" = ${ligne.ouvrageId} FOR UPDATE`;

    const maintenant = new Date();
    const motif = demande.commentaire?.trim() || null;
    const cibleId = (ligne.tronconId ?? ligne.ouvrageId) as string;
    const champ = champDe(ligne);

    if (demande.decision === "REJETE") {
      // Rejeter n'ecrit AUCUNE colonne officielle : elle n'avait pas change. L'affichage retombe sur la proposition suivante ou l'officiel.
      const maj = await tx.miseAJourTerrain.updateMany({
        where: { id: ligne.id, statut: "A_VALIDER" },
        data: { statut: "REJETE", decideParId: user.id, decideLe: maintenant, motifDecision: motif },
      });
      if (maj.count !== 1) throw new ErreurTerrain("DECISION_CONCURRENTE", "Un autre responsable a tranché pendant votre décision. Rechargez la file.");
      const courante = valeurCourante(ligne);
      await tx.miseAJourTerrainHistorique.create({
        data: { miseAJourId: ligne.id, evenement: "REJETEE", statutAvant: "A_VALIDER", statutApres: "REJETE", acteurId: user.id, valeurProposee: ligne.valeurProposee, valeurOfficielle: courante, motif },
      });
      await logAuditTransactionnelle(tx, {
        userId: user.id, action: "REJECT", entityType: "MiseAJourTerrain", entityId: ligne.id,
        before: { statut: "A_VALIDER" }, after: { statut: "REJETE", motif, champ, valeurProposee: ligne.valeurProposee },
        ipAddress: options.ip,
      });
      const apres = await tx.miseAJourTerrain.findUniqueOrThrow({ where: { id: ligne.id }, include: INCLUDE });
      return { miseAJour: vue(apres, false) };
    }

    // VALIDE : la fraicheur est relue SOUS le verrou, jamais sur la lecture d'avant la transaction.
    const courant = await tx.miseAJourTerrain.findUniqueOrThrow({ where: { id: ligne.id }, include: INCLUDE });
    if (courant.statut !== "A_VALIDER") throw new ErreurTerrain("DECISION_CONCURRENTE", "Un autre responsable a tranché pendant votre décision. Rechargez la file.");
    const f = (await fraicheurPour(tx, [{ entityType: ligne.entityType, id: cibleId, champ }])).get(cleCible(ligne.entityType, cibleId, champ));
    const fraicheur = verdictFraicheur(
      { constateLe: courant.constateLe },
      // Une mise a jour validee ne se compare pas a elle-meme.
      f?.valideeRecente && f.valideeRecente.miseAJourId !== courant.id ? f.valideeRecente : null,
      f?.officielObserve ?? null,
    );
    if (!fraicheur.ok) {
      throw new ErreurTerrain(fraicheur.code, fraicheur.explication, { explication: fraicheur.explication, miseAJourId: fraicheur.miseAJourId, constateLe: fraicheur.constateLe.toISOString() });
    }

    const avant = valeurCourante(courant);
    const maj = await tx.miseAJourTerrain.updateMany({
      where: { id: ligne.id, statut: "A_VALIDER" },
      data: { statut: "VALIDE", decideParId: user.id, decideLe: maintenant, motifDecision: motif, valeurOfficielleALaDecision: avant ?? "" },
    });
    if (maj.count !== 1) throw new ErreurTerrain("DECISION_CONCURRENTE", "Un autre responsable a tranché pendant votre décision. Rechargez la file.");

    // ECRITURE DE LA COLONNE OFFICIELLE : ici, et nulle part ailleurs dans ce lot.
    if (cible === "TRONCON") {
      const dateActuelle = courant.troncon?.dateDerniereEvaluation ?? null;
      await tx.troncon.update({
        where: { id: cibleId },
        data: champ === "etat"
          ? {
            etat: ligne.valeurProposee as never,
            // Comme une inspection : la date de derniere evaluation ne recule jamais.
            dateDerniereEvaluation: dateActuelle && dateActuelle > courant.constateLe ? dateActuelle : courant.constateLe,
          }
          : { revetement: ligne.valeurProposee as never },
      });
    } else {
      await tx.ouvrage.update({ where: { id: cibleId }, data: { etat: ligne.valeurProposee as never } });
    }
    await tx.valeurQualite.upsert({
      where: { entityType_entityId_champ: { entityType: ligne.entityType, entityId: cibleId, champ } },
      create: {
        entityType: ligne.entityType, entityId: cibleId, champ, statut: "OBSERVED", source: "RELEVE_TERRAIN_VALIDE", methode: "RELEVE_TERRAIN",
        observedAt: courant.constateLe, observedById: courant.releveAuteurId, confiance: "HIGH", note: noteQualite(courant, user.id),
      },
      update: {
        statut: "OBSERVED", source: "RELEVE_TERRAIN_VALIDE", methode: "RELEVE_TERRAIN",
        observedAt: courant.constateLe, observedById: courant.releveAuteurId, confiance: "HIGH", note: noteQualite(courant, user.id),
      },
    });
    await tx.miseAJourTerrainHistorique.create({
      data: {
        miseAJourId: ligne.id, evenement: "VALIDEE", statutAvant: "A_VALIDER", statutApres: "VALIDE", acteurId: user.id,
        valeurProposee: ligne.valeurProposee, valeurOfficielle: avant, valeurOfficielleApres: ligne.valeurProposee, motif,
      },
    });
    await logAuditTransactionnelle(tx, {
      userId: user.id, action: "VALIDATE", entityType: "MiseAJourTerrain", entityId: ligne.id,
      before: { statut: "A_VALIDER" }, after: { statut: "VALIDE", champ, valeurProposee: ligne.valeurProposee, motif },
      ipAddress: options.ip,
    });
    await logAuditTransactionnelle(tx, {
      userId: user.id, action: "UPDATE", entityType: ligne.entityType, entityId: cibleId,
      before: { [champ]: avant }, after: { [champ]: ligne.valeurProposee, source: "releve_terrain_valide", miseAJourId: ligne.id },
      ipAddress: options.ip,
    });
    const apres = await tx.miseAJourTerrain.findUniqueOrThrow({ where: { id: ligne.id }, include: INCLUDE });
    return { miseAJour: vue(apres, false), officiel: { champ, avant, apres: ligne.valeurProposee } };
  }, { timeout: 30_000 });
}

// ------------------------------------------------------------------ lire

export interface FiltresListe {
  statut?: "A_VALIDER" | "VALIDE" | "REJETE";
  cibleType?: TypeCible;
  cibleId?: string;
  regionId?: number;
  limite: number;
  curseur?: string;
}

/** Regions visibles (`null` = toutes) et compte : le filtre est dans la requete, jamais apres coup. */
export async function lister(
  filtres: FiltresListe,
  compte: { id: string; role: string },
  regions: readonly number[] | null,
): Promise<{ items: MiseAJourVue[]; suivant: string | null }> {
  const conditions: Prisma.MiseAJourTerrainWhereInput[] = [];
  if (filtres.statut) conditions.push({ statut: filtres.statut });
  if (filtres.cibleType) {
    conditions.push({ entityType: ENTITE_DE_CIBLE[filtres.cibleType] });
    if (filtres.cibleId) conditions.push(filtres.cibleType === "TRONCON" ? { tronconId: filtres.cibleId } : { ouvrageId: filtres.cibleId });
  }
  if (filtres.regionId !== undefined) conditions.push({ OR: [{ troncon: { regionId: filtres.regionId } }, { ouvrage: { regionId: filtres.regionId } }] });
  if (regions !== null) conditions.push({ OR: [{ troncon: { regionId: { in: [...regions] } } }, { ouvrage: { regionId: { in: [...regions] } } }] });
  // Un inspecteur ne voit que ses propositions.
  if (compte.role !== "ADMIN" && compte.role !== "GESTIONNAIRE") conditions.push({ auteurId: compte.id });

  const lignes = await prisma.miseAJourTerrain.findMany({
    where: { AND: conditions },
    include: INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: filtres.limite + 1,
    ...(filtres.curseur ? { cursor: { id: filtres.curseur }, skip: 1 } : {}),
  });
  const page = lignes.slice(0, filtres.limite);
  const fraicheur = await fraicheurPour(prisma, page.filter((l) => l.statut === "A_VALIDER").map((l) => ({ entityType: l.entityType, id: (l.tronconId ?? l.ouvrageId) as string, champ: l.champ })));
  return {
    items: page.map((l) => vue(l, estPerimee(l, fraicheur))),
    suivant: lignes.length > filtres.limite ? page[page.length - 1].id : null,
  };
}

function estPerimee(l: LigneMiseAJour, fraicheur: Map<string, Fraicheur>): boolean {
  if (l.statut !== "A_VALIDER") return false;
  const f = fraicheur.get(cleCible(l.entityType, (l.tronconId ?? l.ouvrageId) as string, l.champ));
  return !verdictFraicheur({ constateLe: l.constateLe }, f?.valideeRecente ?? null, f?.officielObserve ?? null).ok;
}

export interface DetailMiseAJour extends MiseAJourVue {
  historique: Array<{
    evenement: string; statutAvant: string | null; statutApres: string; acteur: { id: string; nom: string };
    valeurProposee: string; valeurOfficielle: string | null; valeurOfficielleApres: string | null; motif: string | null; le: string;
  }>;
}

export async function detail(id: string): Promise<{ detail: DetailMiseAJour; regionId: number | null; auteurId: string } | null> {
  const l = await prisma.miseAJourTerrain.findUnique({ where: { id }, include: INCLUDE });
  if (!l) return null;
  const [fraicheur, historique] = await Promise.all([
    fraicheurPour(prisma, [{ entityType: l.entityType, id: (l.tronconId ?? l.ouvrageId) as string, champ: l.champ }]),
    prisma.miseAJourTerrainHistorique.findMany({
      where: { miseAJourId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: { acteur: { select: { id: true, nomComplet: true } } },
    }),
  ]);
  return {
    regionId: regionDeLigne(l),
    auteurId: l.auteurId,
    detail: {
      ...vue(l, estPerimee(l, fraicheur)),
      historique: historique.map((h) => ({
        evenement: h.evenement, statutAvant: h.statutAvant, statutApres: h.statutApres, acteur: { id: h.acteur.id, nom: h.acteur.nomComplet },
        valeurProposee: h.valeurProposee, valeurOfficielle: h.valeurOfficielle, valeurOfficielleApres: h.valeurOfficielleApres, motif: h.motif, le: h.createdAt.toISOString(),
      })),
    },
  };
}

