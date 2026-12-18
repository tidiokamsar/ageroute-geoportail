/**
 * Recherche par ville / localité (P4 — demande Direction).
 *
 * La BDRI n'a pas de référentiel administratif fin en base (décision D4 non tranchée :
 * les préfectures/communes ne sont pas des entités Prisma). Cette liste sert UNIQUEMENT
 * de helper de recherche cartographique : elle ne sera jamais écrite en base, ni rattachée
 * à un tronçon.
 *
 * SOURCE, AUCUNE DEVINETTE
 *
 * Le catalogue de recherche détaillé est généré depuis un extrait OSM daté. Il complète les
 * chefs-lieux ci-dessous sans devenir un référentiel administratif officiel.
 *
 * Quand D4 sera tranchée (référentiel officiel INS), cette liste sera remplacée par le
 * référentiel.
 */


export type NiveauLocalite = string;

export interface Ville {
  id?: string;
  nom: string;
  lat: number;
  lon: number;
  region: string;
  niveau: NiveauLocalite;
  /** Préfecture indicative issue d'OSM, ou null si inconnue / préfecture elle-même. */
  prefecture: string | null;
  aliases?: string[];
  source?: string;
  osmType?: string;
  osmId?: string;
  centreType?: string;
  sousPrefecture?: string | null;
  rattachementSource?: string;
}

/** Chefs-lieux de préfecture + localités notoires, coordonnées Wikipédia (citées). */
const VILLES_BASE: Ville[] = [
  { nom: "Conakry", lat: 9.51, lon: -13.71, region: "Conakry", niveau: "préfecture", prefecture: null },
  { nom: "Boké", lat: 10.93, lon: -14.29, region: "Boké", niveau: "préfecture", prefecture: null },
  { nom: "Boffa", lat: 10.18, lon: -13.03, region: "Boké", niveau: "préfecture", prefecture: null },
  { nom: "Fria", lat: 10.37, lon: -13.68, region: "Boké", niveau: "préfecture", prefecture: null },
  { nom: "Gaoual", lat: 11.75, lon: -14.22, region: "Boké", niveau: "préfecture", prefecture: null },
  { nom: "Sangarédi", lat: 11.10, lon: -13.77, region: "Boké", niveau: "localité", prefecture: "Boké" }, // 11°06′N 13°46′W (Wikipédia, vérifié le 25/10/2026)
  { nom: "Koundara", lat: 12.34, lon: -13.31, region: "Boké", niveau: "préfecture", prefecture: null },
  { nom: "Kindia", lat: 10.06, lon: -12.86, region: "Kindia", niveau: "préfecture", prefecture: null },
  { nom: "Coyah", lat: 9.71, lon: -13.39, region: "Kindia", niveau: "préfecture", prefecture: null },
  { nom: "Dubréka", lat: 9.81, lon: -13.52, region: "Kindia", niveau: "préfecture", prefecture: null },
  { nom: "Forécariah", lat: 9.43, lon: -13.09, region: "Kindia", niveau: "préfecture", prefecture: null },
  { nom: "Télimélé", lat: 10.90, lon: -12.79, region: "Kindia", niveau: "préfecture", prefecture: null },
  { nom: "Mamou", lat: 10.38, lon: -12.09, region: "Mamou", niveau: "préfecture", prefecture: null },
  { nom: "Dalaba", lat: 10.68, lon: -12.25, region: "Mamou", niveau: "préfecture", prefecture: null },
  { nom: "Pita", lat: 11.06, lon: -12.39, region: "Mamou", niveau: "préfecture", prefecture: null },
  { nom: "Labé", lat: 11.32, lon: -12.28, region: "Labé", niveau: "préfecture", prefecture: null },
  { nom: "Lélouma", lat: 11.20, lon: -11.97, region: "Labé", niveau: "préfecture", prefecture: null },
  { nom: "Tougué", lat: 11.30, lon: -11.67, region: "Labé", niveau: "préfecture", prefecture: null },
  { nom: "Koubia", lat: 11.47, lon: -11.56, region: "Labé", niveau: "préfecture", prefecture: null },
  { nom: "Mali", lat: 12.13, lon: -11.97, region: "Labé", niveau: "préfecture", prefecture: null },
  { nom: "Faranah", lat: 10.03, lon: -10.74, region: "Faranah", niveau: "préfecture", prefecture: null },
  { nom: "Dabola", lat: 10.75, lon: -11.12, region: "Faranah", niveau: "préfecture", prefecture: null },
  { nom: "Dinguiraye", lat: 10.72, lon: -10.72, region: "Faranah", niveau: "préfecture", prefecture: null },
  { nom: "Kankan", lat: 10.38, lon: -9.31, region: "Kankan", niveau: "préfecture", prefecture: null },
  { nom: "Kouroussa", lat: 10.66, lon: -9.89, region: "Kankan", niveau: "préfecture", prefecture: null },
  { nom: "Siguiri", lat: 11.42, lon: -9.17, region: "Kankan", niveau: "préfecture", prefecture: null },
  { nom: "Mandiana", lat: 10.49, lon: -9.00, region: "Kankan", niveau: "préfecture", prefecture: null },
  { nom: "Kérouané", lat: 9.03, lon: -9.00, region: "Kankan", niveau: "préfecture", prefecture: null },
  { nom: "Nzérékoré", lat: 7.75, lon: -8.82, region: "Nzérékoré", niveau: "préfecture", prefecture: null },
  { nom: "Guéckédou", lat: 8.57, lon: -10.13, region: "Nzérékoré", niveau: "préfecture", prefecture: null },
  { nom: "Kissidougou", lat: 9.20, lon: -10.10, region: "Nzérékoré", niveau: "préfecture", prefecture: null },
  { nom: "Lola", lat: 7.79, lon: -8.42, region: "Nzérékoré", niveau: "préfecture", prefecture: null },
  { nom: "Macenta", lat: 8.55, lon: -9.47, region: "Nzérékoré", niveau: "préfecture", prefecture: null },
  { nom: "Beyla", lat: 8.68, lon: -9.09, region: "Nzérékoré", niveau: "préfecture", prefecture: null },
  { nom: "Yomou", lat: 7.56, lon: -9.26, region: "Nzérékoré", niveau: "préfecture", prefecture: null },
];

