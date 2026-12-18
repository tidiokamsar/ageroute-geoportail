import path from "path";
import { prisma } from "../../lib/prisma";
import { createCrudService, type ListParams } from "../../lib/crud-factory";
import type { DocumentCreateInput } from "./documents.schema";
import type { Prisma } from "@prisma/client";
import { ApiError } from "../../middleware/error.middleware";

/**
 * Migre a l'audit transactionnel (ADR 11). La mutation et sa trace reussissent ou sont
 * annulees ensemble.
 */
const base = createCrudService(prisma.document, "Document", {
  include: { troncon: true },
  delegueTransactionnel: (tx) => (tx as typeof prisma).document,
});

interface DocumentListParams extends ListParams {
  search?: string;
  type?: string;
  annee?: number;
  tronconId?: string;
}

async function list(params: DocumentListParams) {
  const where: Record<string, unknown> = { ...params.where };
  if (params.search) where.titre = { contains: params.search, mode: "insensitive" };
  if (params.type) where.type = params.type;
  if (params.annee) where.annee = params.annee;
  if (params.tronconId) where.tronconId = params.tronconId;
  return base.list({ ...params, where });
}

interface UploadedFile {
  filename: string;
  originalname: string;
  mimetype: string;
  size: number;
}

async function create(data: DocumentCreateInput, file: UploadedFile, userId: string) {
  return base.create(
    {
      titre: data.titre,
      type: data.type,
      annee: data.annee,
      tronconId: data.tronconId,
      fileName: file.originalname,
      filePath: file.filename,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    },
    userId
  );
}

async function getById(id: string, perimetre: Prisma.DocumentWhereInput = {}) {
  const doc = await prisma.document.findFirst({ where: { id, deletedAt: null, ...perimetre }, include: { troncon: true } });
  if (!doc) throw new ApiError(404, "Document introuvable");
  return doc;
}

async function getDownloadInfo(id: string, perimetre: Prisma.DocumentWhereInput = {}) {
  const doc = await getById(id, perimetre);
  return {
    absolutePath: path.join(process.cwd(), "uploads", "documents", doc.filePath),
    fileName: doc.fileName,
    mimeType: doc.mimeType,
  };
}

export const documentsService = { ...base, list, create, getById, getDownloadInfo };
