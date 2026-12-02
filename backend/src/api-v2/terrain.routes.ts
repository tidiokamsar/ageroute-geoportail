import { Router, type Request, type Response, type NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { requireRole } from "../middleware/rbac.middleware";
import { requireTerritoireMasque } from "../middleware/territoire.middleware";
import { regionsFiche } from "../territoire/territoire.service";
import { regionsVisibles } from "../territoire/territoire.lecture";
import { regionMiseAJour } from "../territoire/territoire.v2";
import { porteeDeReleves } from "../terrain/lecture";
import { carte } from "../terrain/carte.service";
import { actifsDuTroncon, dernierReleveDuTroncon, TYPES_ACTIF } from "../terrain/dernier-releve.service";
import { superposition, decoderCurseurCible } from "../terrain/superposition.service";
import { detail, lister, proposerEnTransaction, trancher } from "../terrain/mises-a-jour.service";
import {
  ErreurTerrain, TYPES_CIBLE, corpsErreur, decoderCurseurDate, lireDepuis, lireEmprise, schemaProposition, texteLibre,
} from "../terrain/regles";

/**
 * `/api/v2/terrain` : dernier releve de terrain, superposition d'affichage et mises a jour depuis un releve (lot F1).
 *
 * Contrat : docs/terrain/CONTRAT-DERNIER-RELEVE.md. Regles : `terrain/regles.ts`.
 *
 * L'APPLICATION IMMEDIATE D'UN RELEVE EST UNE SUPERPOSITION D'AFFICHAGE. Les colonnes officielles (`troncons.etat`, `troncons.revetement`,
 * `ouvrages.etat`) ne changent qu'a la validation, par `POST /mises-a-jour/:id/valider`. Aucune route de ce fichier n'est lue par l'API
 * publique, le RCI, la programmation, les KPI, les exports ni les rapports bailleur.
 *
 * Toutes les routes : jeton, cle de module `inspections`, perimetre regional. Une ressource hors perimetre repond le meme 404 qu'une
 * ressource inconnue.
 */

export const terrainV2Router = Router();

/**
 * Lire ses releves, proposer depuis son releve, suivre ses propositions. DECISION D-C1-6 (01/12/2026, contrat G2, 14.1) : le LECTEUR
 * en est. La portee de lecture d'un role hors gestion est « ses releves et ceux de ses missions » (`porteeDeReleves`), et seuls ADMIN et
 * GESTIONNAIRE tranchent (gardes de `/valider` et `/rejeter`, inchangees).
 */
const ROLES_TERRAIN = ["ADMIN", "GESTIONNAIRE", "INSPECTEUR", "LECTEUR"] as const;

const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const idParam = z.string().regex(ID);
const INTROUVABLE = { error: "Ressource introuvable.", code: "INTROUVABLE" };

function refuserParametres(res: Response, details: unknown): void {
  res.status(400).json({ error: "Paramètres invalides.", code: "PARAMETRES_INVALIDES", details });
}

/** Les ressources de ce routeur sont privees et mouvantes : jamais de cache partage ni de cache navigateur. */
function sansCache(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Cache-Control", "no-store");
  next();
}

/** Un identifiant d'URL mal forme (octet NUL, longueur) est refuse avant toute lecture. */
function exigerIdentifiant(req: Request, res: Response, next: NextFunction): void {
  if (req.params.id !== undefined && !ID.test(req.params.id)) { refuserParametres(res, { id: "identifiant invalide" }); return; }
  next();
}

function repondreErreur(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof ErreurTerrain) { res.status(err.status).json(corpsErreur(err)); return; }
  next(err);
}

const tronconHorsPerimetre = requireTerritoireMasque((req) => regionsFiche("troncon", req.params.id), { corps: INTROUVABLE });
const miseAJourHorsPerimetre = requireTerritoireMasque(async (req) => {
  const r = await regionMiseAJour(req.params.id);
  return r === undefined ? [] : [r];
}, { corps: INTROUVABLE });
/** Cible d'une proposition : sa region, designee par le corps. Une cible absente ou inconnue ne laisse rien passer a un compte regional. */
const cibleHorsPerimetre = requireTerritoireMasque(async (req) => {
  const c = (req.body as { cible?: { type?: unknown; id?: unknown } } | undefined)?.cible;
  if (!c || typeof c.id !== "string" || !ID.test(c.id)) return [];
  if (c.type === "TRONCON") return regionsFiche("troncon", c.id);
  if (c.type === "OUVRAGE") return regionsFiche("ouvrage", c.id);
  return [];
}, { corps: INTROUVABLE });

