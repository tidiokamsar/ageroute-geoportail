import { Router, type Request } from "express";
import { createHash } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { requireAuth } from "../middleware/auth.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { prisma } from "../lib/prisma";
import { logAuditTransactionnelle } from "../utils/audit";
import { enregistrerQualite } from "../lib/qualite";
import { validationPermise, EXPLICATIONS } from "../governance/validation";
import { verdictDelegation } from "../governance/delegation.service";
import { autoriteDeValidation, marqueAutoValidationAdmin } from "../governance/super-admin";
import { regionObservation, territoireConfirmationObservation, territoireObservation } from "../territoire/territoire.v2";
import { et, filtreRegionObservation, regionsVisibles } from "../territoire/territoire.lecture";
import { requireRole } from "../middleware/rbac.middleware";
import { proposer as proposerMiseAJour, trancher as trancherMiseAJour } from "../terrain/mises-a-jour.service";
import { randomUUID } from "node:crypto";
import { apparier, type Appariement } from "../geo/appariement";
import { uploadPhoto } from "../middleware/upload-photo.middleware";
import { uploadAudio, typeAudioNu, signatureAudioValide } from "../middleware/upload-audio.middleware";
import { ROLES_COLLECTE, estRoleCollecte } from "../field/observation-sync-payload";
import { plafondPhotos } from "../middleware/quota-photos.middleware";
import { photoAbsolutePath } from "../lib/photos";

/**
 * `/api/v2/observations` — consultation et VALIDATION.
 *
 * La validation est la porte que toute la chaine attendait. Le systeme savait
 * produire des observations, les remonter du terrain sans doublon et conserver les
 * conflits ; sans cette route, tout restait au statut PROPOSEE et n'alimentait rien.
 *
 * LA CREATION N'EST PAS ICI
 *
 * Une observation nait d'une mission, hors ligne, et remonte par `/sync/push` avec sa
 * cle d'idempotence. Ouvrir un POST direct offrirait un second chemin de creation
 * sans cette garantie, et c'est par la que reviendraient les doublons que le
 * protocole existe pour empecher.
 */

export const observationsV2Router = Router();

/**
 * Ce qu'un compte a le droit de voir : les observations de son affectation (un agent voit les siennes et celles
 * de ses missions, un responsable tout) ET celles de sa region (A10). Le responsable REGIONAL n'etait filtre que
 * par son role : il lisait les observations de toutes les regions. La region d'une observation est celle de
 * son premier lien renseigne (troncon, ouvrage, chantier, mission), comme pour les ecritures.
 */
// Exportee depuis le Lot 1 RoadProgress : le visualiseur recompose des chronologies qui
// CONTIENNENT des observations, et doit leur appliquer le meme perimetre que la route
// qui les liste. Deux implementations separees finiraient par diverger -- la lecon de
// /api/search est consignee dans lib/access.ts.
export async function perimetreObservations(user: { id: string; role: string }): Promise<Prisma.ObservationWhereInput> {
  const affectation = await perimetreAffectation(user);
  const regions = await regionsVisibles(user);
  return (regions === null ? affectation : et(affectation, filtreRegionObservation(regions))) as Prisma.ObservationWhereInput;
}

async function perimetreAffectation(user: { id: string; role: string }): Promise<Record<string, unknown>> {
  if (user.role === "ADMIN" || user.role === "GESTIONNAIRE") return {};
  const missions = await prisma.mission.findMany({
    where: { deletedAt: null, OR: [{ assigneId: user.id }, { createurId: user.id }] },
    select: { id: true },
  });
  return {
    OR: [
      { agentId: user.id },
      ...(missions.length > 0 ? [{ missionId: { in: missions.map((mission) => mission.id) } }] : []),
    ],
  };
}

/**
 * @openapi
 * /api/v2/observations:
 *   get:
 *     summary: Liste les observations, filtrables par statut et par mission
 *     tags: [Observations v2]
 */
