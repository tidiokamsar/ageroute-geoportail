import { Router, type NextFunction, type Request, type Response } from "express";
import { synchroniserGeomObservation } from "../lib/geo";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { modulesAutorisesDe, moduleAutorise } from "../lib/access";
import { prisma } from "../lib/prisma";
import { logAuditTransactionnelle } from "../utils/audit";
import { appliquer, creerBudgetTraces, estRefusDeDroits, refuserPourDroits, statutAppareil, TYPES_ACCEPTES, OPERATIONS_ACCEPTEES } from "../field/sync.service";
import { refuserAppareil } from "./devices.routes";
import { preparerPayloadObservationSync } from "../field/observation-sync-payload";
import { sansChampsArbitres } from "../terrain-direct/rattachement";
import { perimetreDe } from "../territoire/territoire.service";
import { verdictOperationSync } from "../territoire/territoire.v2";
import { et, filtreRegionDefaut, filtreRegionObservation, regionsVisibles } from "../territoire/territoire.lecture";
import { peutArbitrer, resolutionsPossibles } from "../field/conflits";

/**
 * `/api/v2/sync` — remontee et redescente des donnees de terrain.
 *
 * Section 15 du cahier des charges : push, pull, resolve, status.
 *
 * POURQUOI LE LOT EST PLAFONNE, ENCORE
 *
 * Meme raison qu'a `/geo/match/batch`, et meme incident a l'origine : une requete
 * dimensionnee sans y penser avait occupe la base de production dix-sept minutes.
 * Ici chaque operation ouvre une transaction ; un lot de mille en tiendrait une
 * pendant des minutes et bloquerait les ecritures des autres.
 *
 * 100 operations, soit une mission ordinaire. Un appareil qui en a davantage decoupe,
 * ce qui lui rend la main entre deux lots et lui permet d'afficher une progression.
 */

/**
 * Le bloc `rattachement` d'une observation (lot G1) est ce que le telephone PROPOSE a la creation : ce n'est pas une colonne.
 * DEFENSE EN PROFONDEUR : le schema refuse deja ce bloc sur une modification (`PAYLOAD_LOCAL_INVALIDE` plus haut), et seules les
 * modifications et suppressions se resolvent par la version locale. S'il arrivait quand meme jusqu'ici, il ne doit pas atteindre la
 * requete d'ecriture. L'arbitrage du serveur n'est pas rejoue : c'est le responsable qui tranche.
 */
function sansRattachement(payload: Record<string, unknown>): Record<string, unknown> {
  const { rattachement: _bloc, ...reste } = payload;
  return reste;
}

export const syncV2Router = Router();

export const LOT_MAX_OPERATIONS = 100;
export const PULL_MAX = 500;

class ResolutionConflitConcurrente extends Error {}

const operation = z.object({
  operationId: z.string().uuid(),
  entityType: z.string().min(1).max(64),
  entityId: z.string().min(1).max(64),
  operation: z.enum(["CREATE", "UPDATE", "DELETE"]),
  baseVersion: z.number().int().min(0).nullable().optional(),
  payload: z.record(z.unknown()),
});

/**
 * @openapi
 * /api/v2/sync/push:
 *   post:
 *     summary: Remonte un lot d'operations produites hors ligne
 *     description: >
 *       Chaque operation porte un operationId genere par le client. Une operation deja
 *       traitee rend son resultat precedent sans rien ecrire. Un conflit de version
 *       n'ecrase jamais : les deux etats sont conserves pour arbitrage.
 *     tags: [Sync v2]
 */
const corpsPush = z.object({
  appareilId: z.string().uuid(),
  operations: z.array(operation).min(1).max(LOT_MAX_OPERATIONS),
});

type CorpsPush = z.infer<typeof corpsPush>;
interface ContextePush { corps: CorpsPush; appareil: { id: string; userId: string } }

