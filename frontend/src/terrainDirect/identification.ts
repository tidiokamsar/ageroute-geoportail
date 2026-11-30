/**
 * Identification locale du troncon (lot G1). Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 4.
 *
 * DEUX ETAGES
 *
 * 1. LE NOYAU D'APPARIEMENT DU SERVEUR (`appariement.noyau.ts`, recopie a l'identique) juge UNE position : qualite de chaque candidat
 *    (ecart au trace, cap, continuite), separation, et l'une de ses trois issues. Les seuils sont les siens : 50 m au trace, 50 m de
 *    precision, 0,35 de confiance, 0,85 et 0,2 pour designer franchement.
 * 2. LE SUIVI, ici, relie les positions entre elles. Le noyau seul se tait a chaque carrefour (le trace croise est aussi proche que le
 *    trace suivi, la separation tombe a zero) : affiche tel quel, le bandeau clignoterait « ambigu » tous les cinq cents metres. Le
 *    suivi MAINTIENT le troncon courant tant qu'il reste coherent avec la position, et n'en change que sur une designation franche du
 *    noyau, repetee.
 *
 * CE QUE LE SUIVI NE FAIT JAMAIS
 *
 *   - designer un troncon qui n'est pas dans le pack, ou a plus de 50 m ;
 *   - designer quoi que ce soit quand la precision depasse 50 m ;
 *   - porter la continuite a travers un trou de signal : apres un trou, le troncon d'avant ne compte plus.
 *
 * LE RESULTAT EST PROVISOIRE. Le trace du pack est simplifie et peut dater. A l'envoi, le serveur rejoue l'appariement sur sa
 * geometrie et fait foi (`backend/src/terrain-direct/rattachement.ts`).
 *
 * Fonctions PURES : l'etat du suivi entre et sort explicitement, l'heure vient de la position.
 */
import {
  DISTANCE_MAX_PAR_DEFAUT_M, INCERTITUDE_MINIMALE_M, INCERTITUDE_PAR_DEFAUT_M, PRECISION_MAX_RATTACHEMENT_M, decider, pkDeFraction,
  type CandidatScore,
} from "./appariement.noyau";
import { M_PAR_DEG, candidatsAutour, type CandidatLocal, type IndexPack } from "./indexPack";
import type { OuvragePack, PositionDirecte, TronconPack } from "./types";

/** Designations franches consecutives d'un AUTRE troncon avant d'en changer, tant que le troncon courant reste a portee. */
export const CONFIRMATIONS_CHANGEMENT = 2;
/** Sans position pendant ce delai, la continuite est rompue. Meme valeur que la coupure de segment de l'enregistreur de roulage. */
export const TROU_MS = 30_000;
/** Un saut de cette distance entre deux positions successives rompt aussi la continuite. */
export const SAUT_MAX_M = 500;
/** Deplacement le long du troncon a partir duquel le sens de parcours est connu. */
export const DEPLACEMENT_SENS_M = 10;

export type MotifTrouve = "FRANC" | "CONTINUITE" | "CHOISI_PAR_L_AGENT";

export interface TronconIdentifie {
  tronconId: string;
  code: string;
  nom: string | null;
  classe: string;
  revetement: string;
  /** Etat OFFICIEL du pack. */
  etat: string;
  etatDeclare: boolean;
  longueurM: number;
  regionId: number;
  evalueLe: string | null;
  /** Abscisse depuis le debut du troncon, en metres. Indicative : le trace local est simplifie. */
  abscisseM: number;
  distanceM: number;
  /** De 0 a 1. Pour un troncon maintenu par continuite : sa qualite, sans la separation. */
  confiance: number;
  pk: number | null;
  /** Sens de parcours le long du troncon : 1 vers la fin, -1 vers le debut, 0 inconnu. */
  sens: -1 | 0 | 1;
}

export interface CandidatAffiche {
  tronconId: string;
  code: string;
  nom: string | null;
  classe: string;
  distanceM: number;
  /** Qualite du noyau, de 0 a 1 : c'est elle qui classe. */
  qualite: number;
}

export interface DernierConnu { tronconId: string; code: string; nom: string | null; tMs: number }

export type Identification =
  | {
    issue: "TROUVE"; motif: MotifTrouve; troncon: TronconIdentifie; candidats: CandidatAffiche[];
    /** Le troncon courant AVANT cette position (celui que le noyau a recu comme precedent), ou `null`. Transmis au serveur avec la saisie. */
    precedentId: string | null;
  }
  | { issue: "AMBIGU"; candidats: CandidatAffiche[]; dernier: DernierConnu | null }
  | { issue: "PRECISION_INSUFFISANTE"; precisionM: number; dernier: DernierConnu | null }
  | { issue: "HORS_RESEAU"; plusProcheM: number | null; dernier: DernierConnu | null }
  | { issue: "PACK_ABSENT" };

