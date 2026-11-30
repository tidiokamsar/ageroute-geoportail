/**
 * Arbitrage du rattachement d'une observation posee depuis le bandeau « troncon en direct » (lot G1).
 *
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 6.
 *
 * LE SERVEUR FAIT FOI
 *
 * Le telephone identifie le troncon avec un trace SIMPLIFIE et un pack qui peut dater : son resultat est provisoire. A la creation de
 * l'observation, le serveur rejoue le MEME noyau d'appariement (`geo/appariement.noyau.ts`, memes seuils) sur SA geometrie, avec le
 * cap, la vitesse et le troncon precedent que le telephone transmet. Trois issues :
 *
 *   SERVEUR              le noyau designe franchement un troncon : c'est lui qui est enregistre, qu'il soit ou non celui du telephone.
 *   LOCAL_RETENU         le noyau ne tranche pas seul (carrefour : le trace croise est aussi proche que le trace suivi), mais le troncon
 *                        du telephone est son PREMIER candidat, a portee, de qualite suffisante : il est garde.
 *   CHOIX_AGENT_RETENU   le noyau ne tranche pas seul, et l'agent a choisi l'un des candidats a portee : son choix est garde (c'est la
 *                        troisieme issue du paragraphe 7.3.4, « une liste de candidats a trancher »).
 *   NON_RATTACHE         tout le reste : precision au-dela de 50 m, rien a 50 m, troncon du telephone absent ou DEVANCE par un autre.
 *                        L'observation est enregistree SANS troncon, a rattacher par un responsable. Rien n'est invente, et le serveur
 *                        ne garde pas, sur la foi du telephone, un troncon qu'il classe second.
 *
 * Ce que le telephone proposait, ce que le serveur a vu, la decision et l'ecart sont conserves avec l'observation.
 *
 * `arbitrer` est PURE et se teste sans base. La requete des candidats vit en dessous.
 */

import { Prisma } from "@prisma/client";
import { clauseSqlReseauClasse } from "../lib/reseau";
import {
  CONFIANCE_MINIMALE, DISTANCE_MAX_PAR_DEFAUT_M, INCERTITUDE_PAR_DEFAUT_M, PRECISION_MAX_RATTACHEMENT_M, decider, pkDeFraction,
  type CandidatNoyau,
} from "../geo/appariement.noyau";
import type { RattachementLocal } from "../field/observation-sync-payload";

export type DecisionRattachement = "SERVEUR" | "LOCAL_RETENU" | "CHOIX_AGENT_RETENU" | "NON_RATTACHE";

export interface CandidatServeur extends CandidatNoyau {
  regionId: number;
}

export interface Arbitrage {
  decision: DecisionRattachement;
  /** Le troncon ENREGISTRE sur l'observation ; `null` : non rattachee. */
  tronconId: string | null;
  /** Vrai quand le troncon enregistre n'est pas celui que le telephone proposait. */
  ecart: boolean;
  motif: string | null;
  confiance: number | null;
  pk: number | null;
  /** Ce qui est ecrit dans `observations.rattachementDetail`. */
  detail: Record<string, unknown>;
}

const arrondi = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * Decide du troncon enregistre. `regionLocale` : region du troncon propose par le telephone (celle que le controle territorial de
 * `sync/push` a deja acceptee), ou `null` s'il n'existe plus.
 *
 * LE TRONCON DU SERVEUR N'EST ADOPTE QUE DANS LA MEME REGION. Le controle territorial a juge la region du troncon propose ; adopter un
 * troncon d'une autre region ferait ecrire a un compte regional une observation hors de son perimetre. A une limite de region, le
 * serveur ne designe donc pas : il garde le troncon local s'il est a portee, ou ne rattache rien.
 */
