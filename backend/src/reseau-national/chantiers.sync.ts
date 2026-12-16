/**
 * Les chantiers viennent du referentiel du reseau routier national (demande du 15/12/2026).
 *
 * Une section du fichier dont la situation dit des travaux devient UN chantier, retrouve d'un import a l'autre par sa reference
 * (`route#rang`, colonne `chantiers.referenceReseauNational`). A chaque import actif :
 *   - section en construction ou reconstruction : chantier EN_COURS ; marche attribue ou projet : PLANIFIE ; achevee : TERMINE ;
 *   - chantier deja cree : mis a jour (intitule, statut, region, troncons) et rendu visible s'il avait ete archive ;
 *   - chantier issu d'une section qui ne dit plus de travaux : archive (suppression logique) ;
 *   - troncons : lien `chantier_sections` par troncon rapproche ; un lien qui ne vaut plus est RETIRE (retireLe), jamais efface.
 * Toute ecriture est auditee dans la meme transaction.
 *
 * L'ancien registre (chantiers sans reference, import de juin) n'est pas touche ici : son archivage est un geste a part, explicite
 * (`archiverRegistreAnterieur`).
 */
import { Prisma, type StatutChantier } from "@prisma/client";
import { logAuditTransactionnelle } from "../utils/audit";

type Tx = Prisma.TransactionClient;

export const SITUATIONS_CHANTIER = ["CONSTRUCTION_EN_COURS", "RECONSTRUCTION_EN_COURS", "MARCHE_ATTRIBUE", "EN_PROJET", "ACHEVE_CONFIRME"] as const;

export const STATUT_PAR_SITUATION: Record<(typeof SITUATIONS_CHANTIER)[number], StatutChantier> = {
  CONSTRUCTION_EN_COURS: "EN_COURS",
  RECONSTRUCTION_EN_COURS: "EN_COURS",
  MARCHE_ATTRIBUE: "PLANIFIE",
  EN_PROJET: "PLANIFIE",
  ACHEVE_CONFIRME: "TERMINE",
};

const NATURE: Record<(typeof SITUATIONS_CHANTIER)[number], string> = {
  CONSTRUCTION_EN_COURS: "Construction",
  RECONSTRUCTION_EN_COURS: "Reconstruction",
  MARCHE_ATTRIBUE: "Travaux (marché attribué)",
  EN_PROJET: "Projet",
  ACHEVE_CONFIRME: "Travaux achevés",
};

/** Mention de l'entreprise quand le fichier n'en donne pas (la colonne est obligatoire). */
export const ENTREPRISE_NON_RENSEIGNEE = "Non renseignée (inventaire du réseau national)";

export interface SectionPourChantier {
  route: string;
  rang: number;
  origine: string | null;
  extremite: string | null;
  situation: string;
  mention: string | null;
  /** Longueur de la section d'apres le fichier (colonne « Distance (Km) »). */
  distanceKm?: number | null;
  tronconIds: string[];
}

/**
 * PK de debut et de fin de chaque section, cumules le long de sa route dans l'ordre des rangs du fichier (les sections d'une route
 * se suivent depuis son origine). Une section sans distance coupe le cumul : elle et les suivantes de la route restent sans PK.
 */
export function pkCumules(sections: readonly Pick<SectionPourChantier, "route" | "rang" | "distanceKm">[]): Map<string, { pkDebut: number; pkFin: number }> {
  const parRoute = new Map<string, Pick<SectionPourChantier, "route" | "rang" | "distanceKm">[]>();
  for (const s of sections) parRoute.set(s.route, [...(parRoute.get(s.route) ?? []), s]);
  const pk = new Map<string, { pkDebut: number; pkFin: number }>();
  for (const liste of parRoute.values()) {
    let cumul = 0;
    for (const s of [...liste].sort((a, b) => a.rang - b.rang)) {
      if (s.distanceKm == null || !Number.isFinite(s.distanceKm)) break;
      const fin = Math.round((cumul + s.distanceKm) * 1000) / 1000;
      pk.set(referenceSection(s), { pkDebut: Math.round(cumul * 1000) / 1000, pkFin: fin });
      cumul = fin;
    }
  }
  return pk;
}

/**
 * Trace du chantier = troncons rapproches de sa section, fusionnes. La colonne est une LineString : si les troncons ne se touchent
 * pas (fusion en plusieurs morceaux), la plus longue partie est gardee. Localisation alors PRECISE (trace reel, pas le centre de la
 * region).
 */
