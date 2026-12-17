import { api } from "./api";
import { cleVille, type Ville } from "./villes";

/**
 * Le serveur suit les tronçons de la BDRI, jamais une ligne droite. La géométrie
 * reçue est en coordonnées GeoJSON [longitude, latitude] et respecte l'ordre du trajet.
 */
export interface TronconDuChemin {
  ordre: number;
  id: string;
  code: string;
  nom: string;
  classe: string;
  sourceReference: string | null;
  etat: string;
  region: string;
  longueurM: number;
  parcourM: number;
  partiel: boolean;
  sens: "+" | "-";
  trace: [number, number][];
  traceEntiere?: [number, number][];
}

export interface CheminEntreVilles {
  longueurM: number;
  droiteM: number;
  troncons: TronconDuChemin[];
  depart: { accrochageM: number; tronconId: string };
  arrivee: { accrochageM: number; tronconId: string };
  parametres: { rayonAccrochageM: number; toleranceFusionM: number; nbTronconsCharges: number };
  avertissements: string[];
}

export class RefusCheminVilles extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}

/** Le refus du serveur, avec son code et sa phrase ; toute autre panne reste une panne, dite comme telle. */
export async function chargerChemin(a: Ville, b: Ville): Promise<CheminEntreVilles> {
  try {
    const { data } = await api.get<CheminEntreVilles>("/v2/troncons-recherche/chemin", {
      params: { deLat: a.lat, deLon: a.lon, versLat: b.lat, versLon: b.lon },
    });
    return data;
  } catch (e) {
    const r = (e as { response?: { status?: number; data?: { error?: string; code?: string } } }).response;
    if (r?.data?.code && r.data.error) throw new RefusCheminVilles(r.data.code, r.data.error);
    throw new RefusCheminVilles("PANNE", "Le calcul de la route a échoué (serveur injoignable ou erreur). Réessayer.");
  }
}

export const cleChemin = (a: Ville, b: Ville) => ["chemin-villes", a.lat, a.lon, b.lat, b.lon] as const;

/** GeoJSON du trajet réellement parcouru, et non des tronçons entiers touchés par le trajet. */
export function tracesCheminGeoJson(
  troncons: readonly Pick<TronconDuChemin, "id" | "trace">[],
): GeoJSON.FeatureCollection<GeoJSON.LineString, { id: string }> {
  return {
    type: "FeatureCollection",
    features: troncons.flatMap((t) => {
      const coordinates = Array.isArray(t.trace)
        ? t.trace.filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        : [];
      return coordinates.length >= 2
        ? [{ type: "Feature" as const, geometry: { type: "LineString" as const, coordinates }, properties: { id: t.id } }]
        : [];
    }),
  };
}

/** Déduplique les tronçons parcourus; le graphe peut traverser deux fois un même tronçon. */
export function tronconsUniquesDuChemin<T extends Pick<TronconDuChemin, "id">>(troncons: readonly T[]): T[] {
  return [...new Map(troncons.map((t) => [t.id, t])).values()];
}

/** Un accrochage éloigné rend l'itinéraire indicatif ; il ne doit pas piloter une modification en masse. */
export const ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M = 1_000;

export function accrochagesCorridorSurs(resultat: Pick<CheminEntreVilles, "depart" | "arrivee">): boolean {
  return resultat.depart.accrochageM <= ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M
    && resultat.arrivee.accrochageM <= ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M;
}

/** Un grand détour peut signaler un trou ou un mauvais rattachement ; on garde la carte indicative et bloque l'écriture en masse. */
export function corridorSecuritairePourModification(resultat: Pick<CheminEntreVilles, "depart" | "arrivee" | "longueurM" | "droiteM">): boolean {
  return resultat.droiteM > 0
    && resultat.longueurM <= resultat.droiteM * 2
    && accrochagesCorridorSurs(resultat);
}

export interface LocaliteSurTrace {
  ville: Ville;
  distanceM: number;
  chainageM: number;
  position: [number, number];
  depart?: boolean;
  arrivee?: boolean;
}

const TERRE_R = 6_371_000;
const DEG = Math.PI / 180;

function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (lon2 - lon1) * DEG;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * TERRE_R * Math.asin(Math.sqrt(a));
}

