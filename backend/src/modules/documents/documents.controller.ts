import type { Request, Response, NextFunction } from "express";
import { documentsService } from "./documents.service";
import { documentCreateSchema } from "./documents.schema";
import { parseListQuery } from "../../lib/list-query";
import { ApiError } from "../../middleware/error.middleware";
import { prisma } from "../../lib/prisma";
import { filtreRegion, filtreRegionDuTroncon } from "../../territoire/territoire.lecture";

export async function listHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const q = parseListQuery(req);
    const { type, annee, tronconId } = req.query;
    res.json(
      await documentsService.list({
        page: q.page,
        pageSize: q.pageSize,
        sortBy: q.sortBy,
        sortDir: q.sortDir,
        search: q.search,
        archived: q.archived,
        type: typeof type === "string" ? type : undefined,
        annee: annee ? Number(annee) : undefined,
        tronconId: typeof tronconId === "string" ? tronconId : undefined,
        where: await filtreRegionDuTroncon(req.user!),
      })
    );
  } catch (err) { next(err); }
}

export async function getHandler(req: Request, res: Response, next: NextFunction) {
  try { res.json(await documentsService.getById(req.params.id, await filtreRegionDuTroncon(req.user!))); } catch (err) { next(err); }
}

export async function createHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    if (!req.file) throw new ApiError(400, "Fichier manquant");
    const data = documentCreateSchema.parse(req.body);
    const territoire = await filtreRegion(req.user);
    if (data.tronconId) {
      const cible = await prisma.troncon.findFirst({
        where: { id: data.tronconId, deletedAt: null, ...territoire }, select: { id: true },
      });
      if (!cible) throw new ApiError(404, "Tronçon introuvable");
    } else if (Object.keys(territoire).length) {
      throw new ApiError(403, "Un tronçon de votre périmètre est requis");
    }
    res.status(201).json(await documentsService.create(data, req.file, req.user.id));
  } catch (err) { next(err); }
}

export async function deleteHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    await documentsService.getById(req.params.id, await filtreRegionDuTroncon(req.user));
    await documentsService.remove(req.params.id, req.user.id);
    res.status(204).send();
  } catch (err) { next(err); }
}

export async function downloadHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { absolutePath, fileName } = await documentsService.getDownloadInfo(req.params.id, await filtreRegionDuTroncon(req.user!));
    res.set("Cache-Control", "private, no-store");
    res.download(absolutePath, fileName);
  } catch (err) { next(err); }
}
