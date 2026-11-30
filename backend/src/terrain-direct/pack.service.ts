/**
 * Pack geographique du « troncon en direct » (lot G1) : les requetes.
 *
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 2. Les regles de perimetre sont dans `pack.noyau.ts`.
 *
 * LECTURE SEULE, ET UNIQUEMENT DES VALEURS OFFICIELLES
 *
 * Ce service lit `troncons`, `ouvrages`, `regions`, `missions`, `programme_troncons`, `chantiers` et `valeurs_qualite` (pour le seul
 * drapeau `etatDeclare`). Il ne lit AUCUNE table de constat : ni les propositions de mise a jour depuis un releve, ni les
 * observations, ni les defauts, ni les portions, ni les inspections. Un constat non valide ne peut donc pas entrer dans un pack :
 * `securite/non-contamination.test.ts` le verifie par le code source (ce fichier n'est pas dans sa liste blanche, et ne doit pas y
 * entrer), le banc `pack-troncons.integration.mts` par les reponses.
 *
 * LE PERIMETRE EST APPLIQUE DANS LA REQUETE, jamais apres coup : un troncon hors perimetre n'est pas lu.
 */

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { fragmentPerimetre } from "../lib/reseau";
import { perimetre as visibiliteMission } from "../field/missions.regles";
import {
  DELAI_REQUETE_MS, PLAFOND_OUVRAGES, PLAFOND_TRONCONS, VERSION_PACK, encoderCurseur, resoudrePerimetre, toleranceEnDegres,
  type DemandePack, type MissionPack, type PerimetrePack, type RefusPerimetre, type Reseau,
} from "./pack.noyau";

export class ErreurPack extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ErreurPack";
  }
}

/** Vrai si la base a annule une requete pour depassement de delai (57014), ou si la transaction de Prisma a expire (P2028). */
export function estDelaiDepasse(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    const code = (e.meta as { code?: unknown } | undefined)?.code;
    if (code === "57014" || e.code === "P2028") return true;
  }
  const texte = e instanceof Error ? e.message : String(e);
  return /statement timeout|InterruptedException|57014/i.test(texte);
}

export interface TronconPack {
  id: string;
  code: string;
  nom: string;
  classe: string;
  revetement: string;
  /** Etat OFFICIEL (colonne `troncons.etat`). */
  etat: string;
  /** Vrai si l'etat vient d'une declaration importee non verifiee (meme definition que `GET /api/troncons/geo`). */
  etatDeclare: boolean;
  /** Longueur geodesique du trace D'ORIGINE, en metres. */
  longueurM: number;
  /** Longueur declaree (donnee metier). */
  longueurKm: number;
  regionId: number;
  pkDebut: number | null;
  pkFin: number | null;
  evalueLe: string | null;
  /** Trace simplifie, polyligne encodee a 5 decimales. */
  trace: string;
}

export interface OuvragePack {
  id: string;
  nom: string;
  type: string;
  etat: string;
  tronconId: string | null;
  regionId: number;
  lat: number;
  lon: number;
  abscisseM: number | null;
  pk: number | null;
}

export interface ReponsePack {
  version: number;
  genereLe: string;
  empreinte: string;
  perimetre: {
    regions: { id: number; nom: string }[];
    mission: { id: string; code: string; corridorKm: number } | null;
    corridor: { defini: boolean; repli: PerimetrePack["repli"]; troncons: number; horsPerimetre: number } | null;
    reseau: Reseau;
  };
  simplification: { toleranceM: number; methode: "ST_SimplifyPreserveTopology" | "AUCUNE"; encodage: "polyline5" };
  totaux: { troncons: number; ouvrages: number };
  page: { limite: number; suivant: string | null };
  troncons: TronconPack[];
  ouvrages: OuvragePack[];
  ouvragesTronques: boolean;
}

export interface OptionsPack extends DemandePack {
  corridorKm: number;
  reseau: Reseau;
  toleranceM: number;
  limite: number;
  /** Dernier identifiant rendu par la page precedente. */
  apres?: string;
  /** L'en-tete seul. */
  resume: boolean;
}

type Tx = Prisma.TransactionClient;
type Compte = { id: string; role: string };

interface MissionLue extends MissionPack {
  tronconsIds: string[];
}

