import type { RequestHandler } from "express";
import multer from "multer";
import crypto from "crypto";
import { PHOTOS_UPLOAD_DIR } from "./upload-photo.middleware";

/**
 * Televersement d'une NOTE VOCALE (lot G2, contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, sections 6 et 8.2).
 *
 * POURQUOI UN INTERGICIEL A PART. `uploadPhoto` filtre sur l'extension d'une image (jpg, png, webp) : une note vocale y serait refusee,
 * et l'elargir laisserait passer de l'audio partout ou une photo est attendue. Celui-ci n'accepte QUE l'audio, sur le TYPE annonce (les
 * parametres `;codecs=` retires), et fixe lui-meme l'extension du fichier ecrit : le nom envoye par le client n'est jamais repris.
 *
 * MEME REPERTOIRE QUE LES PHOTOS : le plafond de disque (`quota-photos`) compte tous les medias, et le service de fichiers
 * (`GET /api/photos/:fichier`) les sert avec les memes controles d'acces.
 *
 * REFUS TYPES (jamais un 500) : `FORMAT_AUDIO_REFUSE` (415), `AUDIO_TROP_GROS` (413), `AUDIO_MANQUANT` (400, pose par la route).
 */

/** Taille maximale d'une note vocale : 120 s a 32 kbit/s font environ 480 Ko ; 5 Mo laissent de la marge a un codec moins sobre. */
export const AUDIO_TAILLE_MAX_OCTETS = 5 * 1024 * 1024;

/** Types acceptes et l'extension que le serveur donne au fichier. `.weba` est servi en `audio/webm`, `.m4a` en `audio/mp4`. */
export const EXTENSIONS_AUDIO: Readonly<Record<string, string>> = {
  "audio/webm": ".weba",
  "audio/ogg": ".ogg",
  "audio/mp4": ".m4a",
  "audio/aac": ".aac",
  "audio/mpeg": ".mp3",
};

/** Le type sans ses parametres (`audio/webm;codecs=opus` donne `audio/webm`), en minuscules. */
export function typeAudioNu(mimetype: string | undefined): string {
  return (mimetype ?? "").split(";")[0].trim().toLowerCase();
}

class FormatAudioRefuse extends Error {}

const multerAudio = multer({
  storage: multer.diskStorage({
    destination: PHOTOS_UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${EXTENSIONS_AUDIO[typeAudioNu(file.mimetype)] ?? ".bin"}`),
  }),
  limits: { fileSize: AUDIO_TAILLE_MAX_OCTETS, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!(typeAudioNu(file.mimetype) in EXTENSIONS_AUDIO)) {
      cb(new FormatAudioRefuse());
      return;
    }
    cb(null, true);
  },
}).single("audio");

export const uploadAudio: RequestHandler = (req, res, next) => {
  multerAudio(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof FormatAudioRefuse) {
      return res.status(415).json({ code: "FORMAT_AUDIO_REFUSE", message: "Format de note vocale non accepté (WebM, Ogg, MP4, AAC ou MP3 attendu)." });
    }
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ code: "AUDIO_TROP_GROS", message: "La note vocale dépasse 5 Mo." });
    }
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ code: "AUDIO_MANQUANT", message: "Une seule note vocale, dans le champ « audio », est attendue." });
    }
    return next(err);
  });
};
