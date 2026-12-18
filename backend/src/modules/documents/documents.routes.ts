import { Router } from "express";
import { requireAuth } from "../../middleware/auth.middleware";
import { requireRole } from "../../middleware/rbac.middleware";
import { requireModuleAccess } from "../../middleware/module-access.middleware";
import { uploadDocument } from "../../middleware/upload-document.middleware";
import { listHandler, getHandler, createHandler, deleteHandler, downloadHandler } from "./documents.controller";

export const documentsRouter = Router();
documentsRouter.use(requireAuth);
// La consultation et le téléchargement relèvent du même module que la gestion.
// Sans cette garde, toute session authentifiée pouvait lire les documents même
// si le module Base documentaire lui était retiré.
documentsRouter.get("/", requireModuleAccess("documents"), listHandler);
documentsRouter.get("/:id", requireModuleAccess("documents"), getHandler);
documentsRouter.get("/:id/download", requireModuleAccess("documents"), downloadHandler);
documentsRouter.post("/", requireRole("ADMIN", "GESTIONNAIRE"), requireModuleAccess("documents"), uploadDocument, createHandler);
documentsRouter.delete("/:id", requireRole("ADMIN", "GESTIONNAIRE"), requireModuleAccess("documents"), deleteHandler);