observationsV2Router.get("/", requireAuth, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const q = z.object({
      statut: z.enum(["BROUILLON", "PROPOSEE", "VALIDEE", "REJETEE", "CONVERTIE"]).optional(),
      missionId: z.string().uuid().optional(),
      tronconId: z.string().optional(),
      limite: z.coerce.number().int().min(1).max(200).optional(),
      curseur: z.string().uuid().optional(),
    }).parse(req.query);

    const scope = await perimetreObservations(req.user!);
    const observations = await prisma.observation.findMany({
      where: {
        deletedAt: null,
        ...scope,
        ...(q.statut ? { statut: q.statut } : {}),
        ...(q.missionId ? { missionId: q.missionId } : {}),
        ...(q.tronconId ? { tronconId: q.tronconId } : {}),
      },
      // Pagination par CURSEUR et non par offset : une liste qui s'allonge pendant
      // qu'on la parcourt ferait sauter des lignes avec un offset, et c'est
      // precisement ce qui arrive quand une mission remonte sa file.
      orderBy: { createdAt: "desc" },
      take: q.limite ?? 50,
      ...(q.curseur ? { cursor: { id: q.curseur }, skip: 1 } : {}),
      include: { medias: { select: { id: true, type: true, cheminVignette: true } } },
    });

    return res.json({
      observations,
      curseurSuivant: observations.length === (q.limite ?? 50) ? observations.at(-1)?.id : null,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/observations/{id}:
 *   get:
 *     summary: Detail d'une observation
 *     tags: [Observations v2]
 */
observationsV2Router.get("/:id", requireAuth, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const scope = await perimetreObservations(req.user!);
    const o = await prisma.observation.findFirst({
      where: { id: req.params.id, deletedAt: null, ...scope },
      include: { medias: true, mission: { select: { id: true, code: true, intitule: true } } },
    });
    if (!o) return res.status(404).json({ message: "Observation introuvable" });
    const validations = await prisma.validation.findMany({
      where: { entityType: "Observation", entityId: o.id },
      orderBy: { decideA: "asc" },
      include: { decidePar: { select: { id: true, nomComplet: true } } },
    });
    return res.json({ ...o, validations });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/observations/{id}/validate:
 *   post:
 *     summary: Valide ou rejette une observation de terrain
 *     description: >
 *       Une observation ne peut pas etre validee par la personne qui l'a produite, et
 *       un rejet doit porter son motif. La decision est auditee sous VALIDATE ou
 *       REJECT, et tracee dans valeurs_qualite.
 *     tags: [Observations v2]
 */
observationsV2Router.post("/:id/validate", requireAuth, requireModuleAccess("inspections"), territoireObservation, async (req, res, next) => {
  try {
    const ETAT = z.enum(["BON", "MOYEN", "MAUVAIS", "CRITIQUE"]);
    const c = z.object({
      decision: z.enum(["VALIDEE", "REJETEE"]),
      motif: z.string().max(2000).optional(),
      // Nouvel etat officiel du troncon ou de l'ouvrage rattache, applique avec la validation (demande du 15/12/2026). Facultatif.
      etatTroncon: ETAT.optional(),
      etatOuvrage: ETAT.optional(),
    }).strict().parse(req.body);

    const user = req.user!;
    const o = await prisma.observation.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!o) return res.status(404).json({ message: "Observation introuvable" });

    // Lot G2 : un lot de photos automatiques n'est pas un constat, il n'y a rien a VALIDER (une validation en ferait une donnee
    // officielle). Le REJET reste possible : photo inutilisable, deplacee, ou qui n'aurait pas du etre prise.
    if (o.natureCapture === "PHOTOS_AUTO" && c.decision === "VALIDEE") {
      return res.status(422).json({
        code: "CAPTURE_AUTOMATIQUE_NON_VALIDABLE",
        message: "Ce sont des photos automatiques, pas un constat : elles ne se valident pas. Elles peuvent être rejetées.",
      });
    }

    /**
     * QUI EST DESIGNE POUR TRANCHER CE DOMAINE (paragraphe 35 du cahier).
     *
     * Deuxieme des sept domaines a consulter les delegations, apres les defauts. Les cinq
     * autres — troncon, ouvrage, point noir, poste, chantier — n'ont a ce jour AUCUNE
     * route de validation : y designer un validateur serait sans effet, et le rapport de
     * gouvernance le dit desormais.
     */
    // LA region de l'observation, par LA derivation de toutes les gardes (`territoire.v2.regionObservation` : troncon, region de la
    // saisie, ouvrage, chantier, mission). La route calculait la sienne (troncon, sinon mission) : une observation non rattachee sans
    // mission, ou rattachee a un ouvrage, etait de region inconnue ici, et le delegue de SA region etait refuse (contre-revue G1, C1).
    // Elle peut legitimement manquer : `null` plutot que deviner.
    const regionId = (await regionObservation(o.id)) ?? null;
    const delegation = await verdictDelegation({
      domaine: "OBSERVATION", regionId, validateurId: user.id,
    });

    const decision = c.decision === "VALIDEE" ? "VALIDE" : "REJETE";
    const statutActuel = o.statut === "PROPOSEE" ? "A_VALIDER"
      : o.statut === "VALIDEE" ? "VALIDE"
        : o.statut === "REJETEE" ? "REJETE" : o.statut;
    const verdict = validationPermise({
      entityType: "Observation",
      statutActuel,
      auteurId: o.agentId,
      validateurId: user.id,
      validateurRole: user.role,
      decision,
      commentaire: c.motif,
      delegation,
    });

    if (!verdict.permis) {
      // 403 pour un droit, 409 pour un etat : un client doit pouvoir distinguer
      // « vous n'avez pas le droit » de « pas dans cet etat », la premiere ne se
      // corrigeant pas en reessayant.
      // 403 pour un defaut d'autorite — role, auto-validation, delegation — et 409 pour
      // un defaut d'etat : la premiere categorie ne se corrige pas en reessayant.
      const code = verdict.motif === "ROLE_INSUFFISANT"
        || verdict.motif === "AUTO_VALIDATION"
        || verdict.motif === "HORS_DELEGATION" ? 403 : 409;
      return res.status(code).json({ message: EXPLICATIONS[verdict.motif], motif: verdict.motif, statut: o.statut });
    }

    const apres = await prisma.$transaction(async (tx) => {
      const maj = await tx.observation.updateMany({
        where: { id: o.id, deletedAt: null, statut: o.statut, version: o.version },
        data: {
          statut: c.decision,
          valideeA: new Date(),
          validateurId: user.id,
          motifRejet: c.decision === "REJETEE" ? c.motif : null,
          // La version avance : un appareil parti avec l'ancienne verra un conflit
          // plutot que d'ecraser la decision.
          version: { increment: 1 },
        },
      });
      // Le contrôle compare-et-échange empêche deux validateurs qui ont lu la même
      // version de produire deux décisions contradictoires.
      if (maj.count !== 1) return null;
      const observationMiseAJour = await tx.observation.findUnique({ where: { id: o.id } });
      await tx.validation.create({
        data: {
          entityType: "Observation",
          entityId: o.id,
          statutAvant: statutActuel === "A_VALIDER" ? "A_VALIDER" : null,
          statutApres: decision,
          decideParId: user.id,
          auteurId: o.agentId,
          // L'autorite sur laquelle repose cette decision. « Personne n'est designe sur
          // ce domaine » et « vous etes designe » autorisent la meme action pour des
          // raisons opposees : sans cette mention, on ne saura pas dans un an sur
          // laquelle une validation reposait.
          source: `terrain:${autoriteDeValidation(delegation.motif, verdict)}`,
          commentaire: c.motif ?? null,
        },
      });
      if (!observationMiseAJour) throw new Error("Observation absente après validation.");
      await logAuditTransactionnelle(tx, {
        userId: user.id,
        action: c.decision === "VALIDEE" ? "VALIDATE" : "REJECT",
        entityType: "Observation",
        entityId: o.id,
        before: { statut: o.statut, version: o.version },
        after: { statut: observationMiseAJour.statut, version: observationMiseAJour.version, motif: c.motif ?? null, ...marqueAutoValidationAdmin(verdict.autoValidationAdmin) },
        ipAddress: req.ip,
      });
      return observationMiseAJour;
    }, { timeout: 60_000 });

    if (!apres) {
      return res.status(409).json({ message: "L'observation a changé pendant la décision. Rechargez la file avant de réessayer." });
    }

    /**
     * La provenance dit QUI a rendu cette donnee officielle.
     *
     * Une observation validee cesse d'etre une proposition : elle alimentera des
     * defauts, des etats, des couts. Sans cette trace, personne ne pourra dire,
     * dans deux ans, sur quelle autorite un chiffre repose.
     */
    await enregistrerQualite({
      entityType: "Observation",
      entityId: o.id,
      champ: "statut",
      statut: c.decision === "VALIDEE" ? "OBSERVED" : "UNKNOWN",
      source: `Validation par ${user.role}`,
      methode: "VALIDATION_HUMAINE",
      observedAt: new Date(),
      confiance: c.decision === "VALIDEE" ? "HIGH" : "LOW",
      note: c.decision === "VALIDEE"
        ? `Observation validée : elle devient une donnée officielle.`
        : `Observation rejetée. Motif : ${c.motif}`,
    });

    /**
     * VALIDER ET METTRE A JOUR EN UN GESTE (demande du 15/12/2026). Si le validateur donne le nouvel etat du troncon (ou de
     * l'ouvrage) rattache, la mise a jour passe par le circuit existant, sans le court-circuiter : PROPOSEE AU NOM DU VALIDATEUR
     * (c'est lui qui choisit la valeur ; revue de securite du 15/12 : ne jamais l'attribuer a l'agent), puis tranchee par lui
     * (`trancher` : module, delegation, fraicheur, separation des taches, audit, qualite). Un ADMIN (super-utilisateur) l'applique
     * ainsi en un geste ; pour un autre role, `trancher` refuse de decider sa propre proposition, qui reste A_VALIDER pour une autre
     * personne (« Mises à jour à valider »). Aucun refus n'annule la validation du releve : tout est rendu dans `misesAJour`.
     */
    const misesAJour: { cible: "TRONCON" | "OUVRAGE"; valeur: string; ok: boolean; resultat: "APPLIQUEE" | "PROPOSEE" | "REFUSEE"; message?: string }[] = [];
    if (c.decision === "VALIDEE") {
      const cibles: { type: "TRONCON" | "OUVRAGE"; id: string; valeur: string }[] = [];
      if (c.etatTroncon && apres.tronconId) cibles.push({ type: "TRONCON", id: apres.tronconId, valeur: c.etatTroncon });
      if (c.etatOuvrage && apres.ouvrageId) cibles.push({ type: "OUVRAGE", id: apres.ouvrageId, valeur: c.etatOuvrage });
      for (const cible of cibles) {
        let prop: { miseAJour: { id: string } } | null = null;
        try {
          prop = await prisma.$transaction((tx) => proposerMiseAJour(tx, {
            id: randomUUID(), clientOperationId: randomUUID(),
            proposition: { cible: { type: cible.type, id: cible.id }, champ: "etat", valeur: cible.valeur, releve: { type: "OBSERVATION", id: apres.id }, commentaire: "Proposé à la validation du relevé." },
          }, { id: user.id, role: user.role }, { ip: req.ip }));
          await trancherMiseAJour({ id: prop.miseAJour.id, decision: "VALIDE", commentaire: c.motif ?? null }, { id: user.id, role: user.role }, { ip: req.ip });
          misesAJour.push({ cible: cible.type, valeur: cible.valeur, ok: true, resultat: "APPLIQUEE" });
        } catch (e) {
          const message = e instanceof Error ? e.message : "Mise à jour refusée.";
          // Proposee mais non tranchee (separation des taches) : elle attend une autre personne, ce n'est pas un echec.
          misesAJour.push(prop
            ? { cible: cible.type, valeur: cible.valeur, ok: false, resultat: "PROPOSEE", message }
            : { cible: cible.type, valeur: cible.valeur, ok: false, resultat: "REFUSEE", message });
        }
      }
    }

    return res.json(misesAJour.length ? { ...apres, misesAJour } : apres);
  } catch (err) {
    return next(err);
  }
});

/**
 * `POST /api/v2/observations/:id/photos` : une PREUVE PHOTO rattachee a une observation (SMART FIELD, 25/10/2026).
 *
 * POURQUOI ICI ET PAS DANS LA CHARGE DE SYNCHRONISATION. La creation de l'observation reste la seule operation de
 * `/sync/push` (idempotente, schema strict, inchange). Le fichier part APRES elle, par cette route, comme pour les defauts
 * (`POST /v2/defauts/:id/photos`) : un binaire ne passe pas dans un lot JSON, et une coupure pendant l'envoi d'une photo ne
 * doit pas defaire l'observation deja acceptee. Le client garde la photo localement jusqu'a la reponse 200 ou 201.
 *
 * MEMES REGLES QUE LES DEFAUTS, parce qu'elles ont ete eprouvees : plafond de photos par objet et de disque AVANT l'ecriture
 * du fichier, empreinte SHA-256 unique (le meme fichier renvoye apres une reponse perdue rend la ligne existante, 200, sans
 * doublon), un 404 identique pour « n'existe pas » et « n'est pas a vous » (on ne revele pas l'existence), position et cap du
 * cliche facultatifs mais PAR PAIRE, controle territorial, ecriture auditee.
 *
 * Le modele de vision n'est pas branche : `analyseeLe` reste nul (« personne n'a regarde »), jamais « analysee, rien trouve ».
 */
async function supprimerTemporaire(chemin: string | undefined) {
  if (chemin) await unlink(chemin).catch(() => undefined);
}

/** Meme visibilite que la route : un compteur qui ignorerait le filtre revelerait a un tiers que l'observation existe. */
const compterPhotosObservation = async (req: Request): Promise<number | null> => {
  const user = req.user;
  if (!user) return null;
  const gestionnaire = user.role === "ADMIN" || user.role === "GESTIONNAIRE";
  const o = await prisma.observation.findFirst({
    where: { id: req.params.id, deletedAt: null, ...(gestionnaire ? {} : { agentId: user.id }) },
    select: { _count: { select: { medias: true } } },
  });
  return o ? o._count.medias : null;
};

observationsV2Router.post("/:id/photos", requireAuth, requireModuleAccess("inspections"), territoireObservation, plafondPhotos(compterPhotosObservation), uploadPhoto, async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ message: "Authentification requise." });
    if (!req.file) return res.status(400).json({ message: "Photo manquante." });
    const fichier = req.file;
    const c = z.object({
      lat: z.coerce.number().min(-90).max(90).optional(),
      lon: z.coerce.number().min(-180).max(180).optional(),
      precisionM: z.coerce.number().positive().max(10_000).optional(),
      cap: z.coerce.number().min(0).max(360).optional(),
      capturedA: z.string().datetime().optional(),
    }).strict().safeParse(req.body);
    if (!c.success || (c.data.lat !== undefined) !== (c.data.lon !== undefined)) {
      await supprimerTemporaire(fichier.path);
      return res.status(400).json({ message: "Métadonnées photo invalides : latitude et longitude doivent être renseignées ensemble." });
    }

    const user = req.user;
    const observation = await prisma.observation.findFirst({
      where: { id: req.params.id, deletedAt: null },
      select: { id: true, agentId: true, natureCapture: true },
    });
    const gestionnaire = user.role === "ADMIN" || user.role === "GESTIONNAIRE";
    if (!observation || (!gestionnaire && observation.agentId !== user.id)) {
      await supprimerTemporaire(fichier.path);
      return res.status(404).json({ message: "Observation introuvable." });
    }
    // Lot G2 : un lot de photos automatiques exige un role de collecte (liste fermee ; le LECTEUR en est depuis D-C1-6, 01/12/2026).
    if (observation.natureCapture === "PHOTOS_AUTO" && !estRoleCollecte(user.role)) {
      await supprimerTemporaire(fichier.path);
      return res.status(403).json({ code: "ROLE_INSUFFISANT", message: "Rôle insuffisant pour ajouter des photos automatiques." });
    }

    const octets = await readFile(fichier.path);
    const sha256 = createHash("sha256").update(octets).digest("hex");
    const existante = await prisma.mediaObservation.findUnique({ where: { sha256 } });
    if (existante) {
      await supprimerTemporaire(fichier.path);
      if (existante.observationId !== observation.id) {
        // Code TYPE (revue G2, MOYEN 1) : c'est le seul 409 que le telephone lit comme « octets deja sauvegardes sur le serveur ».
        return res.status(409).json({ code: "PHOTO_DEJA_RATTACHEE", message: "Cette photo est déjà rattachée à une autre preuve." });
      }
      return res.status(200).json(existante);
    }

    try {
      const media = await prisma.$transaction(async (tx) => {
        const cree = await tx.mediaObservation.create({
          data: {
            observationId: observation.id,
            type: "PHOTO",
            chemin: fichier.filename,
            sha256,
            mimeType: fichier.mimetype,
            tailleOctets: fichier.size,
            lat: c.data.lat ?? null,
            lon: c.data.lon ?? null,
            precisionM: c.data.precisionM ?? null,
            cap: c.data.cap ?? null,
            capturedA: c.data.capturedA ? new Date(c.data.capturedA) : new Date(),
          },
        });
        await logAuditTransactionnelle(tx, {
          userId: user.id, action: "CREATE", entityType: "MediaObservation", entityId: cree.id,
          after: { observationId: observation.id, sha256, tailleOctets: cree.tailleOctets, lat: cree.lat, lon: cree.lon },
          ipAddress: req.ip,
        });
        return cree;
      });
      return res.status(201).json(media);
    } catch (err) {
      await supprimerTemporaire(photoAbsolutePath(fichier.filename));
      if (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "P2002") {
        return res.status(409).json({ code: "PHOTO_DEJA_RATTACHEE", message: "Cette photo a déjà été enregistrée." });
      }
      throw err;
    }
  } catch (err) {
    if (req.file) await supprimerTemporaire(req.file.path);
    return next(err);
  }
});

