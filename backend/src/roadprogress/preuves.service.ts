import { extname } from "node:path";
import { Prisma, type StatutObservation, type StatutValidation as StatutValidationDefaut } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { moduleAutorise, modulesAutorisesDe } from "../lib/access";
import { filtreRegion, regionsVisibles } from "../territoire/territoire.lecture";
import { perimetreObservations } from "../api-v2/observations.routes";
import { perimetreDefauts } from "../api-v2/defauts.routes";
import { planifierVignettes } from "../modules/photos/vignettes.service";

/**
 * INDEX DES PREUVES (Lot 3 IQ, cahier v1.1 §8) -- une seule lecture qui recompose les médias
 * d'un projet depuis leurs modules sources, chaque objet portant le contrôle de SON module.
 *
 * CE QUE CET INDEX N'EST PAS
 *
 * Il n'est ni un second registre, ni un enrichissement des originaux : il sert des
 * MÉTADONNÉES. Le fichier lui-même passe par GET /api/photos/:fichier, qui refait la
 * chaîne propriétaire -> module -> permission à chaque demande ; les pièces de tronçons
 * passent par GET /api/documents/:id/download, qui refait les siennes. Posséder une
 * ligne de cet index n'ouvre aucun média.
 *
 * LES DATES RESTENT SÉPARÉES (cahier §8.2 « Temps »)
 *
 * Date de CAPTURE (capturedA / priseLe), date de DÉPÔT (createdAt), date de VALIDATION
 * du constat porteur (valideeA des observations, dernière décision de la table commune
 * `validations` pour les défauts) : trois informations distinctes, jamais l'une à la
 * place de l'autre. Un média sans la date demandée n'entre jamais dans une fenêtre.
 *
 * LE RATTACHEMENT EST TOUJOURS « CONFIRME » ICI
 *
 * Chaque média servi est relié à l'objet par une clé étrangère réelle (observations.chantierId,
 * observations.ouvrageId, defauts.ouvrageId, ordres_travaux.chantierId / ouvrageId, documents
 * d'un tronçon principal ou d'une section en vigueur, ouvrages.photos du référentiel). La table
 * des liens « proposés » N'EXISTE PAS dans le dépôt : rien n'est inventé, et AUCUNE association
 * par proximité spatiale n'est calculée ni servie -- une coordonnée ne confirme rien (§8.3).
 *
 * LES PHOTOS D'INSPECTIONS SONT HORS INDEX
 *
 * Leur règle d'accès est PAR INSPECTEUR (photos.routes.ts : un non-responsable ne sert que
 * les siennes) ; les exposer dans un index agrégé apprendrait leur existence à un compte qui
 * n'y a pas droit. Elles restent consultables dans leur module.
 *
 * AUCUN CHAMP FINANCIER : les SELECT nomment leurs colonnes une à une ; un test éprouve le SQL.
 */

export const TYPES_PREUVES = ["PHOTO", "AUDIO", "PHOTO_OT", "DEFAUT", "PIECE", "OUVRAGE"] as const;
export type TypePreuve = (typeof TYPES_PREUVES)[number];

/** Statuts du constat porteur, dans le VOCABULAIRE DE CHAQUE SOURCE (§5.7 : jamais réinterprétés). */
export const STATUTS_PREUVES = ["BROUILLON", "PROPOSEE", "VALIDEE", "REJETEE", "CONVERTIE", "A_VALIDER", "VALIDE", "A_CORRIGER", "REJETE"] as const;

export const PLAFONDS_PREUVES = {
  observations: 300,
  defauts: 300,
  ordresTravaux: 300,
  documents: 200,
  ouvrages: 200,
} as const;

/** Position d'un média : coordonnées et précision déclarées À LA CAPTURE par l'appareil, jamais recalculées ici. */
const SOURCE_POSITION_CAPTURE =
  "Coordonnées déclarées à la capture par l'appareil de terrain (aucune vérification du serveur)";
const SOURCE_POSITION_OT =
  "Coordonnées déclarées au dépôt de la photo d'ordre de travaux (aucune vérification du serveur)";