/** Reponse de `push` : les memes compteurs que le chemin normal, quel que soit le chemin qui les a produits. */
function reponsePush(resultats: Array<{ statut: string; motif?: string }>, refusNonTraces = 0) {
  return {
    total: resultats.length,
    synchronisees: resultats.filter((r) => r.statut === "SYNCHRONISE").length,
    rejouees: resultats.filter((r) => r.statut === "REJOUEE").length,
    // Compte a part des rejets : un conflit attend une decision humaine, pas un
    // reessai. Les confondre ferait boucler un client a vide.
    conflits: resultats.filter((r) => r.statut === "CONFLIT").length,
    rejetees: resultats.filter((r) => r.statut === "REJETE").length,
    // Refus de DROITS (module retire, perimetre modifie, mission non assignee) : a part des refus de donnee. Ce
    // sont des operations que l'agent ne doit pas rejouer tant que ses droits n'ont pas change.
    refusDroits: resultats.filter((r) => r.statut === "REJETE" && estRefusDeDroits(r.motif)).length,
    // Refus de droits rendus SANS trace durable parce que le budget de traces de l'appel etait epuise
    // (`REFUS_DROITS_TRACES_MAX_PAR_LOT`). Meme motif, meme cause, meme `definitif` que les refus traces.
    refusNonTraces,
    resultats,
  };
}

/**
 * Garde propre a `push`, posee entre `requireAuth` et `requireModuleAccess` : l'appareil, puis le module, et
 * pour le module une reponse PAR OPERATION plutot qu'un 403 muet pour tout le lot.
 *
 * L'APPAREIL (D4, defaut 3) : inconnu et revoque ont chacun leur code stable (`APPAREIL_INCONNU`,
 * `APPAREIL_REVOQUE`, 403). Un appareil d'un AUTRE compte, revoque ou non, est « inconnu » : on ne dit pas a un compte
 * qu'un identifiant appartient a autrui. L'appareil revoque passe avant le module : le client doit d'abord apprendre
 * qu'il est coupe.
 *
 * LE MODULE (D4, point 4) : un compte dont le module `inspections` a ete retire pendant que son telephone etait hors
 * ligne recevait un 403 sans trace, identique pour tout le lot ; un client qui ne sait pas que le refus est definitif
 * le rejoue a chaque retour du reseau. Chaque operation est maintenant refusee individuellement et TRACEE
 * (`DROITS_MODIFIES`, cause `MODULE_RETIRE`), une operation deja appliquee rendant son resultat precedent. La lecture
 * du module est refaite par `requireModuleAccess` juste apres (garde de defense en profondeur, et ce que l'inventaire
 * des routes verifie) : une lecture par cle primaire de plus, sur une route appelee par lot.
 */
