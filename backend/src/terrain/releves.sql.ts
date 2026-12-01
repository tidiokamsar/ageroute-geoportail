/**
 * Les quatre branches SQL d'un releve de terrain (observation, defaut, inspection, portion), a colonnes IDENTIQUES (voir
 * `LigneReleve` dans `lecture.ts`), pour s'unir (`UNION ALL`) sans jamais rien copier.
 *
 * Chaque branche joint les tables qui servent aux filtres de region (alias `t`, `ou`, `ch`, `mi`, `ob*`) : l'appelant pose son
 * predicat `ou` avec les alias de la branche, et les fragments `filtreRegion*Sql` de `lecture.ts` s'y appliquent tels quels.
 *
 * SQL A VALEURS LIEES. Aucune valeur n'est concatenee : `Prisma.sql` lie chaque parametre. Les seuls fragments textuels sont des noms
 * de colonnes ecrits dans ce fichier.
 */

import { Prisma } from "@prisma/client";

export interface OptionsBranche {
  /** Predicat sur la branche (alias `o`, `d`, `i`, `p` et leurs jointures). */
  ou: Prisma.Sql;
  /** Expression SQL de la distance en metres (candidats a confirmer). Absente : NULL. */
  distance?: Prisma.Sql;
  /** Garde les N premiers de la branche, dans l'ordre. Absent : pas de limite. */
  limite?: number;
  /** Instant de reference (ISO) : une date de constat posterieure compte comme celui-ci. */
  maintenant: string;
  /** Ordre force (candidats a confirmer : du plus proche). Par defaut : le plus recent par date de constat. */
  ordre?: Prisma.Sql;
}

/**
 * Classement d'un releve : les dates plausibles d'abord (les plus recentes), puis celles qui depassent maintenant d'un jour (horloge
 * fausse : revue F1, m1). Une date de 2030 ne prend JAMAIS le rang d'un releve reellement passe ; elle reste rendue, avec `dateFuture`,
 * quand il n'y a rien d'autre.
 */
export const ordreDeClassement = (constat: Prisma.Sql, id: Prisma.Sql, maintenant: string): Prisma.Sql =>
  Prisma.sql`(${constat} > ${maintenant}::timestamp + interval '1 day') ASC, ${constat} DESC, ${id} DESC`;

function bornes(o: OptionsBranche, constat: Prisma.Sql, id: Prisma.Sql): Prisma.Sql {
  if (o.limite === undefined) return Prisma.empty;
  const ordre = o.ordre ?? ordreDeClassement(constat, id, o.maintenant);
  return Prisma.sql`ORDER BY ${ordre} LIMIT ${o.limite}`;
}

const distance = (o: OptionsBranche) => o.distance ?? Prisma.sql`NULL::float8`;

/**
 * Les observations « conteneurs » d'un defaut sont exclues (NOT EXISTS) : le defaut les represente, les compter ferait compter DEUX FOIS le
 * meme constat. Les lots de photos automatiques (lot G2, `natureCapture`) sont exclus aussi : une photo n'est jamais un constat, un lot
 * ne devient ni le dernier releve d'un troncon, ni une epingle de la carte, ni un candidat a confirmer.
 */
export function brancheObservation(o: OptionsBranche): Prisma.Sql {
  return Prisma.sql`(SELECT 'OBSERVATION'::text AS "nature", o."id", o."observeA" AS "constateLe", o."createdAt" AS "ecritLe",
         o."agentId" AS "auteurId", u."nomComplet" AS "auteurNom", o."type"::text AS "libelle", o."gravite"::text AS "gravite",
         o."statut"::text AS "statutBrut", NULL::text AS "source", o."tronconId", o."ouvrageId", o."chantierId",
         COALESCE(o."lat", ST_Y(o."geom")) AS "lat", COALESCE(o."lon", ST_X(o."geom")) AS "lon", ${distance(o)} AS "distanceM",
         NULL::int AS "nbPhotosLigne", NULL::text AS "fichierLigne", NULL::text AS "observationPhotosId"
    FROM "observations" o
    JOIN "users" u ON u."id" = o."agentId"
    LEFT JOIN "troncons" t ON t."id" = o."tronconId"
    LEFT JOIN "ouvrages" ou ON ou."id" = o."ouvrageId"
    LEFT JOIN "chantiers" ch ON ch."id" = o."chantierId"
    LEFT JOIN "missions" mi ON mi."id" = o."missionId"
   WHERE o."deletedAt" IS NULL AND o."statut" NOT IN ('BROUILLON', 'REJETEE') AND o."natureCapture" IS NULL
     AND NOT EXISTS (SELECT 1 FROM "defauts" dc WHERE dc."observationId" = o."id")
     AND ${o.ou}
   ${bornes(o, Prisma.sql`o."observeA"`, Prisma.sql`o."id"`)})`;
}

