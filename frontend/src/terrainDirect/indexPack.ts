/**
 * Index du pack en memoire : les traces decodes, une GRILLE spatiale, et la recherche des candidats autour d'une position.
 *
 * POURQUOI UNE GRILLE
 *
 * Le telephone doit repondre « sur quel troncon suis-je » a chaque position, sur plusieurs milliers de troncons, sans base de
 * donnees. Une grille de cellules d'environ 550 m range chaque SEGMENT de trace dans les cellules qu'il traverse, elargies de la
 * marge de recherche. Une position ne lit alors qu'UNE cellule : quelques dizaines de segments au lieu de cent mille.
 *
 * UN SEGMENT LONG EST PARCOURU, PAS ENCADRE. Apres simplification, une route droite tient en deux sommets distants de dix
 * kilometres. Ranger son rectangle englobant le mettrait dans des centaines de cellules ou il ne passe pas ; on le decoupe donc en
 * morceaux d'une demi-cellule, et c'est le rectangle de chaque MORCEAU, elargi de la marge, qui est range.
 *
 * LES DISTANCES sont calculees dans un plan local centre sur la position (un degre de longitude raccourci par le cosinus de SA
 * latitude) : exact a quelques centimetres sur les cent metres qui comptent ici.
 */
import type { CandidatNoyau } from "./appariement.noyau";
import { decoderPolyligne } from "./polyligne";
import { VERSION_PACK_LUE, type EnTetePack, type OuvragePack, type TronconPack } from "./types";

/** Metres par degre de latitude (sphere de rayon moyen, comme `roulage/geodesie.ts`). */
export const M_PAR_DEG = (6371008.8 * Math.PI) / 180;
/** Cote d'une cellule, en degres : environ 550 m. */
export const CELLULE_DEG = 0.005;
/**
 * Rayon de recherche des candidats, en metres. Au-dela, un troncon ne peut plus changer la decision : le rattachement s'arrete a
 * 50 m, et la separation d'avec un concurrent se borne a une incertitude, elle-meme plafonnee a 50 m.
 */
export const RAYON_CANDIDATS_M = 100;
/** Marge d'insertion dans la grille : le rayon de recherche, plus une reserve. */
const MARGE_M = 110;
/** Nombre de candidats examines : le meme que le serveur (`geo/appariement.ts`), plus le troncon courant s'il n'en fait pas partie. */
export const CANDIDATS_MAX = 5;

const BASE_SEGMENT = 1_048_576; // 2^20 segments par troncon au plus

export interface TronconIndexe {
  pack: TronconPack;
  /** `[lat0, lon0, lat1, lon1, ...]` du trace simplifie. */
  coords: Float64Array;
  /** Longueur cumulee du trace simplifie au sommet i, en metres. */
  cumul: Float64Array;
  longueurSimplifieeM: number;
}

export interface IndexPack {
  version: number;
  empreinte: string;
  troncons: TronconIndexe[];
  parId: Map<string, number>;
  grille: Map<number, number[]>;
  ouvragesParTroncon: Map<string, OuvragePack[]>;
  /**
   * Lot G2 (ouvrage a l'approche) : TOUS les ouvrages positionnes du pack, y compris ceux sans troncon (que `ouvragesParTroncon` ne
   * range pas). En memoire seulement : le stockage, le format et l'empreinte du pack ne changent pas.
   */
  ouvragesPositionnes: OuvragePack[];
  /** Troncons du pack ecartes parce que leur trace ne se decode pas. Jamais passes sous silence. */
  tracesIllisibles: number;
}

function cleCellule(ix: number, iy: number): number {
  return (ix + 40_000) * 80_000 + (iy + 40_000);
}

function celluleDe(lat: number, lon: number): number {
  return cleCellule(Math.floor(lon / CELLULE_DEG), Math.floor(lat / CELLULE_DEG));
}

function ranger(grille: Map<number, number[]>, cle: number, entree: number): void {
  const liste = grille.get(cle);
  if (!liste) { grille.set(cle, [entree]); return; }
  // Un meme segment est insere par pas successifs : il suffit de regarder la derniere entree pour ne pas le doubler.
  if (liste[liste.length - 1] !== entree) liste.push(entree);
}

/**
 * Construit l'index. `null` si l'en-tete annonce une version que ce noyau ne sait pas lire : un pack d'un autre format vaut « pack
 * absent », il n'est pas interprete au hasard.
 */
