/**
 * Dernier releve de terrain d'un troncon et de ses actifs (lot F1). LECTURE SEULE : une requete, aucune donnee copiee.
 *
 * LE « DERNIER » SE MESURE A LA DATE DU CONSTAT (`observeA`, `constateA`, `dateInspection`, `observeeLe`), jamais a la date
 * d'ecriture. Un telephone qui synchronise trois jours apres le passage ne devient pas, pour autant, le releve le plus recent. Une date
 * posterieure a maintenant est classee comme maintenant (`LEAST`) : une horloge fausse ne confisque pas le rang.
 *
 * CE QUI N'EST JAMAIS UN RELEVE AFFICHABLE : un releve rejete, un brouillon, un releve supprime logiquement, une portion remplacee.
 * Un rejet le retire.
 *
 * CE QU'IL NE FAIT PAS : il ne deduit rien. Une observation sans tronconId n'est pas rattachee « parce qu'elle est proche » : elle est
 * proposee dans `aConfirmer`, et un responsable confirme le rattachement par `/v2/observations/:id/appariement/confirmation`.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  enrichir, filtreRegionDefautSql, filtreRegionObservationSql, visibiliteReleve, type LigneReleve, type Portee, type ReleveResume,
} from "./lecture";
import { brancheDefaut, brancheInspection, brancheObservation, branchePortion, ordreDeClassement } from "./releves.sql";
import { constatsAffiches, type ConstatAffiche } from "./superposition.service";
import { lireTraces } from "./mises-a-jour.service";
import { provenancesDepuis, type ProvenanceOfficielle } from "./traces.noyau";

export const RAYON_A_CONFIRMER_TRONCON_M = 60;
export const RAYON_A_CONFIRMER_ACTIF_M = 50;
export const A_CONFIRMER_MAX_TRONCON = 20;
export const A_CONFIRMER_MAX_ACTIF = 3;

const iso = (d: Date) => d.toISOString();

function visibilites(portee: Portee) {
  return {
    o: visibiliteReleve(portee, Prisma.sql`o."agentId"`, Prisma.sql`o."missionId"`),
    d: visibiliteReleve(portee, Prisma.sql`d."constateParId"`, Prisma.sql`d."missionId"`),
    i: visibiliteReleve(portee, Prisma.sql`i."inspecteurId"`, Prisma.sql`i."missionId"`),
    p: visibiliteReleve(portee, Prisma.sql`p."creeParId"`, null),
  };
}

// ------------------------------------------------------------------ dernier releve du troncon proprement dit

export interface DernierReleveTroncon {
  genereLe: string;
  troncon: { id: string; code: string; nom: string; regionId: number; etatOfficiel: string; revetementOfficiel: string; dateDerniereEvaluation: string | null; etatProvenance: ProvenanceOfficielle | null };
  dernierReleve: ReleveResume | null;
  constats: { etat: ConstatAffiche | null; revetement: ConstatAffiche | null };
  propositionsEnAttente: number;
  aConfirmer: ReleveResume[];
  limites: { rayonAConfirmerM: number; aConfirmerMax: number; tronque: boolean };
}

/**
 * Les releves rattaches au troncon et a AUCUN actif : un releve d'ouvrage ou de chantier appartient a l'actif. La visibilite est dans
 * la requete ; la region du troncon a deja ete controlee par la route (404 masque).
 */