/**
 * La mission demandee, SI le compte la voit : meme regle que `GET /api/v2/missions` (un INSPECTEUR ne voit que les missions qui lui
 * sont assignees ou qu'il a creees ; un compte regional, que celles de ses regions). `null` dans tous les autres cas : la route repond
 * le meme 404 pour « inconnue », « supprimee », « pas a vous » et « hors perimetre ».
 */
async function lireMission(tx: Tx, compte: Compte, regions: readonly number[] | null, missionId: string): Promise<MissionLue | null> {
  const m = await tx.mission.findFirst({
    where: { id: missionId, ...visibiliteMission(compte), ...(regions === null ? {} : { regionId: { in: [...regions] } }) },
    select: { id: true, code: true, regionId: true, programmeId: true, chantierId: true },
  });
  if (!m) return null;

  const ids = new Set<string>();
  if (m.programmeId) {
    const lignes = await tx.$queryRaw<{ tronconId: string }[]>`SELECT "tronconId" FROM "programme_troncons" WHERE "programmeId" = ${m.programmeId}`;
    for (const l of lignes) ids.add(l.tronconId);
  }
  if (m.chantierId) {
    const c = await tx.chantier.findUnique({ where: { id: m.chantierId }, select: { tronconId: true } });
    if (c?.tronconId) ids.add(c.tronconId);
  }
  const geom = await tx.$queryRaw<{ a: boolean }[]>`SELECT ("emprise" IS NOT NULL OR "itineraire" IS NOT NULL) AS a FROM "missions" WHERE "id" = ${missionId}`;
  const tronconsIds = [...ids];
  return { id: m.id, code: m.code, regionId: m.regionId, tronconsIds, corridorDefini: tronconsIds.length > 0 || geom[0]?.a === true };
}

interface Selection {
  p: PerimetrePack;
  reseau: Reseau;
  mission: MissionLue | undefined;
  corridorM: number;
}

/**
 * Le corridor : troncons a moins de `corridorM` des geometries de reference de la mission (emprise, itineraire, troncons de son
 * programme et de son chantier). `ST_DWithin` sur la geographie : il raisonne en metres et se sert de l'index GiST fonctionnel
 * `troncons ((geom::geography))`. Une sous-requete vide quand aucun corridor ne s'ajoute.
 */
function corridorSql(s: Selection): Prisma.Sql {
  if (!s.p.avecCorridor || !s.mission) return Prisma.sql`SELECT NULL::text AS id WHERE false`;
  const ids = s.mission.tronconsIds;
  return Prisma.sql`
    SELECT DISTINCT c."id"
      FROM "troncons" c
      JOIN (
        SELECT m."emprise" AS g FROM "missions" m WHERE m."id" = ${s.mission.id} AND m."emprise" IS NOT NULL
        UNION ALL
        SELECT m."itineraire" FROM "missions" m WHERE m."id" = ${s.mission.id} AND m."itineraire" IS NOT NULL
        UNION ALL
        SELECT b."geom" FROM "troncons" b WHERE b."id" = ANY(${ids}::text[]) AND b."geom" IS NOT NULL AND b."deletedAt" IS NULL
      ) ref ON ST_DWithin(c."geom"::geography, ref.g::geography, ${s.corridorM}::double precision)
     WHERE c."deletedAt" IS NULL AND c."geom" IS NOT NULL`;
}

/** Ce qui fait qu'un troncon `t` est dans le pack. Le perimetre regional du compte s'applique EN DERNIER, a tout. */
function filtreTroncons(s: Selection): Prisma.Sql {
  const restreint = s.p.restreintA === null ? Prisma.empty : Prisma.sql`AND t."regionId" = ANY(${s.p.restreintA}::int[])`;
  return Prisma.sql`
    t."deletedAt" IS NULL AND t."geom" IS NOT NULL AND ST_GeometryType(t."geom") = 'ST_LineString'
    ${fragmentPerimetre(s.reseau === "tout" ? "tout" : "reference", 't."sourceReference"')}
    AND (t."regionId" = ANY(${s.p.regions}::int[]) OR t."id" IN (SELECT k."id" FROM corridor k))
    ${restreint}`;
}