// ------------------------------------------------------------------ lectures

/**
 * @openapi
 * /api/v2/terrain/troncons/{id}/dernier-releve:
 *   get:
 *     summary: Dernier releve de terrain d'un troncon (par date de constat), avec le constat affiche et les candidats au rattachement
 *     tags: [Terrain v2]
 */
terrainV2Router.get("/troncons/:id/dernier-releve", requireAuth, requireModuleAccess("inspections"), requireRole(...ROLES_TERRAIN), exigerIdentifiant, tronconHorsPerimetre, sansCache, async (req, res, next) => {
  try {
    const r = await dernierReleveDuTroncon(req.params.id, await porteeDeReleves(req.user!));
    if (!r) { res.status(404).json(INTROUVABLE); return; }
    res.json(r);
  } catch (err) { next(err); }
});

const paramsActifs = z.object({
  type: z.enum(TYPES_ACTIF),
  limite: z.coerce.number().int().min(1).max(100).default(50),
  curseur: idParam.optional(),
}).strict();

/**
 * @openapi
 * /api/v2/terrain/troncons/{id}/dernier-releve/actifs:
 *   get:
 *     summary: Les actifs du troncon (ouvrages, points noirs, postes, chantiers, portions courantes) avec leur dernier releve
 *     tags: [Terrain v2]
 */
terrainV2Router.get("/troncons/:id/dernier-releve/actifs", requireAuth, requireModuleAccess("inspections"), requireRole(...ROLES_TERRAIN), exigerIdentifiant, tronconHorsPerimetre, sansCache, async (req, res, next) => {
  try {
    const p = paramsActifs.safeParse(req.query);
    if (!p.success) { refuserParametres(res, p.error.flatten().fieldErrors); return; }
    res.json(await actifsDuTroncon({ tronconId: req.params.id, type: p.data.type, limite: p.data.limite, apres: p.data.curseur, portee: await porteeDeReleves(req.user!) }));
  } catch (err) { next(err); }
});

const paramsCarte = z.object({
  bbox: z.string().max(100),
  depuis: z.string().max(40).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(200),
  curseur: z.string().max(256).optional(),
}).strict();

/**
 * @openapi
 * /api/v2/terrain/carte:
 *   get:
 *     summary: Epingles et traces de releves recents dans une emprise (bornee, sans binaire)
 *     tags: [Terrain v2]
 */
terrainV2Router.get("/carte", requireAuth, requireModuleAccess("inspections"), requireRole(...ROLES_TERRAIN), sansCache, async (req, res, next) => {
  try {
    const p = paramsCarte.safeParse(req.query);
    if (!p.success) { refuserParametres(res, p.error.flatten().fieldErrors); return; }
    const emprise = lireEmprise(p.data.bbox);
    if (!emprise) { refuserParametres(res, { bbox: "ouest,sud,est,nord en degres decimaux, etendue d'au plus 12 degres" }); return; }
    const maintenant = new Date();
    const depuis = lireDepuis(p.data.depuis, maintenant);
    if (!depuis) { refuserParametres(res, { depuis: "instant ISO 8601, au plus maintenant" }); return; }
    let curseur;
    if (p.data.curseur !== undefined) {
      curseur = decoderCurseurDate(p.data.curseur) ?? undefined;
      if (!curseur) { refuserParametres(res, { curseur: "curseur invalide" }); return; }
    }
    res.json(await carte({ compte: req.user!, emprise, depuis, limite: p.data.limite, curseur, maintenant }));
  } catch (err) { next(err); }
});

const paramsSuperposition = z.object({
  bbox: z.string().max(100).optional(),
  regionId: z.coerce.number().int().positive().optional(),
  limite: z.coerce.number().int().min(1).max(500).default(200),
  curseur: z.string().max(256).optional(),
}).strict();