export async function dernierReleveDuTroncon(tronconId: string, portee: Portee, maintenant: Date = new Date()): Promise<DernierReleveTroncon | null> {
  const troncon = await prisma.troncon.findFirst({
    where: { id: tronconId, deletedAt: null },
    select: { id: true, code: true, nom: true, regionId: true, etat: true, revetement: true, dateDerniereEvaluation: true },
  });
  if (!troncon) return null;
  const m = iso(maintenant);
  const vis = visibilites(portee);

  const propres = Prisma.join([
    brancheObservation({ maintenant: m, limite: 1, ou: Prisma.sql`o."tronconId" = ${tronconId} AND o."ouvrageId" IS NULL AND o."chantierId" IS NULL AND ${vis.o}` }),
    brancheDefaut({ maintenant: m, limite: 1, ou: Prisma.sql`d."tronconId" = ${tronconId} AND d."ouvrageId" IS NULL AND ${vis.d}` }),
    brancheInspection({ maintenant: m, limite: 1, ou: Prisma.sql`i."tronconId" = ${tronconId} AND i."ouvrageId" IS NULL AND ${vis.i}` }),
    branchePortion({ maintenant: m, limite: 1, ou: Prisma.sql`p."tronconId" = ${tronconId} AND ${vis.p}` }),
  ], " UNION ALL ");

  // Candidats au rattachement : sans troncon, ouvrage ni chantier, a moins de 60 m du trace. Index GiST geographie des positions.
  const geomTroncon = Prisma.sql`(SELECT t2."geom"::geography FROM "troncons" t2 WHERE t2."id" = ${tronconId})`;
  const lus = A_CONFIRMER_MAX_TRONCON + 1;
  const aConfirmer = Prisma.join([
    brancheObservation({
      maintenant: m, limite: lus, distance: Prisma.sql`ST_Distance(o."geom"::geography, ${geomTroncon})`, ordre: Prisma.sql`"distanceM" ASC, o."id"`,
      ou: Prisma.sql`o."tronconId" IS NULL AND o."ouvrageId" IS NULL AND o."chantierId" IS NULL AND o."geom" IS NOT NULL
        AND ST_DWithin(o."geom"::geography, ${geomTroncon}, ${RAYON_A_CONFIRMER_TRONCON_M}) AND ${vis.o} AND ${filtreRegionObservationSql(portee)}`,
    }),
    brancheDefaut({
      maintenant: m, limite: lus, distance: Prisma.sql`ST_Distance(d."geom"::geography, ${geomTroncon})`, ordre: Prisma.sql`"distanceM" ASC, d."id"`,
      ou: Prisma.sql`d."tronconId" IS NULL AND d."ouvrageId" IS NULL AND d."geom" IS NOT NULL
        AND ST_DWithin(d."geom"::geography, ${geomTroncon}, ${RAYON_A_CONFIRMER_TRONCON_M}) AND ${vis.d} AND ${filtreRegionDefautSql(portee)}`,
    }),
  ], " UNION ALL ");

  // Une seule lecture des traces, pour la fraicheur des constats ET la provenance de la valeur officielle.
  const traces = lireTraces(prisma, [{ entityType: "Troncon", id: troncon.id }]);
  const [dernieres, candidats, nbEnAttente, constats, lignesTraces] = await Promise.all([
    prisma.$queryRaw<LigneReleve[]>`SELECT * FROM (${propres}) c ORDER BY ${ordreDeClassement(Prisma.sql`c."constateLe"`, Prisma.sql`c."id"`, m)} LIMIT 1`,
    prisma.$queryRaw<LigneReleve[]>`SELECT * FROM (${aConfirmer}) c ORDER BY c."distanceM" ASC, c."id" LIMIT ${lus}`,
    prisma.miseAJourTerrain.count({ where: { tronconId, statut: "A_VALIDER" } }),
    constatsAffiches([{ entityType: "Troncon", id: troncon.id, officiel: { etat: troncon.etat, revetement: troncon.revetement } }], portee, traces),
    traces,
  ]);
  const provenances = provenancesDepuis(lignesTraces);
  const [resumes, resumesAConfirmer] = await Promise.all([
    enrichir(dernieres, { rattachement: "CONFIRME", maintenant, portee }),
    enrichir(candidats.slice(0, A_CONFIRMER_MAX_TRONCON), { rattachement: "A_CONFIRMER", maintenant, portee }),
  ]);
  const c = constats.get(`Troncon:${troncon.id}`) ?? {};
  return {
    genereLe: m,
    troncon: {
      id: troncon.id, code: troncon.code, nom: troncon.nom, regionId: troncon.regionId, etatOfficiel: troncon.etat, revetementOfficiel: troncon.revetement,
      dateDerniereEvaluation: troncon.dateDerniereEvaluation ? iso(troncon.dateDerniereEvaluation) : null,
      etatProvenance: provenances.get(`Troncon:${troncon.id}`) ?? null,
    },
    dernierReleve: resumes[0] ?? null,
    constats: { etat: c.etat ?? null, revetement: c.revetement ?? null },
    propositionsEnAttente: nbEnAttente,
    aConfirmer: resumesAConfirmer,
    limites: { rayonAConfirmerM: RAYON_A_CONFIRMER_TRONCON_M, aConfirmerMax: A_CONFIRMER_MAX_TRONCON, tronque: candidats.length > A_CONFIRMER_MAX_TRONCON },
  };
}

