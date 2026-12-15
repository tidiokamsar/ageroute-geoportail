import type { Request, Response, NextFunction } from "express";
import { prisma } from "../../lib/prisma";
import { longueurReseauPublique } from "../../lib/reseau";
import { tronconsService } from "../troncons/troncons.service";
import { pointsNoirsService } from "../points-noirs/points-noirs.service";
import { sectionsActives } from "../../reseau-national/reseau-national.service";

interface TronconGeoRow {
  id: string; code: string; nom: string; classe: string; etat: string;
  longueurKm: number; region: string | null; geometry: string | null;
  /** L'etat vient d'une declaration, pas d'un releve terrain. */
  etatDeclare: boolean;
}
interface PointNoirGeoRow {
  id: string; gravite: string; region: string | null; lat: number; lon: number;
}
interface OuvrageGeoRow {
  id: string; nom: string; type: string; etat: string; lat: number; lon: number;
  code: string | null; sourceReference: string | null;
  /** Position sur le reseau : route (nom du troncon de rattachement), PK, region. */
  route: string | null; pk: number | null; region: string | null;
}

/** Prefixe des ouvrages releves dans les documents de la DOA&A (import du 06/10/2026). */
export const PREFIXE_DOC_DOAA = "doc_dtoaa:";

/**
 * Aperçu public du réseau (pas d'authentification) — champs volontairement
 * réduits (pas d'entreprise/bailleur/montant/numContrat/observations/pk/
 * revêtement/trafic) : destiné à un aperçu cartographique embarqué (mini-carte
 * SharePoint), jamais à un usage de gestion. Le détail complet reste derrière
 * les endpoints authentifiés existants (/api/troncons, /api/chantiers, ...).
 *
 * Ouvrages (D9, 02/09/2026, décision du propriétaire) : identité, type et
 * position uniquement. Les positions étant héritées (2016) et non vérifiées,
 * le rendu public porte la mention adéquate ; les franchissements OSM
 * (propositions) sont servis comme fichier statique par le frontend.
 */
/**
 * Tolerance de simplification selon le zoom demande par le client.
 *
 * Les paliers ne sont pas choisis au jugé : a un zoom donne, un degre couvre un
 * nombre connu de pixels, et simplifier en dessous du pixel ne retire rien de
 * visible. Au zoom 7 — la Guinee entiere a l'ecran — 220 m tiennent dans un pixel.
 *
 * Le gain mesure le 04/09/2026 : 2 366 ko de geometrie brute tombent a 307 ko au
 * zoom pays, en perdant 372 km sur 21 156 (1,76 %) qu'aucun ecran ne pourrait
 * afficher. Au zoom 16 et au-dela, aucune simplification : c'est la forme exacte
 * qu'on regarde.
 *
 * Un zoom absent ou aberrant retombe sur le palier le plus grossier plutot que sur
 * la geometrie brute : la valeur par defaut doit proteger le visiteur, pas le
 * penaliser.
 */
export function toleranceSelonZoom(zoom: unknown): number {
  const z = Number(zoom);
  if (!Number.isFinite(z) || z < 10) return 0.002;
  if (z < 13) return 0.0005;
  if (z < 16) return 0.0001;
  return 0;
}

/**
 * Chiffres apres la virgule des coordonnees, selon la tolerance de simplification.
 *
 * Une geometrie simplifiee a T degres n'a pas besoin de coordonnees plus fines que T : on garde un
 * chiffre de moins que la puissance de dix de T (T = 0,002 -> 4 chiffres, soit 11 m ; T = 0,0005 ->
 * 5 chiffres, 1,1 m ; T = 0,0001 -> 6 chiffres, 0,11 m). Sans simplification (zoom 16 et au-dela, la
 * forme exacte), aucun arrondi : 9 chiffres, le defaut de PostGIS.
 *
 * Mesure du 23/10/2026 sur le jeu synthetique : voir docs/performance/MESURES-A15-A20.md.
 */
export function decimalesSelonZoom(zoom: unknown): number {
  const t = toleranceSelonZoom(zoom);
  if (t === 0) return 9;
  if (t >= 0.002) return 4;
  if (t >= 0.0005) return 5;
  return 6;
}