/**
 * @openapi
 * /api/v2/terrain/superposition:
 *   get:
 *     summary: Les troncons et ouvrages qui portent un constat non valide, avec la valeur officielle et la valeur constatee
 *     tags: [Terrain v2]
 */
terrainV2Router.get("/superposition", requireAuth, requireModuleAccess("inspections"), sansCache, async (req, res, next) => {
  try {
    const p = paramsSuperposition.safeParse(req.query);
    if (!p.success) { refuserParametres(res, p.error.flatten().fieldErrors); return; }
    let emprise;
    if (p.data.bbox !== undefined) {
      emprise = lireEmprise(p.data.bbox) ?? undefined;
      if (!emprise) { refuserParametres(res, { bbox: "ouest,sud,est,nord en degres decimaux, etendue d'au plus 12 degres" }); return; }
    }
    let apres;
    if (p.data.curseur !== undefined) {
      apres = decoderCurseurCible(p.data.curseur) ?? undefined;
      if (!apres) { refuserParametres(res, { curseur: "curseur invalide" }); return; }
    }
    const regions = await regionsVisibles(req.user!);
    if (regions !== null && p.data.regionId !== undefined && !regions.includes(p.data.regionId)) {
      res.status(403).json({ error: "Cette région est hors de votre périmètre.", code: "HORS_PERIMETRE" });
      return;
    }
    const user = req.user!;
    res.json(await superposition({ regions, regionId: p.data.regionId, emprise, limite: p.data.limite, apres, voir: { gestion: user.role === "ADMIN" || user.role === "GESTIONNAIRE", userId: user.id } }));
  } catch (err) { next(err); }
});

// ------------------------------------------------------------------ mises a jour depuis un releve

/**
 * @openapi
 * /api/v2/terrain/mises-a-jour:
 *   post:
 *     summary: Propose une valeur (etat, revetement) a partir d'un releve ; n'ecrit aucune colonne officielle
 *     description: >
 *       Superposition d'affichage : la proposition s'affiche comme « constatee » et non validee. La colonne officielle n'est ecrite
 *       qu'a la validation, par un AUTRE responsable. La cle clientOperationId rend le renvoi idempotent.
 *     tags: [Terrain v2]
 */
terrainV2Router.post("/mises-a-jour", requireAuth, requireModuleAccess("inspections"), requireRole(...ROLES_TERRAIN), cibleHorsPerimetre, sansCache, async (req, res, next) => {
  try {
    const corps = (typeof req.body === "object" && req.body !== null ? req.body : {}) as Record<string, unknown>;
    const { clientOperationId, ...reste } = corps;
    const cle = z.string().uuid().safeParse(clientOperationId);
    const proposition = schemaProposition.safeParse(reste);
    if (!cle.success || !proposition.success) {
      refuserParametres(res, { ...(cle.success ? {} : { clientOperationId: "UUID genere par le client, obligatoire" }), ...(proposition.success ? {} : proposition.error.flatten()) });
      return;
    }
    const r = await proposerEnTransaction({ id: randomUUID(), clientOperationId: cle.data, proposition: proposition.data }, req.user!, { ip: req.ip });
    res.status(r.cree ? 201 : 200).json(r.miseAJour);
  } catch (err) { repondreErreur(err, res, next); }
});

const paramsListe = z.object({
  statut: z.enum(["A_VALIDER", "VALIDE", "REJETE"]).optional(),
  cibleType: z.enum(TYPES_CIBLE).optional(),
  cibleId: idParam.optional(),
  regionId: z.coerce.number().int().positive().optional(),
  limite: z.coerce.number().int().min(1).max(100).default(25),
  curseur: idParam.optional(),
}).strict().refine((p) => p.cibleId === undefined || p.cibleType !== undefined, { message: "cibleId exige cibleType", path: ["cibleId"] });

/**
 * @openapi
 * /api/v2/terrain/mises-a-jour:
 *   get:
 *     summary: Liste des mises a jour depuis un releve (la file de validation d'un responsable)
 *     tags: [Terrain v2]
 */