/**
 * `POST /api/v2/observations/:id/audio` : une NOTE VOCALE rattachee a une observation (lot G2, contrat CONTRAT-CAPTURE-TERRAIN.md, 8.2).
 *
 * Meme discipline que les photos (route ci-dessus) : envoyee APRES la creation de l'observation par `/sync/push`, plafond de medias par
 * objet et de disque AVANT l'ecriture, empreinte SHA-256 unique (un renvoi apres une reponse perdue rend la ligne existante, 200), un 404
 * identique pour « n'existe pas » et « n'est pas a vous », controle territorial, ecriture auditee. EN PLUS : un role de collecte (liste
 * fermee ; le LECTEUR en est depuis D-C1-6, 01/12/2026), un intergiciel qui n'accepte que l'audio et fixe l'extension, et la signature du
 * contenu. Aucune transcription : l'audio est conserve.
 */
observationsV2Router.post("/:id/audio", requireAuth, requireModuleAccess("inspections"), requireRole(...ROLES_COLLECTE), territoireObservation, plafondPhotos(compterPhotosObservation), uploadAudio, async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ message: "Authentification requise." });
    if (!req.file) return res.status(400).json({ code: "AUDIO_MANQUANT", message: "Note vocale manquante (champ « audio »)." });
    const fichier = req.file;
    const c = z.object({
      lat: z.coerce.number().min(-90).max(90).optional(),
      lon: z.coerce.number().min(-180).max(180).optional(),
      precisionM: z.coerce.number().positive().max(10_000).optional(),
      capturedA: z.string().datetime().optional(),
    }).strict().safeParse(req.body);
    if (!c.success || (c.data.lat !== undefined) !== (c.data.lon !== undefined)) {
      await supprimerTemporaire(fichier.path);
      return res.status(400).json({ code: "METADONNEES_INVALIDES", message: "Métadonnées de la note vocale invalides : latitude et longitude vont ensemble." });
    }

    const user = req.user;
    const observation = await prisma.observation.findFirst({
      where: { id: req.params.id, deletedAt: null },
      select: { id: true, agentId: true },
    });
    const gestionnaire = user.role === "ADMIN" || user.role === "GESTIONNAIRE";
    if (!observation || (!gestionnaire && observation.agentId !== user.id)) {
      await supprimerTemporaire(fichier.path);
      return res.status(404).json({ message: "Observation introuvable." });
    }

    const octets = await readFile(fichier.path);
    // Le type annonce par le client ne suffit pas : le contenu doit en porter la signature (revue G2, mineur 1).
    if (!signatureAudioValide(fichier.mimetype, octets)) {
      await supprimerTemporaire(fichier.path);
      return res.status(415).json({ code: "FORMAT_AUDIO_REFUSE", message: "Le contenu reçu n'est pas une note vocale du format annoncé." });
    }
    const sha256 = createHash("sha256").update(octets).digest("hex");
    const existante = await prisma.mediaObservation.findUnique({ where: { sha256 } });
    if (existante) {
      await supprimerTemporaire(fichier.path);
      if (existante.observationId !== observation.id) {
        return res.status(409).json({ code: "AUDIO_DEJA_RATTACHE", message: "Cette note vocale est déjà rattachée à une autre observation." });
      }
      return res.status(200).json(existante);
    }

    try {
      const media = await prisma.$transaction(async (tx) => {
        const cree = await tx.mediaObservation.create({
          data: {
            observationId: observation.id,
            type: "AUDIO",
            chemin: fichier.filename,
            sha256,
            mimeType: typeAudioNu(fichier.mimetype),
            tailleOctets: fichier.size,
            lat: c.data.lat ?? null,
            lon: c.data.lon ?? null,
            precisionM: c.data.precisionM ?? null,
            capturedA: c.data.capturedA ? new Date(c.data.capturedA) : new Date(),
          },
        });
        await logAuditTransactionnelle(tx, {
          userId: user.id, action: "CREATE", entityType: "MediaObservation", entityId: cree.id,
          after: { observationId: observation.id, type: "AUDIO", sha256, mimeType: cree.mimeType, tailleOctets: cree.tailleOctets, lat: cree.lat, lon: cree.lon },
          ipAddress: req.ip,
        });
        return cree;
      });
      return res.status(201).json(media);
    } catch (err) {
      await supprimerTemporaire(photoAbsolutePath(fichier.filename));
      if (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "P2002") {
        return res.status(409).json({ code: "AUDIO_DEJA_RATTACHE", message: "Cette note vocale a déjà été enregistrée." });
      }
      throw err;
    }
  } catch (err) {
    if (req.file) await supprimerTemporaire(req.file.path);
    return next(err);
  }
});