// ------------------------------------------------------------------ actifs du troncon

export const TYPES_ACTIF = ["OUVRAGE", "POINT_NOIR", "POSTE", "CHANTIER", "PORTION"] as const;
export type TypeActif = (typeof TYPES_ACTIF)[number];

export type MotifAbsence =
  | "AUCUN_RELEVE"
  | "AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE"
  | "PORTION_NON_ISSUE_DU_TERRAIN";

export interface ItemActif {
  id: string;
  code: string | null;
  libelle: string;
  etatOfficiel: string | null;
  dernierReleve: ReleveResume | null;
  motifAbsence: MotifAbsence | null;
  constat: ConstatAffiche | null;
  /** Ouvrage : d'ou vient son etat officiel (inspection non validee, mise a jour validee...). */
  etatProvenance?: ProvenanceOfficielle | null;
  aConfirmer: ReleveResume[];
  portion?: { debutM: number; finM: number; etat: string | null; revetement: string | null; praticabilite: string | null; origine: string };
}

export interface ReponseActifs { tronconId: string; type: TypeActif; genereLe: string; items: ItemActif[]; suivant: string | null }

interface PageActifs {
  base: Array<{ id: string; code: string | null; libelle: string; etatOfficiel: string | null; portion?: ItemActif["portion"] & { terrain: boolean } }>;
  suivant: string | null;
}

/** Une page d'actifs du troncon, par identifiant croissant (curseur stable), region de l'actif controlee pour un compte regional. */
async function pageActifs(type: TypeActif, tronconId: string, portee: Portee, limite: number, apres: string | undefined): Promise<PageActifs> {
  const commun = { orderBy: { id: "asc" as const }, take: limite + 1 };
  const cur = apres ? { id: { gt: apres } } : {};
  const region = portee.regions === null ? {} : { regionId: { in: [...portee.regions] } };
  const coupe = <T extends { id: string }>(lignes: T[]) => ({ page: lignes.slice(0, limite), suivant: lignes.length > limite ? lignes[limite - 1].id : null });
  switch (type) {
    case "OUVRAGE": {
      const { page, suivant } = coupe(await prisma.ouvrage.findMany({ where: { tronconId, deletedAt: null, ...region, ...cur }, select: { id: true, nom: true, code: true, etat: true }, ...commun }));
      return { base: page.map((o) => ({ id: o.id, code: o.code, libelle: o.nom, etatOfficiel: o.etat })), suivant };
    }
    case "POINT_NOIR": {
      const { page, suivant } = coupe(await prisma.pointNoir.findMany({ where: { tronconId, deletedAt: null, ...region, ...cur }, select: { id: true, description: true }, ...commun }));
      return { base: page.map((p) => ({ id: p.id, code: null, libelle: p.description, etatOfficiel: null })), suivant };
    }
    case "POSTE": {
      const { page, suivant } = coupe(await prisma.poste.findMany({ where: { tronconId, deletedAt: null, ...region, ...cur }, select: { id: true, nom: true }, ...commun }));
      return { base: page.map((p) => ({ id: p.id, code: null, libelle: p.nom, etatOfficiel: null })), suivant };
    }
    case "CHANTIER": {
      const { page, suivant } = coupe(await prisma.chantier.findMany({ where: { tronconId, deletedAt: null, ...region, ...cur }, select: { id: true, intitule: true }, ...commun }));
      return { base: page.map((c) => ({ id: c.id, code: null, libelle: c.intitule, etatOfficiel: null })), suivant };
    }
    case "PORTION": {
      const { page, suivant } = coupe(await prisma.portion.findMany({
        where: { tronconId, deletedAt: null, remplaceeLe: null, statutValidation: { not: "REJETE" }, ...cur },
        select: { id: true, debutM: true, finM: true, etat: true, revetement: true, praticabilite: true, origine: true },
        ...commun,
      }));
      return {
        base: page.map((p) => ({
          id: p.id, code: null, libelle: `${p.debutM} - ${p.finM} m`, etatOfficiel: null,
          portion: { debutM: p.debutM, finM: p.finM, etat: p.etat, revetement: p.revetement, praticabilite: p.praticabilite, origine: p.origine, terrain: p.origine === "SAISIE_TERRAIN" },
        })),
        suivant,
      };
    }
  }
}