/** État des capacités du lot, servi AVEC sa raison : l'écran n'invente jamais une indisponibilité. */
export function capacitesPreuves() {
  return {
    vignettes: {
      disponible: true,
      raison:
        "Vignettes 480 px dérivées des originaux dans uploads/photos/vignettes (même nom, dossier distinct, original jamais modifié), générées en arrière-plan par l'index, à la première demande et par le script scripts/regenerer-vignettes.ts ; servies par GET /api/photos/vignettes/:fichier, qui refait la chaîne de droits de l'original.",
    },
    video: {
      disponible: false,
      raison:
        "Aucune source vidéo n'existe : les téléversements n'acceptent que des images (jpg, png, webp) et des notes vocales ; aucune colonne ni route ne porte de vidéo.",
    },
    liensProposes: {
      disponible: false,
      raison:
        "La table des liens « proposés » n'existe pas dans le dépôt : chaque média servi porte un lien confirmé en base ; aucune association par proximité n'est calculée.",
    },
  };
}

export interface FiltrePreuves {
  types: readonly TypePreuve[];
  captureDu?: Date;
  captureAu?: Date;
  deposeDu?: Date;
  deposeAu?: Date;
  statuts: readonly string[];
  ouvrageId?: string;
}

/** Format déclaré = l'extension que le serveur a POSÉE au fichier (upload-photo/upload-audio) : rien n'est deviné du contenu. */
function formatDeFichier(fichier: string): string | null {
  const e = extname(fichier).toLowerCase();
  return e.startsWith(".") && e.length > 1 ? e.slice(1) : null;
}

/** Fenêtre Prisma d'un filtre de date : chaque borne s'applique seule, comme la chronologie. */
function fenetre(du?: Date, au?: Date): Prisma.DateTimeFilter | undefined {
  if (du === undefined && au === undefined) return undefined;
  return { ...(du ? { gte: du } : {}), ...(au ? { lte: au } : {}) };
}

type MediaIndexe = {
  id: string;
  source: "OBSERVATION" | "DEFAUT" | "ORDRE_TRAVAUX" | "DOCUMENT" | "OUVRAGE";
  type: TypePreuve;
  fichier: string;
  moduleSource: "inspections" | "ordres-travaux" | "documents" | "ouvrages";
  vignette: string | null;
  identite: { mimeType: string | null; tailleOctets: number | null; sha256: string | null; format: string | null };
  temps: { captureLe: Date | null; deposeLe: Date | null; valideLe: Date | null };
  position: { lat: number | null; lon: number | null; precisionM: number | null; cap: number | null; source: string | null };
  auteur: string | null;
  rattachement: {
    typeLien: "CONFIRME";
    detail: string;
    observationId?: string;
    defautId?: string;
    otId?: string;
    documentId?: string;
    ouvrageId?: string | null;
    tronconId?: string;
  };
  etatConstat: { statut: string; date: Date | null; decidePar: string | null } | null;
};

/** Ancre de tri : la capture quand elle existe, sinon le dépôt, sinon dernier groupe (sans date). */
function ancre(m: MediaIndexe): Date | null {
  return m.temps.captureLe ?? m.temps.deposeLe ?? null;
}