export async function carteGeoHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const simplification = toleranceSelonZoom(req.query.zoom);
    const decimales = decimalesSelonZoom(req.query.zoom);
    const [troncons, pointsNoirs, travaux, ouvrages, reseau] = await Promise.all([
      tronconsService.listGeo({ simplification, decimales }) as Promise<TronconGeoRow[]>,
      pointsNoirsService.listGeo() as Promise<PointNoirGeoRow[]>,
      /**
       * Les travaux montres au public sont ceux du REFERENTIEL DU RESEAU NATIONAL (import actif du fichier « RESEAU ROUTIER
       * NATIONAL », decision du 15/12/2026) : sections en construction, en reconstruction, a marche attribue ou en projet, sur la
       * geometrie de leurs troncons. L'ancien registre des chantiers (import de juin, 8 chantiers sur 496 rattaches a un troncon)
       * n'est plus publie : `chantiers` reste dans la reponse, vide, pour les integrations qui le lisent (carte integrable,
       * intranet).
       */
      sectionsActives(
        { situations: ["CONSTRUCTION_EN_COURS", "RECONSTRUCTION_EN_COURS", "MARCHE_ATTRIBUE", "EN_PROJET"] },
        { geometrie: true, tolerance: Math.max(simplification, 0.0005) },
      ),
      /**
       * La carte PUBLIQUE ne montre que l'inventaire d'AGEROUTE.
       *
       * 963 ponts ont ete repris d'une source cartographique externe le 05/09/2026.
       * Ils portent tous `etat = NON_EVALUE` — personne ne les a visites — et sans ce
       * filtre la carte officielle du domaine public en aurait presente 1 089 comme
       * etant l'inventaire d'ouvrages d'art de l'agence. Une donnee reprise ne devient
       * pas officielle parce qu'elle est en base ; il y faut une validation.
       *
       * Le meme predicat cadre deja le tableau de bord (INVENTAIRE_REFERENCE). Il
       * manquait ici parce que jusqu'a cet import, `ouvrages` ne contenait que du
       * verifie — le filtre n'avait rien a exclure.
       *
       * Le IS NULL est indispensable : NULL NOT LIKE '...' vaut NULL, donc faux, et
       * les 126 ouvrages inventories disparaitraient tous.
       */
      prisma.$queryRaw<OuvrageGeoRow[]>`
        SELECT o.id, o.nom, o.type, o.etat::text AS etat,
               ST_Y(o.geom) AS lat, ST_X(o.geom) AS lon,
               o.code, o."sourceReference",
               t.nom AS route, o.pk, r.nom AS region
        FROM ouvrages o
        LEFT JOIN troncons t ON t.id = o."tronconId"
        LEFT JOIN regions r ON r.id = o."regionId"
        WHERE o."deletedAt" IS NULL AND o.geom IS NOT NULL
          AND (o."sourceReference" IS NULL
               OR o."sourceReference" NOT LIKE 'ouvrage_osm:%')
      `,
      /**
       * La longueur du reseau, CALCULEE cote serveur.
       *
       * Le panneau public l'obtenait en sommant `longueurKm` sur les troncons recus.
       * Mesure du 05/09/2026 : 1 028 des 1 691 troncons servis (61 %) portent une
       * longueur nulle ou absente, et ce sont TOUS des routes regionales — une seule
       * des 1 029 RR a une longueur saisie. Le site annoncait donc « 7 933 km de
       * routes » pour un reseau classe qui en mesure 21 157 : le reseau regional
       * entier comptait pour zero.
       *
       * La somme n'etait pas fausse, l'enonce l'etait. `longueurKm` porte la longueur
       * CONTRACTUELLE, celle qui engage aux marches ; l'additionner revient a demander
       * « combien de kilometres ont ete saisis », pas « quelle est la longueur du
       * reseau ». La seconde question se repond sur la geometrie.
       *
       * Le client ne peut pas la calculer lui-meme : les traces qu'il recoit sont
       * simplifies selon le zoom, donc plus courts que le trace reel.
       */
      longueurReseauPublique(),
    ]);
    res.json({
      // Rendu explicite : le client doit pouvoir dire a l'utilisateur que le trace
      // affiche est simplifie, plutot que de laisser croire a une forme exacte.
      simplifieeDe: simplification,
      reseau: {
        /** Longueur mesuree sur les traces. La reponse a « combien de routes ». */
        km: reseau.geometrique.totalKm,
        methode: reseau.geometrique.methode,
        /** Longueur contractuelle saisie, et sa couverture. Une autre question. */
        kmSaisi: reseau.metier.totalKm,
        couvertureSaisiePct: reseau.metier.couverturePct,
        calculeeA: reseau.calculeeA,
      },
      troncons: troncons.map((t) => ({
        id: t.id, code: t.code, nom: t.nom, classe: t.classe, etat: t.etat,
        longueurKm: t.longueurKm, region: t.region, geometry: t.geometry,
        etatDeclare: t.etatDeclare,
      })),
      pointsNoirs: pointsNoirs.map((p) => ({ id: p.id, gravite: p.gravite, region: p.region, lat: p.lat, lon: p.lon })),
      chantiers: [],
      /** Situation d'apres le fichier source, a sa date de reference ; non verifiee sur le terrain (le client le dit). */
      travaux: travaux.map((t) => ({
        id: t.id, route: t.route, rang: t.rang, origine: t.origine, extremite: t.extremite,
        situation: t.situation, mention: t.mention, distanceKm: t.distanceKm, regions: t.regions,
        dateReference: t.dateReference, geometrie: t.geometrie,
      })),
      /**
       * `aValider` : position et identite relevees dans un document de la DOA&A, pas
       * encore confirmees sur le terrain. Elles appartiennent a l'inventaire de
       * l'agence (ce ne sont pas des donnees reprises), mais le rendu doit le dire.
       */
      ouvrages: ouvrages.map((o) => ({
        id: o.id, nom: o.nom, type: o.type, etat: o.etat, lat: o.lat, lon: o.lon,
        code: o.code, aValider: (o.sourceReference ?? "").startsWith(PREFIXE_DOC_DOAA),
        // Position sur le reseau (D9 : identite, type et POSITION) : route, PK et region suffisent a
        // DigitalRoad pour nommer l'ouvrage (code Route-Type-PK) sans recopier de coordonnees.
        route: o.route, pk: o.pk, region: o.region,
      })),
    });
  } catch (err) {
    next(err);
  }
}