/** Préfectures (chefs-lieux) puis sous-préfectures COD-AB ; l'ordre importe peu, la recherche trie. */
/** Localité de secours OSM pour garder la recherche disponible hors ligne. */
const LOCALITES_SECOURS: Ville[] = [
  { id: "osm:node:2461691499", nom: "Yembering", lat: 11.8161979, lon: -12.3491158, region: "", niveau: "Bourg (OSM)", prefecture: null, aliases: ["Yimbéring"], source: "OpenStreetMap", osmType: "node", osmId: "2461691499", centreType: "point OSM" },
];

export const VILLES: Ville[] = [...VILLES_BASE, ...LOCALITES_SECOURS];


/** Normalisation sans accents ni casse, pour la recherche. */
export function normaliser(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Distance de Levenshtein <= 1 (une substitution, insertion ou suppression), avec sortie
 * anticipée : tolère « une faute d'une lettre », pas plus.
 */
export function aUneLettrePres(a: string, b: string): boolean {
  const n = a.length, m = b.length;
  if (Math.abs(n - m) > 1) return false;
  if (n === 0 || m === 0) return Math.abs(n - m) <= 1;
  if (n === m) {
    let diff = 0;
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) { diff++; if (diff > 1) return false; }
    }
    return true;
  }
  // Longueurs qui diffèrent de 1 : au plus une insertion/suppression.
  const [court, long] = n < m ? [a, b] : [b, a];
  let i = 0, j = 0, saut = false;
  while (i < court.length && j < long.length) {
    if (court[i] === long[j]) { i++; j++; }
    else if (!saut) { saut = true; j++; }
    else return false;
  }
  return true;
}

/** Identité stable d'une localité : nom normalisé + préfecture + niveau (les homonymes diffèrent). */
export function cleVille(v: Ville): string {
  return `${normaliser(v.nom)}|${normaliser(v.prefecture ?? "")}|${v.niveau}`;
}