export function brancheDefaut(o: OptionsBranche): Prisma.Sql {
  return Prisma.sql`(SELECT 'DEFAUT'::text AS "nature", d."id", d."constateA" AS "constateLe", d."createdAt" AS "ecritLe",
         d."constateParId" AS "auteurId", u."nomComplet" AS "auteurNom", cd."libelle" AS "libelle", d."gravite"::text AS "gravite",
         d."statutValidation"::text AS "statutBrut", NULL::text AS "source", d."tronconId", d."ouvrageId", NULL::text AS "chantierId",
         COALESCE(d."lat", ST_Y(d."geom")) AS "lat", COALESCE(d."lon", ST_X(d."geom")) AS "lon", ${distance(o)} AS "distanceM",
         NULL::int AS "nbPhotosLigne", NULL::text AS "fichierLigne", NULL::text AS "observationPhotosId"
    FROM "defauts" d
    JOIN "users" u ON u."id" = d."constateParId"
    JOIN "catalogue_defauts" cd ON cd."id" = d."catalogueId"
    LEFT JOIN "troncons" t ON t."id" = d."tronconId"
    LEFT JOIN "ouvrages" ou ON ou."id" = d."ouvrageId"
    LEFT JOIN "missions" mi ON mi."id" = d."missionId"
    LEFT JOIN "observations" ob ON ob."id" = d."observationId"
    LEFT JOIN "troncons" obt ON obt."id" = ob."tronconId"
    LEFT JOIN "ouvrages" obou ON obou."id" = ob."ouvrageId"
    LEFT JOIN "chantiers" obch ON obch."id" = ob."chantierId"
    LEFT JOIN "missions" obmi ON obmi."id" = ob."missionId"
   WHERE d."deletedAt" IS NULL AND d."statutValidation" <> 'REJETE'
     AND ${o.ou}
   ${bornes(o, Prisma.sql`d."constateA"`, Prisma.sql`d."id"`)})`;
}

export function brancheInspection(o: OptionsBranche): Prisma.Sql {
  return Prisma.sql`(SELECT 'INSPECTION'::text AS "nature", i."id", i."dateInspection" AS "constateLe", i."createdAt" AS "ecritLe",
         i."inspecteurId" AS "auteurId", u."nomComplet" AS "auteurNom", i."type" AS "libelle", NULL::text AS "gravite",
         i."statutValidation"::text AS "statutBrut", NULL::text AS "source", i."tronconId", i."ouvrageId", NULL::text AS "chantierId",
         i."lat", i."lon", ${distance(o)} AS "distanceM",
         cardinality(i."photos") AS "nbPhotosLigne", i."photos"[1] AS "fichierLigne", NULL::text AS "observationPhotosId"
    FROM "inspections" i
    JOIN "users" u ON u."id" = i."inspecteurId"
    LEFT JOIN "troncons" t ON t."id" = i."tronconId"
    LEFT JOIN "ouvrages" ou ON ou."id" = i."ouvrageId"
   WHERE i."deletedAt" IS NULL AND (i."statutValidation" IS NULL OR i."statutValidation" <> 'REJETE')
     AND ${o.ou}
   ${bornes(o, Prisma.sql`i."dateInspection"`, Prisma.sql`i."id"`)})`;
}

/** Portions de TERRAIN seulement (`SAISIE_TERRAIN`, y compris celles du roulage), courantes, datees, non rejetees. */
export function branchePortion(o: OptionsBranche): Prisma.Sql {
  return Prisma.sql`(SELECT 'PORTION'::text AS "nature", p."id", p."observeeLe" AS "constateLe", p."createdAt" AS "ecritLe",
         p."creeParId" AS "auteurId", u."nomComplet" AS "auteurNom", NULL::text AS "libelle", NULL::text AS "gravite",
         p."statutValidation"::text AS "statutBrut", p."source", p."tronconId", NULL::text AS "ouvrageId", NULL::text AS "chantierId",
         NULL::float8 AS "lat", NULL::float8 AS "lon", ${distance(o)} AS "distanceM",
         NULL::int AS "nbPhotosLigne", NULL::text AS "fichierLigne", p."observationId" AS "observationPhotosId"
    FROM "portions" p
    JOIN "users" u ON u."id" = p."creeParId"
    LEFT JOIN "troncons" t ON t."id" = p."tronconId"
   WHERE p."deletedAt" IS NULL AND p."remplaceeLe" IS NULL AND p."origine" = 'SAISIE_TERRAIN' AND p."observeeLe" IS NOT NULL
     AND p."statutValidation" <> 'REJETE'
     AND ${o.ou}
   ${bornes(o, Prisma.sql`p."observeeLe"`, Prisma.sql`p."id"`)})`;
}
