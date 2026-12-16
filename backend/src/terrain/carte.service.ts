/**
 * Releves recents pour la carte : epingles et traces (lot F1). LECTURE SEULE, BORNEE, SANS BINAIRE.
 *
 * Aucune photo n'est rendue : une vignette est un IDENTIFIANT (`mediaId` et nom du fichier), le fichier se lit par
 * `GET /api/photos/:fichier`, qui applique ses propres controles. La fenetre de temps, l'emprise, la limite et le nombre de traces sont
 * plafonnes ; chaque requete s'appuie sur l'index GiST des positions (`geom && emprise`) avant tout autre filtre.
 *
 * LA PORTEE EST DANS LA REQUETE : un releve hors portee n'est ni charge, ni compte (voir `lecture.ts`).
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { porteeDuCompte, visibilite } from "../roulage/consultation.service";
import { versMultiLigne, type GeoJsonMultiLigne } from "../roulage/consultation.noyau";
import {
  enrichir, filtreRegionDefautSql, filtreRegionInspectionSql, filtreRegionObservationSql, porteeDeReleves, visibiliteReleve,
  type LigneReleve, type ReleveResume,
} from "./lecture";
import { brancheDefaut, brancheInspection, brancheObservation } from "./releves.sql";
import { encoderCurseurDate, type CurseurDate, type Emprise } from "./regles";

export const TRACES_MAX = 50;
export const SOMMETS_MAX_TRACE = 2_000;

export interface Epingle extends ReleveResume {
  lat: number;
  lon: number;
  tronconId: string | null;
  ouvrageId: string | null;
}

export interface TraceRecente {
  sessionId: string;
  debutA: string;
  finA: string;
  agent: { id: string; nom: string };
  nbPoints: number;
  geometrie: GeoJsonMultiLigne | null;
  simplifiee: boolean;
}

export interface ReponseCarte {
  genereLe: string;
  bbox: [number, number, number, number];
  depuis: string;
  epingles: Epingle[];
  suivant: string | null;
  traces: TraceRecente[];
  tracesTronquees: boolean;
}

export interface OptionsCarte {
  compte: { id: string; role: string };
  emprise: Emprise;
  depuis: Date;
  limite: number;
  curseur?: CurseurDate;
  maintenant?: Date;
}

export async function carte(opts: OptionsCarte): Promise<ReponseCarte> {
  const maintenant = opts.maintenant ?? new Date();
  const m = maintenant.toISOString();
  const { emprise: e } = opts;
  const portee = await porteeDeReleves(opts.compte);
  const enveloppe = Prisma.sql`ST_MakeEnvelope(${e.ouest}::float8, ${e.sud}::float8, ${e.est}::float8, ${e.nord}::float8, 4326)`;
  const depuis = opts.depuis.toISOString();
  const lus = opts.limite + 1;
  // Curseur de page : on repart de la cle (date de constat, identifiant) de la derniere epingle rendue, en ordre decroissant.
  const apres = (constat: Prisma.Sql, id: Prisma.Sql) => (opts.curseur
    ? Prisma.sql`AND (${constat}, ${id}) < (${opts.curseur.t}::timestamp, ${opts.curseur.id})`
    : Prisma.empty);
  const ordre = (constat: Prisma.Sql, id: Prisma.Sql) => Prisma.sql`${constat} DESC, ${id} DESC`;

  const epinglesSql = Prisma.join([
    brancheObservation({
      maintenant: m, limite: lus, ordre: ordre(Prisma.sql`o."observeA"`, Prisma.sql`o."id"`),
      // Un releve tranche (valide, rejete, converti) quitte la carte des releves : il vit dans l'historique de son troncon ou de son
      // ouvrage, et ce qu'il a rendu officiel s'affiche par l'etat du patrimoine (demande du 15/12/2026).
      ou: Prisma.sql`o."geom" IS NOT NULL AND o."geom" && ${enveloppe} AND o."observeA" >= ${depuis}::timestamp
        AND o."statut"::text NOT IN ('VALIDEE', 'REJETEE', 'CONVERTIE')
        ${apres(Prisma.sql`o."observeA"`, Prisma.sql`o."id"`)}
        AND ${visibiliteReleve(portee, Prisma.sql`o."agentId"`, Prisma.sql`o."missionId"`)} AND ${filtreRegionObservationSql(portee)}`,
    }),
    brancheDefaut({
      maintenant: m, limite: lus, ordre: ordre(Prisma.sql`d."constateA"`, Prisma.sql`d."id"`),
      ou: Prisma.sql`d."geom" IS NOT NULL AND d."geom" && ${enveloppe} AND d."constateA" >= ${depuis}::timestamp
        AND d."statutValidation"::text NOT IN ('VALIDE', 'REJETE')
        ${apres(Prisma.sql`d."constateA"`, Prisma.sql`d."id"`)}
        AND ${visibiliteReleve(portee, Prisma.sql`d."constateParId"`, Prisma.sql`d."missionId"`)} AND ${filtreRegionDefautSql(portee)}`,
    }),
    // Une inspection n'a pas de geometrie : ses coordonnees sont deux colonnes, filtrees a plat (volume borne par la fenetre de temps).
    brancheInspection({
      maintenant: m, limite: lus, ordre: ordre(Prisma.sql`i."dateInspection"`, Prisma.sql`i."id"`),
      ou: Prisma.sql`i."lat" IS NOT NULL AND i."lon" IS NOT NULL AND i."lon" BETWEEN ${e.ouest}::float8 AND ${e.est}::float8
        AND i."lat" BETWEEN ${e.sud}::float8 AND ${e.nord}::float8 AND i."dateInspection" >= ${depuis}::timestamp
        ${apres(Prisma.sql`i."dateInspection"`, Prisma.sql`i."id"`)}
        AND ${visibiliteReleve(portee, Prisma.sql`i."inspecteurId"`, Prisma.sql`i."missionId"`)} AND ${filtreRegionInspectionSql(portee)}`,
    }),
  ], " UNION ALL ");

  const [lignes, porteeRoulage] = await Promise.all([
    prisma.$queryRaw<LigneReleve[]>`SELECT * FROM (${epinglesSql}) c ORDER BY c."constateLe" DESC, c."id" DESC LIMIT ${lus}`,
    porteeDuCompte(opts.compte),
  ]);
  const page = lignes.slice(0, opts.limite);
  const resumes = await enrichir(page, { rattachement: "CONFIRME", maintenant, portee });
  const epingles: Epingle[] = resumes.map((r, i) => {
    const l = page[i];
    const rattache = l.tronconId !== null || l.ouvrageId !== null || l.chantierId !== null;
    return {
      ...r,
      lat: l.lat as number, lon: l.lon as number, tronconId: l.tronconId, ouvrageId: l.ouvrageId,
      // Une epingle sans troncon, ouvrage ni chantier attend un rattachement : elle n'est pas comptee dans l'historique d'une section.
      rattachement: rattache ? "CONFIRME" : "A_CONFIRMER",
    };
  });
  const derniere = page[page.length - 1];
  const suivant = lignes.length > opts.limite && derniere
    ? encoderCurseurDate({ t: derniere.constateLe.toISOString(), id: derniere.id })
    : null;

  const traces = await tracesRecentes(porteeRoulage, enveloppe, depuis);
  return {
    genereLe: m,
    bbox: [e.ouest, e.sud, e.est, e.nord],
    depuis,
    epingles,
    suivant,
    traces: traces.slice(0, TRACES_MAX),
    tracesTronquees: traces.length > TRACES_MAX,
  };
}

interface LigneTrace {
  id: string; debutA: Date; finA: Date; userId: string; agentNom: string; nbPoints: number; n: number; g: string | null;
}

/**
 * Sessions de roulage terminees dans la fenetre, avec la visibilite de `GET /api/v2/roulage/sessions` (meme fonction). Geometrie
 * simplifiee : la trace entiere reste en base ; l'ecran n'a pas besoin de plus de 2 000 sommets par session.
 */