/**
 * RATTACHER UNE OBSERVATION A UN TRONCON, SUR PROPOSITION (SMART FIELD, phase 6, 25/10/2026).
 *
 * Une observation prise en roulant n'a qu'une position GPS : aucun troncon. Sans rattachement, elle n'entre dans l'historique
 * d'aucune section. Le serveur PROPOSE le troncon le plus plausible (meme moteur d'appariement que pour les defauts : distance au
 * trace, incertitude GPS, second candidat), un RESPONSABLE confirme. Rien n'est rattache sans lui, et la confirmation reverifie le
 * candidat (un tronçon different de celui calcule est refuse : la carte a pu changer entre la proposition et le clic).
 *
 * Reserve aux observations encore PROPOSEE : une observation validee est une donnee officielle, on ne la deplace pas en silence.
 */
function empriseLocaleObservation(lat: number, lon: number): string {
  // Fenetre d'environ 2 km : l'index spatial suffit, le moteur ne balaie jamais tout le reseau pour un point.
  const dLat = 0.018, dLon = 0.02;
  const west = lon - dLon, east = lon + dLon;
  const south = Math.max(-90, lat - dLat), north = Math.min(90, lat + dLat);
  return `POLYGON((${west} ${south},${east} ${south},${east} ${north},${west} ${north},${west} ${south}))`;
}

