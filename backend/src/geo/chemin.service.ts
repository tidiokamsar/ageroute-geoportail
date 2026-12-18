/**
 * Les troncons d'une ROUTE entre deux endroits (deux villes, deux positions), dans l'ordre.
 *
 * LE BESOIN (25/10) : « lister tous les troncons entre deux villes, comme Sangaredi et Telimele, pour changer l'etat
 * de l'ensemble de la route ». Le filtre qui existait gardait les troncons proches de la DROITE entre les deux villes
 * (une bande de 20 km) : il ramenait aussi les routes voisines et les routes qui croisent la bande, et manquait celles
 * qui font un detour. Le calcul suit le graphe des tronçons d’un point à l’autre.
 *
 * Le calcul favorise les axes classés et respecte les passages prescrits pour les corridors documentés.
 * Le réseau est non orienté. Si le référentiel est interrompu entre les deux endroits, la réponse est
 * « aucun chemin » : jamais une ligne droite, jamais un troncon devine. Les parametres de calcul (rayon d'accrochage,
 * tolerance de fusion, marge) sont PROVISOIRES et rendus dans la reponse.
 *
 * Lecture seule, SQL parametre.
 */

import type { PrismaClient } from "@prisma/client";
import { chargerGraphe, EmpriseTropLarge, SANS_COUPURE_PUBLIEE, type Emprise, type PerimetreGraphe } from "./graphe.depot";
import { cheminEntre, type Graphe, type SegmentItineraire } from "./graphe.noyau";
import { passagesImposes } from "./chemin-axes";

export type DepotChemin = Pick<PrismaClient, "$queryRaw">;

/** Au-dela, une ville n'est « sur » aucun troncon du referentiel : on le dit plutot que d'accrocher au plus proche. */
export const RAYON_ACCROCHAGE_M = 10_000;
export const TOLERANCE_FUSION_PAR_DEFAUT_M = 15;
/** Marges d'emprise essayees dans l'ordre (degres) : la route peut faire un detour hors de la boite des deux villes. */
const MARGES_DEG = [0.3, 0.9];

export interface Point { lat: number; lon: number }

export class RefusChemin extends Error {
  constructor(public readonly code: "ACCROCHAGE_IMPOSSIBLE" | "AUCUN_CHEMIN" | "EMPRISE_TROP_LARGE" | "POINTS_IDENTIQUES", message: string, public readonly http: 404 | 422 = 422) { super(message); }
}

interface Accroche { id: string; distanceM: number; abscisseM: number; longueurM: number }

async function accrocher(depot: DepotChemin, p: Point, perimetre: PerimetreGraphe): Promise<Accroche[]> {
  const lignes = await depot.$queryRaw<Accroche[]>`
    WITH p AS (SELECT ST_SetSRID(ST_MakePoint(${p.lon}::float8, ${p.lat}::float8), 4326) AS g)
    SELECT t."id", ST_Distance(t."geom"::geography, p.g::geography) AS "distanceM",
           ST_LineLocatePoint(t."geom", p.g) * ST_Length(t."geom"::geography) AS "abscisseM",
           ST_Length(t."geom"::geography) AS "longueurM"
      FROM "troncons" t, p
     WHERE t."deletedAt" IS NULL AND t."geom" IS NOT NULL AND ST_GeometryType(t."geom") = 'ST_LineString'
       AND t."geom" && ST_Expand(p.g, 0.2)
       AND (${perimetre} <> 'national' OR t."classe" = 'RN')
       AND (${perimetre} IN ('acces', 'complet') OR NOT starts_with(COALESCE(t."sourceReference", ''), 'voirie_locale:'))
       ${SANS_COUPURE_PUBLIEE}
     ORDER BY t."geom" <-> p.g, t."id"
     LIMIT 8`;
  return lignes.map((l) => ({ id: l.id, distanceM: Number(l.distanceM), abscisseM: Number(l.abscisseM), longueurM: Number(l.longueurM) }));
}