export function arbitrer(
  local: RattachementLocal,
  position: { precisionM: number | null },
  candidats: readonly CandidatServeur[],
  regionLocale: number | null,
  maintenant: Date = new Date(),
): Arbitrage {
  const incertitudeM = position.precisionM ?? INCERTITUDE_PAR_DEFAUT_M;
  const d = decider(candidats, {
    incertitudeM,
    capDeg: local.capDeg ?? null,
    vitesseKmH: local.vitesseKmH ?? null,
    tronconPrecedentId: local.tronconPrecedentId ?? null,
  });
  const classement = d.candidats;
  const rangLocal = classement.findIndex((c) => c.candidat.tronconId === local.tronconId);
  const scoreLocal = rangLocal >= 0 ? classement[rangLocal] : null;
  const premier = classement[0] ?? null;

  const vuParLeServeur = {
    issue: d.issue,
    motif: d.issue === "NON_RATTACHE" ? d.motif : null,
    premier: premier ? { tronconId: premier.candidat.tronconId, code: premier.candidat.code, distanceM: arrondi(premier.candidat.distanceM), qualite: premier.qualite, confiance: premier.confiance } : null,
    local: scoreLocal ? { rang: rangLocal + 1, distanceM: arrondi(scoreLocal.candidat.distanceM), qualite: scoreLocal.qualite, confiance: scoreLocal.confiance } : null,
  };
  const rendre = (r: Pick<Arbitrage, "decision" | "tronconId" | "motif" | "confiance" | "pk">): Arbitrage => {
    const ecart = r.tronconId !== local.tronconId;
    return {
      ...r,
      ecart,
      detail: {
        local: {
          tronconId: local.tronconId, abscisseM: local.abscisseM ?? null, distanceM: local.distanceM ?? null, confiance: local.confiance ?? null,
          capDeg: local.capDeg ?? null, vitesseKmH: local.vitesseKmH ?? null, tronconPrecedentId: local.tronconPrecedentId ?? null, pack: local.pack ?? null,
        },
        serveur: vuParLeServeur,
        decision: r.decision,
        tronconId: r.tronconId,
        ecart,
        motif: r.motif,
        arbitreLe: maintenant.toISOString(),
      },
    };
  };

  let motifSansDesignation: string | null = d.issue === "NON_RATTACHE" ? d.motif : "CHOIX_ENTRE_CANDIDATS";
  if (d.issue === "PRESELECTION") {
    const s = d.appariement;
    const candidat = candidats.find((c) => c.tronconId === s.tronconId);
    if (s.tronconId === local.tronconId || (candidat !== undefined && regionLocale !== null && candidat.regionId === regionLocale)) {
      return rendre({ decision: "SERVEUR", tronconId: s.tronconId, motif: null, confiance: s.confiance, pk: s.pk });
    }
    motifSansDesignation = "TRONCON_SERVEUR_AUTRE_REGION";
  }

  // Le serveur ne designe pas. Le troncon du telephone n'est garde que si la position est A PORTEE de son trace, sur la geometrie du
  // serveur, avec une precision qui permet un rattachement (les deux seuils du noyau : 50 m et 50 m), ET :
  //   - soit l'agent l'a choisi parmi des candidats (c'est a lui de trancher une ambiguite) ;
  //   - soit il est le PREMIER candidat du serveur, de qualite suffisante (0,35). Un troncon que le serveur classe second n'est pas
  //     garde sur la foi du telephone : il deviendrait un lien ordinaire, et une proposition d'etat passerait sur une route douteuse.
  const aPortee = scoreLocal !== null
    && scoreLocal.candidat.distanceM <= DISTANCE_MAX_PAR_DEFAUT_M
    && incertitudeM <= PRECISION_MAX_RATTACHEMENT_M;
  const choisi = local.origine === "CHOISI_PAR_L_AGENT";
  const premier0 = rangLocal === 0 && scoreLocal !== null && scoreLocal.qualite >= CONFIANCE_MINIMALE;
  if (aPortee && scoreLocal && (choisi || premier0)) {
    const { pk } = pkDeFraction(scoreLocal.candidat.fraction, scoreLocal.candidat.pkDebut, scoreLocal.candidat.pkFin);
    return rendre({
      decision: choisi ? "CHOIX_AGENT_RETENU" : "LOCAL_RETENU",
      tronconId: local.tronconId, motif: motifSansDesignation, confiance: scoreLocal.confiance, pk,
    });
  }

  // Le motif designe la VRAIE cause, dans l'ordre du noyau : la precision d'abord, puis la portee, puis le rang.
  let motif: string;
  if (incertitudeM > PRECISION_MAX_RATTACHEMENT_M) motif = "PRECISION_INSUFFISANTE";
  else if (motifSansDesignation === "TRONCON_SERVEUR_AUTRE_REGION") motif = motifSansDesignation;
  else if (scoreLocal === null || scoreLocal.candidat.distanceM > DISTANCE_MAX_PAR_DEFAUT_M) motif = "TRONCON_LOCAL_HORS_PORTEE";
  else if (rangLocal > 0) motif = "TRONCON_LOCAL_DEVANCE";
  else motif = "QUALITE_INSUFFISANTE";
  return rendre({ decision: "NON_RATTACHE", tronconId: null, motif, confiance: null, pk: null });
}

/** Nombre de candidats examines : le meme que `geo/appariement.ts`, plus le troncon du telephone s'il n'en fait pas partie. */
const CANDIDATS = 5;
/** Demi-fenetre de recherche, en degres (environ 2 km) : l'index spatial suffit, le reseau n'est jamais balaye pour un point. */
const FENETRE_DEG = 0.02;
/** Demi-longueur, en metres, du petit segment qui donne l'orientation locale du trace. */
const PAS_ORIENTATION_M = 5;