async function observationAApparier(req: Request) {
  const scope = await perimetreObservations(req.user!);
  return prisma.observation.findFirst({
    where: { id: req.params.id, deletedAt: null, ...scope },
    select: {
      id: true, lat: true, lon: true, precisionM: true, statut: true, version: true, tronconId: true,
      rattachementOrigine: true, rattachementDetail: true, regionSaisieId: true,
    },
  });
}

// Rattachement propose au responsable : TOUT le referentiel des troncons (reseau classe ET voirie locale). Constat en production du
// 14/12/2026 : des releves a 1-3 m d'une rue urbaine recevaient « Aucun troncon assez sur », parce que le moteur ne cherchait que
// dans le reseau classe. La confirmation rejoue la meme recherche (memes options), le serveur reste maitre du troncon.
observationsV2Router.post("/:id/appariement/suggestion", requireAuth, requireModuleAccess("inspections"), requireRole("ADMIN", "GESTIONNAIRE"), territoireObservation, async (req, res, next) => {
  try {
    const o = await observationAApparier(req);
    if (!o) return res.status(404).json({ message: "Observation introuvable." });
    if (o.lat == null || o.lon == null) return res.status(422).json({ message: "Cette observation n'a pas de position GPS à apparier." });
    const suggestion = await apparier({ lat: o.lat, lon: o.lon, precisionM: o.precisionM }, { emprise: empriseLocaleObservation(o.lat, o.lon), reseau: "tout" });
    return res.json({ suggestion, motif: suggestion ? null : "AUCUN_CANDIDAT_SUR", dejaRattachee: o.tronconId });
  } catch (err) { return next(err); }
});

