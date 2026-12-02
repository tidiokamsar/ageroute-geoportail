import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { tronconsService } from "./troncons.service";
import { tronconCreateSchema, tronconUpdateSchema, tronconGeomSchema } from "./troncons.schema";
import { parseListQuery } from "../../lib/list-query";
import { ApiError } from "../../middleware/error.middleware";

const filtresTroncons = z.object({
  revetement: z.enum(["BITUME", "TERRE", "LATERITE", "PAVE", "NON_RENSEIGNE"]).optional(),
  pk: z.enum(["non_renseigne", "renseigne"]).optional(),
  geometrie: z.enum(["absente", "presente"]).optional(),
});

/**
 * Corridor entre deux villes. Le client envoie corridor[latA]=..&corridor[lonA]=..&corridor[latB]=..&corridor[lonB]=..
 * (notation a crochets d'axios). L'analyseur de requete d'Express 4 (`qs`, mode « extended ») en fait un OBJET
 * `req.query.corridor = { latA, lonA, ... }` : la cle plate `req.query["corridor[latA]"]` n'existe pas, et un corridor lu
 * ainsi n'etait jamais applique. Les deux formes sont lues (la plate reste possible si l'analyseur change).
 * A est obligatoire ; B absent tout entier vaut une seule ville (B = A, « autour d'une ville ») ; un B a moitie defini ou une
 * coordonnee hors bornes rend le corridor ignore, jamais devine.
 */
export function lireCorridor(query: Request["query"]): { latA: number; lonA: number; latB: number; lonB: number } | undefined {
  const objet = query.corridor !== null && typeof query.corridor === "object" && !Array.isArray(query.corridor)
    ? query.corridor as Record<string, unknown> : {};
  const lire = (cle: "latA" | "lonA" | "latB" | "lonB"): number => {
    const brut = objet[cle] ?? query[`corridor[${cle}]`];
    const v = Array.isArray(brut) ? brut[0] : brut;
    return typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  };
  const latOk = (n: number) => Number.isFinite(n) && n >= -90 && n <= 90;
  const lonOk = (n: number) => Number.isFinite(n) && n >= -180 && n <= 180;
  const latA = lire("latA"), lonA = lire("lonA"), latB = lire("latB"), lonB = lire("lonB");
  if (!latOk(latA) || !lonOk(lonA)) return undefined;
  // Une seule ville (B absent tout entier) : « autour d'une ville », B = A. Un B a moitie defini est ignore, pas devine.
  if (Number.isNaN(latB) && Number.isNaN(lonB)) return { latA, lonA, latB: latA, lonB: lonA };
  return latOk(latB) && lonOk(lonB) ? { latA, lonA, latB, lonB } : undefined;
}

/** Les filtres de la liste, lus une fois : la liste et l'export recoivent les memes. */
function paramsListe(req: Request) {
  const q = parseListQuery(req);
  const f = filtresTroncons.parse({ revetement: req.query.revetement, pk: req.query.pk, geometrie: req.query.geometrie });
  const corridor = lireCorridor(req.query);
  return {
    corridor,
    page: q.page, pageSize: q.pageSize, sortBy: q.sortBy, sortDir: q.sortDir,
    search: q.search, region: q.region, etat: q.etat, archived: q.archived, classe: q.type, ...f,
    // Le reseau classe par defaut. `?perimetre=tout` reste ouvert a l'appelant qui
    // sait qu'il demande aussi la voirie promue, et le repli sur "reference" vaut
    // pour toute valeur inconnue : on ne devine pas un perimetre.
    perimetre: (req.query.perimetre === "tout" ? "tout" : "reference") as "tout" | "reference",
  };
}

export async function listHandler(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await tronconsService.list(paramsListe(req)));
  } catch (err) { next(err); }
}

export async function getHandler(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await tronconsService.getById(req.params.id));
  } catch (err) { next(err); }
}

export async function listGeoHandler(_req: Request, res: Response, next: NextFunction) {
  try { res.json(await tronconsService.listGeo()); } catch (err) { next(err); }
}

export async function ficheHandler(req: Request, res: Response, next: NextFunction) {
  try { res.json(await tronconsService.fiche(req.params.id)); } catch (err) { next(err); }
}

export async function itineraireHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { fromId, toId } = req.query;
    if (typeof fromId !== "string" || typeof toId !== "string") {
      throw new ApiError(400, "fromId et toId requis");
    }
    res.json(await tronconsService.itineraire(fromId, toId));
  } catch (err) { next(err); }
}

export async function exportHandler(req: Request, res: Response, next: NextFunction) {
  try {
    // L'export suit les filtres de la liste (pas la pagination ni le tri) : on exporte ce qu'on voit.
    const { page: _page, pageSize: _taille, sortBy: _tri, sortDir: _sens, ...filtres } = paramsListe(req);
    const buffer = await tronconsService.exportXlsx(filtres);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", "attachment; filename=troncons.xlsx");
    res.send(buffer);
  } catch (err) { next(err); }
}

export async function importHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    if (!req.file) throw new ApiError(400, "Fichier manquant");
    res.json(await tronconsService.importXlsx(req.file.buffer, req.user.id, {
      simulation: req.query.simulation === "true",
      confirmer: req.query.confirmer === "true",
    }));
  } catch (err) { next(err); }
}

export async function createHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    const data = tronconCreateSchema.parse(req.body);
    res.status(201).json(await tronconsService.createWithGeom(data, req.user.id));
  } catch (err) { next(err); }
}

export async function updateHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    const data = tronconUpdateSchema.parse(req.body);
    res.json(await tronconsService.updateWithGeom(req.params.id, data, req.user.id));
  } catch (err) { next(err); }
}

export async function updateGeomHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    const { geom } = tronconGeomSchema.parse(req.body);
    // L'auteur etait verifie et JAMAIS transmis : l'ecriture du trace n'avait donc
    // personne a inscrire dans son audit.
    await tronconsService.updateGeomOnly(req.params.id, geom, req.user.id);
    res.json({ ok: true });
  } catch (err) { next(err); }
}

export async function deleteHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    await tronconsService.remove(req.params.id, req.user.id);
    res.status(204).send();
  } catch (err) { next(err); }
}