export interface EtatSuivi {
  courant: {
    tronconId: string;
    /** `null` juste apres un choix de l'agent : aucune position n'a encore ete projetee sur ce troncon. */
    abscisseM: number | null;
    /** `AGENT` : choisi par l'agent parmi des candidats ; memorise comme tel. */
    origine: "LOCAL" | "AGENT";
    sens: -1 | 0 | 1;
    /** Abscisse de reference pour juger le sens (derniere abscisse ou le sens a ete mis a jour). */
    abscisseSensM: number | null;
  } | null;
  rival: { tronconId: string; fois: number } | null;
  derniere: { lat: number; lon: number; tMs: number } | null;
  dernierConnu: DernierConnu | null;
}

export const SUIVI_INITIAL: EtatSuivi = { courant: null, rival: null, derniere: null, dernierConnu: null };

function ecartM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const cos = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((a.lon - b.lon) * cos * M_PAR_DEG, (a.lat - b.lat) * M_PAR_DEG);
}

const arrondi = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

function affiche(s: CandidatScore): CandidatAffiche {
  const c = s.candidat;
  return { tronconId: c.tronconId, code: c.code, nom: c.nom, classe: c.classe, distanceM: arrondi(c.distanceM, 1), qualite: s.qualite };
}

function identifie(pack: TronconPack, c: CandidatLocal, confiance: number, sens: -1 | 0 | 1): TronconIdentifie {
  const { pk } = pkDeFraction(c.fraction, c.pkDebut, c.pkFin);
  return {
    tronconId: pack.id, code: pack.code, nom: pack.nom, classe: pack.classe, revetement: pack.revetement, etat: pack.etat,
    etatDeclare: pack.etatDeclare, longueurM: pack.longueurM, regionId: pack.regionId, evalueLe: pack.evalueLe,
    abscisseM: arrondi(c.abscisseM, 1), distanceM: arrondi(c.distanceM, 1), confiance, pk, sens,
  };
}

/**
 * Identifie le troncon pour UNE position, compte tenu du suivi. Rend le resultat et le nouvel etat du suivi.
 *
 * `index` nul : pas de pack (ou pack d'une version inconnue). Le suivi n'est pas touche.
 */