function filtreOuvrages(s: Selection): Prisma.Sql {
  const restreint = s.p.restreintA === null ? Prisma.empty : Prisma.sql`AND o."regionId" = ANY(${s.p.restreintA}::int[])`;
  return Prisma.sql`
    o."deletedAt" IS NULL AND o."geom" IS NOT NULL
    AND (o."regionId" = ANY(${s.p.regions}::int[]) OR o."tronconId" IN (SELECT k."id" FROM corridor k))
    ${restreint}`;
}

interface LigneTotaux { nt: bigint; ht: string | null; no: bigint; ho: string | null; nc: bigint; nh: bigint }

/**
 * Totaux et empreinte du CONTENU, en une requete. L'empreinte porte sur les attributs rendus et sur la geometrie d'origine : un
 * etat officiel qui change, un troncon ajoute, retire ou retrace la modifient. Elle ne depend pas de la page demandee.
 */
async function lireTotaux(tx: Tx, s: Selection): Promise<LigneTotaux> {
  const corridor = corridorSql(s);
  const horsPerimetre = s.p.restreintA === null
    ? Prisma.sql`0::bigint`
    : Prisma.sql`(SELECT count(*) FROM corridor k JOIN "troncons" x ON x."id" = k."id" WHERE NOT (x."regionId" = ANY(${s.p.restreintA}::int[])))`;
  const lignes = await tx.$queryRaw<LigneTotaux[]>`
    WITH corridor AS MATERIALIZED (${corridor}),
    tr AS (
      SELECT t."id",
             md5(concat_ws('|', t."id", t."code", t."nom", t."classe"::text, t."revetement"::text, t."etat"::text, t."regionId"::text,
                           t."longueurKm"::text, t."pkDebut"::text, t."pkFin"::text, coalesce(t."dateDerniereEvaluation"::text, ''),
                           (EXISTS (SELECT 1 FROM "valeurs_qualite" q WHERE q."entityType" = 'Troncon' AND q."entityId" = t."id"
                                       AND q."champ" = 'etat' AND q."statut" = 'IMPORTED_UNVERIFIED'))::text,
                           md5(ST_AsEWKB(t."geom")))) AS h
        FROM "troncons" t
       WHERE ${filtreTroncons(s)}
    ),
    ou AS (
      SELECT o."id",
             md5(concat_ws('|', o."id", o."nom", o."type"::text, o."etat"::text, coalesce(o."tronconId", ''), o."regionId"::text,
                           coalesce(o."pk"::text, ''), md5(ST_AsEWKB(o."geom")))) AS h
        FROM "ouvrages" o
       WHERE ${filtreOuvrages(s)}
    )
    SELECT (SELECT count(*) FROM tr) AS nt,
           (SELECT md5(string_agg(h, '' ORDER BY "id" COLLATE "C")) FROM tr) AS ht,
           (SELECT count(*) FROM ou) AS no,
           (SELECT md5(string_agg(h, '' ORDER BY "id" COLLATE "C")) FROM ou) AS ho,
           (SELECT count(*) FROM corridor) AS nc,
           ${horsPerimetre} AS nh`;
  return lignes[0];
}

interface LigneTroncon {
  id: string; code: string; nom: string; classe: string; revetement: string; etat: string; etatDeclare: boolean;
  longueurM: number; longueurKm: number; regionId: number; pkDebut: number | null; pkFin: number | null; evalueLe: Date | null;
  trace: string | null;
}

async function lirePage(tx: Tx, s: Selection, o: OptionsPack): Promise<LigneTroncon[]> {
  const corridor = corridorSql(s);
  const tol = toleranceEnDegres(o.toleranceM);
  const apres = o.apres === undefined ? Prisma.empty : Prisma.sql`AND t."id" COLLATE "C" > ${o.apres}`;
  return tx.$queryRaw<LigneTroncon[]>`
    WITH corridor AS MATERIALIZED (${corridor})
    SELECT t."id", t."code", t."nom", t."classe"::text AS "classe", t."revetement"::text AS "revetement", t."etat"::text AS "etat",
           -- Un etat DECLARE n'est pas un etat CONSTATE : meme definition que la carte (troncons.service, listGeo).
           EXISTS (SELECT 1 FROM "valeurs_qualite" q WHERE q."entityType" = 'Troncon' AND q."entityId" = t."id"
                      AND q."champ" = 'etat' AND q."statut" = 'IMPORTED_UNVERIFIED') AS "etatDeclare",
           -- Longueur du trace D'ORIGINE : l'abscisse locale s'y rapporte, pour rester comparable a celle du serveur.
           ST_Length(t."geom"::geography) AS "longueurM",
           t."longueurKm", t."regionId", t."pkDebut", t."pkFin", t."dateDerniereEvaluation" AS "evalueLe",
           -- ST_SimplifyPreserveTopology garde les extremites et ne rend jamais une ligne vide sur un trace court.
           ST_AsEncodedPolyline(CASE WHEN ${tol}::float8 > 0 THEN ST_SimplifyPreserveTopology(t."geom", ${tol}::float8) ELSE t."geom" END, 5) AS "trace"
      FROM "troncons" t
     WHERE ${filtreTroncons(s)} ${apres}
     ORDER BY t."id" COLLATE "C"
     LIMIT ${o.limite + 1}`;
}

