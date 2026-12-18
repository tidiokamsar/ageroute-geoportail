import { Router } from "express";
import { existsSync } from "fs";
import { extname } from "path";
import { requireAuth } from "../../middleware/auth.middleware";
import { prisma } from "../../lib/prisma";
import { photoAbsolutePath } from "../../lib/photos";
import { modulesAutorisesDe, moduleAutorise } from "../../lib/access";
import type { ModuleKey } from "../../lib/modules";
import { ApiError } from "../../middleware/error.middleware";
import { EXTENSIONS_AUDIO } from "../../middleware/upload-audio.middleware";
import { perimetreDe } from "../../territoire/territoire.service";
import { verifierTerritoire } from "../../territoire/territoire.noyau";
import { filtreRegionObservation } from "../../territoire/territoire.lecture";

/** Lot G2 : une note vocale est servie avec SON type audio, fixe par le serveur a l'ecriture, pas deduit au hasard d'une table. */
const TYPE_PAR_EXTENSION_AUDIO: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(EXTENSIONS_AUDIO).map(([type, ext]) => [ext, type]));

// P1-02 — Chaîne d'autorisation du service de fichiers photo.
//
// Avant : tout utilisateur authentifié pouvait obtenir n'importe quel fichier
// photo en connaissant son nom. Connaître un identifiant ne doit pas suffire :
// le fichier n'est servi que si l'utilisateur a accès au MODULE de l'objet auquel
// la photo appartient (OT, ouvrage, inspection, défaut ou observation).
//
// Utilisateur → authentification → objet propriétaire → module → permission → fichier.
//
// Comportement uniforme : photo inconnue, photo retirée logiquement, photo d'un
// objet supprimé et photo d'un module interdit reçoivent toutes le même 404 —
// la réponse ne révèle pas l'existence d'une ressource protégée.
export const photosRouter = Router();
photosRouter.use(requireAuth);

// Exportée pour les tests d'autorisation (P1-06) : la résolution propriétaire→module
// est la pièce à non-régression du endpoint.
export async function moduleProprietaire(
  filename: string,
  user: { id: string; role: string },
): Promise<ModuleKey | null> {
  const responsable = user.role === "ADMIN" || user.role === "GESTIONNAIRE";
  const missions = responsable ? [] : await prisma.mission.findMany({
    where: { deletedAt: null, OR: [{ assigneId: user.id }, { createurId: user.id }] },
    select: { id: true },
  });
  const missionIds = missions.map((mission) => mission.id);
  const perimetre = await perimetreDe(user);
  const [ot, ouvrage, inspection, mediaDefaut, mediaObservation] = await Promise.all([
    prisma.otPhoto.findFirst({ where: { fileName: filename, deletedAt: null, ot: { deletedAt: null } }, select: { id: true, ot: { select: { regionId: true } } } }),
    prisma.ouvrage.findFirst({ where: { photos: { has: filename }, deletedAt: null }, select: { id: true } }),
    prisma.inspection.findFirst({
      where: {
        photos: { has: filename },
        deletedAt: null,
        ...(!responsable ? { inspecteurId: user.id } : {}),
      },
      select: { id: true },
    }),
    prisma.mediaDefaut.findFirst({
      where: { chemin: filename, defaut: { deletedAt: null } },
      select: { id: true, defaut: { select: { constateParId: true, missionId: true } } },
    }),
    // Preuve photo d'une OBSERVATION : sans cette ligne le fichier serait televerse mais JAMAIS servi (404), et le responsable
    // ne verrait pas la preuve qu'il doit valider. Memes regles que pour un defaut : l'auteur, les missions de l'agent, le responsable.
    prisma.mediaObservation.findFirst({
      where: { chemin: filename, observation: { deletedAt: null, ...(perimetre.national ? {} : filtreRegionObservation([...perimetre.regions])) } },
      select: { id: true, observation: { select: { agentId: true, missionId: true } } },
    }),
  ]);
  if (ot) {
    // L'accès au module ne suffit pas : les routes OT appliquent aussi le
    // périmètre régional. Le fichier doit suivre exactement la même frontière.
    if (!verifierTerritoire(perimetre, [ot.ot.regionId], "lecture").ok) return null;
    return "ordres-travaux";
  }
  if (ouvrage) return "ouvrages";
  if (inspection) return "inspections";
  if (
    mediaDefaut
    && (responsable
      || mediaDefaut.defaut.constateParId === user.id
      || (mediaDefaut.defaut.missionId !== null && missionIds.includes(mediaDefaut.defaut.missionId)))
  ) return "inspections";
  if (
    mediaObservation
    && (responsable
      || mediaObservation.observation.agentId === user.id
      || (mediaObservation.observation.missionId !== null && missionIds.includes(mediaObservation.observation.missionId)))
  ) return "inspections";
  return null;
}

photosRouter.get("/:filename", async (req, res, next) => {
  try {
    if (!req.user) throw new ApiError(401, "Authentification requise");
    // basename dans photoAbsolutePath : le paramètre ne désigne qu'un nom de fichier.
    const absolute = photoAbsolutePath(req.params.filename);
    const module = await moduleProprietaire(req.params.filename, req.user);
    if (!module) throw new ApiError(404, "Photo introuvable");
    const modules = await modulesAutorisesDe(req.user);
    if (!moduleAutorise(modules, module)) throw new ApiError(404, "Photo introuvable");
    if (!existsSync(absolute)) throw new ApiError(404, "Photo introuvable");
    res.setHeader("Cache-Control", "private, no-store");
    const typeAudio = TYPE_PAR_EXTENSION_AUDIO[extname(absolute).toLowerCase()];
    if (typeAudio) res.type(typeAudio);
    res.sendFile(absolute);
  } catch (err) { next(err); }
});
