/**
 * Service des projets de voirie, des concessionnaires et du cycle de vie des jeux (autorisation, rejet, retrait).
 * Le depot d'un fichier est dans `import.service.ts`, la carte dans `carte.service.ts`, l'analyse dans `analyse.service.ts`.
 *
 * REGLES (contrat v2) : suppression logique uniquement ; toute ecriture est auditee DANS la transaction qui la porte (un echec
 * d'audit annule l'ecriture) ; aucune ecriture hors des tables du module et de `audit_logs`.
 */

import { autoValidationAdmin, marqueAutoValidationAdmin } from "../governance/super-admin";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logAuditTransactionnelle } from "../utils/audit";
import { ErreurMetier, introuvable } from "./erreurs";
import type { Bbox } from "./lecture.types";
import { estDelaiDepasse, poserDelais } from "./bd";
import { delaiDepotMs, delaiVerrouMs } from "./config";
import { INCLURE_JEU, INCLURE_PROJET, vueJeu, vueProjet } from "./vues";
import { jeuDeReferenceSuppressions, verifierSuppressionsRevues } from "./formats/versions.depot";
import { resoudreTypeReseau } from "./territoires/referentiels.service";
import { ancetresDe, territoirePourProjet } from "./territoires/territoires.service";
import { filtreCleVersion } from "./sources/cle-version.noyau";

export interface Acteur { id: string; role: string; ip?: string }

/**
 * Seuls ADMIN et GESTIONNAIRE (les roles qui decident) voient les jeux hors `AUTORISE` (en controle, rejetes, remplaces) dans les
 * listes, la fiche et les compteurs ; tout autre compte ne voit que les jeux `AUTORISE`. Filtre applique cote serveur, dans la requete.
 */
export const voitTousLesJeux = (role: string): boolean => role === "ADMIN" || role === "GESTIONNAIRE";

/** Filtre de statut des jeux lisibles : les retires ne sont jamais listes ; un lecteur ne lit que les autorises. */
const statutsVisibles = (toutes: boolean): Prisma.JeuDonneesProjetWhereInput["statut"] => (toutes ? { not: "RETIRE" } : "AUTORISE");
/** Regions visibles : `null` = pays entier (compte national). */
export type Portee = readonly number[] | null;
export type Tx = Prisma.TransactionClient;

// ------------------------------------------------------------------------------------------------
// Projets
// ------------------------------------------------------------------------------------------------

export interface DonneesProjet {
  code: string; nom: string; commune?: string | null; prefecture?: string | null; regionId?: number | null;
  description?: string | null; largeurEmpriseM?: number; largeurChausseeM?: number;
  /** Lot T1 : territoire OBLIGATOIRE (la route l'impose : 400 TERRITOIRE_REQUIS) ; categorie facultative (largeurs par defaut). */
  territoireId: string; categorieCode?: string | null;
}

function erreurUnicite(e: unknown, code: string, message: string): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ErreurMetier(409, code, message);
  throw e;
}

/** Largeurs par defaut d'une categorie de projet (referentiel CATEGORIE_PROJET) ; 400 si le code est inconnu ou retire. */
async function largeursDeCategorie(tx: Pick<Tx, "referentielVoirie">, code: string | null | undefined): Promise<{ largeurEmpriseM: number; largeurChausseeM: number } | null> {
  if (!code) return null;
  const v = await tx.referentielVoirie.findFirst({ where: { domaine: "CATEGORIE_PROJET", code, deletedAt: null }, select: { parametres: true } });
  if (!v) throw new ErreurMetier(400, "CATEGORIE_INCONNUE", `La catégorie de projet « ${code} » est inconnue ou retirée du référentiel CATEGORIE_PROJET.`);
  const p = v.parametres as { largeurEmpriseM?: unknown; largeurChausseeM?: unknown } | null;
  return typeof p?.largeurEmpriseM === "number" && typeof p?.largeurChausseeM === "number" ? { largeurEmpriseM: p.largeurEmpriseM, largeurChausseeM: p.largeurChausseeM } : null;
}