interface LigneOuvrage {
  id: string; nom: string; type: string; etat: string; tronconId: string | null; regionId: number; lat: number; lon: number;
  abscisseM: number | null; pk: number | null;
}

async function lireOuvrages(tx: Tx, s: Selection): Promise<LigneOuvrage[]> {
  const corridor = corridorSql(s);
  return tx.$queryRaw<LigneOuvrage[]>`
    WITH corridor AS MATERIALIZED (${corridor})
    SELECT o."id", o."nom", o."type"::text AS "type", o."etat"::text AS "etat", o."tronconId", o."regionId",
           ST_Y(o."geom") AS "lat", ST_X(o."geom") AS "lon", o."pk",
           CASE WHEN tt."geom" IS NOT NULL THEN ST_LineLocatePoint(tt."geom", o."geom") * ST_Length(tt."geom"::geography) END AS "abscisseM"
      FROM "ouvrages" o
      LEFT JOIN "troncons" tt ON tt."id" = o."tronconId" AND tt."deletedAt" IS NULL AND tt."geom" IS NOT NULL
                              AND ST_GeometryType(tt."geom") = 'ST_LineString'
     WHERE ${filtreOuvrages(s)}
     ORDER BY o."id" COLLATE "C"
     LIMIT ${PLAFOND_OUVRAGES + 1}`;
}

const arrondi = (v: number | null, decimales: number): number | null => {
  if (v === null || !Number.isFinite(Number(v))) return null;
  const f = 10 ** decimales;
  return Math.round(Number(v) * f) / f;
};

/**
 * Empreinte du pack : perimetre, parametres et contenu. Deux reponses de meme empreinte portent le meme pack ; elle est la meme sur
 * toutes les pages d'un telechargement.
 */
export function empreintePack(parts: {
  regions: readonly number[]; restreintA: readonly number[] | null; missionId: string | null; corridorKm: number; reseau: Reseau;
  toleranceM: number; totaux: { nt: number; ht: string | null; no: number; ho: string | null };
}): string {
  const texte = [
    `v${VERSION_PACK}`, parts.regions.join(","), parts.restreintA === null ? "national" : parts.restreintA.join(","),
    parts.missionId ?? "-", parts.missionId ? String(parts.corridorKm) : "-", parts.reseau, String(parts.toleranceM),
    String(parts.totaux.nt), parts.totaux.ht ?? "-", String(parts.totaux.no), parts.totaux.ho ?? "-",
  ].join("|");
  return createHash("sha256").update(texte).digest("hex").slice(0, 32);
}

function refuser(r: RefusPerimetre): never {
  throw new ErreurPack(r.status, r.code, r.message);
}

/**
 * Le pack, ou une page du pack. `regionsDuCompte` : `null` pour un compte national.
 *
 * Tout se lit dans UNE transaction en lecture, avec un delai pose DANS la base (`statement_timeout`) : une region tres dense ne peut
 * pas occuper une connexion indefiniment. Le JIT est coupe pour la transaction : il estime mal le cout des requetes PostGIS et peut compiler plus longtemps qu'il n'execute.
 */