async function poserTrace(tx: Tx, chantierId: string, tronconIds: string[]): Promise<void> {
  if (!tronconIds.length) return;
  await tx.$executeRaw`
    UPDATE chantiers c SET geom = g.trace, "statutLocalisation" = 'PRECISE'
    FROM (
      SELECT CASE WHEN GeometryType(m) = 'LINESTRING' THEN m
                  ELSE (SELECT d.geom FROM ST_Dump(m) d ORDER BY ST_Length(d.geom) DESC LIMIT 1) END AS trace
      FROM (SELECT ST_LineMerge(ST_Union(ST_Force2D(t.geom))) AS m FROM troncons t WHERE t.id IN (${Prisma.join(tronconIds)}) AND t.geom IS NOT NULL) x
      WHERE m IS NOT NULL
    ) g
    WHERE c.id = ${chantierId} AND g.trace IS NOT NULL`;
}

export const referenceSection = (s: Pick<SectionPourChantier, "route" | "rang">) => `${s.route}#${s.rang}`;

export function intituleChantier(s: SectionPourChantier): string {
  const nature = NATURE[s.situation as keyof typeof NATURE] ?? "Travaux";
  const lieu = [s.origine, s.extremite].filter(Boolean).join(" – ");
  return `${nature} de la ${s.route}${lieu ? ` ${lieu}` : ""} (section ${s.rang})`;
}

export function observationsChantier(s: SectionPourChantier, dateReference: string): string {
  return [
    `Issu de l'inventaire du réseau routier national (situation au ${dateReference}).`,
    s.mention ? `Mention du fichier : « ${s.mention} ».` : null,
  ].filter(Boolean).join(" ");
}

export interface BilanChantiers { crees: number; misAJour: number; archives: number; inchanges: number }

