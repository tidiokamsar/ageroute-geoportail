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
import { marqueAutoValidationAdmin } from "../governance/super-admin";
import { modulesAutorisesDe, moduleAutorise } from "../lib/access";
import {
  CIBLE_DE_ENTITE, ENTITE_DE_CIBLE, ErreurTerrain, RELEVE_DE_TYPE, TYPE_DE_RELEVE, erreurDeVerdict,
  diagnosticReleve, estDansLeFutur, officielHorsReleve, releveProposable, releveRattacheA, validationDuReleve, valeurAutorisee, verdictDecision, verdictFraicheur, confirmationCouvre,
  type Champ, type ConstatValideConnu, type MotifReleve, type OfficielObserve, type Proposition, type ReleveEtat, type TypeCible, type TypeReleve,
} from "./regles";
import { referenceDeFraicheur, type TraceEtat } from "./traces.noyau";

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
  /** `etat` : ce que le releve est devenu depuis la proposition (rejete, supprime, rattache ailleurs...), relu a chaque lecture. */
  releve: { type: TypeReleve; id: string; etat: EtatReleveVue | null };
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

function vue(l: LigneMiseAJour, perimee: boolean, etatReleve: EtatReleveVue | null): MiseAJourVue {
  const type = CIBLE_DE_ENTITE[l.entityType] ?? "TRONCON";
  return {
    id: l.id,
    clientOperationId: l.clientOperationId,
    cible: { type, id: (l.tronconId ?? l.ouvrageId) as string, code: l.troncon?.code ?? l.ouvrage?.code ?? null },
    champ: champDe(l),
    valeurProposee: l.valeurProposee,
    valeurOfficielleAvant: l.valeurOfficielleAvant,
    valeurOfficielleCourante: valeurCourante(l),
    releve: { type: TYPE_DE_RELEVE[l.releveType] ?? "OBSERVATION", id: l.releveId, etat: etatReleve },
    auteur: { id: l.auteur.id, nom: l.auteur.nomComplet },
    constateLe: l.constateLe.toISOString(),
    commentaire: l.commentaire,
    statut: l.statut as MiseAJourVue["statut"],
    // Plus validable : une valeur officielle plus recente existe, OU le releve d'origine ne fonde plus la proposition.
    perimee: perimee || (l.statut === "A_VALIDER" && etatReleve !== null && !etatReleve.retenu),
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

const idsDe = (cibles: ReadonlyArray<{ entityType: string; id: string }>, type: string) => [...new Set(cibles.filter((c) => c.entityType === type).map((c) => c.id))];

/**
 * Les traces des champs officiels des cibles (lignes `valeurs_qualite` OBSERVED), avec le resume des inspections qui les ont ecrites, en
 * UNE requete. Deux lectures successives (la qualite, puis les inspections) coutaient un aller-retour de plus a chaque appel.
 */
export async function lireTraces(client: Client, cibles: ReadonlyArray<{ entityType: string; id: string }>): Promise<TraceEtat[]> {
  if (cibles.length === 0) return [];
  const troncons = idsDe(cibles, "Troncon");
  const ouvrages = idsDe(cibles, "Ouvrage");
  return client.$queryRaw<TraceEtat[]>`
    SELECT q."entityType", q."entityId", q."champ", q."source", q."methode", q."observedAt", q."observedById",
           COALESCE(insp."n", 0)::int AS "nInspections", COALESCE(insp."rejetees", 0)::int AS "nRejetees",
           insp."inspectionId", insp."validationInspection"
      FROM "valeurs_qualite" q
      LEFT JOIN LATERAL (
        SELECT count(*) AS "n", count(*) FILTER (WHERE i."statutValidation" = 'REJETE') AS "rejetees",
               (array_agg(i."id" ORDER BY COALESCE(i."statutValidation" = 'VALIDE', false) DESC, i."createdAt" DESC))[1] AS "inspectionId",
               (array_agg(i."statutValidation"::text ORDER BY COALESCE(i."statutValidation" = 'VALIDE', false) DESC, i."createdAt" DESC))[1] AS "validationInspection"
          FROM "inspections" i
         WHERE q."source" = 'INSPECTION_TERRAIN' AND i."deletedAt" IS NULL AND i."etatObserve" <> 'NON_EVALUE'
           AND ((q."entityType" = 'Troncon' AND i."tronconId" = q."entityId") OR (q."entityType" = 'Ouvrage' AND i."ouvrageId" = q."entityId"))
           AND i."dateInspection" = q."observedAt"
      ) insp ON q."source" = 'INSPECTION_TERRAIN'
     WHERE q."statut" = 'OBSERVED'
       AND ((q."entityType" = 'Troncon' AND q."entityId" = ANY(${troncons}::text[])) OR (q."entityType" = 'Ouvrage' AND q."entityId" = ANY(${ouvrages}::text[])))`;
}

/**
 * Pour un ensemble de (cible, champ), ce qui est deja OFFICIEL et DATE : la derniere mise a jour validee, et la trace de qualite (une
 * inspection, une decision de corridor, une validation precedente ; voir `referenceDeFraicheur`). Deux requetes EN PARALLELE quel que soit
 * le nombre de cibles. `traces` deja lues par l'appelant (superposition, dernier releve, qui s'en servent aussi pour la provenance) : une
 * seule requete.
 */
export async function fraicheurPour(
  client: Client,
  cibles: ReadonlyArray<{ entityType: string; id: string; champ: string }>,
  traces?: Promise<TraceEtat[]>,
): Promise<Map<string, Fraicheur>> {
  const sortie = new Map<string, Fraicheur>();
  for (const c of cibles) sortie.set(cleCible(c.entityType, c.id, c.champ), { valideeRecente: null, officielObserve: null });
  if (cibles.length === 0) return sortie;
  const troncons = idsDe(cibles, "Troncon");
  const ouvrages = idsDe(cibles, "Ouvrage");

  const [validees, lues] = await Promise.all([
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
    traces ?? lireTraces(client, cibles),
  ]);
  for (const v of validees) {
    const cle = cleCible(v.tronconId ? "Troncon" : "Ouvrage", (v.tronconId ?? v.ouvrageId) as string, v.champ);
    const f = sortie.get(cle);
    if (f && (!f.valideeRecente || f.valideeRecente.constateLe < v.constateLe)) f.valideeRecente = { miseAJourId: v.id, constateLe: v.constateLe };
  }
  const maintenant = new Date();
  for (const t of lues) {
    const f = sortie.get(cleCible(t.entityType, t.entityId, t.champ));
    if (!f) continue;
    const reference = referenceDeFraicheur(t, maintenant);
    if (reference) f.officielObserve = reference;
  }
  return sortie;
}

// ------------------------------------------------------------------ releve d'origine

export interface ReleveLu extends ReleveEtat {
  id: string;
  auteurId: string;
  /** Date du constat, ou `null` quand le releve n'en porte pas (portion sans date d'observation). */
  constateLe: Date | null;
  missionId: string | null;
  /** Lot G2 : l'observation n'est qu'un lot de photos automatiques (`natureCapture`), pas un constat. */
  captureAuto?: boolean;
}

export interface RefReleve { type: TypeReleve; id: string }
export const cleReleve = (type: TypeReleve, id: string): string => `${type}:${id}`;

/** Les releves d'un lot de references : UNE requete par type, quel que soit le nombre de references. */
export async function lireReleves(client: Client, refs: readonly RefReleve[]): Promise<Map<string, ReleveLu>> {
  const sortie = new Map<string, ReleveLu>();
  const ids = (t: TypeReleve) => [...new Set(refs.filter((r) => r.type === t).map((r) => r.id))];
  const [obs, def, ins, por] = await Promise.all([
    ids("OBSERVATION").length === 0 ? [] : client.observation.findMany({
      where: { id: { in: ids("OBSERVATION") } },
      select: { id: true, agentId: true, observeA: true, statut: true, deletedAt: true, tronconId: true, ouvrageId: true, chantierId: true, missionId: true, natureCapture: true },
    }),
    ids("DEFAUT").length === 0 ? [] : client.defaut.findMany({
      where: { id: { in: ids("DEFAUT") } },
      select: { id: true, constateParId: true, constateA: true, statutValidation: true, deletedAt: true, tronconId: true, ouvrageId: true, missionId: true },
    }),
    ids("INSPECTION").length === 0 ? [] : client.inspection.findMany({
      where: { id: { in: ids("INSPECTION") } },
      select: { id: true, inspecteurId: true, dateInspection: true, statutValidation: true, deletedAt: true, tronconId: true, ouvrageId: true, missionId: true },
    }),
    ids("PORTION").length === 0 ? [] : client.portion.findMany({
      where: { id: { in: ids("PORTION") } },
      select: { id: true, creeParId: true, observeeLe: true, statutValidation: true, deletedAt: true, remplaceeLe: true, tronconId: true, origine: true },
    }),
  ]);
  // Un lot de photos automatiques (lot G2) n'est pas un constat : il ne fonde aucune mise a jour (`deTerrain` faux, `captureAuto` vrai).
  for (const o of obs) sortie.set(cleReleve("OBSERVATION", o.id), { type: "OBSERVATION", id: o.id, auteurId: o.agentId, constateLe: o.observeA, statutBrut: o.statut, supprime: o.deletedAt !== null, remplace: false, tronconId: o.tronconId, ouvrageId: o.ouvrageId, chantierId: o.chantierId, missionId: o.missionId, deTerrain: o.natureCapture === null, captureAuto: o.natureCapture !== null });
  for (const d of def) sortie.set(cleReleve("DEFAUT", d.id), { type: "DEFAUT", id: d.id, auteurId: d.constateParId, constateLe: d.constateA, statutBrut: d.statutValidation, supprime: d.deletedAt !== null, remplace: false, tronconId: d.tronconId, ouvrageId: d.ouvrageId, chantierId: null, missionId: d.missionId, deTerrain: true });
  for (const i of ins) sortie.set(cleReleve("INSPECTION", i.id), { type: "INSPECTION", id: i.id, auteurId: i.inspecteurId, constateLe: i.dateInspection, statutBrut: i.statutValidation, supprime: i.deletedAt !== null, remplace: false, tronconId: i.tronconId, ouvrageId: i.ouvrageId, chantierId: null, missionId: i.missionId, deTerrain: true });
  for (const p of por) sortie.set(cleReleve("PORTION", p.id), { type: "PORTION", id: p.id, auteurId: p.creeParId, constateLe: p.observeeLe, statutBrut: p.statutValidation, supprime: p.deletedAt !== null, remplace: p.remplaceeLe !== null, tronconId: p.tronconId, ouvrageId: null, chantierId: null, missionId: null, deTerrain: p.origine === "SAISIE_TERRAIN" });
  return sortie;
}

async function lireReleve(client: Client, type: TypeReleve, id: string): Promise<ReleveLu | null> {
  return (await lireReleves(client, [{ type, id }])).get(cleReleve(type, id)) ?? null;
}

/**
 * L'etat d'un releve tel que le voit le VALIDEUR : la file lui dit si le releve a ete rejete, supprime ou rattache ailleurs depuis la
 * proposition, au lieu de le lui laisser deviner.
 */
export interface EtatReleveVue {
  validation: "A_VALIDER" | "VALIDE" | "REJETE" | "A_CORRIGER" | null;
  retenu: boolean;
  motif: MotifReleve | null;
  explication: string | null;
}

export function etatDuReleve(r: ReleveLu | null, cible: TypeCible, cibleId: string): EtatReleveVue {
  const d = diagnosticReleve(r, cible, cibleId);
  return {
    validation: r ? validationDuReleve(r.type, r.statutBrut) : null,
    retenu: d.retenu,
    motif: d.retenu ? null : d.motif,
    explication: d.retenu ? null : d.explication,
  };
}

/** Une proposition A_VALIDER avec l'etat de son releve d'origine (`null` : il n'existe plus). */
export interface PropositionEnAttente {
  id: string;
  entityType: string;
  tronconId: string | null;
  ouvrageId: string | null;
  champ: string;
  valeurProposee: string;
  constateLe: Date;
  createdAt: Date;
  releveType: string;
  releveId: string;
  auteurId: string;
  auteurNom: string;
  releve: ReleveEtat | null;
}

type LigneProposition = Omit<PropositionEnAttente, "releve"> & {
  releveExiste: boolean;
  releveStatut: string | null;
  releveSupprime: boolean;
  releveRemplace: boolean;
  releveTronconId: string | null;
  releveOuvrageId: string | null;
  releveChantierId: string | null;
  releveDeTerrain: boolean;
};

/**
 * Chemin d'AFFICHAGE (superposition, dernier releve) : les propositions en attente des cibles et l'etat de leur releve d'origine en UNE
 * requete, au lieu d'une lecture des propositions puis d'une lecture par type de releve. Les colonnes rendues sont celles de `lireReleves`
 * (le banc `mises-a-jour-terrain` compare les deux) et le verdict reste `diagnosticReleve`. La VALIDATION, elle, relit le releve par
 * `lireReleves` sous verrou.
 */
export async function lirePropositionsEnAttente(client: Client, cibles: ReadonlyArray<{ entityType: string; id: string }>): Promise<PropositionEnAttente[]> {
  if (cibles.length === 0) return [];
  const troncons = idsDe(cibles, "Troncon");
  const ouvrages = idsDe(cibles, "Ouvrage");
  const lignes = await client.$queryRaw<LigneProposition[]>`
    SELECT m."id", m."entityType", m."tronconId", m."ouvrageId", m."champ", m."valeurProposee", m."constateLe", m."createdAt",
           m."releveType", m."releveId", u."id" AS "auteurId", u."nomComplet" AS "auteurNom",
           COALESCE(o."id", d."id", i."id", p."id") IS NOT NULL AS "releveExiste",
           COALESCE(o."statut"::text, d."statutValidation"::text, i."statutValidation"::text, p."statutValidation"::text) AS "releveStatut",
           COALESCE(o."deletedAt", d."deletedAt", i."deletedAt", p."deletedAt") IS NOT NULL AS "releveSupprime",
           p."remplaceeLe" IS NOT NULL AS "releveRemplace",
           COALESCE(o."tronconId", d."tronconId", i."tronconId", p."tronconId") AS "releveTronconId",
           COALESCE(o."ouvrageId", d."ouvrageId", i."ouvrageId") AS "releveOuvrageId",
           o."chantierId" AS "releveChantierId",
           -- Lot G2 (revue, mineur 5) : un lot de photos automatiques n'est pas un releve de terrain, comme dans lireReleves.
           COALESCE(p."origine"::text = 'SAISIE_TERRAIN', o."natureCapture" IS NULL) AS "releveDeTerrain"
      FROM "mises_a_jour_terrain" m
      JOIN "users" u ON u."id" = m."auteurId"
      LEFT JOIN "observations" o ON m."releveType" = 'Observation' AND o."id" = m."releveId"
      LEFT JOIN "defauts" d ON m."releveType" = 'Defaut' AND d."id" = m."releveId"
      LEFT JOIN "inspections" i ON m."releveType" = 'Inspection' AND i."id" = m."releveId"
      LEFT JOIN "portions" p ON m."releveType" = 'Portion' AND p."id" = m."releveId"
     WHERE m."statut" = 'A_VALIDER' AND (m."tronconId" = ANY(${troncons}::text[]) OR m."ouvrageId" = ANY(${ouvrages}::text[]))`;
  return lignes.map(({ releveExiste, releveStatut, releveSupprime, releveRemplace, releveTronconId, releveOuvrageId, releveChantierId, releveDeTerrain, ...p }) => ({
    ...p,
    releve: releveExiste
      ? { type: TYPE_DE_RELEVE[p.releveType] ?? "OBSERVATION", statutBrut: releveStatut, supprime: releveSupprime, remplace: releveRemplace, tronconId: releveTronconId, ouvrageId: releveOuvrageId, chantierId: releveChantierId, deTerrain: releveDeTerrain }
      : null,
  }));
}

/**
 * Un INSPECTEUR propose depuis ses releves et ceux de ses missions (meme regle que `/v2/observations` et `/v2/defauts`). Un LECTEUR, depuis
 * SON releve seulement (D-C1-6, contrat G2 14.1 ; revue du lot du 02/12/2026, mineur 4) : il lit ceux de ses missions, il n'en propose pas.
 */
export async function releveVisible(client: Pick<Client, "mission">, r: Pick<ReleveLu, "auteurId" | "missionId">, user: { id: string; role: string }): Promise<boolean> {
  if (user.role === "ADMIN" || user.role === "GESTIONNAIRE") return true;
  if (r.auteurId === user.id) return true;
  if (user.role === "LECTEUR") return false;
  if (!r.missionId) return false;
  const m = await client.mission.findFirst({
    where: { id: r.missionId, deletedAt: null, OR: [{ assigneId: user.id }, { createurId: user.id }] },
    select: { id: true },
  });
  return m !== null;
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
    return { miseAJour: vue(deja, false, etatDuReleve(await lireReleve(tx, TYPE_DE_RELEVE[deja.releveType] ?? "OBSERVATION", deja.releveId), CIBLE_DE_ENTITE[deja.entityType] ?? "TRONCON", (deja.tronconId ?? deja.ouvrageId) as string)), cree: false };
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
  if (!releveRattacheA(releve, p.cible.type, p.cible.id)) {
    throw new ErreurTerrain("RELEVE_NON_RATTACHE", "Ce relevé n'est pas rattaché à cette cible : un responsable doit d'abord confirmer le rattachement.", { releve: p.releve });
  }
  if (releve.captureAuto) {
    throw new ErreurTerrain("RELEVE_NON_RETENU", "Des photos automatiques ne sont pas un constat : elles ne peuvent pas fonder une mise à jour.", { motif: "CAPTURE_AUTOMATIQUE" });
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
  const fraicheur = verdictFraicheur({ constateLe: releve.constateLe }, f?.valideeRecente ?? null, officielHorsReleve(f?.officielObserve ?? null, p.releve.type, releve.constateLe));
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
  return { miseAJour: vue(cree, false, etatDuReleve(releve, p.cible.type, p.cible.id)), cree: true };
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
  /** Le responsable confirme qu'il ecrase une valeur modifiee depuis la proposition par un ecrivain sans trace (audite). */
  confirmerEcart?: boolean;
  /** La valeur officielle que le responsable a VUE au moment de confirmer : la confirmation ne vaut que pour elle. */
  valeurCouranteConfirmee?: string | null;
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

  // VALIDER ecrit une colonne du patrimoine (revue F1, m4) : la cle du module de la cible est exigee, comme pour `bulk-etat`. Rejeter
  // n'ecrit rien et reste ouvert a la cle `inspections` de la route.
  if (demande.decision === "VALIDE") {
    const cle = cible === "TRONCON" ? "troncons" : "ouvrages";
    if (!moduleAutorise(await modulesAutorisesDe(user as never), cle)) {
      throw new ErreurTerrain("MODULE_NON_AUTORISE", `Valider une mise à jour de ${cible === "TRONCON" ? "tronçon" : "ouvrage"} exige l'accès au module « ${cle} ».`);
    }
  }

  // La delegation se lit hors transaction (lecture seule, comme les autres routes de validation).
  const delegation = await verdictDelegation({
    domaine: cible === "TRONCON" ? "TRONCON" : "OUVRAGE", regionId: regionDeLigne(ligne), validateurId: user.id,
  });
  const verdict = verdictDecision({
    cible, statutActuel: ligne.statut, auteurId: ligne.auteurId, releveAuteurId: ligne.releveAuteurId,
    decideurId: user.id, decideurRole: user.role, decision: demande.decision, commentaire: demande.commentaire, delegation,
  });
  if (!verdict.permis) throw erreurDeVerdict(verdict, ligne.statut);
  // ADMIN super-utilisateur (decision du 15/12/2026) : quand un ADMIN tranche ce qu'il a propose ou ce qui repose sur son releve, la
  // ligne le porte (`autoValidationAdmin`, seule exception admise par la contrainte `mut_separation`) et l'audit le dit.
  const autoAdmin = verdict.autoValidationAdmin === true;
  const marque = { ...marqueAutoValidationAdmin(autoAdmin), ...(verdict.delegationLeveeAdmin ? { delegationLeveeAdmin: true } : {}) };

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
        data: { statut: "REJETE", decideParId: user.id, decideLe: maintenant, motifDecision: motif, ...(autoAdmin ? { autoValidationAdmin: true } : {}) },
      });
      if (maj.count !== 1) throw new ErreurTerrain("DECISION_CONCURRENTE", "Un autre responsable a tranché pendant votre décision. Rechargez la file.");
      const courante = valeurCourante(ligne);
      await tx.miseAJourTerrainHistorique.create({
        data: { miseAJourId: ligne.id, evenement: "REJETEE", statutAvant: "A_VALIDER", statutApres: "REJETE", acteurId: user.id, valeurProposee: ligne.valeurProposee, valeurOfficielle: courante, motif },
      });
      await logAuditTransactionnelle(tx, {
        userId: user.id, action: "REJECT", entityType: "MiseAJourTerrain", entityId: ligne.id,
        before: { statut: "A_VALIDER" }, after: { statut: "REJETE", motif, champ, valeurProposee: ligne.valeurProposee, ...marque },
        ipAddress: options.ip,
      });
      const apres = await tx.miseAJourTerrain.findUniqueOrThrow({ where: { id: ligne.id }, include: INCLUDE });
      return { miseAJour: vue(apres, false, etatDuReleve(await lireReleve(tx, TYPE_DE_RELEVE[apres.releveType] ?? "OBSERVATION", apres.releveId), cible, cibleId)) };
    }

    // VALIDE : la fraicheur est relue SOUS le verrou, jamais sur la lecture d'avant la transaction.
    const courant = await tx.miseAJourTerrain.findUniqueOrThrow({ where: { id: ligne.id }, include: INCLUDE });
    if (courant.statut !== "A_VALIDER") throw new ErreurTerrain("DECISION_CONCURRENTE", "Un autre responsable a tranché pendant votre décision. Rechargez la file.");
    // LA CIBLE ET LE RELEVE SONT RELUS SOUS LE VERROU : ils ont pu changer depuis la proposition. Une valeur officielle ne s'ecrit pas sur la
    // foi d'un releve qu'un responsable a rejete, d'un releve supprime ou rattache ailleurs, ni sur un troncon supprime logiquement.
    const vivante = cible === "TRONCON"
      ? await tx.troncon.findFirst({ where: { id: cibleId, deletedAt: null }, select: { id: true } })
      : await tx.ouvrage.findFirst({ where: { id: cibleId, deletedAt: null }, select: { id: true } });
    if (!vivante) throw new ErreurTerrain("CIBLE_SUPPRIMEE", "La cible a été supprimée depuis la proposition : la valeur officielle ne peut plus être écrite. Rejetez la proposition avec un motif.", { reference: "cible" });
    const releveLu = await lireReleve(tx, TYPE_DE_RELEVE[courant.releveType] ?? "OBSERVATION", courant.releveId);
    const diag = diagnosticReleve(releveLu, cible, cibleId);
    if (!diag.retenu) {
      throw new ErreurTerrain("RELEVE_PLUS_RETENU", diag.explication, { explication: diag.explication, motif: diag.motif, releve: { type: TYPE_DE_RELEVE[courant.releveType] ?? "OBSERVATION", id: courant.releveId } });
    }
    const f = (await fraicheurPour(tx, [{ entityType: ligne.entityType, id: cibleId, champ }])).get(cleCible(ligne.entityType, cibleId, champ));
    const fraicheur = verdictFraicheur(
      { constateLe: courant.constateLe },
      // Une mise a jour validee ne se compare pas a elle-meme.
      f?.valideeRecente && f.valideeRecente.miseAJourId !== courant.id ? f.valideeRecente : null,
      officielHorsReleve(f?.officielObserve ?? null, TYPE_DE_RELEVE[courant.releveType] ?? "OBSERVATION", courant.constateLe),
    );
    if (!fraicheur.ok) {
      throw new ErreurTerrain(fraicheur.code, fraicheur.explication, { explication: fraicheur.explication, miseAJourId: fraicheur.miseAJourId, constateLe: fraicheur.constateLe.toISOString() });
    }

    const avant = valeurCourante(courant);

    /**
     * COMPARAISON-ECHANGE (revue F1, M2) : jamais d'ecrasement muet, MEME par un ecrivain que le lot ne connait pas. Si la valeur officielle
     * n'est plus celle que la proposition a vue, et qu'aucune trace datee plus ancienne que ce constat ne l'explique (une mise a jour
     * validee ou une inspection plus anciennes laissent la leur), quelqu'un l'a changee sans laisser de trace : le responsable le sait
     * (409 avec les deux valeurs) et ne l'ecrase qu'en le confirmant, ce qui est audite.
     */
    const officiel = officielHorsReleve(f?.officielObserve ?? null, TYPE_DE_RELEVE[courant.releveType] ?? "OBSERVATION", courant.constateLe);
    const expliquee = officiel !== null && officiel.observedAt.getTime() < courant.constateLe.getTime();
    const ecartInexplique = avant !== courant.valeurOfficielleAvant && !expliquee;
    if (ecartInexplique && !confirmationCouvre(demande, avant)) {
      throw new ErreurTerrain(
        "OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION",
        "La valeur officielle a changé depuis la proposition, sans trace de fraîcheur qui l'explique. La valider l'écraserait : relisez le tronçon, ou confirmez l'écart (confirmerEcart, avec la valeur courante dans valeurCouranteConfirmee).",
        { explication: "La valeur officielle a changé depuis la proposition, sans trace de fraîcheur qui l'explique.", valeurAuMomentDeLaProposition: courant.valeurOfficielleAvant, valeurCourante: avant },
      );
    }
    const maj = await tx.miseAJourTerrain.updateMany({
      where: { id: ligne.id, statut: "A_VALIDER" },
      data: { statut: "VALIDE", decideParId: user.id, decideLe: maintenant, motifDecision: motif, valeurOfficielleALaDecision: avant ?? "", ...(autoAdmin ? { autoValidationAdmin: true } : {}) },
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
            // Comme une inspection : la date de derniere evaluation ne recule jamais. Une confirmation a VALEUR EGALE (revue F1, m8) ne la
            // rafraichit pas : la date dit quand l'etat a ete constate different, pas quand quelqu'un l'a reconfirme.
            dateDerniereEvaluation: avant === ligne.valeurProposee ? dateActuelle : dateActuelle && dateActuelle > courant.constateLe ? dateActuelle : courant.constateLe,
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
      before: { statut: "A_VALIDER" }, after: { statut: "VALIDE", champ, valeurProposee: ligne.valeurProposee, motif, ...(ecartInexplique ? { ecartConfirme: true, valeurAuMomentDeLaProposition: courant.valeurOfficielleAvant, valeurCouranteAvantDecision: avant } : {}), ...marque },
      ipAddress: options.ip,
    });
    await logAuditTransactionnelle(tx, {
      userId: user.id, action: "UPDATE", entityType: ligne.entityType, entityId: cibleId,
      before: { [champ]: avant }, after: { [champ]: ligne.valeurProposee, source: "releve_terrain_valide", miseAJourId: ligne.id, ...marqueAutoValidationAdmin(autoAdmin) },
      ipAddress: options.ip,
    });
    const apres = await tx.miseAJourTerrain.findUniqueOrThrow({ where: { id: ligne.id }, include: INCLUDE });
    return { miseAJour: vue(apres, false, etatDuReleve(await lireReleve(tx, TYPE_DE_RELEVE[apres.releveType] ?? "OBSERVATION", apres.releveId), cible, cibleId)), officiel: { champ, avant, apres: ligne.valeurProposee } };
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

  // Un curseur est retrouve DANS le meme filtre : l'identifiant d'une proposition etrangere ne donne pas une page differente d'un inconnu.
  if (filtres.curseur) {
    const existe = await prisma.miseAJourTerrain.findFirst({ where: { AND: [...conditions, { id: filtres.curseur }] }, select: { id: true } });
    if (!existe) throw new ErreurTerrain("PARAMETRES_INVALIDES", "Curseur invalide.", { curseur: "curseur invalide" });
  }
  const lignes = await prisma.miseAJourTerrain.findMany({
    where: { AND: conditions },
    include: INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: filtres.limite + 1,
    ...(filtres.curseur ? { cursor: { id: filtres.curseur }, skip: 1 } : {}),
  });
  const page = lignes.slice(0, filtres.limite);
  const fraicheur = await fraicheurPour(prisma, page.filter((l) => l.statut === "A_VALIDER").map((l) => ({ entityType: l.entityType, id: (l.tronconId ?? l.ouvrageId) as string, champ: l.champ })));
  const releves = await lireReleves(prisma, page.map((l) => ({ type: TYPE_DE_RELEVE[l.releveType] ?? "OBSERVATION", id: l.releveId })));
  return {
    items: page.map((l) => vue(l, estPerimee(l, fraicheur), etatDuReleve(releves.get(cleReleve(TYPE_DE_RELEVE[l.releveType] ?? "OBSERVATION", l.releveId)) ?? null, CIBLE_DE_ENTITE[l.entityType] ?? "TRONCON", (l.tronconId ?? l.ouvrageId) as string))),
    suivant: lignes.length > filtres.limite ? page[page.length - 1].id : null,
  };
}