async function controlerPush(req: Request, res: Response, next: NextFunction) {
  try {
    const corps = corpsPush.parse(req.body);
    const user = req.user!;
    const appareil = await prisma.appareil.findUnique({
      where: { id: corps.appareilId },
      select: { id: true, userId: true, revoqueA: true },
    });
    // Un UUID d'appareil ne constitue pas une autorisation. Sans cette comparaison,
    // un compte du module terrain qui connaît l'ID d'un autre appareil pourrait faire
    // attribuer ses opérations au propriétaire de cet appareil.
    if (!appareil || appareil.userId !== user.id) return refuserAppareil(res, "APPAREIL_INCONNU");
    // L'appareil doit exister ET ne pas etre revoque. Un telephone perdu dont on a
    // revoque l'acces ne doit pas pouvoir vider sa file dans le referentiel.
    if (appareil.revoqueA) return refuserAppareil(res, "APPAREIL_REVOQUE");

    const contexte: ContextePush = { corps, appareil: { id: appareil.id, userId: appareil.userId } };
    res.locals.push = contexte;

    if (!moduleAutorise(await modulesAutorisesDe(user), "inspections")) {
      // Au plus `REFUS_DROITS_TRACES_MAX_PAR_LOT` refus tracees par appel (D9, point 4) : les suivants sont rendus tels quels,
      // comptes dans `refusNonTraces`. Un type d'entite inconnu est refuse comme une donnee (`TYPE_NON_SUPPORTE`), sans ecriture.
      const budget = creerBudgetTraces();
      const resultats = [];
      for (const op of corps.operations) {
        const tracer = budget.peutTracer();
        const r = await refuserPourDroits(op, { appareilId: appareil.id, userId: user.id }, "MODULE_RETIRE", { tracer });
        budget.compter(r, tracer);
        resultats.push(r);
      }
      await prisma.appareil.update({ where: { id: appareil.id }, data: { dernierVuA: new Date() } });
      return res.json(reponsePush(resultats, budget.refusNonTraces));
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

syncV2Router.post("/push", requireAuth, controlerPush, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const { corps, appareil } = res.locals.push as ContextePush;
    const user = req.user!;

    /**
     * EN SERIE, et c'est structurel ici.
     *
     * Deux operations du meme lot peuvent porter sur la meme entite : la seconde doit
     * voir le resultat de la premiere, sinon elle partirait d'une version perimee et
     * serait mise en conflit avec son propre predecesseur.
     */
    // Controle territorial (A10) : perimetre lu une fois ; une operation hors perimetre est rejetee seule.
    //
    // ELLE EST DESORMAIS TRACEE (D4, point 4) : ligne `operations_sync` REJETE `DROITS_MODIFIES:<HORS_PERIMETRE|
    // REGION_INCONNUE>`, contenu caviarde, rendue `definitif: true`. Avant, le refus ne laissait aucune trace et le
    // client ne savait pas s'il fallait reessayer. Le controle est evalue PAR `appliquer`, APRES l'idempotence : une
    // operation deja appliquee puis rejouee apres un changement de perimetre rend son resultat precedent. Un renvoi
    // explicite d'une operation refusee est reevalue sur les droits du moment : si le perimetre a ete rendu, elle passe.
    const perimetre = await perimetreDe(user);
    // Meme budget de traces que pour le module retire (D9, point 4) : un compte dont le perimetre a change ne peut pas non plus
    // ecrire une ligne `operations_sync` par operation refusee a chaque appel.
    const budget = creerBudgetTraces();
    const resultats = [];
    for (const op of corps.operations) {
      const tracer = budget.peutTracer();
      const r = await appliquer(op, { appareilId: appareil.id, userId: user.id }, {
        controleDroits: async () => {
          const territoire = await verdictOperationSync(perimetre, op);
          return territoire.ok ? null : { cause: territoire.code };
        },
        tracerRefusDroits: tracer,
      });
      budget.compter(r, tracer);
      resultats.push(r);
    }

    await prisma.appareil.update({ where: { id: appareil.id }, data: { dernierVuA: new Date() } });

    return res.json(reponsePush(resultats, budget.refusNonTraces));
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/sync/pull:
 *   post:
 *     summary: Redescend les observations ou défauts modifiés depuis un horodatage
 *     description: >
 *       `entityType` accepte `Observation` ou `Defaut`. Son absence conserve le
 *       comportement historique et renvoie les observations. Les tombstones sont
 *       inclus afin que les appareils répercutent les suppressions logiques.
 *     tags: [Sync v2]
 */
syncV2Router.post("/pull", requireAuth, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const corps = z.object({
      depuis: z.string().datetime().optional(),
      missionId: z.string().uuid().optional(),
      entityType: z.enum(["Observation", "Defaut"]).optional(),
      limite: z.number().int().min(1).max(PULL_MAX).optional(),
    }).parse(req.body);

    const depuis = corps.depuis ? new Date(corps.depuis) : new Date(0);
    const limite = corps.limite ?? PULL_MAX;
    const entityType = corps.entityType ?? "Observation";
    const user = req.user!;

    let scope: Record<string, unknown> = {};
    if (user.role !== "ADMIN" && user.role !== "GESTIONNAIRE") {
      const missions = await prisma.mission.findMany({
        where: { deletedAt: null, OR: [{ assigneId: user.id }, { createurId: user.id }] },
        select: { id: true },
      });
      const missionIds = missions.map((mission) => mission.id);
      if (corps.missionId && !missionIds.includes(corps.missionId)) {
        return res.json({
          entityType,
          ...(entityType === "Observation" ? { observations: [] } : { defauts: [] }),
          jusqua: depuis.toISOString(),
          complet: true,
        });
      }
      scope = {
        OR: [
          entityType === "Observation" ? { agentId: user.id } : { constateParId: user.id },
          ...(missionIds.length > 0 ? [{ missionId: { in: missionIds } }] : []),
        ],
      };
    }

    // Perimetre territorial (A10) : un compte regional ne redescend que les lignes de ses regions, tombstones compris. Le pull
    // est le pendant en lecture du push, qui rejette deja l'operation hors perimetre : sans ce filtre, un responsable regional
    // recevait par ici toutes les observations et tous les defauts du pays.
    const regions = await regionsVisibles(user);
    if (regions) scope = et(scope, entityType === "Observation" ? filtreRegionObservation(regions) : filtreRegionDefaut(regions));

    const where = {
      updatedAt: { gt: depuis },
      ...scope,
      ...(corps.missionId ? { missionId: corps.missionId } : {}),
    };
    const entites = entityType === "Observation"
      ? await prisma.observation.findMany({
          where,
          orderBy: { updatedAt: "asc" },
          take: limite,
        })
      : await prisma.defaut.findMany({
          // Les lignes supprimées logiquement sont des tombstones nécessaires aux
          // appareils : ne pas les filtrer les laisserait réafficher un défaut archivé.
          where,
          orderBy: { updatedAt: "asc" },
          take: limite,
        });

    /**
     * L'horodatage rendu est celui de la DERNIERE ligne, pas l'heure du serveur.
     *
     * Prendre l'heure du serveur ferait sauter toute ligne modifiee entre la requete
     * et la reponse : le client croirait etre a jour et ne la redemanderait jamais.
     * Avec la derniere valeur vue, au pire il relit une ligne, ce qui est sans
     * consequence puisque la redescente est idempotente par nature.
     */
    const dernier = entites.at(-1)?.updatedAt ?? depuis;

    return res.json({
      entityType,
      ...(entityType === "Observation" ? { observations: entites } : { defauts: entites }),
      jusqua: dernier.toISOString(),
      // Dit au client s'il doit redemander tout de suite, au lieu de le lui faire
      // deviner en comparant des longueurs.
      complet: entites.length < limite,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/sync/resolve:
 *   post:
 *     summary: Tranche un conflit de synchronisation
 *     tags: [Sync v2]
 */
syncV2Router.post("/resolve", requireAuth, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const corps = z.object({
      conflitId: z.string().uuid(),
      // Pas de « fusion automatique ». Un humain choisit une version, et ce choix est
      // trace. Une fusion silencieuse produirait un troisieme etat que personne n'a vu.
      resolution: z.enum(["LOCAL", "SERVEUR"]),
    }).parse(req.body);

    // D-C1-6 (contrat G2, 14.1 ; revue du lot du 02/12/2026) : le LECTEUR collecte et propose, il n'arbitre aucun conflit, meme sur sa
    // propre saisie. Le conflit attend un responsable ; refus pose AVANT toute lecture (aucun oracle d'existence).
    if (req.user!.role === "LECTEUR") {
      return res.status(403).json({ code: "ROLE_INSUFFISANT", message: "Un compte de lecture ne tranche pas de conflit : un responsable le fera." });
    }

    const conflit = await prisma.conflitSync.findUnique({ where: { id: corps.conflitId } });
    if (!conflit) return res.status(404).json({ message: "Conflit introuvable" });
    if (conflit.resolution) return res.status(409).json({ message: "Conflit déjà tranché", resolution: conflit.resolution });

    const user = req.user!;
    const operation = await prisma.operationSync.findUnique({
      where: { operationId: conflit.operationId },
      select: { userId: true, operation: true, entityType: true, entityId: true },
    });
    const responsable = user.role === "ADMIN" || user.role === "GESTIONNAIRE";
    if (!operation || (!responsable && operation.userId !== user.id)) {
      return res.status(404).json({ message: "Conflit introuvable" });
    }
    if (
      (conflit.entityType !== "Observation" && conflit.entityType !== "Defaut")
      || operation.entityType !== conflit.entityType
      || operation.entityId !== conflit.entityId
    ) {
      return res.status(409).json({ message: `Type de conflit non pris en charge : ${conflit.entityType}` });
    }
    if (conflit.entityType === "Defaut" && !["ADMIN", "GESTIONNAIRE"].includes(user.role)) {
      return res.status(403).json({ message: "Seul un gestionnaire ou un administrateur peut arbitrer un conflit de défaut." });
    }
    if (conflit.entityType === "Defaut" && corps.resolution === "LOCAL") {
      return res.status(409).json({
        message: "La version locale d'un défaut en conflit doit être représentée avec un nouvel identifiant avant arbitrage.",
        motif: "NOUVEL_IDENTIFIANT_REQUIS",
      });
    }

    // Un conflit de création ne doit jamais remplacer une ligne qui existe déjà.
    // La branche LOCAL ne s'applique qu'aux modifications/suppressions d'observations.
    if (corps.resolution === "LOCAL" && operation.operation === "CREATE") {
      return res.status(409).json({
        message: "Une création en conflit doit être représentée avec un nouvel identifiant avant arbitrage.",
        motif: "NOUVEL_IDENTIFIANT_REQUIS",
      });
    }
    if (corps.resolution === "LOCAL" && !["UPDATE", "DELETE"].includes(operation.operation)) {
      return res.status(409).json({ message: "Opération locale non prise en charge." });
    }

    // Controle territorial (A10) : appliquer la version locale ecrit l'observation, avec ses liens.
    if (corps.resolution === "LOCAL") {
      const territoire = await verdictOperationSync(await perimetreDe(user), {
        entityType: conflit.entityType, operation: operation.operation, entityId: conflit.entityId, payload: conflit.payloadLocal,
      });
      if (!territoire.ok) return res.status(403).json({ message: territoire.motif, code: territoire.code });
    }

    const payloadLocal = conflit.payloadLocal;
    const preparationLocale = corps.resolution === "LOCAL" && conflit.entityType === "Observation"
      ? preparerPayloadObservationSync(
          operation.operation as "UPDATE" | "DELETE",
          typeof payloadLocal === "object" && payloadLocal !== null && !Array.isArray(payloadLocal)
            ? payloadLocal as Record<string, unknown>
            : {},
        )
      : null;
    if (preparationLocale && !preparationLocale.ok) {
      return res.status(409).json({ message: "Le contenu local du conflit n'est plus valide.", motif: "PAYLOAD_LOCAL_INVALIDE" });
    }

    const resolu = await prisma.$transaction(async (tx) => {
      const revendication = await tx.conflitSync.updateMany({
        where: { id: conflit.id, resolution: null },
        data: { resolution: corps.resolution, resoluParId: user.id, resoluA: new Date() },
      });
      if (revendication.count !== 1) return false;

      if (corps.resolution === "LOCAL") {
        const actuel = await tx.observation.findUnique({ where: { id: conflit.entityId } });
        const instantane = typeof conflit.payloadServeur === "object" && conflit.payloadServeur !== null && !Array.isArray(conflit.payloadServeur)
          ? conflit.payloadServeur as Record<string, unknown>
          : {};
        if (
          !actuel || actuel.deletedAt || actuel.agentId !== operation.userId
          || !["BROUILLON", "PROPOSEE"].includes(actuel.statut)
          || typeof instantane.version !== "number" || actuel.version !== instantane.version
        ) {
          throw new ResolutionConflitConcurrente("L'observation a changé depuis la création du conflit.");
        }

        const missionId = preparationLocale?.ok && Object.hasOwn(preparationLocale.payload, "missionId")
          ? preparationLocale.payload.missionId
          : actuel.missionId;
        if (typeof missionId === "string") {
          const mission = await tx.mission.findFirst({
            where: {
              id: missionId,
              deletedAt: null,
              OR: [{ assigneId: operation.userId }, { createurId: operation.userId }],
            },
            select: { id: true },
          });
          if (!mission) throw new ResolutionConflitConcurrente("La mission de l'observation n'est plus accessible.");
        }

        // Observation ARBITREE (lot G1, revue M2) : la version locale s'applique SANS le troncon, la position, la precision ni le PK.
        // `sync/push` refuse deja une telle modification avant tout conflit ; ceci couvre un conflit enregistre avant cette garde.
        // Appliquer une version locale n'est pas rattacher : le troncon se change par le rattachement confirme, qui rejoue l'appariement.
        const chargeLocale = operation.operation === "DELETE" ? {} : sansRattachement(preparationLocale!.payload);
        const donnees = operation.operation === "DELETE"
          ? { deletedAt: new Date(), version: { increment: 1 } }
          : { ...(actuel.rattachementOrigine !== null ? sansChampsArbitres(chargeLocale) : chargeLocale), version: { increment: 1 } };
        const maj = await tx.observation.updateMany({
          where: {
            id: actuel.id,
            version: actuel.version,
            agentId: operation.userId,
            deletedAt: null,
            statut: { in: ["BROUILLON", "PROPOSEE"] },
          },
          data: donnees as never,
        });
        if (maj.count !== 1) throw new ResolutionConflitConcurrente("L'observation a changé pendant l'arbitrage.");
        // La version locale appliquee peut porter une autre position : son point suit (defaut D1).
        await synchroniserGeomObservation(tx as never, actuel.id);
        // Toute ecriture est auditee : la version locale appliquee ici est une ecriture sur
        // l'observation, avec son avant et son apres, pas seulement une ligne sur le conflit.
        const apres = await tx.observation.findUnique({ where: { id: actuel.id } });
        await logAuditTransactionnelle(tx, {
          userId: user.id,
          action: operation.operation === "DELETE" ? "DELETE" : "UPDATE",
          entityType: "Observation",
          entityId: actuel.id,
          before: actuel,
          after: apres,
          ipAddress: req.ip,
        });
      }
      await tx.operationSync.updateMany({
        where: { operationId: conflit.operationId },
        data: {
          statut: corps.resolution === "LOCAL" ? "SYNCHRONISE" : "REJETE",
          derniereErreur: corps.resolution === "LOCAL" ? null : "CONFLIT_RESOLU_VERSION_SERVEUR",
          traiteeA: new Date(),
        },
      });
      await logAuditTransactionnelle(tx, {
        userId: user.id,
        action: "UPDATE",
        entityType: "ConflitSync",
        entityId: conflit.id,
        after: { resolution: corps.resolution, entityType: conflit.entityType, entityId: conflit.entityId },
        ipAddress: req.ip,
      });
      return true;
    }, { timeout: 60_000 });

    if (!resolu) return res.status(409).json({ message: "Le conflit a déjà été tranché par une autre requête." });

    return res.json({ conflitId: conflit.id, resolution: corps.resolution, entityType: conflit.entityType, entityId: conflit.entityId });
  } catch (err) {
    if (err instanceof ResolutionConflitConcurrente) {
      return res.status(409).json({ message: err.message });
    }
    return next(err);
  }
});

export const CONFLITS_MAX = 200;

/**
 * @openapi
 * /api/v2/sync/conflits:
 *   get:
 *     summary: Liste les conflits de synchronisation OUVERTS, avec les deux versions
 *     description: >
 *       Reserve aux responsables (ADMIN, GESTIONNAIRE) et limite a leur perimetre territorial. Chaque
 *       conflit porte la version du telephone (`payloadLocal`) ET celle du serveur au moment du conflit
 *       (`payloadServeur`), plus ce que l'arbitrage permet (`resolutionsPossibles`). Ne modifie rien.
 *     tags: [Sync v2]
 */
syncV2Router.get("/conflits", requireAuth, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const user = req.user!;
    if (!peutArbitrer(user.role)) {
      return res.status(403).json({ message: "Seul un gestionnaire ou un administrateur consulte les conflits de synchronisation." });
    }
    const { limite } = z.object({
      limite: z.coerce.number().int().min(1).max(CONFLITS_MAX).default(100),
    }).parse(req.query);

    // Les conflits ouverts sont peu nombreux par nature (chacun attend une decision) : on lit large, puis on
    // restreint au perimetre de l'arbitre. Le plafond de lecture evite qu'une accumulation anormale ne
    // charge toute la table ; `tronque` le dit au lieu de le taire.
    const lus = await prisma.conflitSync.findMany({
      where: { resolution: null },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    const operations = await prisma.operationSync.findMany({
      where: { operationId: { in: lus.map((c) => c.operationId) } },
      select: { operationId: true, operation: true, userId: true, appareilId: true, derniereErreur: true, tentatives: true },
    });
    const operationDe = new Map(operations.map((o) => [o.operationId, o]));
    const perimetre = await perimetreDe(user);

    const visibles = [];
    for (const conflit of lus) {
      const operation = operationDe.get(conflit.operationId);
      const verdict = await verdictOperationSync(perimetre, {
        entityType: conflit.entityType, operation: operation?.operation ?? "CREATE",
        entityId: conflit.entityId, payload: conflit.payloadLocal,
      });
      if (verdict.ok) visibles.push(conflit);
    }
    const page = visibles.slice(0, limite);

    const [agents, appareils, verifications] = page.length === 0 ? [[], [], []] : await Promise.all([
      prisma.user.findMany({
        where: { id: { in: [...new Set(page.map((c) => operationDe.get(c.operationId)?.userId).filter((v): v is string => !!v))] } },
        select: { id: true, nomComplet: true },
      }),
      prisma.appareil.findMany({
        where: { id: { in: [...new Set(page.map((c) => operationDe.get(c.operationId)?.appareilId).filter((v): v is string => !!v))] } },
        select: { id: true, nom: true, plateforme: true },
      }),
      // Colonnes ajoutees par la migration 20261026100000, lues en SQL etiquete : elles ne dependent pas de la
      // regeneration du client Prisma.
      prisma.$queryRaw<{ id: string; verificationDemandeeA: Date | null; verificationDemandeeParId: string | null; verificationMotif: string | null }[]>`
        SELECT "id", "verificationDemandeeA", "verificationDemandeeParId", "verificationMotif"
        FROM "conflits_sync" WHERE "id" IN (${Prisma.join(page.map((c) => c.id))})`,
    ]);
    const agentDe = new Map(agents.map((a) => [a.id, a.nomComplet]));
    const appareilDe = new Map(appareils.map((a) => [a.id, a]));
    const verificationDe = new Map(verifications.map((v) => [v.id, v]));

    return res.json({
      conflits: page.map((conflit) => {
        const operation = operationDe.get(conflit.operationId);
        const verification = verificationDe.get(conflit.id);
        return {
          id: conflit.id,
          operationId: conflit.operationId,
          entityType: conflit.entityType,
          entityId: conflit.entityId,
          operation: operation?.operation ?? null,
          motif: operation?.derniereErreur ?? null,
          creeLe: conflit.createdAt.toISOString(),
          agent: operation ? { id: operation.userId, nomComplet: agentDe.get(operation.userId) ?? null } : null,
          appareil: operation ? (() => {
            const a = appareilDe.get(operation.appareilId);
            return a ? { id: a.id, nom: a.nom, plateforme: a.plateforme } : null;
          })() : null,
          // Les DEUX versions. Rien n'est fusionne, rien n'est omis.
          payloadLocal: conflit.payloadLocal,
          payloadServeur: conflit.payloadServeur,
          resolutionsPossibles: resolutionsPossibles(conflit.entityType, operation?.operation ?? null),
          verificationDemandee: verification?.verificationDemandeeA
            ? {
                le: verification.verificationDemandeeA.toISOString(),
                parId: verification.verificationDemandeeParId,
                motif: verification.verificationMotif,
              }
            : null,
        };
      }),
      total: visibles.length,
      tronque: lus.length === 500 || visibles.length > limite,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/sync/conflits/{id}/verification:
 *   post:
 *     summary: Demande une verification sur un conflit, sans le trancher
 *     description: >
 *       Le conflit reste ouvert : les deux versions sont conservees, l'operation du telephone reste en
 *       CONFLIT. La demande consigne qui, quand et pourquoi, et est auditee. Une seule demande par conflit.
 *     tags: [Sync v2]
 */
syncV2Router.post("/conflits/:id/verification", requireAuth, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const user = req.user!;
    if (!peutArbitrer(user.role)) {
      return res.status(403).json({ message: "Seul un gestionnaire ou un administrateur demande une vérification." });
    }
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const corps = z.object({
      motif: z.string().trim().min(3).max(1000),
    }).strict().parse(req.body);

    const conflit = await prisma.conflitSync.findUnique({ where: { id } });
    if (!conflit) return res.status(404).json({ message: "Conflit introuvable" });
    if (conflit.resolution) return res.status(409).json({ message: "Conflit déjà tranché", resolution: conflit.resolution });

    const operation = await prisma.operationSync.findUnique({
      where: { operationId: conflit.operationId },
      select: { operation: true },
    });
    const verdict = await verdictOperationSync(await perimetreDe(user), {
      entityType: conflit.entityType, operation: operation?.operation ?? "CREATE",
      entityId: conflit.entityId, payload: conflit.payloadLocal,
    });
    if (!verdict.ok) return res.status(403).json({ message: verdict.motif, code: verdict.code });

    const demandee = await prisma.$transaction(async (tx) => {
      // Revendication : seule une demande SUR UN CONFLIT ENCORE OUVERT ET JAMAIS DEMANDEE passe. Deux
      // requetes simultanees ne produisent donc qu'une ecriture et qu'une ligne d'audit.
      const n = await tx.$executeRaw`
        UPDATE "conflits_sync"
        SET "verificationDemandeeA" = now(), "verificationDemandeeParId" = ${user.id}, "verificationMotif" = ${corps.motif}
        WHERE "id" = ${conflit.id} AND "resolution" IS NULL AND "verificationDemandeeA" IS NULL`;
      if (n !== 1) return false;
      await logAuditTransactionnelle(tx, {
        userId: user.id,
        action: "UPDATE",
        entityType: "ConflitSync",
        entityId: conflit.id,
        after: { verificationDemandee: true, motif: corps.motif, entityType: conflit.entityType, entityId: conflit.entityId },
        ipAddress: req.ip,
      });
      return true;
    }, { timeout: 60_000 });

    if (!demandee) return res.status(409).json({ message: "Une vérification est déjà demandée sur ce conflit, ou il vient d'être tranché." });
    return res.status(201).json({ conflitId: conflit.id, verificationDemandee: true, resolution: null });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/v2/sync/status:
 *   get:
 *     summary: Etat de synchronisation d'un appareil
 *     tags: [Sync v2]
 */
syncV2Router.get("/status", requireAuth, requireModuleAccess("inspections"), async (req, res, next) => {
  try {
    const { appareilId } = z.object({ appareilId: z.string().uuid() }).parse(req.query);
    const user = req.user!;
    const appareil = await prisma.appareil.findUnique({
      where: { id: appareilId },
      select: { id: true, userId: true, revoqueA: true },
    });
    if (!appareil || (appareil.userId !== user.id && user.role !== "ADMIN")) {
      return res.status(404).json({ message: "Appareil introuvable" });
    }
    // Le porteur d'un appareil revoque l'apprend par le meme code que `push` (D4, defaut 3). Un ADMIN qui consulte
    // l'appareil d'un autre compte lit son etat (et sa date de revocation) sans erreur.
    if (appareil.revoqueA && appareil.userId === user.id) return refuserAppareil(res, "APPAREIL_REVOQUE");
    return res.json({
      ...(await statutAppareil(appareilId)),
      revoqueA: appareil.revoqueA ?? null,
      typesAcceptes: [...TYPES_ACCEPTES],
      operationsAcceptees: OPERATIONS_ACCEPTEES,
    });
  } catch (err) {
    return next(err);
  }
});