/**
 * Lot T1 : rattachement d'un projet a un territoire. La region du projet est celle qu'il donne, sinon la region effective du territoire ; les
 * deux doivent concorder (400 TERRITOIRE_REGION_INCOHERENTE : le perimetre des comptes ne se contourne pas par un territoire d'une autre
 * region). `commune` et `prefecture` sont derives des ancetres quand ils existent, sinon les valeurs envoyees sont conservees.
 */
async function rattacherTerritoire(tx: Tx, territoireId: string, regionId: number | null | undefined, texte: { commune?: string | null; prefecture?: string | null }) {
  const t = await territoirePourProjet(tx, territoireId);
  const regionTerritoire = t.territoire.regionEffectiveId;
  if (regionId !== undefined && regionId !== null && regionTerritoire !== null && regionId !== regionTerritoire) {
    throw new ErreurMetier(400, "TERRITOIRE_REGION_INCOHERENTE", "La région du projet ne correspond pas à la région du territoire choisi.");
  }
  if (regionId !== undefined && regionId !== null && regionTerritoire === null) {
    throw new ErreurMetier(400, "TERRITOIRE_REGION_INCOHERENTE", "Le territoire choisi n'est rattaché à aucune région : un projet régional ne peut pas s'y placer (rattachez d'abord le territoire).");
  }
  return { regionId: regionId ?? regionTerritoire, commune: t.commune ?? texte.commune ?? null, prefecture: t.prefecture ?? texte.prefecture ?? null };
}

export async function creerProjet(acteur: Acteur, d: DonneesProjet) {
  const code = d.code.trim().toUpperCase();
  try {
    return await prisma.$transaction(async (tx) => {
      // Largeurs : celles du corps, sinon celles de la categorie, sinon les defauts historiques (15 m / 7 m).
      const cat = await largeursDeCategorie(tx, d.categorieCode);
      const empr = d.largeurEmpriseM ?? cat?.largeurEmpriseM ?? 15;
      const chau = d.largeurChausseeM ?? cat?.largeurChausseeM ?? 7;
      if (!(chau > 0 && chau <= empr && empr <= 200)) {
        throw new ErreurMetier(400, "LARGEURS_INCOHERENTES", "La largeur de chaussée doit être positive et au plus égale à la largeur d'emprise (200 m au plus).");
      }
      if (d.regionId != null) {
        const region = await tx.region.findUnique({ where: { id: d.regionId }, select: { id: true } });
        if (!region) throw new ErreurMetier(400, "REGION_INCONNUE", "Région inconnue.");
      }
      const r = await rattacherTerritoire(tx, d.territoireId, d.regionId, d);
      const p = await tx.projetVoirie.create({
        data: {
          code, nom: d.nom.trim(), commune: r.commune, prefecture: r.prefecture, regionId: r.regionId,
          territoireId: d.territoireId, categorieCode: d.categorieCode ?? null,
          description: d.description ?? null, largeurEmpriseM: empr, largeurChausseeM: chau, creeParId: acteur.id,
        },
        include: INCLURE_PROJET,
      });
      await logAuditTransactionnelle(tx, { userId: acteur.id, action: "CREATE", entityType: "ProjetVoirie", entityId: p.id, after: vueProjet(p), ipAddress: acteur.ip });
      return vueProjet(p);
    });
  } catch (e) {
    return erreurUnicite(e, "CODE_DEJA_UTILISE", `Le code « ${code} » est déjà utilisé (y compris par un projet retiré).`);
  }
}

/** Region effective d'un territoire pour la garde de creation (`requireTerritoire`) : `null` si inconnu ou sans region. */
export async function regionDuTerritoire(territoireId: string | undefined): Promise<number | null> {
  if (!territoireId) return null;
  const t = await prisma.territoireVoirie.findFirst({ where: { id: territoireId, deletedAt: null }, select: { regionEffectiveId: true } });
  return t?.regionEffectiveId ?? null;
}

