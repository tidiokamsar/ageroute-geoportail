import { prisma } from "../src/lib/prisma";
import { estImageTeleversee, genererVignette, vignetteExiste } from "../src/modules/photos/vignettes.service";

/**
 * RECONSTITUTION DES VIGNETTES (Lot 3 IQ, cahier v1.1 §8.1).
 *
 * PARCOURT les trois sources de médias image (médias d'observations, médias de défauts,
 * photos d'ordres de travaux) et génère toute dérivation manquante dans
 * `uploads/photos/vignettes/` (même nom que l'original, dossier distinct).
 *
 * IDEMPOTENT : une vignette déjà présente n'est jamais recalculée ; un original absent
 * du disque est signalé et sauté. L'ORIGINAL N'EST JAMAIS MODIFIÉ : la dérivation ne
 * fait que le lire. Rejouer le script après un déploiement ou une restauration du
 * dossier uploads est donc sans risque.
 *
 * Note : les photos des ouvrages (tableaux `photos` du référentiel) sont incluses ;
 * les notes vocales et les pièces de tronçons n'ont pas de vignette (non images).
 *
 * Usage : npx tsx scripts/regenerer-vignettes.ts
 */
async function main() {
  const [medias, defauts, photosOt] = await Promise.all([
    prisma.mediaObservation.findMany({ where: { type: "PHOTO", mimeType: { startsWith: "image/" } }, select: { chemin: true } }),
    prisma.mediaDefaut.findMany({ where: { type: "PHOTO", mimeType: { startsWith: "image/" } }, select: { chemin: true } }),
    prisma.otPhoto.findMany({ where: { deletedAt: null }, select: { fileName: true } }),
  ]);
  const fichiers = [
    ...medias.map((m) => m.chemin),
    ...defauts.map((m) => m.chemin),
    ...photosOt.map((p) => p.fileName),
  ].filter(estImageTeleversee);
  const uniques = [...new Set(fichiers)];
  let existantes = 0;
  let creees = 0;
  let echouees = 0;
  for (const f of uniques) {
    if (vignetteExiste(f)) {
      existantes += 1;
      continue;
    }
    if (await genererVignette(f)) creees += 1;
    else echouees += 1;
  }
  console.log(`Vignettes : ${uniques.length} original(aux) image(s) parcouru(s).`);
  console.log(`${creees} dérivation(s) créée(s), ${existantes} déjà présente(s) (jamais recalculées), ${echouees} en échec (original absent du disque ou illisible).`);
  console.log("Aucun original n'a été modifié.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