export function identifier(index: IndexPack | null, position: PositionDirecte, suivi: EtatSuivi): { resultat: Identification; suivi: EtatSuivi } {
  if (!index) return { resultat: { issue: "PACK_ABSENT" }, suivi };

  // --- La continuite ne traverse pas un trou de signal ni un saut.
  let courant = suivi.courant;
  let rival = suivi.rival;
  if (suivi.derniere) {
    const dt = position.tMs - suivi.derniere.tMs;
    if (dt < 0 || dt > TROU_MS || ecartM(suivi.derniere, position) > SAUT_MAX_M) { courant = null; rival = null; }
  }

  // --- Precision : examinee AVANT tout, comme dans le noyau. Une position imprecise ne met pas a jour le suivi.
  const incertitudeM = position.precisionM ?? INCERTITUDE_PAR_DEFAUT_M;
  if (incertitudeM > PRECISION_MAX_RATTACHEMENT_M) {
    return { resultat: { issue: "PRECISION_INSUFFISANTE", precisionM: incertitudeM, dernier: suivi.dernierConnu }, suivi: { ...suivi, courant, rival } };
  }
  const u = Math.max(incertitudeM, INCERTITUDE_MINIMALE_M);
  const derniere = { lat: position.lat, lon: position.lon, tMs: position.tMs };

  const candidats = candidatsAutour(index, position, {
    tronconCourantId: courant?.tronconId ?? null, abscissePrecedenteM: courant?.abscisseM ?? null, margeBoucleM: Math.max(u, 5),
  });
  const plusProcheM = candidats.length > 0 ? candidats[0].distanceM : null;
  if (plusProcheM === null || plusProcheM > DISTANCE_MAX_PAR_DEFAUT_M) {
    return {
      resultat: { issue: "HORS_RESEAU", plusProcheM: plusProcheM === null ? null : arrondi(plusProcheM, 1), dernier: suivi.dernierConnu },
      suivi: { courant: null, rival: null, derniere, dernierConnu: suivi.dernierConnu },
    };
  }

  const decision = decider(candidats, {
    incertitudeM, capDeg: position.capDeg, vitesseKmH: position.vitesseKmH, tronconPrecedentId: courant?.tronconId ?? null,
  });
  const classement = decision.candidats;
  const local = (id: string) => candidats.find((c) => c.tronconId === id) as CandidatLocal;
  const aPortee = classement.filter((s) => s.candidat.distanceM <= DISTANCE_MAX_PAR_DEFAUT_M).map(affiche);

  const rendre = (c: CandidatLocal, motif: MotifTrouve, confiance: number, origine: "LOCAL" | "AGENT", nouveauRival: EtatSuivi["rival"]) => {
    const pack = index.troncons[c.indice].pack;
    // Sens de parcours : connu des que l'abscisse a avance ou recule de dix metres sur le MEME troncon.
    let sens: -1 | 0 | 1 = 0;
    let abscisseSensM = c.abscisseM;
    if (courant && courant.tronconId === pack.id && courant.abscisseSensM !== null) {
      sens = courant.sens;
      abscisseSensM = courant.abscisseSensM;
      const delta = c.abscisseM - courant.abscisseSensM;
      if (Math.abs(delta) >= DEPLACEMENT_SENS_M) { sens = delta > 0 ? 1 : -1; abscisseSensM = c.abscisseM; }
    }
    const troncon = identifie(pack, c, confiance, sens);
    return {
      resultat: { issue: "TROUVE" as const, motif, troncon, candidats: aPortee, precedentId: courant?.tronconId ?? null },
      suivi: {
        courant: { tronconId: pack.id, abscisseM: c.abscisseM, origine, sens, abscisseSensM },
        rival: nouveauRival, derniere,
        dernierConnu: { tronconId: pack.id, code: pack.code, nom: pack.nom, tMs: position.tMs },
      },
    };
  };

  const scoreCourant = courant ? classement.find((s) => s.candidat.tronconId === courant.tronconId) ?? null : null;
  const courantAPortee = scoreCourant !== null && scoreCourant.candidat.distanceM <= DISTANCE_MAX_PAR_DEFAUT_M;

  // --- Un choix de l'agent vaut tant que le troncon choisi reste a portee : il n'est pas rediscute a chaque position.
  if (courant && courant.origine === "AGENT" && courantAPortee && scoreCourant) {
    return rendre(local(courant.tronconId), "CHOISI_PAR_L_AGENT", scoreCourant.qualite, "AGENT", null);
  }

  if (decision.issue === "PRESELECTION") {
    const designe = decision.appariement.tronconId;
    if (!courant || designe === courant.tronconId || !courantAPortee) {
      return rendre(local(designe), "FRANC", decision.appariement.confiance, "LOCAL", null);
    }
    // Un AUTRE troncon est designe alors que le courant est encore a portee : on attend qu'il le soit de nouveau.
    const fois = rival && rival.tronconId === designe ? rival.fois + 1 : 1;
    if (fois >= CONFIRMATIONS_CHANGEMENT) return rendre(local(designe), "FRANC", decision.appariement.confiance, "LOCAL", null);
    return rendre(local(courant.tronconId), "CONTINUITE", (scoreCourant as CandidatScore).qualite, "LOCAL", { tronconId: designe, fois });
  }

  // --- Le noyau ne designe pas. Le troncon courant est maintenu s'il reste COHERENT avec la position : a portee, et a moins de trois
  //     incertitudes du trace (la borne ou le facteur d'ecart du noyau s'annule). Le cap n'entre pas ici : pendant un demi-tour, le
  //     vehicule est en travers de la route sans l'avoir quittee.
  if (courant && courantAPortee && scoreCourant && scoreCourant.candidat.distanceM < 3 * u) {
    return rendre(local(courant.tronconId), "CONTINUITE", scoreCourant.qualite, "LOCAL", null);
  }

  // --- Rien n'est designe : les candidats a portee sont rendus a l'agent, du plus plausible au moins plausible.
  return {
    resultat: { issue: "AMBIGU", candidats: aPortee, dernier: suivi.dernierConnu },
    suivi: { courant: null, rival: null, derniere, dernierConnu: suivi.dernierConnu },
  };
}

/**
 * L'agent choisit un troncon parmi les candidats proposes. Le choix est memorise COMME TEL : il vaudra `CHOISI_PAR_L_AGENT` tant que
 * le troncon reste a portee. Sans effet si le troncon n'est pas dans le pack.
 */
export function choisirTroncon(index: IndexPack | null, suivi: EtatSuivi, tronconId: string): EtatSuivi {
  if (!index || !index.parId.has(tronconId)) return suivi;
  return { ...suivi, courant: { tronconId, abscisseM: null, origine: "AGENT", sens: 0, abscisseSensM: null }, rival: null };
}

/** L'agent retire son choix : l'identification locale reprend la main a la position suivante. */
export function retirerChoix(suivi: EtatSuivi): EtatSuivi {
  return suivi.courant?.origine === "AGENT" ? { ...suivi, courant: null, rival: null } : suivi;
}

// ---------------------------------------------------------------------------------------------------
// Sobriete : quand recalculer
// ---------------------------------------------------------------------------------------------------