/** Le dernier releve de chaque actif de la page : un seul tour de base par nature d'actif. */
export async function actifsDuTroncon(
  opts: { tronconId: string; type: TypeActif; limite: number; apres?: string; portee: Portee; maintenant?: Date },
): Promise<ReponseActifs> {
  const maintenant = opts.maintenant ?? new Date();
  const m = iso(maintenant);
  const { base, suivant } = await pageActifs(opts.type, opts.tronconId, opts.portee, opts.limite, opts.apres);
  const ids = base.map((b) => b.id);
  const vis = visibilites(opts.portee);
  const parActif = new Map<string, ReleveResume>();
  const candidatsParActif = new Map<string, ReleveResume[]>();

  if (ids.length > 0) {
    if (opts.type === "OUVRAGE") {
      const lignes = await prisma.$queryRaw<LigneReleve[]>`
        SELECT DISTINCT ON (c."ouvrageId") c.* FROM (${Prisma.join([
          brancheObservation({ maintenant: m, ou: Prisma.sql`o."ouvrageId" = ANY(${ids}::text[]) AND ${vis.o}` }),
          brancheDefaut({ maintenant: m, ou: Prisma.sql`d."ouvrageId" = ANY(${ids}::text[]) AND ${vis.d}` }),
          brancheInspection({ maintenant: m, ou: Prisma.sql`i."ouvrageId" = ANY(${ids}::text[]) AND ${vis.i}` }),
        ], " UNION ALL ")}) c
        ORDER BY c."ouvrageId", ${ordreDeClassement(Prisma.sql`c."constateLe"`, Prisma.sql`c."id"`, m)}`;
      for (const [i, r] of (await enrichir(lignes, { rattachement: "CONFIRME", maintenant, portee: opts.portee })).entries()) parActif.set(lignes[i].ouvrageId as string, r);
    } else if (opts.type === "CHANTIER") {
      // Seule l'observation porte un lien de chantier (ni defaut ni inspection).
      const lignes = await prisma.$queryRaw<LigneReleve[]>`
        SELECT DISTINCT ON (c."chantierId") c.* FROM (${brancheObservation({ maintenant: m, ou: Prisma.sql`o."chantierId" = ANY(${ids}::text[]) AND ${vis.o}` })}) c
        ORDER BY c."chantierId", ${ordreDeClassement(Prisma.sql`c."constateLe"`, Prisma.sql`c."id"`, m)}`;
      for (const [i, r] of (await enrichir(lignes, { rattachement: "CONFIRME", maintenant, portee: opts.portee })).entries()) parActif.set(lignes[i].chantierId as string, r);
    } else if (opts.type === "PORTION") {
      const lignes = await prisma.$queryRaw<LigneReleve[]>`
        SELECT c.* FROM (${branchePortion({ maintenant: m, ou: Prisma.sql`p."id" = ANY(${ids}::text[]) AND ${vis.p}` })}) c`;
      for (const [i, r] of (await enrichir(lignes, { rattachement: "CONFIRME", maintenant, portee: opts.portee })).entries()) parActif.set(lignes[i].id, r);
    } else {
      // POINT_NOIR et POSTE : AUCUN lien de releve dans le modele. Les observations et defauts du meme troncon a moins de 50 m sont
      // des CANDIDATS, jamais comptes comme dernier releve. La table de l'actif est choisie ici, jamais depuis la requete.
      const table = opts.type === "POINT_NOIR" ? Prisma.raw('"points_noirs"') : Prisma.raw('"postes"');
      const lignes = await prisma.$queryRaw<Array<LigneReleve & { actifId: string }>>`
        WITH a AS (SELECT x."id", x."geom" FROM ${table} x WHERE x."id" = ANY(${ids}::text[]) AND x."geom" IS NOT NULL)
        SELECT a."id" AS "actifId", c.* FROM a CROSS JOIN LATERAL (
          SELECT * FROM (${Prisma.join([
            brancheObservation({
              maintenant: m, distance: Prisma.sql`ST_Distance(o."geom"::geography, a."geom"::geography)`,
              ou: Prisma.sql`o."tronconId" = ${opts.tronconId} AND o."ouvrageId" IS NULL AND o."chantierId" IS NULL AND o."geom" IS NOT NULL
                AND ST_DWithin(o."geom"::geography, a."geom"::geography, ${RAYON_A_CONFIRMER_ACTIF_M}) AND ${vis.o}`,
            }),
            brancheDefaut({
              maintenant: m, distance: Prisma.sql`ST_Distance(d."geom"::geography, a."geom"::geography)`,
              ou: Prisma.sql`d."tronconId" = ${opts.tronconId} AND d."ouvrageId" IS NULL AND d."geom" IS NOT NULL
                AND ST_DWithin(d."geom"::geography, a."geom"::geography, ${RAYON_A_CONFIRMER_ACTIF_M}) AND ${vis.d}`,
            }),
          ], " UNION ALL ")}) u ORDER BY u."distanceM" ASC, u."id" LIMIT ${A_CONFIRMER_MAX_ACTIF}
        ) c`;
      const resumes = await enrichir(lignes, { rattachement: "A_CONFIRMER", maintenant, portee: opts.portee });
      for (const [i, r] of resumes.entries()) {
        const id = lignes[i].actifId;
        (candidatsParActif.get(id) ?? candidatsParActif.set(id, []).get(id)!).push(r);
      }
    }
  }

  // Ouvrages seulement : constat affiche et provenance de l'etat officiel, sur une seule lecture des traces.
  const cibles = opts.type === "OUVRAGE" ? base.map((b) => ({ entityType: "Ouvrage" as const, id: b.id, officiel: { etat: b.etatOfficiel } })) : [];
  const traces = lireTraces(prisma, cibles);
  const [constats, lignesTraces] = await Promise.all([constatsAffiches(cibles, opts.portee, traces), traces]);
  const provenances = provenancesDepuis(lignesTraces);

  const items: ItemActif[] = base.map((b) => {
    const releve = parActif.get(b.id) ?? null;
    let motif: MotifAbsence | null = null;
    if (!releve) {
      motif = opts.type === "POINT_NOIR" || opts.type === "POSTE" ? "AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE"
        : opts.type === "PORTION" && b.portion && !b.portion.terrain ? "PORTION_NON_ISSUE_DU_TERRAIN" : "AUCUN_RELEVE";
    }
    const { terrain: _terrain, ...portion } = b.portion ?? { terrain: false };
    void _terrain;
    return {
      id: b.id, code: b.code, libelle: b.libelle, etatOfficiel: b.etatOfficiel, dernierReleve: releve, motifAbsence: motif,
      constat: constats.get(`Ouvrage:${b.id}`)?.etat ?? null,
      ...(opts.type === "OUVRAGE" ? { etatProvenance: provenances.get(`Ouvrage:${b.id}`) ?? null } : {}),
      aConfirmer: candidatsParActif.get(b.id) ?? [],
      ...(b.portion ? { portion: portion as NonNullable<ItemActif["portion"]> } : {}),
    };
  });
  return { tronconId: opts.tronconId, type: opts.type, genereLe: m, items, suivant };
}