export async function synchroniserChantiers(
  tx: Tx,
  opts: { sections: SectionPourChantier[]; dateReference: string; userId: string | null; ip?: string },
): Promise<BilanChantiers> {
  const bilan: BilanChantiers = { crees: 0, misAJour: 0, archives: 0, inchanges: 0 };
  const travaux = opts.sections.filter((s) => (SITUATIONS_CHANTIER as readonly string[]).includes(s.situation) && s.tronconIds.length > 0);
  const references = new Set(travaux.map(referenceSection));
  const pks = pkCumules(opts.sections);

  // Region d'un chantier : celle qui porte le plus de ses troncons.
  const tousTroncons = [...new Set(travaux.flatMap((s) => s.tronconIds))];
  const regionsTroncons = new Map(
    (await tx.troncon.findMany({ where: { id: { in: tousTroncons } }, select: { id: true, regionId: true } })).map((t) => [t.id, t.regionId]),
  );
  const regionMajoritaire = (ids: string[]) => {
    const compte = new Map<number, number>();
    for (const id of ids) { const r = regionsTroncons.get(id); if (r != null) compte.set(r, (compte.get(r) ?? 0) + 1); }
    return [...compte.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };

  const existants = await tx.chantier.findMany({
    where: { referenceReseauNational: { not: null } },
    include: { sections: { where: { retireLe: null }, select: { id: true, tronconId: true } } },
  });
  const parReference = new Map(existants.map((c) => [c.referenceReseauNational!, c]));
  const maintenant = new Date();

  for (const s of travaux) {
    const ref = referenceSection(s);
    const regionId = regionMajoritaire(s.tronconIds);
    if (regionId == null) continue;
    const donnees = {
      intitule: intituleChantier(s),
      statut: STATUT_PAR_SITUATION[s.situation as keyof typeof STATUT_PAR_SITUATION],
      regionId,
      tronconId: s.tronconIds[0],
      observations: observationsChantier(s, opts.dateReference),
      pkDebut: pks.get(ref)?.pkDebut ?? null,
      pkFin: pks.get(ref)?.pkFin ?? null,
    };
    const avant = parReference.get(ref);
    if (!avant) {
      const cree = await tx.chantier.create({
        data: { ...donnees, entreprise: ENTREPRISE_NON_RENSEIGNEE, referenceReseauNational: ref },
      });
      await poserTrace(tx, cree.id, s.tronconIds);
      if (opts.userId) {
        await tx.chantierSection.createMany({
          data: s.tronconIds.map((t) => ({ chantierId: cree.id, tronconId: t, creeParId: opts.userId!, commentaire: `Inventaire du réseau national, ${ref}` })),
        });
      }
      await logAuditTransactionnelle(tx, {
        userId: opts.userId, action: "CREATE", entityType: "Chantier", entityId: cree.id, ipAddress: opts.ip,
        before: null, after: { ...cree, montantGnf: null, troncons: s.tronconIds, source: "reseau-national" },
      });
      bilan.crees += 1;
      continue;
    }
    const change = avant.deletedAt !== null || avant.intitule !== donnees.intitule || avant.statut !== donnees.statut
      || avant.regionId !== donnees.regionId || avant.tronconId !== donnees.tronconId || avant.observations !== donnees.observations
      || avant.pkDebut !== donnees.pkDebut || avant.pkFin !== donnees.pkFin || avant.statutLocalisation !== "PRECISE";
    const enVigueur = new Set(avant.sections.map((l) => l.tronconId));
    const voulus = new Set(s.tronconIds);
    const aRetirer = avant.sections.filter((l) => !voulus.has(l.tronconId));
    const aAjouter = opts.userId ? s.tronconIds.filter((t) => !enVigueur.has(t)) : [];
    if (!change && aRetirer.length === 0 && aAjouter.length === 0) { bilan.inchanges += 1; continue; }
    const apres = await tx.chantier.update({ where: { id: avant.id }, data: { ...donnees, deletedAt: null } });
    await poserTrace(tx, avant.id, s.tronconIds);
    if (aRetirer.length) {
      await tx.chantierSection.updateMany({
        where: { id: { in: aRetirer.map((l) => l.id) } },
        data: { retireLe: maintenant, retireParId: opts.userId, motifRetrait: "Troncon plus rapproche de la section dans l'import actif du reseau national" },
      });
    }
    if (aAjouter.length) {
      await tx.chantierSection.createMany({
        data: aAjouter.map((t) => ({ chantierId: avant.id, tronconId: t, creeParId: opts.userId!, commentaire: `Inventaire du réseau national, ${ref}` })),
      });
    }
    const { sections: _l, ...avantSansLiens } = avant;
    await logAuditTransactionnelle(tx, {
      userId: opts.userId, action: "UPDATE", entityType: "Chantier", entityId: avant.id, ipAddress: opts.ip,
      before: { ...avantSansLiens, montantGnf: null }, after: { ...apres, montantGnf: null, liensRetires: aRetirer.length, liensAjoutes: aAjouter.length },
    });
    bilan.misAJour += 1;
  }

  // Sections qui ne disent plus de travaux : leur chantier est archive (suppression logique).
  for (const c of existants) {
    if (references.has(c.referenceReseauNational!) || c.deletedAt) continue;
    const { sections: _l, ...avant } = c;
    const archive = await tx.chantier.update({ where: { id: c.id }, data: { deletedAt: maintenant } });
    await logAuditTransactionnelle(tx, {
      userId: opts.userId, action: "DELETE", entityType: "Chantier", entityId: c.id, ipAddress: opts.ip,
      before: { ...avant, montantGnf: null }, after: { ...archive, montantGnf: null, motif: "La section ne porte plus de travaux dans l'import actif du reseau national" },
    });
    bilan.archives += 1;
  }
  return bilan;
}

/**
 * Archive (suppression logique, auditee ligne a ligne) tous les chantiers qui ne viennent pas du referentiel du reseau national :
 * l'ancien registre importe en juin. Rien n'est efface ; un chantier se restaure depuis « Voir les archivés ».
 */
export async function archiverRegistreAnterieur(tx: Tx, opts: { userId: string | null; ip?: string }): Promise<number> {
  const anciens = await tx.chantier.findMany({ where: { referenceReseauNational: null, deletedAt: null } });
  const maintenant = new Date();
  for (const c of anciens) {
    const archive = await tx.chantier.update({ where: { id: c.id }, data: { deletedAt: maintenant } });
    await logAuditTransactionnelle(tx, {
      userId: opts.userId, action: "DELETE", entityType: "Chantier", entityId: c.id, ipAddress: opts.ip,
      before: { ...c, montantGnf: c.montantGnf === null ? null : c.montantGnf.toString() },
      after: { ...archive, montantGnf: archive.montantGnf === null ? null : archive.montantGnf.toString(), motif: "Registre anterieur remplace par l'inventaire du reseau national (15/12/2026)" },
    });
  }
  return anciens.length;
}