async function tracesRecentes(
  portee: Awaited<ReturnType<typeof porteeDuCompte>>,
  enveloppe: Prisma.Sql,
  depuis: string,
): Promise<TraceRecente[]> {
  const lignes = await prisma.$queryRaw<LigneTrace[]>`
    SELECT s."id", s."debutA", s."finA", s."userId", u."nomComplet" AS "agentNom", s."nbPoints",
           ST_NPoints(s."geom")::int AS "n",
           ST_AsGeoJSON(CASE
             WHEN ST_NPoints(s."geom") <= ${SOMMETS_MAX_TRACE} THEN s."geom"
             WHEN ST_NPoints(ST_Simplify(s."geom", 0.0002::float8, true)) <= ${SOMMETS_MAX_TRACE} THEN ST_Simplify(s."geom", 0.0002::float8, true)
             WHEN ST_NPoints(ST_Simplify(s."geom", 0.001::float8, true)) <= ${SOMMETS_MAX_TRACE} THEN ST_Simplify(s."geom", 0.001::float8, true)
             ELSE ST_Simplify(s."geom", 0.01::float8, true) END, 6::int) AS "g"
      FROM "sessions_roulage" s
      JOIN "users" u ON u."id" = s."userId"
     WHERE s."deletedAt" IS NULL AND s."geom" IS NOT NULL AND s."geom" && ${enveloppe} AND s."finA" >= ${depuis}::timestamp
       AND ${visibilite(portee)}
     ORDER BY s."finA" DESC, s."id" DESC
     LIMIT ${TRACES_MAX + 1}`;
  return lignes.map((l) => ({
    sessionId: l.id, debutA: l.debutA.toISOString(), finA: l.finA.toISOString(), agent: { id: l.userId, nom: l.agentNom },
    nbPoints: l.nbPoints, geometrie: versMultiLigne(l.g), simplifiee: l.n > SOMMETS_MAX_TRACE,
  }));
}
