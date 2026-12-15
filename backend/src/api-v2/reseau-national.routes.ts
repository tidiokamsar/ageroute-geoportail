import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { requireRole } from "../middleware/rbac.middleware";
import { SITUATIONS, CORRESPONDANCES } from "../reseau-national/rapprochement";
import { historiqueImports, importer, modifierSection, sectionParId, sectionsActives, synthese, type FiltresSections } from "../reseau-national/reseau-national.service";
import { classeurExcel, csvSections, geojsonSections } from "../reseau-national/exports";

/**
 * Referentiel du reseau routier national et situation des travaux (mandat du 14/12/2026).
 * Lecture : tout compte authentifie qui a le module « troncons » (les memes que la page Troncons).
 * Import : ADMIN seulement, audite, transactionnel ; l'import precedent reste lisible (historique).
 * Contrat : docs/reseau-national/CONTRAT-RESEAU-NATIONAL.md.
 */
export const reseauNationalV2Router = Router();
reseauNationalV2Router.use(requireAuth, requireModuleAccess("troncons"));

const liste = <T extends readonly string[]>(valeurs: T) =>
  z.union([z.string(), z.array(z.string())]).optional()
    .transform((v) => (v === undefined ? undefined : (Array.isArray(v) ? v : v.split(",")).map((x) => x.trim()).filter(Boolean)))
    .pipe(z.array(z.enum(valeurs as unknown as [string, ...string[]])).optional());

const filtres = z.object({
  situation: liste(SITUATIONS),
  correspondance: liste(CORRESPONDANCES),
  route: z.string().trim().max(10).regex(/^[A-Za-z]{1,3}\s?\d{1,3}$/).optional(),
  recherche: z.string().trim().min(2).max(80).optional(),
  region: z.coerce.number().int().positive().optional(),
  revetement: z.enum(["RB", "RT"]).optional(),
  geometrie: z.enum(["0", "1"]).optional(),
}).strict();

function lireFiltres(q: unknown): FiltresSections & { geometrie: boolean } {
  const f = filtres.parse(q);
  return {
    situations: f.situation as FiltresSections["situations"], correspondances: f.correspondance as FiltresSections["correspondances"],
    route: f.route, recherche: f.recherche, regionId: f.region, revetement: f.revetement, geometrie: f.geometrie !== "0",
  };
}

reseauNationalV2Router.get("/sections", async (req, res, next) => {
  try {
    const { geometrie, ...f } = lireFiltres(req.query);
    res.json({ sections: await sectionsActives(f, { geometrie }) });
  } catch (e) { next(e); }
});

reseauNationalV2Router.get("/sections/:id", async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const s = await sectionParId(id);
    if (!s) { res.status(404).json({ message: "Section introuvable dans le référentiel actif." }); return; }
    res.json({ section: s });
  } catch (e) { next(e); }
});

/** Modification d'une section depuis sa fiche (situation, mention, motif) : ADMIN ou GESTIONNAIRE, auditee, chantiers mis a jour. */
reseauNationalV2Router.patch("/sections/:id", requireRole("ADMIN", "GESTIONNAIRE"), async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const texte = z.string().trim().max(500).transform((v) => (v === "" ? null : v)).nullable();
    const champs = z.object({ situation: z.enum(SITUATIONS).optional(), mention: texte.optional(), situationMotif: texte.optional() }).strict().parse(req.body);
    const s = await modifierSection(id, champs, { userId: req.user!.id, ip: req.ip });
    if (!s) { res.status(404).json({ message: "Section introuvable dans le référentiel actif." }); return; }
    res.json({ section: s });
  } catch (e) { next(e); }
});

reseauNationalV2Router.get("/synthese", async (_req, res, next) => {
  try { res.json(await synthese()); } catch (e) { next(e); }
});

reseauNationalV2Router.get("/imports", async (_req, res, next) => {
  try { res.json({ imports: await historiqueImports() }); } catch (e) { next(e); }
});

/** Import du referentiel livre avec le code. `?simuler=1` : bilan du rapprochement, rien n'est ecrit. */
reseauNationalV2Router.post("/imports", requireRole("ADMIN"), async (req, res, next) => {
  try {
    const simuler = req.query.simuler === "1";
    const b = await importer({ userId: req.user!.id, simuler, ip: req.ip });
    res.status(simuler ? 200 : 201).json({ ...b, sections: undefined, aVerifier: b.sections.filter((s) => s.correspondance !== "EXACTE").map((s) => ({ route: s.route, rang: s.rang, correspondance: s.correspondance, confiance: s.confiance })) });
  } catch (e) { next(e); }
});

const nomFichier = (ext: string) => `reseau-routier-national-${new Date().toISOString().slice(0, 10)}.${ext}`;

reseauNationalV2Router.get("/export.xlsx", async (req, res, next) => {
  try {
    const { geometrie: _g, ...f } = lireFiltres(req.query);
    const tampon = await classeurExcel(f);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${nomFichier("xlsx")}"`);
    res.send(tampon);
  } catch (e) { next(e); }
});

reseauNationalV2Router.get("/export.csv", async (req, res, next) => {
  try {
    const { geometrie: _g, ...f } = lireFiltres(req.query);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${nomFichier("csv")}"`);
    res.send(await csvSections(f));
  } catch (e) { next(e); }
});

reseauNationalV2Router.get("/export.geojson", async (req, res, next) => {
  try {
    const { geometrie: _g, ...f } = lireFiltres(req.query);
    res.setHeader("Content-Type", "application/geo+json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${nomFichier("geojson")}"`);
    res.send(JSON.stringify(await geojsonSections(f)));
  } catch (e) { next(e); }
});
