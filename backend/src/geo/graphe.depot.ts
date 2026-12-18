/**
 * Chargement du graphe du reseau depuis la base, pour une emprise (paragraphe 7.3.7).
 *
 * La longueur de chaque troncon est mesuree en `geography` (paragraphe 7.1), jamais en degres,
 * et la polyligne vient de la geometrie stockee. Seuls les troncons vivants (`deletedAt` nul)
 * et geometriques entrent dans le graphe. SQL parametre, jamais concatene.
 *
 * L'EMPRISE est celle de l'appelant -- typiquement la trace, elargie. Hors d'elle, la distance
 * rendue est `null` : le graphe ne connait que ce qu'on lui a charge, et ne devine rien.
 */

import { Prisma, type PrismaClient } from "@prisma/client";
import { construireGraphe, type Graphe, type TronconGraphe } from "./graphe.noyau";

export interface Emprise { ouest: number; sud: number; est: number; nord: number }
export type PerimetreGraphe = "national" | "reference" | "acces" | "complet";
export const SANS_COUPURE_PUBLIEE = Prisma.sql`
  AND NOT EXISTS (
    SELECT 1 FROM "info_route_courante" ir WHERE ir."tronconId" = t."id" AND ir."categorie" = 'COUPURE'
  )`;

export interface TraceTronconCharge {
  coordonnees: [number, number][];
  longueurM: number;
}

/** Plafond de troncons charges : au-dela, l'emprise est trop large pour un calcul de trace. */
export const MAX_TRONCONS_GRAPHE = 20_000;

export class EmpriseTropLarge extends Error {
  constructor(public readonly nombre: number) { super(`Emprise trop large : ${nombre} troncons (plafond ${MAX_TRONCONS_GRAPHE})`); }
}

export async function chargerGraphe(
  depot: Pick<PrismaClient, "$queryRaw">,
  emprise: Emprise,
  toleranceFusionM: number,
  perimetre: PerimetreGraphe = "complet",
  eviterCoupuresPubliees = false,
  acces?: { depart: { lon: number; lat: number }; arrivee: { lon: number; lat: number } },
  corridorM?: number,
): Promise<{ graphe: Graphe; nbTroncons: number; traces: Map<string, TraceTronconCharge>; facteurParTroncon: Map<string, number> }> {
  const lignes = await depot.$queryRaw<{ id: string; longueurM: number; geojson: string; classe: string; sourceReference: string | null }[]>`
    SELECT t."id", ST_Length(t."geom"::geography) AS "longueurM", ST_AsGeoJSON(t."geom") AS "geojson",
           t."classe"::text AS "classe", t."sourceReference"
      FROM "troncons" t
     WHERE t."deletedAt" IS NULL AND t."geom" IS NOT NULL
       AND t."geom" && ST_MakeEnvelope(${emprise.ouest}, ${emprise.sud}, ${emprise.est}, ${emprise.nord}, 4326)
       AND (${perimetre} <> 'national' OR t."classe" = 'RN')
       AND (${perimetre} = 'complet' OR NOT starts_with(COALESCE(t."sourceReference", ''), 'voirie_locale:')
         OR (${perimetre} = 'acces' AND (
           t."geom" && ST_Expand(ST_SetSRID(ST_MakePoint(${acces?.depart.lon ?? 0}::float8, ${acces?.depart.lat ?? 0}::float8), 4326), 0.08)
           OR t."geom" && ST_Expand(ST_SetSRID(ST_MakePoint(${acces?.arrivee.lon ?? 0}::float8, ${acces?.arrivee.lat ?? 0}::float8), 4326), 0.08)
         )))
       ${eviterCoupuresPubliees ? SANS_COUPURE_PUBLIEE : Prisma.empty}
       AND (${corridorM ?? null}::float8 IS NULL OR ST_DWithin(
         t."geom"::geography,
         ST_MakeLine(ST_SetSRID(ST_MakePoint(${acces?.depart.lon ?? 0}::float8, ${acces?.depart.lat ?? 0}::float8), 4326),
                     ST_SetSRID(ST_MakePoint(${acces?.arrivee.lon ?? 0}::float8, ${acces?.arrivee.lat ?? 0}::float8), 4326))::geography,
         ${corridorM ?? 0}::float8))
     LIMIT ${MAX_TRONCONS_GRAPHE + 1}`;
  if (lignes.length > MAX_TRONCONS_GRAPHE) throw new EmpriseTropLarge(lignes.length);

  const troncons: TronconGraphe[] = [];
  const traces = new Map<string, TraceTronconCharge>();
  const facteurParTroncon = new Map<string, number>();
  for (const l of lignes) {
    const g = JSON.parse(l.geojson) as { type: string; coordinates: [number, number][] };
    // La colonne est une LineString (schema) ; toute autre forme est ignoree et non devinee.
    if (g.type !== "LineString") continue;
    const longueurM = Number(l.longueurM);
    troncons.push({ id: l.id, longueurM, coordonnees: g.coordinates });
    traces.set(l.id, { coordonnees: g.coordinates, longueurM });
    facteurParTroncon.set(l.id, facteurClasseRoutiere(l.classe, l.sourceReference));
  }
  return {
    graphe: construireGraphe(troncons, toleranceFusionM),
    nbTroncons: troncons.length,
    traces,
    facteurParTroncon,
  };
}

/** Préférence d'itinéraire interurbain. Les voies locales restent disponibles pour les accès. */
function facteurClasseRoutiere(classe: string, sourceReference: string | null): number {
  if (sourceReference?.startsWith("voirie_locale:")) return 4;
  switch (classe) {
    case "RR": return 1.25;
    case "RU": return 1.5;
    case "PISTE": return 3;
    case "NON_CLASSEE": return 4;
    default: return 1;
  }
}