export async function lirePreuvesProjet(
  user: { id: string; role: string },
  chantier: { id: string; tronconId: string | null },
  filtre: FiltrePreuves,
) {
  const modules = await modulesAutorisesDe(user);
  const voitInspections = moduleAutorise(modules, "inspections");
  const voitOrdresTravaux = moduleAutorise(modules, "ordres-travaux");
  const voitDocuments = moduleAutorise(modules, "documents") && moduleAutorise(modules, "troncons");
  const voitOuvrages = moduleAutorise(modules, "ouvrages");
  const voitChantiers = moduleAutorise(modules, "chantiers");

  const veutObservations = filtre.types.includes("PHOTO") || filtre.types.includes("AUDIO");
  const veutDefauts = filtre.types.includes("DEFAUT");
  const veutOt = filtre.types.includes("PHOTO_OT");
  const veutPieces = filtre.types.includes("PIECE");
  const veutOuvrages = filtre.types.includes("OUVRAGE");

  // Filtres qui ne s'appliquent qu'aux sources porteuses : une source sans la colonne
  // demandée n'est pas lue du tout (un média sans la date demandée n'y entre jamais).
  const statutsObservation = filtre.statuts.filter((s): s is StatutObservation =>
    ["BROUILLON", "PROPOSEE", "VALIDEE", "REJETEE", "CONVERTIE"].includes(s));
  const statutsDefaut = filtre.statuts.filter((s): s is StatutValidationDefaut =>
    ["A_VALIDER", "VALIDE", "A_CORRIGER", "REJETE"].includes(s));
  const sansDateDepot = filtre.deposeDu !== undefined || filtre.deposeAu !== undefined;
  const sansDateCapture = filtre.captureDu !== undefined || filtre.captureAu !== undefined;

  const medias: MediaIndexe[] = [];
  const comptes = { observations: 0, defauts: 0, ordresTravaux: 0, documents: 0, ouvrages: 0 };
  const tronque = { observations: false, defauts: false, ordresTravaux: false, documents: false, ouvrages: false };
  const visibilite = {
    inspections: voitInspections,
    "ordres-travaux": voitOrdresTravaux,
    documents: voitDocuments,
    ouvrages: voitOuvrages,
  };

  const [perimetreObs, perimetreDefs] = voitInspections
    ? await Promise.all([perimetreObservations(user), perimetreDefauts(user)])
    : [{}, {}];

  // ---- Médias d'observations (module Inspections) : photos ET notes vocales, chacune dans son type.
  if (voitInspections && veutObservations) {
    const typesVoulus = [
      ...(filtre.types.includes("PHOTO") ? ["PHOTO"] : []),
      ...(filtre.types.includes("AUDIO") ? ["AUDIO"] : []),
    ];
    const lignes = await prisma.mediaObservation.findMany({
      where: {
        ...(typesVoulus.length === 1 ? { type: typesVoulus[0] } : {}),
        ...(fenetre(filtre.captureDu, filtre.captureAu) ? { capturedA: fenetre(filtre.captureDu, filtre.captureAu) } : {}),
        ...(sansDateDepot ? { createdAt: fenetre(filtre.deposeDu, filtre.deposeAu) } : {}),
        observation: {
          chantierId: chantier.id,
          deletedAt: null,
          ...perimetreObs,
          ...(filtre.ouvrageId ? { ouvrageId: filtre.ouvrageId } : {}),
          ...(statutsObservation.length ? { statut: { in: statutsObservation } } : {}),
        },
      },
      select: {
        id: true, type: true, chemin: true, cheminVignette: true, sha256: true, mimeType: true, tailleOctets: true,
        lat: true, lon: true, precisionM: true, cap: true, capturedA: true, createdAt: true, observationId: true,
        observation: {
          select: {
            statut: true, valideeA: true, ouvrageId: true,
            agent: { select: { nomComplet: true } },
            validateur: { select: { nomComplet: true } },
          },
        },
      },
      orderBy: [{ capturedA: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      take: PLAFONDS_PREUVES.observations + 1,
    });
    tronque.observations = lignes.length > PLAFONDS_PREUVES.observations;
    for (const p of lignes.slice(0, PLAFONDS_PREUVES.observations)) {
      if (p.type === "AUDIO" && p.mimeType.startsWith("audio/")) {
        medias.push({
          id: p.id, source: "OBSERVATION", type: "AUDIO", fichier: p.chemin, moduleSource: "inspections",
          vignette: p.cheminVignette,
          identite: { mimeType: p.mimeType, tailleOctets: p.tailleOctets, sha256: p.sha256, format: formatDeFichier(p.chemin) },
          temps: { captureLe: p.capturedA, deposeLe: p.createdAt, valideLe: p.observation.valideeA },
          position: { lat: p.lat, lon: p.lon, precisionM: p.precisionM, cap: null, source: SOURCE_POSITION_CAPTURE },
          auteur: p.observation.agent?.nomComplet ?? null,
          rattachement: { typeLien: "CONFIRME", detail: "Note vocale d'une observation du chantier", observationId: p.observationId, ouvrageId: p.observation.ouvrageId },
          etatConstat: { statut: p.observation.statut, date: p.observation.valideeA, decidePar: p.observation.validateur?.nomComplet ?? null },
        });
        comptes.observations += 1;
        continue;
      }
      if (p.type !== "PHOTO" || !p.mimeType.startsWith("image/")) continue;
      medias.push({
        id: p.id, source: "OBSERVATION", type: "PHOTO", fichier: p.chemin, moduleSource: "inspections",
        vignette: p.cheminVignette,
        identite: { mimeType: p.mimeType, tailleOctets: p.tailleOctets, sha256: p.sha256, format: formatDeFichier(p.chemin) },
        temps: { captureLe: p.capturedA, deposeLe: p.createdAt, valideLe: p.observation.valideeA },
        position: { lat: p.lat, lon: p.lon, precisionM: p.precisionM, cap: p.cap, source: SOURCE_POSITION_CAPTURE },
        auteur: p.observation.agent?.nomComplet ?? null,
        rattachement: { typeLien: "CONFIRME", detail: "Photo d'une observation du chantier", observationId: p.observationId, ouvrageId: p.observation.ouvrageId },
        etatConstat: { statut: p.observation.statut, date: p.observation.valideeA, decidePar: p.observation.validateur?.nomComplet ?? null },
      });
      comptes.observations += 1;
    }
  }

  // ---- Médias de défauts (module Inspections) : portés par des défauts issus d'une observation DU CHANTIER.
  if (voitInspections && veutDefauts && !sansDateDepot) {
    const lignes = await prisma.mediaDefaut.findMany({
      where: {
        ...(fenetre(filtre.captureDu, filtre.captureAu) ? { capturedA: fenetre(filtre.captureDu, filtre.captureAu) } : {}),
        defaut: {
          deletedAt: null,
          ...perimetreDefs,
          ...(filtre.ouvrageId ? { ouvrageId: filtre.ouvrageId } : {}),
          ...(statutsDefaut.length ? { statutValidation: { in: statutsDefaut } } : {}),
          observation: { chantierId: chantier.id, deletedAt: null },
        },
      },
      select: {
        id: true, type: true, chemin: true, cheminVignette: true, sha256: true, mimeType: true, tailleOctets: true,
        lat: true, lon: true, precisionM: true, cap: true, capturedA: true, createdAt: true, defautId: true,
        defaut: {
          select: { statutValidation: true, ouvrageId: true, constatePar: { select: { nomComplet: true } } },
        },
      },
      orderBy: [{ capturedA: "desc" }, { createdAt: "desc" }, { id: "asc" }],
      take: PLAFONDS_PREUVES.defauts + 1,
    });
    tronque.defauts = lignes.length > PLAFONDS_PREUVES.defauts;
    const retenus = lignes.slice(0, PLAFONDS_PREUVES.defauts);
    // La décision de validation d'un défaut vit dans la table commune `validations` :
    // dernière ligne par défaut, avec sa date et son décideur (jamais devinées du statut).
    const validations = retenus.length
      ? await prisma.validation.findMany({
          where: { entityType: "Defaut", entityId: { in: retenus.map((m) => m.defautId) } },
          orderBy: { decideA: "asc" },
          select: { entityId: true, statutApres: true, decideA: true, decidePar: { select: { nomComplet: true } } },
        })
      : [];
    const derniereValidation = new Map<string, (typeof validations)[number]>();
    for (const v of validations) derniereValidation.set(v.entityId, v);
    for (const m of retenus) {
      if (m.type !== "PHOTO" || !m.mimeType.startsWith("image/")) continue;
      const v = derniereValidation.get(m.defautId);
      medias.push({
        id: m.id, source: "DEFAUT", type: "DEFAUT", fichier: m.chemin, moduleSource: "inspections",
        vignette: m.cheminVignette,
        identite: { mimeType: m.mimeType, tailleOctets: m.tailleOctets, sha256: m.sha256, format: formatDeFichier(m.chemin) },
        temps: { captureLe: m.capturedA, deposeLe: m.createdAt, valideLe: v?.decideA ?? null },
        position: { lat: m.lat, lon: m.lon, precisionM: m.precisionM, cap: m.cap, source: SOURCE_POSITION_CAPTURE },
        auteur: m.defaut.constatePar?.nomComplet ?? null,
        rattachement: { typeLien: "CONFIRME", detail: "Photo d'un défaut relevé d'une observation du chantier", defautId: m.defautId, ouvrageId: m.defaut.ouvrageId },
        etatConstat: { statut: m.defaut.statutValidation, date: v?.decideA ?? null, decidePar: v?.decidePar?.nomComplet ?? null },
      });
      comptes.defauts += 1;
    }
  }

  // ---- Photos d'ordres de travaux (module Ordres de travaux) : AVANT/PENDANT/APRES, prise distincte du dépôt.
  if (voitOrdresTravaux && veutOt && !sansDateDepot) {
    const lignes = await prisma.otPhoto.findMany({
      where: {
        deletedAt: null,
        ...(fenetre(filtre.captureDu, filtre.captureAu) ? { priseLe: fenetre(filtre.captureDu, filtre.captureAu) } : {}),
        ot: {
          chantierId: chantier.id,
          deletedAt: null,
          ...(await filtreRegion(user)),
          ...(filtre.ouvrageId ? { ouvrageId: filtre.ouvrageId } : {}),
        },
      },
      select: { id: true, fileName: true, type: true, priseLe: true, lat: true, lon: true, otId: true, ot: { select: { ouvrageId: true } } },
      orderBy: [{ priseLe: "desc" }, { id: "asc" }],
      take: PLAFONDS_PREUVES.ordresTravaux + 1,
    });
    tronque.ordresTravaux = lignes.length > PLAFONDS_PREUVES.ordresTravaux;
    for (const p of lignes.slice(0, PLAFONDS_PREUVES.ordresTravaux)) {
      medias.push({
        id: p.id, source: "ORDRE_TRAVAUX", type: "PHOTO_OT", fichier: p.fileName, moduleSource: "ordres-travaux",
        vignette: null,
        identite: { mimeType: null, tailleOctets: null, sha256: null, format: formatDeFichier(p.fileName) },
        temps: { captureLe: p.priseLe, deposeLe: null, valideLe: null },
        position: { lat: p.lat, lon: p.lon, precisionM: null, cap: null, source: SOURCE_POSITION_OT },
        // Le module source n'expose pas l'auteur d'une photo d'OT : cet index n'en expose pas davantage.
        auteur: null,
        rattachement: { typeLien: "CONFIRME", detail: "Photo d'un ordre de travaux du chantier", otId: p.otId, ouvrageId: p.ot.ouvrageId },
        etatConstat: null,
      });
      comptes.ordresTravaux += 1;
    }
  }

  // ---- Pièces du référentiel documentaire : tronçon principal et sections EN VIGUEUR seulement,
  // la règle posée au Lot 3 de Codex et conservée depuis. Elles restent des pièces de TRONÇON,
  // qualifiées comme telles : jamais des pièces propres au chantier.
  const tronconPrincipal: string | null = chantier.tronconId;
  let tronconsSections: string[] = [];
  const veutTronconsLies = (voitDocuments && veutPieces) || (voitOuvrages && veutOuvrages);
  if (voitChantiers && veutTronconsLies) {
    const sections = await prisma.chantierSection.findMany({
      where: { chantierId: chantier.id, retireLe: null },
      select: { tronconId: true },
    });
    tronconsSections = [...new Set(sections.map((s) => s.tronconId).filter((id): id is string => !!id))];
  }
  const tronconIds = [...new Set([tronconPrincipal, ...tronconsSections].filter((id): id is string => !!id))];
  if (voitDocuments && veutPieces && !sansDateCapture && !filtre.ouvrageId && !filtre.statuts.length && tronconIds.length) {
    const regions = await regionsVisibles(user);
    const documents = await prisma.document.findMany({
      where: {
        deletedAt: null,
        tronconId: { in: tronconIds },
        ...(sansDateDepot ? { createdAt: fenetre(filtre.deposeDu, filtre.deposeAu) } : {}),
        ...(regions === null ? {} : { troncon: { regionId: { in: [...regions] } } }),
      },
      select: { id: true, titre: true, type: true, annee: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true, tronconId: true, troncon: { select: { id: true, code: true, nom: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: PLAFONDS_PREUVES.documents + 1,
    });
    tronque.documents = documents.length > PLAFONDS_PREUVES.documents;
    for (const d of documents.slice(0, PLAFONDS_PREUVES.documents)) {
      if (!d.troncon || !d.tronconId) continue;
      medias.push({
        id: d.id, source: "DOCUMENT", type: "PIECE", fichier: d.fileName, moduleSource: "documents",
        vignette: null,
        identite: { mimeType: d.mimeType, tailleOctets: d.sizeBytes, sha256: null, format: formatDeFichier(d.fileName) },
        temps: { captureLe: null, deposeLe: d.createdAt, valideLe: null },
        position: { lat: null, lon: null, precisionM: null, cap: null, source: null },
        auteur: null,
        rattachement: {
          typeLien: "CONFIRME",
          detail: d.tronconId === tronconPrincipal
            ? "Document du tronçon principal du projet (contexte, pas une pièce propre au chantier)"
            : "Document d'un tronçon lié par une section en vigueur (contexte, pas une pièce propre au chantier)",
          documentId: d.id,
          tronconId: d.tronconId,
        },
        etatConstat: null,
      });
      comptes.documents += 1;
    }
  }

  // ---- Photos d'ouvrages du référentiel (module Ouvrages) : noms de fichiers sans métadonnées
  // (aucune date, aucune position, aucune empreinte dans la source) ; l'absence est servie, pas
  // comblée. Aucune colonne de date : sous un filtre de date, la source n'est pas lue du tout.
  if (voitOuvrages && veutOuvrages && tronconIds.length && !sansDateCapture && !sansDateDepot) {
    const ouvrages = await prisma.ouvrage.findMany({
      where: {
        deletedAt: null,
        tronconId: { in: tronconIds },
        ...(await filtreRegion(user)),
        ...(filtre.ouvrageId ? { id: filtre.ouvrageId } : {}),
      },
      select: { id: true, nom: true, photos: true },
      orderBy: [{ nom: "asc" }, { id: "asc" }],
      take: 60,
    });
    let servies = 0;
    let depasse = false;
    for (const o of ouvrages) {
      for (const f of o.photos) {
        if (servies >= PLAFONDS_PREUVES.ouvrages) { depasse = true; break; }
        medias.push({
          id: `${o.id}:${f}`, source: "OUVRAGE", type: "OUVRAGE", fichier: f, moduleSource: "ouvrages",
          vignette: null,
          identite: { mimeType: null, tailleOctets: null, sha256: null, format: formatDeFichier(f) },
          temps: { captureLe: null, deposeLe: null, valideLe: null },
          position: { lat: null, lon: null, precisionM: null, cap: null, source: null },
          auteur: null,
          rattachement: { typeLien: "CONFIRME", detail: "Photo de l'ouvrage (fiche patrimoniale du référentiel Ouvrages)", ouvrageId: o.id },
          etatConstat: null,
        });
        servies += 1;
      }
      if (depasse) break;
    }
    comptes.ouvrages = servies;
    tronque.ouvrages = depasse || ouvrages.length === 60;
  }

  medias.sort((a, b) => {
    const aa = ancre(a);
    const ab = ancre(b);
    if (aa === null && ab === null) return 0;
    if (aa === null) return 1;
    if (ab === null) return -1;
    const t = ab.getTime() - aa.getTime();
    if (t !== 0) return t;
    const da = a.temps.deposeLe?.getTime() ?? -1;
    const db = b.temps.deposeLe?.getTime() ?? -1;
    return db - da || a.id.localeCompare(b.id);
  });

  // GÉNÉRATION EN ARRIÈRE-PLAN (§8.1) : les originaux image listés sont confiés à la file
  // des vignettes. Aucune attente, aucune exception remontée : la consultation ne paie
  // jamais la dérivation, la vignette existe pour la consultation suivante ou la première
  // demande d'aperçu. L'original reste la référence ; la dérivation est recalculable.
  planifierVignettes(
    medias
      .filter((m) => m.type !== "AUDIO" && m.type !== "PIECE")
      .map((m) => m.fichier),
  );

  return {
    medias,
    comptes: { ...comptes, total: medias.length },
    tronque,
    modules: visibilite,
    capacites: capacitesPreuves(),
    note:
      "Métadonnées seulement : chaque fichier passe par GET /api/photos/:fichier ou GET /api/documents/:id/download, qui vérifient vos droits à CHAQUE demande. Tout lien servi est un lien confirmé en base ; aucune association par proximité n'est calculée, et une photo géolocalisée ne certifie ni quantité, ni conformité, ni réception, ni paiement (cahier §8.3).",
  };
}