function estPerimee(l: LigneMiseAJour, fraicheur: Map<string, Fraicheur>): boolean {
  if (l.statut !== "A_VALIDER") return false;
  const f = fraicheur.get(cleCible(l.entityType, (l.tronconId ?? l.ouvrageId) as string, l.champ));
  const officiel = officielHorsReleve(f?.officielObserve ?? null, TYPE_DE_RELEVE[l.releveType] ?? "OBSERVATION", l.constateLe);
  return !verdictFraicheur({ constateLe: l.constateLe }, f?.valideeRecente ?? null, officiel).ok;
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
  const releveLu = await lireReleve(prisma, TYPE_DE_RELEVE[l.releveType] ?? "OBSERVATION", l.releveId);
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
      ...vue(l, estPerimee(l, fraicheur), etatDuReleve(releveLu, CIBLE_DE_ENTITE[l.entityType] ?? "TRONCON", (l.tronconId ?? l.ouvrageId) as string)),
      historique: historique.map((h) => ({
        evenement: h.evenement, statutAvant: h.statutAvant, statutApres: h.statutApres, acteur: { id: h.acteur.id, nom: h.acteur.nomComplet },
        valeurProposee: h.valeurProposee, valeurOfficielle: h.valeurOfficielle, valeurOfficielleApres: h.valeurOfficielleApres, motif: h.motif, le: h.createdAt.toISOString(),
      })),
    },
  };
}

