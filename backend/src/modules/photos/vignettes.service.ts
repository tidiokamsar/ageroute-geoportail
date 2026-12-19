import { existsSync } from "fs";
import { mkdirSync } from "fs";
import { rename, unlink } from "node:fs/promises";
import { basename, extname, join } from "path";
import sharp from "sharp";
import { PHOTOS_UPLOAD_DIR } from "../../middleware/upload-photo.middleware";
import { photoAbsolutePath } from "../../lib/photos";

/**
 * VIGNETTES (Lot 3 IQ, cahier v1.1 §8.1 : « générées en arrière-plan et chargement progressif
 * des originaux »).
 *
 * LA DEMONSTRATION PREALABLE (§2.3) : aucune capacité équivalente n'existait. La colonne
 * `cheminVignette` des deux tables de médias n'a JAMAIS été peuplée (vérifié par lecture du
 * dépôt : elle n'est lue que dans observations.routes.ts et defauts.routes.ts, jamais écrite),
 * et `backend/package.json` ne portait aucun traitement d'image. sharp est la première
 * dépendance de ce type, posée en version exacte (0.35.6, registre npm) car elle embarque
 * des binaires préconstruits : une image construite doit rester reproductible.
 *
 * LES RÈGLES, CHACUNE LITTÉRALE
 *
 *   - L'ORIGINAL N'EST JAMAIS MODIFIÉ : sharp ne fait que LIRE `uploads/photos/<fichier>` ;
 *     aucune écriture ne repasse par ce chemin.
 *   - LA DÉRIVATION EST CLAIREMENT IDENTIFIÉE ET RECALCULABLE : même nom de fichier, dossier
 *     distinct `uploads/photos/vignettes/`. Le chemin d'une vignette se recalcule depuis le
 *     nom de l'original, sans base de données ni état caché ; la colonne `cheminVignette`
 *     reste donc inutilisée -- l'écrire depuis une consultation serait une mutation des
 *     tables métier (règle 3 du dépôt : toute écriture est auditée) sans rien apporter que
 *     la convention ne dit déjà.
 *   - MÊME CHAÎNE DE DROITS QUE L'ORIGINAL : la vignette n'est servie QUE par la route
 *     `GET /api/photos/vignettes/:fichier`, qui refait exactement le contrôle de
 *     `GET /api/photos/:fichier` (propriétaire -> module -> permission). Aucune URL publique,
 *     aucun dossier statique, `Cache-Control: private, no-store`.
 *   - IDEMPOTENTE : une vignette existante n'est jamais recalculée ; un original absent ou
 *     non image ne produit rien et ne lève pas.
 *
 * CE QUE LA DÉRIVATION NE CHANGE PAS : l'original reste la preuve. La vignette est une
 * projection technique non maîtresse (§2.3), reconstructible par le script
 * `scripts/regenerer-vignettes.ts` ou à la première demande.
 */

/** Dossier DISTINCT des dérivations, sous le dossier des originaux (même volume, même sauvegarde). */
export const DOSSIER_VIGNETTES = join(PHOTOS_UPLOAD_DIR, "vignettes");

/** Largeur d'une vignette ; jamais d'agrandissement d'un original plus petit. */
export const LARGEUR_VIGNETTE = 480;

const EXTENSIONS_IMAGE = /\.(jpg|jpeg|png|webp)$/i;

const MIME_PAR_EXTENSION: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export function estImageTeleversee(fichier: string): boolean {
  return EXTENSIONS_IMAGE.test(fichier);
}

/** Le chemin d'une vignette se déduit du nom de l'original : aucune donnée à conserver. */
export function cheminVignetteDe(fichier: string): string {
  return join(DOSSIER_VIGNETTES, basename(fichier));
}

export function vignetteExiste(fichier: string): boolean {
  return existsSync(cheminVignetteDe(fichier));
}

export function typeMimeVignette(fichier: string): string {
  return MIME_PAR_EXTENSION[extname(fichier).toLowerCase()] ?? "image/jpeg";
}

/**
 * Génère la vignette d'un original. Retourne true si une vignette existe au retour
 * (déjà présente ou créée), false sinon -- jamais d'exception : une dérivation qui
 * échoue ne doit ni casser la consultation, ni laisser un fichier à moitié écrit
 * (écriture en fichier temporaire puis renommage).
 */
export async function genererVignette(fichier: string): Promise<boolean> {
  if (!estImageTeleversee(fichier)) return false;
  const cible = cheminVignetteDe(fichier);
  if (existsSync(cible)) return true;
  const source = photoAbsolutePath(fichier);
  if (!existsSync(source)) return false;
  mkdirSync(DOSSIER_VIGNETTES, { recursive: true });
  const temporaire = `${cible}.tmp-${process.pid}-${Date.now()}`;
  try {
    // rotate() sans argument applique l'orientation EXIF : la vignette se regarde
    // comme l'original, sans réécrire l'original lui-même. La dérivation garde LE
    // FORMAT de l'original : le fichier s'appelle comme lui, son type MIME annoncé
    // par l'extension reste le bon.
    const derivee = sharp(source).rotate().resize({ width: LARGEUR_VIGNETTE, withoutEnlargement: true });
    const ext = extname(fichier).toLowerCase();
    const sortie = ext === ".png"
      ? derivee.png({ compressionLevel: 9 })
      : ext === ".webp"
        ? derivee.webp({ quality: 70 })
        : derivee.jpeg({ quality: 70 });
    await sortie.toFile(temporaire);
    await rename(temporaire, cible);
    return true;
  } catch {
    await unlink(temporaire).catch(() => undefined);
    return false;
  }
}

/**
 * GÉNÉRATION EN ARRIÈRE-PLAN : l'index des preuves confie ici les originaux qu'il vient
 * de lister. Séquentielle, dédupliquée, silencieuse -- une consultation ne paie jamais
 * la génération, et la vignette de la consultation suivante existe déjà. La première
 * demande d'une vignette encore manquante la génère aussi (route), ce qui couvre un
 * média consulté avant son tour dans la file.
 */
const enCours = new Set<string>();

export function planifierVignettes(fichiers: readonly string[]): void {
  const aFaire = fichiers.filter(
    (f) => estImageTeleversee(f) && !vignetteExiste(f) && !enCours.has(f),
  );
  if (aFaire.length === 0) return;
  for (const f of aFaire) enCours.add(f);
  void (async () => {
    for (const f of aFaire) {
      try {
        await genererVignette(f);
      } finally {
        enCours.delete(f);
      }
    }
  })();
}