/** Projection locale métrique d'un point sur un segment, avec sa fraction et son écart. */
function projection(lat: number, lon: number, a: [number, number], b: [number, number]) {
  const latMoy = ((a[1] + b[1] + lat) / 3) * DEG;
  const sx = Math.cos(latMoy) * 111_320;
  const sy = 111_320;
  const dx = (b[0] - a[0]) * sx;
  const dy = (b[1] - a[1]) * sy;
  const px = (lon - a[0]) * sx;
  const py = (lat - a[1]) * sy;
  const denominateur = dx * dx + dy * dy;
  const fraction = denominateur === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / denominateur));
  const ex = px - fraction * dx;
  const ey = py - fraction * dy;
  return { fraction, ecartM: Math.hypot(ex, ey) };
}

/**
 * Place les localités OSM au voisinage du tracé, dans l'ordre parcouru.
 * Les lignes de tronçons séparées restent séparées : aucun segment fictif n'est ajouté
 * pour masquer une interruption du référentiel.
 */
export function localitesSurTrace(
  troncons: readonly Pick<TronconDuChemin, "trace" | "parcourM">[],
  localites: readonly Ville[],
  rayonM = 2_000,
  endpoints: { depart?: Ville; arrivee?: Ville } = {},
): LocaliteSurTrace[] {
  const resultat = new Map<string, LocaliteSurTrace>();
  const tailleCellule = 0.05;
  const grille = new Map<string, Ville[]>();
  const cleCellule = (lat: number, lon: number) => Math.floor(lat / tailleCellule) + ":" + Math.floor(lon / tailleCellule);

  for (const ville of localites) {
    const cle = cleCellule(ville.lat, ville.lon);
    const cellule = grille.get(cle);
    if (cellule) cellule.push(ville); else grille.set(cle, [ville]);
  }

  let chainage = 0;
  for (const troncon of troncons) {
    const points = Array.isArray(troncon.trace)
      ? troncon.trace.filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      : [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const longueur = distanceM(a[1], a[0], b[1], b[0]);
      if (!Number.isFinite(longueur) || longueur === 0) continue;

      const latMoy = ((a[1] + b[1]) / 2) * DEG;
      const margeLat = rayonM / 110_000 + 0.001;
      const margeLon = rayonM / Math.max(20_000, 111_000 * Math.cos(latMoy)) + 0.001;
      const latMin = Math.floor((Math.min(a[1], b[1]) - margeLat) / tailleCellule);
      const latMax = Math.floor((Math.max(a[1], b[1]) + margeLat) / tailleCellule);
      const lonMin = Math.floor((Math.min(a[0], b[0]) - margeLon) / tailleCellule);
      const lonMax = Math.floor((Math.max(a[0], b[0]) + margeLon) / tailleCellule);
      const candidates = new Set<Ville>();
      for (let y = latMin; y <= latMax; y++) {
        for (let x = lonMin; x <= lonMax; x++) {
          for (const ville of grille.get(y + ":" + x) ?? []) candidates.add(ville);
        }
      }

      for (const ville of candidates) {
        const p = projection(ville.lat, ville.lon, a, b);
        if (p.ecartM > rayonM) continue;
        const cle = cleVille(ville);
        const precedente = resultat.get(cle);
        if (!precedente || p.ecartM < precedente.distanceM) {
          resultat.set(cle, {
            ville,
            distanceM: p.ecartM,
            chainageM: chainage + p.fraction * longueur,
            position: [a[0] + p.fraction * (b[0] - a[0]), a[1] + p.fraction * (b[1] - a[1])],
          });
        }
      }
      chainage += longueur;
    }
  }

  const parcours = troncons.flatMap((t) => Array.isArray(t.trace) ? t.trace : [])
    .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) as [number, number][];
  const ajouterEndpoint = (ville: Ville | undefined, depart: boolean) => {
    if (!ville) return;
    const cle = cleVille(ville);
    const existant = resultat.get(cle);
    const extremite = depart ? parcours[0] : parcours[parcours.length - 1];
    const position = existant?.position ?? extremite ?? [ville.lon, ville.lat];
    const point: LocaliteSurTrace = {
      ville,
      distanceM: existant?.distanceM ?? distanceM(ville.lat, ville.lon, position[1], position[0]),
      chainageM: depart ? 0 : chainage,
      position,
      ...(depart ? { depart: true } : { arrivee: true }),
    };
    resultat.set(cle, { ...existant, ...point });
  };
  ajouterEndpoint(endpoints.depart, true);
  ajouterEndpoint(endpoints.arrivee, false);

  return [...resultat.values()].sort((a, b) => a.chainageM - b.chainageM || a.ville.nom.localeCompare(b.ville.nom, "fr"));
}
