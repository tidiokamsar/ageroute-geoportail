import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { requireRole } from "../middleware/rbac.middleware";
import { contexteTerrain, RAYON_ACTIFS_M } from "../field/contexte";
import { sourcesPrisma } from "../field/contexte.prisma";
import { regionsVisibles } from "../territoire/territoire.lecture";
import { ErreurPack, estDelaiDepasse, lirePack } from "../terrain-direct/pack.service";
import {
  CORRIDOR_MAX_KM, CORRIDOR_MIN_KM, CORRIDOR_PAR_DEFAUT_KM, LIMITE_MAX, LIMITE_MIN, LIMITE_PAR_DEFAUT, TOLERANCE_MAX_M,
  TOLERANCE_PAR_DEFAUT_M, decoderCurseur,
} from "../terrain-direct/pack.noyau";

/**
 * `/api/v2/field` — ce que l'agent voit la ou il se trouve.
 *
 * DEUX ROUTES, TOUTES DEUX EN LECTURE SEULE
 *
 * `current-context` repond a « ou suis-je et que sait-on d'ici », qui est la premiere question du mode
 * terrain. L'ECRITURE des portions viendra avec son propre jeu de routes et son workflow
 * de validation : melanger la lecture de contexte et la qualification dans un meme appel
 * aurait fait d'une consultation un acte, ce qui est exactement ce que la separation des
 * roles interdit.
 *
 * POURQUOI UN GET AVEC DES PARAMETRES DE REQUETE
 *
 * Le contexte est une lecture, idempotente et cachable par le client hors ligne. Un POST
 * aurait suggere un effet de bord qu'il n'y a pas.
 *
 * La position n'est pas une donnee personnelle au sens ou l'entendrait un portail public :
 * c'est la position d'un agent en mission, deja tracee par `traces`. Elle passe donc en
 * clair dans l'URL comme pour tout appel cartographique.
 */
export const fieldV2Router = Router();

const requete = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  /** Incertitude annoncee par l'appareil. Absente, le moteur prend le pire cas. */
  precisionM: z.coerce.number().positive().max(10_000).optional(),
  /**
   * Emprise de recherche en WKT. Sans elle, l'appariement balaie le reseau national :
   * 2,5 s par point contre 19 ms. Une mission telechargee en fournit une.
   */
  emprise: z.string().max(100_000).optional(),
  reseau: z.enum(["reference", "tout"]).optional(),
  /** Rayon de recherche des actifs. Borne a 2 km : au-dela ce n'est plus du terrain. */
  rayonActifsM: z.coerce.number().positive().max(2_000).optional(),
});

/**
 * @openapi
 * /api/v2/field/current-context:
 *   get:
 *     summary: Troncon actif, portion active, couverture et actifs a proximite
 *     description: >
 *       Rend `troncon: null` avec `motifSansTroncon` lorsque le GPS ou la densite du
 *       reseau ne permettent pas de conclure, et `portion: null` avec un motif qui
 *       distingue un troncon jamais inventorie d'un trou dans un inventaire commence.
 *       Les deux absences appellent des gestes differents. Les actifs sont cherches
 *       autour de la position et restent rendus meme quand l'appariement echoue.
 *     tags: [Field v2]
 *     parameters:
 *       - in: query
 *         name: lat
 *         required: true
 *         schema: { type: number }
 *       - in: query
 *         name: lon
 *         required: true
 *         schema: { type: number }
 *       - in: query
 *         name: precisionM
 *         schema: { type: number }
 *       - in: query
 *         name: emprise
 *         description: Emprise WKT. Fortement recommandee, voir la description.
 *         schema: { type: string }
 *       - in: query
 *         name: rayonActifsM
 *         schema: { type: number, default: 150 }
 *     responses:
 *       200:
 *         description: Contexte, y compris lorsque rien n'a pu etre apparie
 */
fieldV2Router.get(
  "/current-context",
  requireAuth,
  requireModuleAccess("geoportail"),
  async (req, res, next) => {
    try {
      const q = requete.parse(req.query);
      const contexte = await contexteTerrain(
        { lat: q.lat, lon: q.lon, precisionM: q.precisionM },
        sourcesPrisma,
        {
          appariement: { emprise: q.emprise, reseau: q.reseau },
          rayonActifsM: q.rayonActifsM ?? RAYON_ACTIFS_M,
        },
      );
      return res.json(contexte);
    } catch (err) {
      return next(err);
    }
  },
);