/** Pas de recalcul sous cette cadence, quoi qu'il arrive. */
export const CADENCE_MIN_MS = 1000;
/** Deplacement sous lequel la position est consideree comme la meme (oscillation d'un GPS a l'arret). */
export const DEPLACEMENT_MIN_M = 5;
/** Au-dela, on recalcule meme sans deplacement, pour que l'ecran ne reste pas sur une position ancienne. */
export const RAFRAICHISSEMENT_MAX_MS = 10_000;

export interface PositionCalculee { lat: number; lon: number; precisionM: number | null; tMs: number }

/**
 * Faut-il recalculer ? Un GPS a l'arret oscille de quelques metres a chaque seconde : recalculer a chaque fois userait la batterie
 * pour reafficher la meme chose. On recalcule a la premiere position, apres un deplacement de 5 m, quand la precision franchit le
 * seuil de 50 m ou change d'un tiers, ou au bout de 10 s ; jamais plus d'une fois par seconde.
 */
export function doitRecalculer(precedente: PositionCalculee | null, position: PositionCalculee): boolean {
  if (!precedente) return true;
  const dt = position.tMs - precedente.tMs;
  if (dt < 0) return true;
  if (dt < CADENCE_MIN_MS) return false;
  if (ecartM(precedente, position) >= DEPLACEMENT_MIN_M) return true;
  const avant = precedente.precisionM ?? INCERTITUDE_PAR_DEFAUT_M;
  const apres = position.precisionM ?? INCERTITUDE_PAR_DEFAUT_M;
  if ((avant > PRECISION_MAX_RATTACHEMENT_M) !== (apres > PRECISION_MAX_RATTACHEMENT_M)) return true;
  if (Math.abs(apres - avant) > avant / 3) return true;
  return dt >= RAFRAICHISSEMENT_MAX_MS;
}

// ---------------------------------------------------------------------------------------------------
// Ouvrages a venir et troncons parcourus
// ---------------------------------------------------------------------------------------------------

export interface OuvrageAVenir {
  id: string;
  nom: string;
  type: string;
  etat: string;
  /** Distance le long du troncon, en metres, toujours positive. */
  distanceM: number;
  /** `DEVANT` quand le sens de parcours est connu ; `SENS_INCONNU` sinon (l'ouvrage peut etre devant ou derriere). */
  position: "DEVANT" | "SENS_INCONNU";
}

/**
 * Les prochains ouvrages du troncon. Sens connu : ceux qui sont DEVANT, du plus proche au plus lointain. Sens inconnu (a l'arret, ou
 * au premier point) : les plus proches des deux cotes, dits comme tels. Jamais un ouvrage d'un autre troncon.
 */
export function prochainsOuvrages(index: IndexPack | null, troncon: Pick<TronconIdentifie, "tronconId" | "abscisseM" | "sens"> | null, max = 3): OuvrageAVenir[] {
  if (!index || !troncon) return [];
  const liste: readonly OuvragePack[] = index.ouvragesParTroncon.get(troncon.tronconId) ?? [];
  const sortie: OuvrageAVenir[] = [];
  for (const o of liste) {
    const delta = (o.abscisseM as number) - troncon.abscisseM;
    if (troncon.sens === 0) sortie.push({ id: o.id, nom: o.nom, type: o.type, etat: o.etat, distanceM: Math.round(Math.abs(delta)), position: "SENS_INCONNU" });
    else if (delta * troncon.sens > 0) sortie.push({ id: o.id, nom: o.nom, type: o.type, etat: o.etat, distanceM: Math.round(Math.abs(delta)), position: "DEVANT" });
  }
  return sortie.sort((a, b) => a.distanceM - b.distanceM).slice(0, max);
}

export interface Passage { tronconId: string; code: string; nom: string | null; entreeMs: number; motif: MotifTrouve }

/** Nombre de passages gardes : une journee de terrain n'en traverse pas davantage, et la liste reste en memoire. */
export const PASSAGES_MAX = 200;

/**
 * Journal des troncons parcourus pendant la session d'ecran : une entree a chaque ENTREE sur un troncon, avec son heure. Revenir sur
 * un troncon deja parcouru ajoute une entree (c'est un parcours, pas un ensemble). Rend le meme tableau s'il n'y a rien a ajouter, et
 * `change` dit si l'agent vient de changer de troncon (pour l'annonce).
 */
export function noterPassage(journal: readonly Passage[], resultat: Identification, tMs: number): { journal: readonly Passage[]; change: boolean } {
  if (resultat.issue !== "TROUVE") return { journal, change: false };
  const dernier = journal[journal.length - 1];
  if (dernier && dernier.tronconId === resultat.troncon.tronconId) return { journal, change: false };
  const entree: Passage = { tronconId: resultat.troncon.tronconId, code: resultat.troncon.code, nom: resultat.troncon.nom, entreeMs: tMs, motif: resultat.motif };
  return { journal: [...journal, entree].slice(-PASSAGES_MAX), change: true };
}