function encoderCurseur(c: { t: string; i: string }): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}
export function decoderCurseur(s: string): { t: Date; i: string } | null {
  try {
    const o = JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as { t?: unknown; i?: unknown };
    if (typeof o.t !== "string" || typeof o.i !== "string" || o.i.length > 64) return null;
    const t = new Date(o.t);
    return Number.isNaN(t.getTime()) ? null : { t, i: o.i };
  } catch { return null; }
}

export async function listerProjets(portee: Portee, f: { q?: string; limite: number; curseur?: { t: Date; i: string }; tousLesJeux: boolean; territoireId?: string }) {
  const and: Prisma.ProjetVoirieWhereInput[] = [{ deletedAt: null }];
  if (portee !== null) and.push({ regionId: { in: [...portee] } });
  // Lot T1 : filtre par territoire ET ses descendants (prefixe du chemin materialise) ; un territoire inconnu ou hors perimetre donne une liste vide.
  if (f.territoireId) {
    const t = await prisma.territoireVoirie.findFirst({ where: { id: f.territoireId, deletedAt: null }, select: { chemin: true } });
    and.push(t ? { territoire: { chemin: { startsWith: t.chemin } } } : { id: { in: [] } });
  }
  if (f.q) {
    and.push({ OR: [
      { nom: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } },
      { commune: { contains: f.q, mode: "insensitive" } }, { prefecture: { contains: f.q, mode: "insensitive" } },
    ] });
  }
  if (f.curseur) and.push({ OR: [{ createdAt: { lt: f.curseur.t } }, { createdAt: f.curseur.t, id: { lt: f.curseur.i } }] });
  const lignes = await prisma.projetVoirie.findMany({ where: { AND: and }, include: INCLURE_PROJET, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: f.limite + 1 });
  const page = lignes.slice(0, f.limite);
  const comptes = page.length
    ? await prisma.jeuDonneesProjet.groupBy({ by: ["projetId", "statut"], where: { projetId: { in: page.map((p) => p.id) }, statut: statutsVisibles(f.tousLesJeux) }, _count: { _all: true } })
    : [];
  const dernier = page[page.length - 1];
  return {
    projets: page.map((p) => {
      const jeux: Record<string, number> = {};
      for (const c of comptes) if (c.projetId === p.id) jeux[c.statut] = c._count._all;
      return { ...vueProjet(p), jeux };
    }),
    curseurSuivant: lignes.length > f.limite && dernier ? encoderCurseur({ t: dernier.createdAt.toISOString(), i: dernier.id }) : null,
  };
}

/** Region d'un projet pour le controle territorial : `[]` si le projet n'existe pas (ou est retire), `[null]` sans region. */
export async function regionsDuProjet(id: string): Promise<(number | null)[]> {
  const p = await prisma.projetVoirie.findFirst({ where: { id, deletedAt: null }, select: { regionId: true } });
  return p ? [p.regionId] : [];
}

async function projetOuErreur(tx: Pick<Tx, "projetVoirie">, id: string) {
  const p = await tx.projetVoirie.findFirst({ where: { id, deletedAt: null }, include: INCLURE_PROJET });
  if (!p) throw introuvable("Projet", "PROJET_INTROUVABLE");
  return p;
}

/** Union des emprises (`resume.bbox`) des jeux autorises. */
function bboxDesJeux(jeux: { resume: unknown }[]): Bbox | null {
  let b: Bbox | null = null;
  for (const j of jeux) {
    const r = (j.resume as { bbox?: unknown } | null)?.bbox;
    if (!Array.isArray(r) || r.length !== 4 || !r.every((x) => typeof x === "number")) continue;
    const [w, s, e, n] = r as Bbox;
    b = b ? [Math.min(b[0], w), Math.min(b[1], s), Math.max(b[2], e), Math.max(b[3], n)] : [w, s, e, n];
  }
  return b;
}