// ------------------------------------------------------------------ pack geographique (lot G1)

const paramsPack = z.object({
  regionId: z.coerce.number().int().positive().max(2_000_000_000).optional(),
  missionId: z.string().uuid().optional(),
  corridorKm: z.coerce.number().min(CORRIDOR_MIN_KM).max(CORRIDOR_MAX_KM).default(CORRIDOR_PAR_DEFAUT_KM),
  reseau: z.enum(["reference", "tout"]).default("reference"),
  toleranceM: z.coerce.number().min(0).max(TOLERANCE_MAX_M).default(TOLERANCE_PAR_DEFAUT_M),
  limite: z.coerce.number().int().min(LIMITE_MIN).max(LIMITE_MAX).default(LIMITE_PAR_DEFAUT),
  curseur: z.string().max(256).optional(),
  resume: z.enum(["0", "1"]).optional(),
}).strict();

/**
 * @openapi
 * /api/v2/field/pack-troncons:
 *   get:
 *     summary: Pack geographique du perimetre (troncons a trace simplifie, ouvrages), pour l'identification locale du troncon
 *     description: >
 *       Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 2. Cle de module `inspections` (et non `geoportail` : un
 *       inspecteur doit pouvoir l'utiliser). Le perimetre est celui des regions du compte, plus le corridor d'une mission ; un compte
 *       national doit choisir une region ou une mission. Seules des valeurs OFFICIELLES sont rendues : aucun constat non valide.
 *     tags: [Field v2]
 *     parameters:
 *       - { in: query, name: regionId, schema: { type: integer } }
 *       - { in: query, name: missionId, schema: { type: string, format: uuid } }
 *       - { in: query, name: corridorKm, schema: { type: number, default: 5 } }
 *       - { in: query, name: reseau, schema: { type: string, enum: [reference, tout], default: reference } }
 *       - { in: query, name: toleranceM, schema: { type: number, default: 5 } }
 *       - { in: query, name: limite, schema: { type: integer, default: 500 } }
 *       - { in: query, name: curseur, schema: { type: string } }
 *       - { in: query, name: resume, schema: { type: string, enum: ["0", "1"] } }
 *     responses:
 *       200: { description: Une page du pack }
 *       400: { description: Parametres invalides, ou compte national sans region ni mission }
 *       403: { description: Module, role ou region hors perimetre }
 *       404: { description: Mission introuvable ou invisible du compte }
 *       422: { description: Corridor indefini, ou pack trop grand }
 *       504: { description: Delai de base depasse }
 */
fieldV2Router.get(
  "/pack-troncons",
  requireAuth,
  requireModuleAccess("inspections"),
  requireRole("ADMIN", "GESTIONNAIRE", "INSPECTEUR"),
  async (req, res, next) => {
    // Donnees internes et mouvantes : jamais de cache partage ni de cache HTTP du navigateur (le pack vit dans SA base locale).
    res.setHeader("Cache-Control", "no-store");
    const p = paramsPack.safeParse(req.query);
    if (!p.success) {
      res.status(400).json({ error: "Paramètres invalides.", code: "PARAMETRES_INVALIDES", details: p.error.flatten().fieldErrors });
      return;
    }
    let apres: string | undefined;
    if (p.data.curseur !== undefined) {
      const id = decoderCurseur(p.data.curseur);
      if (id === null) { res.status(400).json({ error: "Paramètres invalides.", code: "PARAMETRES_INVALIDES", details: { curseur: ["curseur invalide"] } }); return; }
      apres = id;
    }
    try {
      const pack = await lirePack(req.user!, await regionsVisibles(req.user!), {
        regionId: p.data.regionId, missionId: p.data.missionId, corridorKm: p.data.corridorKm, reseau: p.data.reseau,
        toleranceM: p.data.toleranceM, limite: p.data.limite, apres, resume: p.data.resume === "1",
      });
      res.json(pack);
    } catch (err) {
      if (err instanceof ErreurPack) { res.status(err.status).json({ error: err.message, code: err.code, ...err.details }); return; }
      if (estDelaiDepasse(err)) { res.status(504).json({ error: "Le pack est trop long à préparer : choisissez un périmètre plus petit.", code: "PACK_TROP_LONG" }); return; }
      next(err);
    }
  },
);