terrainV2Router.get("/mises-a-jour", requireAuth, requireModuleAccess("inspections"), requireRole(...ROLES_TERRAIN), sansCache, async (req, res, next) => {
  try {
    const p = paramsListe.safeParse(req.query);
    if (!p.success) { refuserParametres(res, p.error.flatten()); return; }
    const user = req.user!;
    const regions = await regionsVisibles(user);
    if (regions !== null && p.data.regionId !== undefined && !regions.includes(p.data.regionId)) {
      res.status(403).json({ error: "Cette région est hors de votre périmètre.", code: "HORS_PERIMETRE" });
      return;
    }
    res.json(await lister({ ...p.data }, user, regions));
  } catch (err) { repondreErreur(err, res, next); }
});

/**
 * @openapi
 * /api/v2/terrain/mises-a-jour/{id}:
 *   get:
 *     summary: Detail d'une mise a jour, avec son historique en ajout seul
 *     tags: [Terrain v2]
 */
terrainV2Router.get("/mises-a-jour/:id", requireAuth, requireModuleAccess("inspections"), requireRole(...ROLES_TERRAIN), exigerIdentifiant, miseAJourHorsPerimetre, sansCache, async (req, res, next) => {
  try {
    const r = await detail(req.params.id);
    const user = req.user!;
    const gestion = user.role === "ADMIN" || user.role === "GESTIONNAIRE";
    // Un inspecteur ne lit que ses propositions ; les autres recoivent le meme 404 qu'une proposition inconnue.
    if (!r || (!gestion && r.auteurId !== user.id)) { res.status(404).json(INTROUVABLE); return; }
    res.json(r.detail);
  } catch (err) { next(err); }
});

const corpsValider = z.object({ commentaire: texteLibre(2000).optional(), confirmerEcart: z.boolean().optional(), valeurCouranteConfirmee: z.string().max(40).nullable().optional() }).strict();
const corpsRejeter = z.object({ motif: texteLibre(2000).optional() }).strict();

/**
 * @openapi
 * /api/v2/terrain/mises-a-jour/{id}/valider:
 *   post:
 *     summary: Valide une mise a jour : ecrit la colonne officielle dans la meme transaction que le statut
 *     description: >
 *       Reserve aux ADMIN et GESTIONNAIRE du perimetre, JAMAIS a l'auteur de la proposition ni a l'auteur du releve. Refuse en 409
 *       si une mise a jour validee ou une valeur officielle constatee est de meme date ou plus recente (jamais d'ecrasement muet).
 *     tags: [Terrain v2]
 */
terrainV2Router.post("/mises-a-jour/:id/valider", requireAuth, requireModuleAccess("inspections"), requireRole("ADMIN", "GESTIONNAIRE"), exigerIdentifiant, miseAJourHorsPerimetre, sansCache, async (req, res, next) => {
  try {
    const c = corpsValider.safeParse(req.body ?? {});
    if (!c.success) { refuserParametres(res, c.error.flatten().fieldErrors); return; }
    const r = await trancher({ id: req.params.id, decision: "VALIDE", commentaire: c.data.commentaire, confirmerEcart: c.data.confirmerEcart, valeurCouranteConfirmee: c.data.valeurCouranteConfirmee }, req.user!, { ip: req.ip });
    res.json({ ...r.miseAJour, officiel: r.officiel });
  } catch (err) { repondreErreur(err, res, next); }
});

/**
 * @openapi
 * /api/v2/terrain/mises-a-jour/{id}/rejeter:
 *   post:
 *     summary: Rejette une mise a jour, avec un motif obligatoire ; la colonne officielle n'a pas change, rien n'est efface
 *     tags: [Terrain v2]
 */
terrainV2Router.post("/mises-a-jour/:id/rejeter", requireAuth, requireModuleAccess("inspections"), requireRole("ADMIN", "GESTIONNAIRE"), exigerIdentifiant, miseAJourHorsPerimetre, sansCache, async (req, res, next) => {
  try {
    const c = corpsRejeter.safeParse(req.body ?? {});
    if (!c.success) { refuserParametres(res, c.error.flatten().fieldErrors); return; }
    const r = await trancher({ id: req.params.id, decision: "REJETE", commentaire: c.data.motif }, req.user!, { ip: req.ip });
    res.json(r.miseAJour);
  } catch (err) { repondreErreur(err, res, next); }
});