/** Écarte les voies isolées en choisissant les accrochages les plus proches dans une même composante. */
function choisirAccroches(graphe: Graphe, choix: readonly Accroche[][]): Accroche[] | undefined {
  const composantes = new Int32Array(graphe.nbNoeuds).fill(-1);
  for (let n = 0; n < graphe.nbNoeuds; n++) {
    if (composantes[n] !== -1) continue;
    composantes[n] = n;
    const pile = [n];
    while (pile.length) {
      for (const { vers } of graphe.adjacence[pile.pop()!]) {
        if (composantes[vers] !== -1) continue;
        composantes[vers] = n;
        pile.push(vers);
      }
    }
  }
  const composante = (a: Accroche) => {
    const noeud = graphe.parTroncon.get(a.id)?.noeuds[0];
    return noeud === undefined ? -1 : composantes[noeud];
  };
  let meilleur: Accroche[] | undefined;
  let meilleurEcart = Infinity;
  for (const premier of choix[0]) {
    const c = composante(premier);
    if (c < 0) continue;
    const suite = choix.slice(1).map((options) => options.find((a) => composante(a) === c));
    if (!suite.every((a): a is Accroche => a !== undefined)) continue;
    const ecart = suite.reduce((m, a) => m + a.distanceM, premier.distanceM);
    if (ecart < meilleurEcart) { meilleur = [premier, ...suite]; meilleurEcart = ecart; }
  }
  return meilleur;
}

export interface TronconDuChemin {
  ordre: number;
  id: string;
  code: string;
  nom: string;
  classe: string;
  /** Origine des voies locales promues dans le réseau routable, le cas échéant. */
  sourceReference: string | null;
  etat: string;
  region: string;
  etatDeclare: boolean;
  longueurM: number;
  /** Longueur effectivement parcourue par le chemin sur ce troncon. */
  parcourM: number;
  /** Vrai si seule une partie du troncon est sur le chemin (la ville est en son milieu). */
  partiel: boolean;
  /** `+` : dans le sens de l'abscisse, `-` : a l'envers. */
  sens: "+" | "-";
  /** Géométrie réellement parcourue, ordre GeoJSON [longitude, latitude]. */
  trace: [number, number][];
  /** Géométrie source si une partie du tronçon reste en dehors de l’itinéraire. */
  traceEntiere?: [number, number][];
}

export interface ResultatChemin {
  depart: { lat: number; lon: number; accrochageM: number; tronconId: string };
  arrivee: { lat: number; lon: number; accrochageM: number; tronconId: string };
  longueurM: number;
  droiteM: number;
  troncons: TronconDuChemin[];
  parametres: { rayonAccrochageM: number; toleranceFusionM: number; margesDeg: number[]; margeUtiliseeDeg: number; nbTronconsCharges: number };
  avertissements: string[];
}

function emprise(a: Point, b: Point, marge: number): Emprise {
  return {
    ouest: Math.min(a.lon, b.lon) - marge, est: Math.max(a.lon, b.lon) + marge,
    sud: Math.min(a.lat, b.lat) - marge, nord: Math.max(a.lat, b.lat) + marge,
  };
}

/** Coupe une LineString entre deux abscisses réseau, en conservant son sens de parcours. */
export function couperTrace(
  coordonnees: readonly [number, number][],
  longueurReseauM: number,
  deM: number,
  aM: number,
): [number, number][] {
  if (coordonnees.length < 2 || !(longueurReseauM > 0)) return [];

  const cumul: number[] = [0];
  for (let i = 1; i < coordonnees.length; i++) {
    cumul.push(cumul[i - 1] + distanceCoordonneesM(coordonnees[i - 1], coordonnees[i]));
  }
  const totalM = cumul[cumul.length - 1];
  if (!(totalM > 0)) return [];

  // Le graphe mesure l'abscisse en geography; la LineString est reprise en WGS84. La
  // normalisation par sa longueur mesurée garde les positions partielles alignées avec
  // les accrochages tout en interpolant entre ses sommets d'origine.
  const position = (m: number) => Math.max(0, Math.min(totalM, (m / longueurReseauM) * totalM));
  const debut = position(Math.min(deM, aM));
  const fin = position(Math.max(deM, aM));
  const points: [number, number][] = [pointSurTrace(coordonnees, cumul, debut)];

  for (let i = 1; i < coordonnees.length - 1; i++) {
    if (cumul[i] > debut + 0.01 && cumul[i] < fin - 0.01) points.push([...coordonnees[i]]);
  }

  points.push(pointSurTrace(coordonnees, cumul, fin));
  if (deM > aM) points.reverse();
  return points;
}