export function chercherVilles(q: string, limite = 8, catalogue: readonly Ville[] = VILLES): Ville[] {
  const n = normaliser(q);
  if (n.length < 2) return [];
  const notes: { v: Ville; score: number }[] = [];
  for (const v of catalogue) {
    let score = Number.POSITIVE_INFINITY;
    for (const valeur of [v.nom, ...(v.aliases ?? [])].map(normaliser)) {
      if (valeur === n) score = Math.min(score, 0);
      else if (valeur.startsWith(n)) score = Math.min(score, 1);
      else if (valeur.includes(n)) score = Math.min(score, 2);
      else if (n.length >= 5 && (aUneLettrePres(n, valeur) || aUneLettrePres(n, valeur.slice(0, n.length)))) score = Math.min(score, 3);
    }
    if (Number.isFinite(score)) notes.push({ v, score });
  }
  const priorite = (v: Ville) => normaliser(v.niveau).includes("prefecture") ? 0
    : normaliser(v.niveau).includes("ville") ? 1 : 2;
  notes.sort((a, b) => a.score - b.score || priorite(a.v) - priorite(b.v)
    || a.v.nom.localeCompare(b.v.nom, "fr") || rattachementVille(a.v).localeCompare(rattachementVille(b.v), "fr"));
  const resultats: Ville[] = [];
  const dejaVues = new Set<string>();
  for (const note of notes) {
    const cle = cleVille(note.v);
    if (dejaVues.has(cle)) continue;
    dejaVues.add(cle);
    resultats.push(note.v);
    if (resultats.length >= limite) break;
  }
  return resultats;
}

export function rattachementVille(v: Ville): string {
  if (v.prefecture) return v.prefecture;
  if (v.sousPrefecture) return v.sousPrefecture;
  if (normaliser(v.niveau).includes("prefecture")) return v.nom;
  return v.region || "Rattachement non renseigné";
}

export function libelleVille(v: Ville): string {
  return `${v.niveau} · ${rattachementVille(v)}`;
}

export interface ManifesteCatalogueVilles {
  source?: string;
  licence?: string;
  attribution?: string;
  sourceUrl?: string;
  dateExtrait?: string;
  sha256Pbf?: string;
}

export interface CatalogueVilles {
  localites: Ville[];
  manifeste: ManifesteCatalogueVilles | null;
}

let catalogueEnCache: CatalogueVilles | null = null;
let chargementCatalogue: Promise<CatalogueVilles> | null = null;

function estVille(valeur: unknown): valeur is Ville {
  if (!valeur || typeof valeur !== "object") return false;
  const v = valeur as Partial<Ville>;
  return typeof v.nom === "string" && v.nom.length > 0 && Number.isFinite(v.lat) && Number.isFinite(v.lon)
    && (v.lat as number) >= -90 && (v.lat as number) <= 90 && (v.lon as number) >= -180 && (v.lon as number) <= 180;
}

/** Charge une fois l'instantané OSM local ; les secours restent disponibles hors ligne. */
export function chargerCatalogueVilles(): Promise<CatalogueVilles> {
  if (catalogueEnCache) return Promise.resolve(catalogueEnCache);
  if (chargementCatalogue) return chargementCatalogue;
  chargementCatalogue = (async () => {
    let resultat: CatalogueVilles;
    try {
      const base = import.meta.env.BASE_URL || "/";
      const url = `${base.endsWith("/") ? base : `${base}/`}data/localites-guinee.json`;
      const reponse = await fetch(url);
      if (!reponse.ok) throw new Error(`Catalogue des localités indisponible (${reponse.status}).`);
      const brut = await reponse.json() as { localites?: unknown; manifeste?: ManifesteCatalogueVilles; metadata?: ManifesteCatalogueVilles };
      const osm = Array.isArray(brut.localites) ? brut.localites.filter(estVille) : [];
      if (osm.length === 0) throw new Error("Le catalogue OSM ne contient pas de localités valides.");
      const completer = VILLES.filter((v) => !osm.some((o) => normaliser(o.nom) === normaliser(v.nom)
        && Math.hypot((o.lat - v.lat) * 111_320, (o.lon - v.lon) * 111_320 * Math.cos(v.lat * Math.PI / 180)) <= 5_000));
      resultat = { localites: [...osm, ...completer], manifeste: brut.manifeste ?? brut.metadata ?? null };
    } catch {
      resultat = { localites: VILLES, manifeste: null };
    }
    catalogueEnCache = resultat;
    return resultat;
  })();
  return chargementCatalogue;
}
export interface FiltreVille {
  a: Ville;
  b?: Ville;
}