export async function lirePack(compte: Compte, regionsDuCompte: readonly number[] | null, o: OptionsPack): Promise<ReponsePack> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(DELAI_REQUETE_MS)}, true), set_config('jit', 'off', true)`;

    let mission: MissionLue | undefined;
    if (o.missionId !== undefined) {
      const m = await lireMission(tx, compte, regionsDuCompte, o.missionId);
      if (!m) throw new ErreurPack(404, "INTROUVABLE", "Ressource introuvable.");
      mission = m;
    }
    const r = resoudrePerimetre(regionsDuCompte, { regionId: o.regionId, missionId: o.missionId }, mission);
    if (!r.ok) refuser(r.refus);
    const s: Selection = { p: r.perimetre, reseau: o.reseau, mission, corridorM: o.corridorKm * 1000 };

    const t = await lireTotaux(tx, s);
    const totaux = { nt: Number(t.nt), ht: t.ht, no: Number(t.no), ho: t.ho };
    if (totaux.nt > PLAFOND_TRONCONS) {
      throw new ErreurPack(422, "PACK_TROP_GRAND",
        "Ce périmètre compte trop de tronçons pour un téléphone : choisissez le réseau classé, une seule région ou une mission.",
        { troncons: totaux.nt, plafond: PLAFOND_TRONCONS });
    }

    const regionsNom = s.p.regions.length === 0 ? [] : await tx.region.findMany({ where: { id: { in: s.p.regions } }, select: { id: true, nom: true }, orderBy: { id: "asc" } });
    const enTete = {
      version: VERSION_PACK,
      genereLe: new Date().toISOString(),
      empreinte: empreintePack({
        regions: s.p.regions, restreintA: s.p.restreintA, missionId: mission?.id ?? null, corridorKm: o.corridorKm, reseau: o.reseau,
        toleranceM: o.toleranceM, totaux,
      }),
      perimetre: {
        regions: regionsNom,
        mission: mission ? { id: mission.id, code: mission.code, corridorKm: o.corridorKm } : null,
        corridor: mission ? { defini: mission.corridorDefini, repli: s.p.repli, troncons: Number(t.nc), horsPerimetre: Number(t.nh) } : null,
        reseau: o.reseau,
      },
      simplification: { toleranceM: o.toleranceM, methode: o.toleranceM > 0 ? "ST_SimplifyPreserveTopology" as const : "AUCUNE" as const, encodage: "polyline5" as const },
      totaux: { troncons: totaux.nt, ouvrages: Math.min(totaux.no, PLAFOND_OUVRAGES) },
    };

    if (o.resume) {
      return { ...enTete, page: { limite: o.limite, suivant: null }, troncons: [], ouvrages: [], ouvragesTronques: totaux.no > PLAFOND_OUVRAGES };
    }

    const lignes = await lirePage(tx, s, o);
    const page = lignes.slice(0, o.limite);
    const suivant = lignes.length > o.limite ? encoderCurseur(page[page.length - 1].id) : null;
    // Les ouvrages partent avec la PREMIERE page : ils sont peu nombreux, et le client n'a pas a paginer deux listes.
    const ouvrages = o.apres === undefined ? await lireOuvrages(tx, s) : [];

    return {
      ...enTete,
      page: { limite: o.limite, suivant },
      troncons: page.filter((l) => typeof l.trace === "string" && l.trace.length > 0).map((l) => ({
        id: l.id, code: l.code, nom: l.nom, classe: l.classe, revetement: l.revetement, etat: l.etat, etatDeclare: l.etatDeclare === true,
        longueurM: arrondi(l.longueurM, 1) ?? 0, longueurKm: Number(l.longueurKm), regionId: Number(l.regionId),
        pkDebut: l.pkDebut === null ? null : Number(l.pkDebut), pkFin: l.pkFin === null ? null : Number(l.pkFin),
        evalueLe: l.evalueLe ? l.evalueLe.toISOString() : null, trace: l.trace as string,
      })),
      ouvrages: ouvrages.slice(0, PLAFOND_OUVRAGES).map((x) => ({
        id: x.id, nom: x.nom, type: x.type, etat: x.etat, tronconId: x.tronconId, regionId: Number(x.regionId),
        lat: arrondi(x.lat, 6) as number, lon: arrondi(x.lon, 6) as number, abscisseM: arrondi(x.abscisseM, 1), pk: x.pk === null ? null : Number(x.pk),
      })),
      ouvragesTronques: totaux.no > PLAFOND_OUVRAGES,
    };
  }, { timeout: DELAI_REQUETE_MS * 4, maxWait: 5_000 });
}