export function construireIndex(enTete: Pick<EnTetePack, "version" | "empreinte">, troncons: readonly TronconPack[], ouvrages: readonly OuvragePack[]): IndexPack | null {
  if (enTete.version !== VERSION_PACK_LUE) return null;
  const index: IndexPack = {
    version: enTete.version, empreinte: enTete.empreinte, troncons: [], parId: new Map(), grille: new Map(), ouvragesParTroncon: new Map(), ouvragesPositionnes: [], tracesIllisibles: 0,
  };
  for (const pack of troncons) {
    const coords = decoderPolyligne(pack.trace);
    if (!coords || index.parId.has(pack.id)) { index.tracesIllisibles += 1; continue; }
    const nb = coords.length / 2;
    const cumul = new Float64Array(nb);
    for (let i = 1; i < nb; i += 1) {
      const cos = Math.cos((((coords[2 * i] + coords[2 * i - 2]) / 2) * Math.PI) / 180);
      const dx = (coords[2 * i + 1] - coords[2 * i - 1]) * cos * M_PAR_DEG;
      const dy = (coords[2 * i] - coords[2 * i - 2]) * M_PAR_DEG;
      cumul[i] = cumul[i - 1] + Math.hypot(dx, dy);
    }
    const t = index.troncons.length;
    index.troncons.push({ pack, coords, cumul, longueurSimplifieeM: cumul[nb - 1] });
    index.parId.set(pack.id, t);

    for (let s = 0; s < nb - 1; s += 1) {
      const la0 = coords[2 * s], lo0 = coords[2 * s + 1], la1 = coords[2 * s + 2], lo1 = coords[2 * s + 3];
      // La marge en longitude se calcule a la latitude la plus haute du segment : c'est la que le degre de longitude est le plus court,
      // donc la marge en degres la plus large.
      const cos = Math.max(0.01, Math.cos((Math.max(Math.abs(la0), Math.abs(la1)) * Math.PI) / 180));
      const mLat = MARGE_M / M_PAR_DEG;
      const mLon = MARGE_M / (M_PAR_DEG * cos);
      const pas = Math.max(1, Math.ceil(Math.max(Math.abs(la1 - la0), Math.abs(lo1 - lo0)) / (CELLULE_DEG / 2)));
      const entree = t * BASE_SEGMENT + s;
      /**
       * CHAQUE MORCEAU du segment (une demi-cellule au plus) est range dans les cellules de SON rectangle englobant, elargi de la marge.
       *
       * Ranger seulement des POINTS espaces d'une demi-cellule, chacun avec sa marge, laissait des trous : sur un segment en biais, les
       * carres de marge de deux points successifs ne se recouvrent pas (110 m de marge pour 275 m d'ecart), et un coin de cellule
       * tombant entre les deux n'etait jamais range. Une position a 50 m du trace y lisait une cellule vide : « route non referencee »
       * sur une route du pack. Le rectangle du morceau, lui, contient tout point a moins de la marge de n'importe quel point du morceau.
       */
      for (let k = 0; k < pas; k += 1) {
        const laA = la0 + ((la1 - la0) * k) / pas, laB = la0 + ((la1 - la0) * (k + 1)) / pas;
        const loA = lo0 + ((lo1 - lo0) * k) / pas, loB = lo0 + ((lo1 - lo0) * (k + 1)) / pas;
        const ix0 = Math.floor((Math.min(loA, loB) - mLon) / CELLULE_DEG), ix1 = Math.floor((Math.max(loA, loB) + mLon) / CELLULE_DEG);
        const iy0 = Math.floor((Math.min(laA, laB) - mLat) / CELLULE_DEG), iy1 = Math.floor((Math.max(laA, laB) + mLat) / CELLULE_DEG);
        for (let ix = ix0; ix <= ix1; ix += 1) for (let iy = iy0; iy <= iy1; iy += 1) ranger(index.grille, cleCellule(ix, iy), entree);
      }
    }
  }
  for (const o of ouvrages) {
    if (Number.isFinite(o.lat) && Number.isFinite(o.lon)) index.ouvragesPositionnes.push(o);
    if (!o.tronconId || o.abscisseM === null) continue;
    const liste = index.ouvragesParTroncon.get(o.tronconId);
    if (liste) liste.push(o); else index.ouvragesParTroncon.set(o.tronconId, [o]);
  }
  for (const liste of index.ouvragesParTroncon.values()) liste.sort((a, b) => (a.abscisseM as number) - (b.abscisseM as number));
  return index;
}

/** Un candidat du noyau d'appariement, avec ce qu'il faut pour l'afficher et pour le suivre. */
export interface CandidatLocal extends CandidatNoyau {
  /** Abscisse depuis le debut du troncon, ramenee a la longueur du trace d'origine. */
  abscisseM: number;
  indice: number;
}

interface Projection { d2: number; segment: number; t: number }