const RAYON_METRES = 20_000;
const TERRE_R = 6_371_000;

function distanceHaversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * TERRE_R * Math.asin(Math.sqrt(a));
}

/** Distance d'un point au segment [A,B], en mètres (corridor entre deux villes). */
function distanceAuSegmentM(p: [number, number], a: [number, number], b: [number, number]): number {
  // Approximation plane locale : suffisant aux échelles guinéennes (< 600 km).
  const r = Math.PI / 180;
  const y0 = p[0] * r, x0 = p[1] * r, y1 = a[0] * r, x1 = a[1] * r, y2 = b[0] * r, x2 = b[1] * r;
  const dx = x2 - x1, dy = y2 - y1;
  const long2 = dx * dx + dy * dy;
  let t = long2 === 0 ? 0 : ((x0 - x1) * dx + (y0 - y1) * dy) / long2;
  t = Math.max(0, Math.min(1, t));
  const projLat = (y1 + t * dy) / r, projLon = (x1 + t * dx) / r;
  return distanceHaversineM(p[0], p[1], projLat, projLon);
}

/** Un sommet de géométrie est-il dans la zone du filtre (ville ou corridor) ? */
export function sommetDansFiltre(lat: number, lon: number, f: FiltreVille, rayonM = RAYON_METRES): boolean {
  if (!f.b) return distanceHaversineM(lat, lon, f.a.lat, f.a.lon) <= rayonM;
  return (
    distanceAuSegmentM([lat, lon], [f.a.lat, f.a.lon], [f.b.lat, f.b.lon]) <= rayonM
  );
}

/** Un tronçon (géojson LineString/MultiLineString brut) touche-t-il la zone ? */
export function tronconDansFiltre(geometry: string, f: FiltreVille): boolean {
  let geom: { type: string; coordinates: unknown };
  try {
    geom = JSON.parse(geometry);
  } catch {
    return false;
  }
  const lignes: number[][][] =
    geom.type === "LineString" ? [geom.coordinates as number[][]]
    : geom.type === "MultiLineString" ? (geom.coordinates as number[][][])
    : [];
  for (const ligne of lignes) {
    for (const c of ligne) {
      if (sommetDansFiltre(c[1], c[0], f)) return true;
    }
  }
  return false;
}

export const RAYON_VILLES_METRES = RAYON_METRES;

/**
 * Les deux façons de restreindre la carte : par route, ou par ville/corridor.
 *
 * ELLES S'EXCLUENT
 *
 * La carte publique les appliquait toutes les deux à la fois. Après une recherche
 * de route, chercher « Labé → Mali » ne rendait que les tronçons qui sont A LA FOIS
 * nommés RN26 ET dans le corridor Labé-Mali — soit aucun. La carte affichait
 * « 0 route(s) » alors que la RN8 passe à 100 m de cet axe, et rien n'indiquait
 * que le filtre précédent était encore actif.
 *
 * Chacune répond à la même question — « montre-moi cette partie du réseau » — donc
 * la dernière demandée remplace la précédente. C'est ce qu'attend quelqu'un qui
 * lance une nouvelle recherche.
 */
export interface FiltreCarte {
  /** Nom de route isolée (`t.nom`), ou null. */
  route: string | null;
  /** Ville seule ou corridor entre deux villes, ou null. */
  ville: FiltreVille | null;
}

export const FILTRE_CARTE_VIDE: FiltreCarte = { route: null, ville: null };

/** Isoler une route ferme le filtre par ville. */
export function filtrerParRoute(nom: string): FiltreCarte {
  return { route: nom, ville: null };
}

/** Filtrer par ville ferme l'isolement de route. */
export function filtrerParVille(ville: FiltreVille | null): FiltreCarte {
  return { route: null, ville };
}
