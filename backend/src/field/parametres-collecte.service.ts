/**
 * Parametres de collecte : lecture (tout compte du module `inspections`), ecriture ADMIN justifiee, versionnee, historisee et auditee dans
 * UNE transaction. Meme discipline que la configuration nationale du lot T1 (docs : CONTRAT-TERRITOIRES.md, 3.3). Contrat : CONTRAT-CAPTURE-TERRAIN.md, 14.2.
 */
import type { PrismaClient } from "@prisma/client";
import { logAuditTransactionnelle } from "../utils/audit";
import {
  CLE_PARAMETRES_COLLECTE, JUSTIFICATION_MIN, PROFILS, PROFILS_PREDEFINIS, lireValeursBase, valeursDeLEcriture,
  type ProfilCollecte, type ProfilPredefini, type ValeursCollecte,
} from "./parametres-collecte.noyau";

export type DepotParametres = Pick<PrismaClient, "configurationCollecte" | "configurationCollecteHistorique" | "$transaction">;

export class RefusParametres extends Error {
  constructor(public readonly status: 400 | 409 | 422, public readonly code: string, message: string, public readonly details?: unknown) { super(message); }
}

export interface VueParametres {
  cle: string;
  profil: ProfilCollecte;
  valeurs: ValeursCollecte;
  /** 0 : aucune version posee, les valeurs sont celles du code (profil DEFAUT). */
  version: number;
  approuvePar: { id: string; nomComplet: string } | null;
  approuveLe: string | null;
  justification: string | null;
  /** Faux si la ligne en base est illisible : le defaut est alors servi, et l'ecran ADMIN le dit. */
  lisible: boolean;
}

const INCLURE = { approuvePar: { select: { id: true, nomComplet: true } } } as const;

export async function lireParametres(depot: DepotParametres): Promise<{ parametres: VueParametres; profils: { code: ProfilPredefini; libelle: string; valeurs: ValeursCollecte }[] }> {
  const ligne = await depot.configurationCollecte.findUnique({ where: { cle: CLE_PARAMETRES_COLLECTE }, include: INCLURE });
  const lu = ligne ? lireValeursBase(ligne.valeur) : { valeurs: PROFILS.DEFAUT.valeurs, lisible: true };
  return {
    parametres: {
      cle: CLE_PARAMETRES_COLLECTE,
      profil: (ligne?.profil as ProfilCollecte | undefined) ?? "DEFAUT",
      valeurs: lu.valeurs,
      version: ligne?.version ?? 0,
      approuvePar: ligne?.approuvePar ?? null,
      approuveLe: ligne?.approuveLe?.toISOString() ?? null,
      justification: ligne?.justification ?? null,
      lisible: lu.lisible,
    },
    profils: PROFILS_PREDEFINIS.map((code) => ({ code, libelle: PROFILS[code].libelle, valeurs: PROFILS[code].valeurs })),
  };
}

export async function ecrireParametres(
  depot: DepotParametres,
  acteur: { id: string; ip?: string },
  demande: { profil?: ProfilPredefini; valeurs?: unknown; justification?: string },
) {
  const justification = (demande.justification ?? "").trim();
  if (justification.length < JUSTIFICATION_MIN) {
    throw new RefusParametres(422, "JUSTIFICATION_REQUISE", `Une justification de ${JUSTIFICATION_MIN} caractères au moins est requise pour modifier les paramètres de collecte.`);
  }
  const v = valeursDeLEcriture(demande);
  if (!v.ok) throw new RefusParametres(400, "VALEUR_INVALIDE", "Les valeurs ne respectent pas les bornes ou les invariants des paramètres de collecte.", v.erreurs);
  await depot.$transaction(async (tx) => {
    const avant = await tx.configurationCollecte.findUnique({ where: { cle: CLE_PARAMETRES_COLLECTE } });
    const version = (avant?.version ?? 0) + 1;
    const maintenant = new Date();
    const donnees = { valeur: v.valeurs as object, profil: v.profil, version, approuveParId: acteur.id, approuveLe: maintenant, justification };
    if (avant) {
      // Comparer-et-echanger sur la version : deux ADMIN simultanes ne s'ecrasent pas en silence (le second est refuse et relit).
      const maj = await tx.configurationCollecte.updateMany({ where: { cle: CLE_PARAMETRES_COLLECTE, version: avant.version }, data: { ...donnees, updatedAt: maintenant } });
      if (maj.count !== 1) throw new RefusParametres(409, "MODIFICATION_CONCURRENTE", "Les paramètres ont été modifiés pendant votre saisie : relisez-les puis recommencez.");
    } else {
      try {
        await tx.configurationCollecte.create({ data: { cle: CLE_PARAMETRES_COLLECTE, ...donnees } });
      } catch (err) {
        // Deux ADMIN posent la PREMIERE version en meme temps : l'unicite de la cle tranche ; le second est refuse et relit (revue, mineur 5).
        if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") {
          throw new RefusParametres(409, "MODIFICATION_CONCURRENTE", "Les paramètres ont été posés pendant votre saisie : relisez-les puis recommencez.");
        }
        throw err;
      }
    }
    await tx.configurationCollecteHistorique.create({
      data: { cle: CLE_PARAMETRES_COLLECTE, version, profil: v.profil, avant: (avant?.valeur ?? undefined) as object | undefined, apres: v.valeurs as object, acteurId: acteur.id, justification },
    });
    await logAuditTransactionnelle(tx, {
      userId: acteur.id, action: "UPDATE", entityType: "ConfigurationCollecte", entityId: CLE_PARAMETRES_COLLECTE,
      before: avant ? { profil: avant.profil, valeur: avant.valeur, version: avant.version } : undefined,
      after: { profil: v.profil, valeur: v.valeurs, version, justification },
      ipAddress: acteur.ip,
    });
  });
  return lireParametres(depot);
}

export async function historiqueParametres(depot: DepotParametres, limite = 50) {
  const lignes = await depot.configurationCollecteHistorique.findMany({
    where: { cle: CLE_PARAMETRES_COLLECTE }, orderBy: { id: "desc" }, take: limite,
    include: { acteur: { select: { id: true, nomComplet: true } } },
  });
  return {
    historique: lignes.map((l) => ({
      version: l.version, profil: l.profil, avant: l.avant, apres: l.apres, acteur: l.acteur ?? null,
      justification: l.justification, le: l.createdAt.toISOString(),
    })),
  };
}
