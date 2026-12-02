import { Router, type Request, type Response, type NextFunction } from "express";
import { requireAuth } from "../middleware/auth.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { requireRole } from "../middleware/rbac.middleware";
import { prisma } from "../lib/prisma";
import { ecrireParametres, historiqueParametres, lireParametres, RefusParametres } from "../field/parametres-collecte.service";
import { schemaEcritureCollecte } from "../field/parametres-collecte.noyau";

/**
 * `/api/v2/parametres-collecte` : le jeu NATIONAL de parametres de collecte de terrain (decision D-C1-4 « collecte » de l'utilisateur,
 * 01/12/2026 ; contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, 14.2). Lecture par tout compte du module `inspections` (l'appareil le
 * garde hors ligne), ecriture ADMIN justifiee, versionnee, historisee et auditee. Aucune donnee regionale : pas de garde territoriale.
 */
export const parametresCollecteV2Router = Router();

function sansCache(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Cache-Control", "no-store");
  next();
}

function refuserParametres(res: Response, details: unknown): void {
  res.status(400).json({ error: "Paramètres invalides.", code: "PARAMETRES_INVALIDES", details });
}

// ------------------------------------------------------------------ parametres de collecte (D-C1-4 « collecte », 01/12/2026)

/**
 * @openapi
 * /api/v2/parametres-collecte:
 *   get:
 *     summary: Parametres de collecte en vigueur (espacement photo, precision GPS, seuils de stockage, capacite indicative) et profils
 *     description: >
 *       Lus par l'appareil a l'ouverture des ecrans de collecte et gardes hors ligne. Seuils PROVISOIRES (contrat G2, 14.2). Un jeu national :
 *       aucune donnee regionale, aucun filtre de perimetre.
 *     tags: [Terrain v2]
 */
parametresCollecteV2Router.get("/", requireAuth, requireModuleAccess("inspections"), sansCache, async (req, res, next) => {
  try {
    const r = await lireParametres(prisma);
    // L'approbateur et la justification sont des informations d'administration : seul un ADMIN les lit (revue du lot, mineur 5).
    if (req.user?.role !== "ADMIN") r.parametres = { ...r.parametres, approuvePar: null, justification: null };
    res.json(r);
  } catch (err) { next(err); }
});

/**
 * @openapi
 * /api/v2/parametres-collecte:
 *   put:
 *     summary: Pose une nouvelle version des parametres de collecte (ADMIN) : un profil predefini, ou un jeu personnalise, avec justification
 *     tags: [Terrain v2]
 */
parametresCollecteV2Router.put("/", requireAuth, requireModuleAccess("inspections"), requireRole("ADMIN"), sansCache, async (req, res, next) => {
  try {
    const c = schemaEcritureCollecte.safeParse(req.body ?? {});
    if (!c.success) { refuserParametres(res, c.error.flatten()); return; }
    res.json(await ecrireParametres(prisma, { id: req.user!.id, ip: req.ip }, c.data));
  } catch (err) {
    if (err instanceof RefusParametres) { res.status(err.status).json({ error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) }); return; }
    next(err);
  }
});

/**
 * @openapi
 * /api/v2/parametres-collecte/historique:
 *   get:
 *     summary: Historique des versions des parametres de collecte (ADMIN), en ajout seul
 *     tags: [Terrain v2]
 */
parametresCollecteV2Router.get("/historique", requireAuth, requireModuleAccess("inspections"), requireRole("ADMIN"), sansCache, async (_req, res, next) => {
  try { res.json(await historiqueParametres(prisma)); } catch (err) { next(err); }
});