export async function ficheProjet(id: string, tousLesJeux: boolean) {
  const p = await projetOuErreur(prisma, id);
  const jeux = await prisma.jeuDonneesProjet.findMany({ where: { projetId: id, statut: statutsVisibles(tousLesJeux) }, include: INCLURE_JEU, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  // Lot T1 : ancetres du territoire (nation, region, prefecture...) pour la fiche.
  const territoire = p.territoire ? await prisma.territoireVoirie.findUnique({ where: { id: p.territoire.id }, select: { chemin: true } }) : null;
  const ancetres = territoire ? await ancetresDe(prisma, territoire.chemin) : [];
  const vue = vueProjet(p);
  return {
    ...vue,
    territoire: vue.territoire ? { ...vue.territoire, ancetres } : null,
    parametres: { largeurEmpriseM: Number(p.largeurEmpriseM), largeurChausseeM: Number(p.largeurChausseeM), statut: p.statutParametres },
    bbox: bboxDesJeux(jeux.filter((j) => j.statut === "AUTORISE")),
    jeux: jeux.map((j) => vueJeu(j, { sansHistorique: !tousLesJeux })),
  };
}

export interface ModifProjet {
  nom?: string; commune?: string | null; prefecture?: string | null; description?: string | null;
  largeurEmpriseM?: number; largeurChausseeM?: number; statutParametres?: "THEORIQUE" | "VALIDE";
  /** Lot T1 : changement de territoire (sa region effective doit etre celle du projet) et de categorie. */
  territoireId?: string; categorieCode?: string | null;
}

export async function modifierProjet(acteur: Acteur, id: string, m: ModifProjet) {
  if (m.statutParametres === "VALIDE" && acteur.role !== "ADMIN") {
    throw new ErreurMetier(403, "ROLE_INSUFFISANT", "Seul un administrateur peut valider les paramètres de largeur.");
  }
  return prisma.$transaction(async (tx) => {
    const avant = await projetOuErreur(tx, id);
    const empr = m.largeurEmpriseM ?? Number(avant.largeurEmpriseM);
    const chau = m.largeurChausseeM ?? Number(avant.largeurChausseeM);
    if (!(chau > 0 && chau <= empr && empr <= 200)) {
      throw new ErreurMetier(400, "LARGEURS_INCOHERENTES", "La largeur de chaussée doit être positive et au plus égale à la largeur d'emprise (200 m au plus).");
    }
    const largeursChangent = empr !== Number(avant.largeurEmpriseM) || chau !== Number(avant.largeurChausseeM);
    // Toute modification des largeurs remet les parametres a THEORIQUE, sauf validation explicite par un ADMIN dans la meme requete.
    const statut = m.statutParametres ?? (largeursChangent ? "THEORIQUE" : avant.statutParametres);
    // Lot T1 : un changement de territoire ne change jamais la region du projet (le perimetre decide) ; commune et prefecture suivent.
    let rattachement: { commune: string | null; prefecture: string | null } | null = null;
    if (m.territoireId !== undefined && m.territoireId !== avant.territoireId) {
      const t = await territoirePourProjet(tx, m.territoireId);
      if ((t.territoire.regionEffectiveId ?? null) !== avant.regionId) {
        throw new ErreurMetier(400, "TERRITOIRE_REGION_INCOHERENTE", "Le nouveau territoire n'est pas dans la région du projet : la région d'un projet ne change pas par un déplacement de territoire.");
      }
      // Correctifs T1+S1 (m10) : derivees du nouveau territoire ; sinon la valeur envoyee ; sinon NULLE (l'ancienne commune ne survit pas a un
      // deplacement vers un corridor ZONE : rien n'est invente).
      rattachement = { commune: t.commune ?? m.commune ?? null, prefecture: t.prefecture ?? m.prefecture ?? null };
    }
    if (m.categorieCode !== undefined && m.categorieCode !== null) await largeursDeCategorie(tx, m.categorieCode);
    const apres = await tx.projetVoirie.update({
      where: { id },
      data: {
        ...(m.nom !== undefined ? { nom: m.nom.trim() } : {}),
        ...(m.commune !== undefined ? { commune: m.commune } : {}),
        ...(m.prefecture !== undefined ? { prefecture: m.prefecture } : {}),
        ...(m.description !== undefined ? { description: m.description } : {}),
        ...(m.territoireId !== undefined ? { territoireId: m.territoireId } : {}),
        ...(m.categorieCode !== undefined ? { categorieCode: m.categorieCode } : {}),
        ...(rattachement ?? {}),
        largeurEmpriseM: empr, largeurChausseeM: chau, statutParametres: statut,
      },
      include: INCLURE_PROJET,
    });
    await logAuditTransactionnelle(tx, { userId: acteur.id, action: "UPDATE", entityType: "ProjetVoirie", entityId: id, before: vueProjet(avant), after: vueProjet(apres), ipAddress: acteur.ip });
    return vueProjet(apres);
  });
}

export async function retirerProjet(acteur: Acteur, id: string) {
  return prisma.$transaction(async (tx) => {
    const avant = await projetOuErreur(tx, id);
    const apres = await tx.projetVoirie.update({ where: { id }, data: { deletedAt: new Date() } });
    await logAuditTransactionnelle(tx, { userId: acteur.id, action: "DELETE", entityType: "ProjetVoirie", entityId: id, before: vueProjet(avant), after: { ...vueProjet(apres), deletedAt: apres.deletedAt }, ipAddress: acteur.ip });
    return { id, retire: true };
  });
}

// ------------------------------------------------------------------------------------------------
// Concessionnaires
// ------------------------------------------------------------------------------------------------

export async function listerConcessionnaires() {
  const l = await prisma.concessionnaireReseau.findMany({ where: { deletedAt: null }, orderBy: { nom: "asc" } });
  return { concessionnaires: l.map((c) => ({ id: c.id, nom: c.nom, typeReseau: c.typeReseau, typeReseauCode: c.typeReseauCode ?? null, contact: c.contact, createdAt: c.createdAt })) };
}

export async function creerConcessionnaire(acteur: Acteur, d: { nom: string; typeReseau?: Prisma.ConcessionnaireReseauCreateInput["typeReseau"]; typeReseauCode?: string; contact?: string | null }) {
  const nom = d.nom.trim();
  if (!d.typeReseau && !d.typeReseauCode) throw new ErreurMetier(400, "CHAMPS_INVALIDES", "typeReseau (famille) ou typeReseauCode (référentiel TYPE_RESEAU) est requis.");
  try {
    return await prisma.$transaction(async (tx) => {
      const existant = await tx.concessionnaireReseau.findFirst({ where: { nom: { equals: nom, mode: "insensitive" } }, select: { id: true } });
      if (existant) throw new ErreurMetier(409, "CONCESSIONNAIRE_DEJA_CONNU", `Le concessionnaire « ${nom} » existe déjà.`, { concessionnaireId: existant.id });
      // Lot T1 : le code du referentiel donne la famille ; sans code, la famille declaree (repli).
      const type = await resoudreTypeReseau(tx, { code: d.typeReseauCode, famille: d.typeReseau ?? null });
      const c = await tx.concessionnaireReseau.create({ data: { nom, typeReseau: type.famille as Prisma.ConcessionnaireReseauCreateInput["typeReseau"], typeReseauCode: type.code, contact: d.contact ?? null } });
      const vue = { id: c.id, nom: c.nom, typeReseau: c.typeReseau, typeReseauCode: c.typeReseauCode ?? null, contact: c.contact, createdAt: c.createdAt };
      await logAuditTransactionnelle(tx, { userId: acteur.id, action: "CREATE", entityType: "ConcessionnaireReseau", entityId: c.id, after: vue, ipAddress: acteur.ip });
      return vue;
    });
  } catch (e) {
    return erreurUnicite(e, "CONCESSIONNAIRE_DEJA_CONNU", `Le concessionnaire « ${nom} » existe déjà.`);
  }
}

// ------------------------------------------------------------------------------------------------
// Jeux : lecture, retrait, autorisation, rejet
// ------------------------------------------------------------------------------------------------

export async function listerJeux(projetId: string, tousLesJeux: boolean) {
  await projetOuErreur(prisma, projetId);
  const jeux = await prisma.jeuDonneesProjet.findMany({ where: { projetId, statut: statutsVisibles(tousLesJeux) }, include: INCLURE_JEU, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return { jeux: jeux.map((j) => vueJeu(j, { sansHistorique: !tousLesJeux })) };
}

/** Verrou du projet : serialise depots, decisions et retraits d'un meme projet (aucune course sur les index uniques partiels). */
export async function verrouillerProjet(tx: Tx, id: string): Promise<void> {
  // Delais cote base pour TOUTES les requetes de la transaction (statement_timeout) et pour l'attente du verrou (lock_timeout).
  await poserDelais(tx, delaiDepotMs(), delaiVerrouMs());
  let l: { id: string }[];
  try {
    l = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "projets_voirie" WHERE "id" = ${id} AND "deletedAt" IS NULL FOR UPDATE`;
  } catch (e) {
    if (estDelaiDepasse(e)) throw new ErreurMetier(503, "PROJET_OCCUPE", "Le projet est occupe par une autre operation : reessayez dans quelques instants.");
    throw e;
  }
  if (l.length === 0) throw introuvable("Projet", "PROJET_INTROUVABLE");
}

async function jeuOuErreur(tx: Tx, projetId: string, jeuId: string) {
  const j = await tx.jeuDonneesProjet.findFirst({ where: { id: jeuId, projetId } });
  if (!j) throw introuvable("Jeu de données", "JEU_INTROUVABLE");
  return j;
}

export async function retirerJeu(acteur: Acteur, projetId: string, jeuId: string) {
  return prisma.$transaction(async (tx) => {
    await verrouillerProjet(tx, projetId);
    const avant = await jeuOuErreur(tx, projetId, jeuId);
    if (avant.statut === "RETIRE") throw new ErreurMetier(409, "STATUT_INCOMPATIBLE", "Ce jeu est déjà retiré.", { statut: avant.statut });
    // Revue de la vague 1, M1 : retirer le jeu AUTORISE pendant qu'une nouvelle version l'attend ferait disparaitre la reference de la revue
    // des suppressions. Le depot en attente se rejette (ou se retire) d'abord ; les deux gardes (ici et dans `decider`) se cumulent.
    if (avant.statut === "AUTORISE" && avant.role !== "AUTRE") {
      const attente = await tx.jeuDonneesProjet.findFirst({
        // Lot S1 : meme cle de version que l'index (methode d'acquisition comprise pour un reseau de concessionnaire).
        where: { ...filtreCleVersion(avant), statut: { in: ["RECU", "CONTROLE"] }, id: { not: avant.id } }, select: { id: true, version: true },
      });
      if (attente) {
        throw new ErreurMetier(409, "DEPOT_EN_ATTENTE",
          "Une nouvelle version de même rôle et de même concessionnaire attend son autorisation : rejetez-la ou retirez-la d'abord, ou autorisez-la (avec la revue de ses suppressions) ; le jeu autorisé n'est pas retiré en attendant.",
          { jeuId: attente.id, version: attente.version });
      }
    }
    await tx.jeuDonneesProjet.update({ where: { id: jeuId }, data: { statut: "RETIRE", deletedAt: new Date() } });
    await logAuditTransactionnelle(tx, {
      userId: acteur.id, action: "DELETE", entityType: "JeuDonneesProjet", entityId: jeuId,
      before: { statut: avant.statut, version: avant.version, role: avant.role }, after: { statut: "RETIRE" }, ipAddress: acteur.ip,
    });
    const apres = await tx.jeuDonneesProjet.findUniqueOrThrow({ where: { id: jeuId }, include: INCLURE_JEU });
    return { jeu: vueJeu(apres) };
  });
}

export type Decision = "AUTORISE" | "REJETE";

/**
 * Autorise ou rejette un jeu en controle. `justification` : 10 caracteres au moins (verifie par l'appelant ET par la base).
 * Autoriser une nouvelle version passe le jeu AUTORISE de meme cle en REMPLACE (jamais de suppression). Si l'auteur du depot
 * est la personne qui decide, l'audit le note (`memePersonne`) sans bloquer.
 */
export async function decider(acteur: Acteur, projetId: string, jeuId: string, decision: Decision, justification: string) {
  const texte = justification.trim();
  if (texte.length < 10) throw new ErreurMetier(400, "JUSTIFICATION_INVALIDE", "La justification doit comporter 10 caractères au moins.");
  return prisma.$transaction(async (tx) => {
    await verrouillerProjet(tx, projetId);
    const jeu = await jeuOuErreur(tx, projetId, jeuId);
    if (jeu.statut !== "CONTROLE" && jeu.statut !== "RECU") {
      throw new ErreurMetier(409, "STATUT_INCOMPATIBLE", `Seul un jeu en contrôle peut être ${decision === "AUTORISE" ? "autorisé" : "rejeté"} (statut actuel : ${jeu.statut}).`, { statut: jeu.statut });
    }
    let remplaces: string[] = [];
    if (decision === "AUTORISE" && jeu.role !== "AUTRE") {
      const anciens = await tx.jeuDonneesProjet.findMany({
        // Lot S1 : une SECONDE SOURCE (autre methode d'acquisition d'un reseau de concessionnaire) ne remplace pas la premiere : meme cle que l'index.
        where: { ...filtreCleVersion(jeu), statut: "AUTORISE", id: { not: jeuId } }, select: { id: true, resume: true },
      });
      // Lot A1 : les suppressions d'une nouvelle version ne sont JAMAIS appliquees sans revue humaine explicite (409 sinon).
      for (const ancien of anciens) await verifierSuppressionsRevues(tx, { id: jeu.id, resume: jeu.resume }, ancien);
      // Revue de la vague 1, M1 : sans jeu AUTORISE (retire ou remplace depuis le depot), la reference est le jeu que ce depot devait remplacer.
      if (anciens.length === 0) {
        const reference = await jeuDeReferenceSuppressions(tx, jeu);
        if (reference) await verifierSuppressionsRevues(tx, { id: jeu.id, resume: jeu.resume }, reference);
      }
      remplaces = anciens.map((a) => a.id);
      // L'ancien jeu passe REMPLACE AVANT que le nouveau devienne AUTORISE (index unique partiel : un seul AUTORISE par cle).
      if (remplaces.length) await tx.jeuDonneesProjet.updateMany({ where: { id: { in: remplaces } }, data: { statut: "REMPLACE" } });
    }
    const maintenant = new Date();
    await tx.jeuDonneesProjet.update({
      where: { id: jeuId },
      data: { statut: decision, decideParId: acteur.id, decideLe: maintenant, justificationDecision: texte },
    });
    await logAuditTransactionnelle(tx, {
      userId: acteur.id, action: decision === "AUTORISE" ? "VALIDATE" : "REJECT", entityType: "JeuDonneesProjet", entityId: jeuId,
      before: { statut: jeu.statut, version: jeu.version },
      after: { statut: decision, justification: texte, remplaces, memePersonne: jeu.creeParId === acteur.id, version: jeu.version, role: jeu.role, ...marqueAutoValidationAdmin(autoValidationAdmin(acteur.role, acteur.id, [jeu.creeParId])) },
      ipAddress: acteur.ip,
    });
    const apres = await tx.jeuDonneesProjet.findUniqueOrThrow({ where: { id: jeuId }, include: INCLURE_JEU });
    return { jeu: vueJeu(apres), remplaces };
  });
}