observationsV2Router.post("/:id/appariement/confirmation", requireAuth, requireModuleAccess("inspections"), requireRole("ADMIN", "GESTIONNAIRE"), territoireConfirmationObservation, async (req, res, next) => {
  try {
    const c = z.object({ tronconId: z.string().min(1) }).strict().parse(req.body);
    const user = req.user!;
    const o = await observationAApparier(req);
    if (!o) return res.status(404).json({ message: "Observation introuvable." });
    if (o.statut !== "PROPOSEE") return res.status(409).json({ message: "Seule une observation encore proposée peut être rattachée : une observation tranchée n'est plus déplacée." });
    if (o.lat == null || o.lon == null) return res.status(422).json({ message: "Cette observation n'a pas de position GPS à apparier." });
    const suggestion: Appariement | null = await apparier({ lat: o.lat, lon: o.lon, precisionM: o.precisionM }, { emprise: empriseLocaleObservation(o.lat, o.lon), reseau: "tout" });
    if (!suggestion || suggestion.tronconId !== c.tronconId) {
      return res.status(409).json({ message: "Le tronçon demandé ne correspond plus au candidat calculé. Rechargez la suggestion." });
    }
    /**
     * OBSERVATION POSEE DEPUIS LE BANDEAU « TRONCON EN DIRECT » (lot G1, contre-revue C5). Son detail de rattachement disait ce que le
     * serveur avait decide a la creation (souvent : non rattachee). Il garde cette decision, et gagne la confirmation : quel troncon,
     * a la place de quoi, par qui, quand. La region de la saisie s'efface : le troncon donne maintenant la region. Une observation
     * saisie par formulaire n'a pas de detail, et n'en recoit pas (pas de detail sans origine, contrainte de la base).
     */
    const rattachement = o.rattachementOrigine !== null
      ? {
          rattachementDetail: {
            ...(o.rattachementDetail !== null && typeof o.rattachementDetail === "object" && !Array.isArray(o.rattachementDetail) ? o.rattachementDetail as Record<string, unknown> : {}),
            confirmation: {
              tronconId: suggestion.tronconId, tronconAvant: o.tronconId, pk: suggestion.pk, confiance: suggestion.confiance,
              parId: user.id, le: new Date().toISOString(),
            },
          },
          regionSaisieId: null,
        }
      : {};
    const apres = await prisma.$transaction(async (tx) => {
      const maj = await tx.observation.updateMany({
        where: { id: o.id, deletedAt: null, statut: "PROPOSEE", version: o.version },
        data: { tronconId: suggestion.tronconId, pk: suggestion.pk, confianceAppariement: suggestion.confiance, ...rattachement, version: { increment: 1 } } as never,
      });
      if (maj.count !== 1) return null;
      const valeur = await tx.observation.findUnique({ where: { id: o.id } });
      if (!valeur) throw new Error("Observation absente après confirmation d'appariement.");
      await logAuditTransactionnelle(tx, {
        userId: user.id, action: "UPDATE", entityType: "Observation", entityId: o.id,
        before: { tronconId: o.tronconId, version: o.version, ...(o.rattachementOrigine !== null ? { rattachementDetail: o.rattachementDetail, regionSaisieId: o.regionSaisieId } : {}) },
        after: { tronconId: suggestion.tronconId, pk: suggestion.pk, confianceAppariement: suggestion.confiance, ...rattachement, version: valeur.version },
        ipAddress: req.ip,
      });
      return valeur;
    });
    if (!apres) return res.status(409).json({ message: "L'observation a changé. Rechargez-la avant de confirmer le rattachement." });
    return res.json({ observation: apres, appariement: suggestion });
  } catch (err) { return next(err); }
});
