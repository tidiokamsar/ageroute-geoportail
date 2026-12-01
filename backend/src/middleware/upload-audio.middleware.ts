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

/**
 * SIGNATURE DU CONTENU (revue du lot G2, mineur 1). Le type de la partie multipart est DECLARE par le client : la route lit aussi les
 * premiers octets et refuse un contenu qui n'a pas la signature du type annonce (415 `FORMAT_AUDIO_REFUSE`). Signatures :
 * WebM (EBML `1A 45 DF A3`), Ogg (`OggS`), MP4 (`ftyp` a l'octet 4), AAC (trame ADTS `FFF`, ou `ADIF`), MP3 (`ID3`, ou trame `FFE`).
 * Ce n'est pas un decodage : un fichier a la bonne signature mais corrompu passe. La DUREE (120 s) n'est pas verifiee ici : elle
 * l'est sur l'appareil seulement (contrat G2, 14.6) ; la taille (5 Mo) l'est par multer.
 */
export function signatureAudioValide(type: string, o: Uint8Array): boolean {
  const ascii = (debut: number, texte: string) => texte.split("").every((c, i) => o[debut + i] === c.charCodeAt(0));
  switch (typeAudioNu(type)) {
    case "audio/webm": return o.length >= 4 && o[0] === 0x1a && o[1] === 0x45 && o[2] === 0xdf && o[3] === 0xa3;
    case "audio/ogg": return o.length >= 4 && ascii(0, "OggS");
    case "audio/mp4": return o.length >= 8 && ascii(4, "ftyp");
    case "audio/aac": return o.length >= 4 && ((o[0] === 0xff && (o[1] & 0xf0) === 0xf0) || ascii(0, "ADIF"));
    case "audio/mpeg": return o.length >= 3 && (ascii(0, "ID3") || (o[0] === 0xff && (o[1] & 0xe0) === 0xe0));
    default: return false;
  }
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
