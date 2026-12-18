import { Router } from "express";
import { z } from "zod";
import { AuditAction } from "@prisma/client";
import { requireAuth } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/rbac.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { requireTerritoire } from "../middleware/territoire.middleware";
import { regionsDe } from "../territoire/territoire.service";
import { prisma } from "../lib/prisma";
import { logAuditTransactionnelle } from "../utils/audit";

/**
 * `POST /api/v2/troncons-recherche/bulk-etat` — changer l'état d'un CORRIDOR entier
 * en une décision auditable.
 *
 * LE BESOIN VÉCU (23/10) : « je veux sélectionner une route d'une ville à une autre et
 * changer son état ; de Coyah à Kindia il y a beaucoup de tronçons — comment faire en
 * une fois ? » Le client résout le corridor (Mamou → Faranah) avec sa liste locale de
 * chefs-lieux, envoie les identifiants des tronçons du corridor, et LE SERVEUR tranche
 * en une transaction unique : un seul état, un seul auteur, un seul motif, une ligne
 * d'audit par tronçon.
 *
 * LES LIMITES SONT DES DONNÉES, PAS DES PARAMÈTRES : chaque tronçon garde sa valeur
 * d'avant dans l'audit (before), et la réponse rend les écarts — un tronçon déjà dans
 * l'état demandé ne compte pas comme modifié. Si un identifiant du corridor a disparu
 * ou est archivé depuis le calcul, le lot entier est refusé avant la première écriture.
 * Aucune écriture silencieuse : le motif (campagne de reconnaissance, décision
 * régionale…) est EXIGÉ et part dans chaque ligne d'audit. Suppression logique
 * intouchée : on n'archive rien ici.
 *
 * PLAFOND 500 : un corridor de tout le pays n'est pas une édition, c'est un import —
 * il a sa porte (les lots d'import, avec échantillon approuvé).
 */

export const bulkEtatV2Router = Router();
// requireAuth d'abord : c'est lui qui pose `req.user`. Sans lui, requireRole repondait 401 a tout le monde, y
// compris a un compte connecte (constat du 23/10 sur la carte : « Authentification requise »).
bulkEtatV2Router.use(requireAuth, requireRole("ADMIN", "GESTIONNAIRE"), requireModuleAccess("troncons"));

const corps = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  etat: z.enum(["BON", "MOYEN", "MAUVAIS", "CRITIQUE", "NON_EVALUE"]),
  motif: z.string().trim().min(5).max(500),
}).strict();

// Controle territorial (A10) : un compte regional ne change l'etat que de troncons de son perimetre, et UN SEUL
// troncon hors perimetre refuse tout le lot (une decision unique ne se coupe pas en deux). Corps invalide : aucune
// region a verifier, la route rend son 400.
const territoireCorridor = requireTerritoire(async (req) => {
  const ids = (req.body as { ids?: unknown } | undefined)?.ids;
  return Array.isArray(ids) && ids.every((i) => typeof i === "string") && ids.length <= 500 ? regionsDe("troncon", ids) : [];
});

bulkEtatV2Router.post("/bulk-etat", territoireCorridor, async (req, res, next) => {
  try {
    const p = corps.safeParse(req.body);
    if (!p.success) {
      res.status(400).json({
        error: "corps invalide : ids (1 à 500), etat (BON|MOYEN|MAUVAIS|CRITIQUE|NON_EVALUE) et motif (5 caractères minimum) sont exigés",
        details: p.error.flatten().fieldErrors,
      });
      return;
    }
    const { ids, etat, motif } = p.data;
    const distincts = [...new Set(ids)];

    const resultat = await prisma.$transaction(async (tx) => {
      const troncons = await tx.troncon.findMany({
        where: { id: { in: distincts }, deletedAt: null },
        select: { id: true, code: true, etat: true },
      });
      const introuvables = distincts.filter((id) => !troncons.some((t) => t.id === id));
      // Le résultat affiché par l'utilisateur est un corridor complet. Ne jamais
      // transformer un changement de son état en mise à jour partielle si un tronçon
      // a été supprimé logiquement entre le calcul du chemin et sa confirmation.
      if (introuvables.length > 0) {
        return { modifie: 0, inchanges: 0, introuvables, codes: [] as string[] };
      }
      const aModifier = troncons.filter((t) => t.etat !== etat);

      for (const t of aModifier) {
        await tx.troncon.update({ where: { id: t.id }, data: { etat } });
        // TRACE DE FRAICHEUR (revue F1, M2) : une decision de corridor est une valeur officielle DATEE. Sans cette ligne, une mise a jour
        // depuis un releve plus ancien la reecrivait en silence. NON_EVALUE n'est pas un constat : il reste UNKNOWN et ne bloque rien.
        const donneesTrace = {
          statut: etat === "NON_EVALUE" ? ("UNKNOWN" as const) : ("OBSERVED" as const),
          source: "BULK_ETAT_CORRIDOR", methode: "DECISION_RESPONSABLE", observedAt: new Date(), observedById: req.user!.id,
          confiance: "MEDIUM" as const, note: motif,
        };
        await tx.valeurQualite.upsert({
          where: { entityType_entityId_champ: { entityType: "Troncon", entityId: t.id, champ: "etat" } },
          create: { entityType: "Troncon", entityId: t.id, champ: "etat", ...donneesTrace },
          update: donneesTrace,
        });
        await logAuditTransactionnelle(tx, {
          userId: req.user!.id, action: AuditAction.UPDATE, entityType: "Troncon",
          entityId: t.id,
          before: { etat: t.etat },
          after: { etat, motif },
          ipAddress: req.ip,
        });
      }
      return {
        modifie: aModifier.length,
        inchanges: troncons.length - aModifier.length,
        introuvables,
        codes: aModifier.map((t) => t.code),
      };
    });

    if (resultat.introuvables.length > 0) {
      res.status(409).json({
        error: "Le corridor a changé depuis son calcul. Aucun tronçon n'a été modifié ; recalculez l'itinéraire avant de réessayer.",
        code: "CORRIDOR_MODIFIE",
        introuvables: resultat.introuvables,
      });
      return;
    }

    res.json({ ...resultat, etat, motif });
  } catch (err) { next(err); }
});