type Lecteur = Pick<Prisma.TransactionClient, "$queryRaw">;

interface LigneCandidat {
  tronconId: string; code: string; nom: string | null; classe: string; regionId: number; distanceM: number; fraction: number;
  longueurM: number; pkDebut: number | null; pkFin: number | null; capTronconDeg: number | null;
}

/**
 * Les candidats du serveur autour d'une position : les plus proches du reseau classe, plus le troncon propose par le telephone (qui
 * peut etre une voie promue si le pack la portait). Chaque candidat porte l'ORIENTATION LOCALE de son trace au point le plus proche
 * (`ST_Azimuth` entre deux points a 5 m de part et d'autre), que la requete historique `candidats()` ne fournit pas : sans elle le
 * facteur de cap du noyau resterait neutre, et le serveur jugerait avec moins d'information que le telephone.
 */
export async function candidatsServeur(tx: Lecteur, position: { lat: number; lon: number }, tronconLocalId: string): Promise<CandidatServeur[]> {
  const pt = Prisma.sql`ST_SetSRID(ST_MakePoint(${position.lon}::double precision, ${position.lat}::double precision), 4326)`;
  const fenetre = Prisma.sql`ST_MakeEnvelope(${position.lon - FENETRE_DEG}::float8, ${position.lat - FENETRE_DEG}::float8, ${position.lon + FENETRE_DEG}::float8, ${position.lat + FENETRE_DEG}::float8, 4326)`;
  const classe = Prisma.raw(clauseSqlReseauClasse('t."sourceReference"'));
  const lignes = await tx.$queryRaw<LigneCandidat[]>`
    WITH proches AS (
      (SELECT t."id" FROM "troncons" t
        WHERE t."deletedAt" IS NULL AND t."geom" IS NOT NULL AND ST_GeometryType(t."geom") = 'ST_LineString'
          AND ${classe} AND t."geom" && ${fenetre}
        ORDER BY t."geom" <-> ${pt}
        LIMIT ${CANDIDATS})
      UNION
      (SELECT t."id" FROM "troncons" t
        WHERE t."id" = ${tronconLocalId} AND t."deletedAt" IS NULL AND t."geom" IS NOT NULL AND ST_GeometryType(t."geom") = 'ST_LineString')
    )
    SELECT t."id" AS "tronconId", t."code", t."nom", t."classe"::text AS "classe", t."regionId",
           ST_Distance(t."geom"::geography, ${pt}::geography) AS "distanceM",
           m.f AS "fraction", m.l AS "longueurM", t."pkDebut", t."pkFin",
           CASE WHEN m.l > 0 THEN degrees(ST_Azimuth(
             ST_LineInterpolatePoint(t."geom", GREATEST(m.f - ${PAS_ORIENTATION_M}::float8 / m.l, 0)),
             ST_LineInterpolatePoint(t."geom", LEAST(m.f + ${PAS_ORIENTATION_M}::float8 / m.l, 1)))) END AS "capTronconDeg"
      FROM proches p
      JOIN "troncons" t ON t."id" = p."id"
      CROSS JOIN LATERAL (SELECT ST_LineLocatePoint(t."geom", ${pt}) AS f, ST_Length(t."geom"::geography) AS l) m
     ORDER BY "distanceM" ASC`;
  return lignes.map((l) => ({
    tronconId: l.tronconId, code: l.code, nom: l.nom, classe: l.classe, regionId: Number(l.regionId),
    distanceM: Number(l.distanceM), fraction: Number(l.fraction), longueurM: Number(l.longueurM),
    pkDebut: l.pkDebut === null ? null : Number(l.pkDebut), pkFin: l.pkFin === null ? null : Number(l.pkFin),
    capTronconDeg: l.capTronconDeg === null || !Number.isFinite(Number(l.capTronconDeg)) ? null : Number(l.capTronconDeg),
  }));
}

/** Lit les candidats et arbitre. A appeler DANS la transaction qui cree l'observation. */
export async function arbitrerRattachement(
  tx: Lecteur,
  local: RattachementLocal,
  position: { lat: number; lon: number; precisionM: number | null },
): Promise<Arbitrage> {
  const candidats = await candidatsServeur(tx, position, local.tronconId);
  // La region du troncon propose se lit meme s'il est loin de la position ou supprime depuis : c'est elle que le controle
  // territorial a jugee.
  const r = await tx.$queryRaw<{ regionId: number }[]>`SELECT "regionId" FROM "troncons" WHERE "id" = ${local.tronconId}`;
  return arbitrer(local, position, candidats, r.length > 0 ? Number(r[0].regionId) : null);
}