export interface OptionsCandidats {
  /** Troncon courant : toujours examine s'il est dans le rayon, meme au-dela des cinq plus proches. */
  tronconCourantId?: string | null;
  /**
   * Abscisse precedente sur le troncon courant. Quand le trace repasse pres de lui-meme (boucle, lacet), la projection la plus proche
   * peut sauter d'un passage a l'autre ; parmi les projections a moins de `margeBoucleM` de la meilleure, on garde celle qui prolonge
   * le parcours.
   */
  abscissePrecedenteM?: number | null;
  margeBoucleM?: number;
}

function abscisseDe(t: TronconIndexe, p: Projection): number {
  const brut = t.cumul[p.segment] + p.t * (t.cumul[p.segment + 1] - t.cumul[p.segment]);
  if (t.longueurSimplifieeM <= 0) return 0;
  // L'abscisse se rapporte a la longueur du trace D'ORIGINE, pour rester comparable a celle du serveur.
  return Math.max(0, Math.min(t.pack.longueurM, (brut / t.longueurSimplifieeM) * t.pack.longueurM));
}

/**
 * Les troncons a moins de 100 m de la position, du plus proche au plus lointain : au plus cinq, plus le troncon courant.
 * Chaque candidat porte sa distance au trace, sa position le long du trace et l'ORIENTATION LOCALE du trace (celle du segment le
 * plus proche), dont le noyau a besoin pour juger le cap.
 */
export function candidatsAutour(index: IndexPack, position: { lat: number; lon: number }, options: OptionsCandidats = {}): CandidatLocal[] {
  const entrees = index.grille.get(celluleDe(position.lat, position.lon));
  if (!entrees) return [];
  const cos = Math.max(0.01, Math.cos((position.lat * Math.PI) / 180));
  const kx = cos * M_PAR_DEG;
  const meilleures = new Map<number, Projection[]>();

  for (const entree of entrees) {
    const ti = Math.floor(entree / BASE_SEGMENT);
    const s = entree - ti * BASE_SEGMENT;
    const c = index.troncons[ti].coords;
    const ax = (c[2 * s + 1] - position.lon) * kx, ay = (c[2 * s] - position.lat) * M_PAR_DEG;
    const bx = (c[2 * s + 3] - position.lon) * kx, by = (c[2 * s + 2] - position.lat) * M_PAR_DEG;
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l2));
    const px = ax + t * vx, py = ay + t * vy;
    const d2 = px * px + py * py;
    if (d2 > RAYON_CANDIDATS_M * RAYON_CANDIDATS_M) continue;
    const liste = meilleures.get(ti);
    if (liste) liste.push({ d2, segment: s, t }); else meilleures.set(ti, [{ d2, segment: s, t }]);
  }

  const candidats: CandidatLocal[] = [];
  for (const [ti, projections] of meilleures) {
    const tr = index.troncons[ti];
    let choix = projections[0];
    for (const p of projections) if (p.d2 < choix.d2) choix = p;
    if (tr.pack.id === options.tronconCourantId && typeof options.abscissePrecedenteM === "number" && projections.length > 1) {
      const borne = Math.sqrt(choix.d2) + Math.max(0, options.margeBoucleM ?? 0);
      let ecart = Math.abs(abscisseDe(tr, choix) - options.abscissePrecedenteM);
      for (const p of projections) {
        if (Math.sqrt(p.d2) > borne) continue;
        const e = Math.abs(abscisseDe(tr, p) - options.abscissePrecedenteM);
        if (e < ecart) { choix = p; ecart = e; }
      }
    }
    const c = tr.coords;
    const s = choix.segment;
    const dx = (c[2 * s + 3] - c[2 * s + 1]) * kx, dy = (c[2 * s + 2] - c[2 * s]) * M_PAR_DEG;
    const cap = dx === 0 && dy === 0 ? null : ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
    const abscisseM = abscisseDe(tr, choix);
    candidats.push({
      tronconId: tr.pack.id, code: tr.pack.code, nom: tr.pack.nom, classe: tr.pack.classe,
      distanceM: Math.sqrt(choix.d2),
      fraction: tr.pack.longueurM > 0 ? abscisseM / tr.pack.longueurM : 0,
      longueurM: tr.pack.longueurM,
      pkDebut: tr.pack.pkDebut, pkFin: tr.pack.pkFin,
      capTronconDeg: cap,
      abscisseM, indice: ti,
    });
  }
  candidats.sort((a, b) => a.distanceM - b.distanceM || (a.tronconId < b.tronconId ? -1 : 1));
  if (candidats.length <= CANDIDATS_MAX) return candidats;
  const retenus = candidats.slice(0, CANDIDATS_MAX);
  if (options.tronconCourantId && !retenus.some((x) => x.tronconId === options.tronconCourantId)) {
    const courant = candidats.find((x) => x.tronconId === options.tronconCourantId);
    if (courant) retenus.push(courant);
  }
  return retenus;
}