function pointSurTrace(
  coordonnees: readonly [number, number][],
  cumul: readonly number[],
  abscisseM: number,
): [number, number] {
  if (abscisseM <= 0) return [...coordonnees[0]];
  const dernier = coordonnees.length - 1;
  if (abscisseM >= cumul[dernier]) return [...coordonnees[dernier]];
  for (let i = 1; i < coordonnees.length; i++) {
    if (abscisseM > cumul[i]) continue;
    const longueur = cumul[i] - cumul[i - 1];
    const ratio = longueur > 0 ? (abscisseM - cumul[i - 1]) / longueur : 0;
    const a = coordonnees[i - 1], b = coordonnees[i];
    return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
  }
  return [...coordonnees[dernier]];
}

function distanceCoordonneesM(a: readonly [number, number], b: readonly [number, number]): number {
  return haversine({ lat: a[1], lon: a[0] }, { lat: b[1], lon: b[0] });
}

export async function cheminEntrePoints(
  depot: DepotChemin,
  a: Point,
  b: Point,
  options: { toleranceFusionM?: number } = {},
): Promise<ResultatChemin> {
  if (a.lat === b.lat && a.lon === b.lon) throw new RefusChemin("POINTS_IDENTIQUES", "Les deux endroits sont identiques : choisir deux villes differentes.");
  const tolerance = options.toleranceFusionM ?? TOLERANCE_FUSION_PAR_DEFAUT_M;

  const passages = passagesImposes(a, b);
  const etapes = [a, ...passages, b];
  const droiteM = haversine(a, b);
  const distanceMaxM = Math.min(1_500_000, Math.max(60_000, droiteM * 3));
  const perimetres: PerimetreGraphe[] = droiteM >= 30_000 || passages.length
    ? ["national", "acces", "reference", "complet"] : ["acces", "reference", "complet"];
  const essais = perimetres.flatMap((perimetre) => MARGES_DEG.flatMap((marge) =>
    (droiteM >= 100_000 && perimetre !== "national" && !passages.length
      ? [40_000, 90_000, undefined] : [undefined]).map((corridorM) => ({ perimetre, marge, corridorM }))));
  const accrochesParPerimetre = new Map<PerimetreGraphe, Accroche[][]>();
  const perimetresTropLarges = new Map<PerimetreGraphe, EmpriseTropLarge>();
  let dernierRefus: RefusChemin | undefined;
  let trajetIndicatif: ResultatChemin | undefined;
  for (const { perimetre, marge, corridorM } of essais) {
    if (!accrochesParPerimetre.has(perimetre)) {
      const candidats = await Promise.all(etapes.map(async (p, j) => {
        const passage = j > 0 && j < etapes.length - 1;
        const rayon = passage ? 250 : perimetre === "national" ? 3_500 : RAYON_ACCROCHAGE_M;
        return (await accrocher(depot, p, perimetre)).filter((a) => a.distanceM <= rayon).sort((a, b) => a.distanceM - b.distanceM);
      }));
      const i = candidats.findIndex((options) => options.length === 0);
      if (i >= 0) {
        const nom = i === 0 ? "le départ" : i === etapes.length - 1 ? "l’arrivée" : passages[i - 1].nom;
        dernierRefus = new RefusChemin("ACCROCHAGE_IMPOSSIBLE", `Aucun tronçon du référentiel suffisamment proche de « ${nom} ».`, 404);
      }
      accrochesParPerimetre.set(perimetre, candidats);
    }
    const choix = accrochesParPerimetre.get(perimetre)!;
    if (choix.some((options) => options.length === 0)) continue;
    let charge;
    const boite = etapes.reduce((e, p) => ({
      ouest: Math.min(e.ouest, p.lon - marge), est: Math.max(e.est, p.lon + marge),
      sud: Math.min(e.sud, p.lat - marge), nord: Math.max(e.nord, p.lat + marge),
    }), emprise(a, b, marge));
    try { charge = await chargerGraphe(depot, boite, tolerance, perimetre, true, { depart: a, arrivee: b }, corridorM); }
    catch (e) {
      if (e instanceof EmpriseTropLarge) { perimetresTropLarges.set(perimetre, e); continue; }
      throw e;
    }
    const accroches = choisirAccroches(charge.graphe, choix);
    if (!accroches) {
      dernierRefus = new RefusChemin("AUCUN_CHEMIN", "Le réseau chargé ne relie pas les voies proches des points choisis.");
      continue;
    }
    const accrochageA = accroches[0], accrochageB = accroches[accroches.length - 1];
    const segments: SegmentItineraire[] = [];
    let longueurM = 0;
    let refus = "";
    for (let i = 1; i < accroches.length; i++) {
      const de = accroches[i - 1]!, vers = accroches[i]!;
      const limite = passages.length
        ? Math.min(distanceMaxM, Math.max(5_000, haversine(etapes[i - 1], etapes[i]) * 2.5))
        : distanceMaxM;
      const trajet = cheminEntre(charge.graphe,
        { tronconId: de.id, abscisseM: de.abscisseM },
        { tronconId: vers.id, abscisseM: vers.abscisseM },
        { distanceMaxM: limite, facteurParTroncon: charge.facteurParTroncon });
      if ("refus" in trajet) {
        refus = passages.length
          ? `Le référentiel ne permet pas de suivre le corridor prescrit entre ${passages[i - 2]?.nom ?? "le départ"} et ${passages[i - 1]?.nom ?? "l’arrivée"}.`
          : trajet.motif;
        break;
      }
      longueurM += trajet.longueurM;
      for (const s of trajet.segments) {
        if (s.aM === s.deM) continue;
        const precedent = segments.at(-1);
        if (precedent?.tronconId === s.tronconId && precedent.aM === s.deM && Math.sign(precedent.aM - precedent.deM) === Math.sign(s.aM - s.deM)) precedent.aM = s.aM;
        else segments.push({ ...s });
      }
    }
    if (refus || !segments.length) { dernierRefus = new RefusChemin("AUCUN_CHEMIN", refus || "Aucune distance routière entre les deux accrochages."); continue; }

    const ids = [...new Set(segments.map((s) => s.tronconId))];
    const lignes = await depot.$queryRaw<{ id: string; code: string; nom: string; classe: string; sourceReference: string | null; etat: string; region: string; etatDeclare: boolean; longueurM: number }[]>`
      SELECT t."id", t."code", t."nom", t."classe"::text AS "classe", t."sourceReference", t."etat"::text AS "etat", r."nom" AS "region",
             EXISTS (SELECT 1 FROM "valeurs_qualite" q WHERE q."entityType" = 'Troncon' AND q."entityId" = t.id
                       AND q.champ = 'etat' AND q.statut = 'IMPORTED_UNVERIFIED') AS "etatDeclare",
             ST_Length(t."geom"::geography) AS "longueurM"
        FROM "troncons" t JOIN "regions" r ON r."id" = t."regionId"
       WHERE t."id" = ANY(${ids}::text[])`;
    const parId = new Map(lignes.map((l) => [l.id, l]));
    const troncons: TronconDuChemin[] = segments.map((s, i) => {
      const l = parId.get(s.tronconId)!;
      const longueurM = Number(l.longueurM);
      const parcourM = Math.abs(s.aM - s.deM);
      const traceChargee = charge.traces.get(s.tronconId);
      if (!traceChargee) throw new Error(`Le tracé du tronçon ${s.tronconId} est absent du graphe chargé.`);
      return {
        ordre: i + 1, id: l.id, code: l.code, nom: l.nom, classe: l.classe, sourceReference: l.sourceReference, etat: l.etat, region: l.region, etatDeclare: l.etatDeclare,
        longueurM, parcourM, partiel: parcourM < longueurM - 1, sens: s.aM >= s.deM ? "+" : "-",
        trace: couperTrace(traceChargee.coordonnees, traceChargee.longueurM, s.deM, s.aM),
        ...(parcourM < longueurM - 1 ? { traceEntiere: traceChargee.coordonnees } : {}),
      };
    });
    // Deux extrémités fusionnées vers un même nœud peuvent s'écarter d'au plus
    // deux tolérances. Au-delà, la géométrie ne justifie pas un trajet continu.
    const raccordMaxM = 2 * tolerance + 2;
    const coupure = troncons.findIndex((t, i) => {
      if (t.trace.length < 2) return true;
      if (i === 0) return false;
      const finPrecedente = troncons[i - 1].trace.at(-1);
      return !finPrecedente || distanceCoordonneesM(finPrecedente, t.trace[0]) > raccordMaxM;
    });
    if (coupure >= 0) {
      dernierRefus = new RefusChemin("AUCUN_CHEMIN", `Le tracé du référentiel est interrompu au voisinage du tronçon ${troncons[coupure].code}.`);
      continue;
    }
    const avertissements: string[] = [];
    if (corridorM) avertissements.push(`Calcul réalisé dans un corridor de ${Math.round(corridorM / 1000)} km autour des localités. Un détour plus éloigné peut exister dans le référentiel.`);
    if (accrochageA.distanceM > 1_000 || accrochageB.distanceM > 1_000) {
      avertissements.push(`Le réseau connu commence à ${Math.round(accrochageA.distanceM)} m du départ et se termine à ${Math.round(accrochageB.distanceM)} m de l’arrivée. Ces distances ne font pas partie du tracé.`);
    }
    if (longueurM > droiteM * 2) avertissements.push(`Le chemin fait ${(longueurM / 1000).toFixed(0)} km pour ${(droiteM / 1000).toFixed(0)} km a vol d'oiseau : verifier qu'il s'agit bien de la route attendue (le referentiel peut etre interrompu et imposer un detour).`);
    if (troncons.some((t) => t.partiel)) avertissements.push("Un troncon n'est parcouru qu'en partie : changer son etat change l'etat du troncon ENTIER.");
    const resultat: ResultatChemin = {
      depart: { ...a, accrochageM: accrochageA.distanceM, tronconId: accrochageA.id },
      arrivee: { ...b, accrochageM: accrochageB.distanceM, tronconId: accrochageB.id },
      longueurM, droiteM, troncons,
      parametres: { rayonAccrochageM: RAYON_ACCROCHAGE_M, toleranceFusionM: tolerance, margesDeg: MARGES_DEG, margeUtiliseeDeg: marge, nbTronconsCharges: charge.nbTroncons },
      avertissements,
    };
    if (Math.max(accrochageA.distanceM, accrochageB.distanceM) <= 1_000) return resultat;
    if (!trajetIndicatif || accrochageA.distanceM + accrochageB.distanceM
      < trajetIndicatif.depart.accrochageM + trajetIndicatif.arrivee.accrochageM) trajetIndicatif = resultat;
  }
  if (trajetIndicatif) return trajetIndicatif;
  if (perimetresTropLarges.size) {
    throw new RefusChemin("EMPRISE_TROP_LARGE", "Les axes principaux ne relient pas les deux points et le réseau complémentaire dépasse la capacité de calcul sur cette emprise.");
  }
  throw dernierRefus ?? new RefusChemin("AUCUN_CHEMIN", "Aucun chemin continu entre les deux endroits dans le référentiel.");
}

function haversine(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}
