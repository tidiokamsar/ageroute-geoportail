import { Router, type Request } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware";
import { requireModuleAccess } from "../middleware/module-access.middleware";
import { regionsVisibles } from "../territoire/territoire.lecture";
import { moduleAutorise, modulesAutorisesDe } from "../lib/access";
import { BORNES, CLASSES_ROUTE, STATUTS_VALIDATION, type FiltreActivites } from "../roadprogress/carte.regles";
import {
  activiteDetail, carteProjet, carteProjets, catalogueActivites, ficheSection, ordresTravauxOuvrage, ouvragesProjet,
  ouvragesReferentiel, referentielCarte,
} from "../roadprogress/carte.service";

/**
 * `/api/v2/roadprogress` : routes de LECTURE de la carte et des fiches (Lot 2, docs/roadprogress/CONTRAT-LOT-02.md ;
 * Lot 1 unification : docs/roadprogress/CONTRAT-LOT-01.md pour les couches de reference).
 *
 * Fichier separe de `roadprogress.routes.ts` (Lot 1) et monte sur le meme prefixe : aucune ecriture ici, aucune donnee propre.
 *
 * DROITS, RECALCULES A CHAQUE REQUETE (contrat, section 5)
 *   - sections, activites, emprises de chantier : module `chantiers`, la regle de lecture de `chantier-sections.routes.ts` ;
 *   - projet et section : perimetre regional du compte, 404 uniforme hors perimetre ;
 *   - provenance « inventaire du reseau national » : module `troncons`, la regle de `reseau-national.routes.ts` ; null sinon ;
 *   - catalogue des activites : tout compte authentifie (referentiel sans donnee sensible) ;
 *   - couches du referentiel (`/carte/referentiel`, `/carte/ouvrages`) : tout compte authentifie -- la regle de lecture DE LEUR
 *     MODULE SOURCE, decision documentee dans `inventaire-acces.test.ts` (lecture du patrimoine ouverte a tout compte connecte) --
 *     avec le PERIMETRE TERRITORIAL en plus (plus strict : un compte regional ne recoit que les troncons et ouvrages de ses
 *     regions). Ce prefixe est inscrit dans DOMAINES_TERRITORIAUX (`inventaire-acces.test.ts`) : toute route nouvelle doit soit
 *     porter une garde territoriale, soit figurer dans la liste des lectures filtrees dans le handler, avec sa raison.
 * Aucun champ financier n'est lu (voir `roadprogress/carte.service.ts`).
 */
export const roadprogressCarteV2Router = Router();

const liste = <T extends readonly [string, ...string[]]>(valeurs: T) =>
  z.union([z.string(), z.array(z.string())]).optional()
    .transform((v) => (v === undefined ? undefined : (Array.isArray(v) ? v : v.split(",")).map((x) => x.trim()).filter(Boolean)))
    .pipe(z.array(z.enum(valeurs)).max(20).optional());

const codesActivite = z.union([z.string(), z.array(z.string())]).optional()
  .transform((v) => (v === undefined ? undefined : (Array.isArray(v) ? v : v.split(",")).map((x) => x.trim()).filter(Boolean)))
  .pipe(z.array(z.string().regex(/^[A-Z0-9_]{1,64}$/)).max(20).optional());

const date = z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional();

const filtreActivitesSchema = z.object({
  activite: codesActivite,
  statutValidation: liste(STATUTS_VALIDATION),
  du: date,
  au: date,
});

function lireFiltre(f: z.infer<typeof filtreActivitesSchema>): FiltreActivites | { erreur: string } {
  const du = f.du ? new Date(f.du) : undefined;
  // Une date seule (AAAA-MM-JJ) comme borne de fin couvre toute la journee.
  const au = f.au ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(f.au) ? `${f.au}T23:59:59.999Z` : f.au) : undefined;
  if (du && au && au < du) return { erreur: "La fin de la période précède son début." };
  return { codes: f.activite, statuts: f.statutValidation, du, au };
}

async function voitInventaire(req: Request) {
  return moduleAutorise(await modulesAutorisesDe(req.user!), "troncons");
}

/**
 * @openapi
 * /api/v2/roadprogress/catalogue-activites:
 *   get:
 *     summary: Catalogue des activites de travaux (legende et filtres)
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/catalogue-activites", requireAuth, async (_req, res, next) => {
  try {
    res.json({ activites: await catalogueActivites() });
  } catch (err) { next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/carte/projets:
 *   get:
 *     summary: Chantiers a dessiner, avec leur emprise derivee et le resume de leurs activites par etat
 *     description: >
 *       Emprise = geometrie du chantier si posee, sinon reunion des geometries de ses sections en vigueur. Un chantier sans
 *       emprise n'est jamais place : il est servi avec geometrie nulle et compte dans nonLocalises. Borne a 500.
 *       Filtres de categorie (`classe`) et de troncon : le chantier y repond quand son troncon principal ou le troncon d'une
 *       de ses sections en vigueur y satisfait -- la regle servie pour ses ouvrages, qui n'est pas une emprise.
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/carte/projets", requireAuth, requireModuleAccess("chantiers"), async (req, res, next) => {
  try {
    const q = filtreActivitesSchema.extend({
      regionId: z.coerce.number().int().positive().optional(),
      statut: liste(["PLANIFIE", "EN_COURS", "SUSPENDU", "TERMINE"] as const),
      classe: liste(CLASSES_ROUTE),
      troncon: z.string().min(1).max(64).optional(),
      zoom: z.coerce.number().min(1).max(22).optional(),
      limite: z.coerce.number().int().min(1).max(BORNES.projetsMax).optional(),
    }).strict().parse(req.query);
    const filtre = lireFiltre(q);
    if ("erreur" in filtre) return res.status(422).json({ message: filtre.erreur });
    const r = await carteProjets({
      regions: await regionsVisibles(req.user!),
      regionId: q.regionId,
      statuts: q.statut,
      classes: q.classe,
      tronconId: q.troncon,
      filtre,
      zoom: q.zoom,
      limite: q.limite,
    });
    return res.json({
      ...r,
      note: "Un chantier sans emprise (ni géométrie propre, ni section localisable) n'est pas placé sur la carte : il est listé à part.",
    });
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/carte/projets/{id}:
 *   get:
 *     summary: Carte d'un projet, ses sections (geometrie derivee, methode) et leurs activites par etat
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/carte/projets/:id", requireAuth, requireModuleAccess("chantiers"), async (req, res, next) => {
  try {
    const id = z.string().min(1).max(64).parse(req.params.id);
    const q = filtreActivitesSchema.extend({ zoom: z.coerce.number().min(1).max(22).optional() }).strict().parse(req.query);
    const filtre = lireFiltre(q);
    if ("erreur" in filtre) return res.status(422).json({ message: filtre.erreur });
    const r = await carteProjet({ id, regions: await regionsVisibles(req.user!), filtre, voitInventaire: await voitInventaire(req), zoom: q.zoom });
    if (!r) return res.status(404).json({ message: "Projet introuvable" });
    return res.json(r);
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/carte/projets/{id}/ouvrages:
 *   get:
 *     summary: Ouvrages rattaches aux troncons du projet (regle servie avec la reponse)
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/carte/projets/:id/ouvrages", requireAuth, requireModuleAccess("chantiers"), async (req, res, next) => {
  try {
    const id = z.string().min(1).max(64).parse(req.params.id);
    const r = await ouvragesProjet({ id, regions: await regionsVisibles(req.user!) });
    if (!r) return res.status(404).json({ message: "Projet introuvable" });
    return res.json(r);
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/sections/{id}:
 *   get:
 *     summary: Fiche de consultation d'une section de travaux (lecture seule)
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/sections/:id", requireAuth, requireModuleAccess("chantiers"), async (req, res, next) => {
  try {
    const id = z.string().min(1).max(64).parse(req.params.id);
    const r = await ficheSection({ id, regions: await regionsVisibles(req.user!), voitInventaire: await voitInventaire(req) });
    if (!r) return res.status(404).json({ message: "Section introuvable" });
    return res.json(r);
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/activites/{id}:
 *   get:
 *     summary: Fiche de consultation d'une activite (lecture seule) avec l'historique de sa validation
 *     description: >
 *       Vue detaillee d'un enregistrement ActiviteChantier (§6.4) : catalogue, dates metier, auteur, provenance,
 *       statut de validation et son historique (validations). Ce n'est pas un formulaire de gestion : toute
 *       modification passe par le module Chantiers. L'activite est retrouvee avec le perimetre regional de SON
 *       chantier (404 uniforme hors perimetre, meme reponse qu'un identifiant inconnu).
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/activites/:id", requireAuth, requireModuleAccess("chantiers"), async (req, res, next) => {
  try {
    const id = z.string().min(1).max(64).parse(req.params.id);
    const r = await activiteDetail({ id, regions: await regionsVisibles(req.user!) });
    if (!r) return res.status(404).json({ message: "Activité introuvable" });
    return res.json(r);
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/ouvrages/{id}/ordres-travaux:
 *   get:
 *     summary: Ordres de travaux rattaches a un ouvrage par la cle metier ouvrageId (§6.3)
 *     description: >
 *       Interventions associees d'un ouvrage : le lien confirme `ordres_travaux.ouvrageId` du module source, jamais
 *       une proximite spatiale. Le module `ordres-travaux` est exige (regle de sa propre route) et le perimetre
 *       territorial DU MODULE s'applique : un OT sans region est invisible d'un compte regional. Aucun champ
 *       financier n'est servi. 404 uniforme si l'ouvrage est inconnu ou archive.
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/ouvrages/:id/ordres-travaux", requireAuth, requireModuleAccess("ordres-travaux"), async (req, res, next) => {
  try {
    const id = z.string().min(1).max(64).parse(req.params.id);
    const r = await ordresTravauxOuvrage({ id, regions: await regionsVisibles(req.user!) });
    if (!r) return res.status(404).json({ message: "Ouvrage introuvable" });
    return res.json(r);
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/carte/referentiel:
 *   get:
 *     summary: Couche du referentiel routier (troncons par classe RN, RR, RU, PISTE, NON_CLASSEE), perimetre regional applique
 *     description: >
 *       Lecture du patrimoine (regle du module source Troncons : ouverte a tout compte connecte) AVEC le perimetre
 *       territorial : un compte regional ne recoit que les troncons de ses regions. Un troncon sans trace est compte
 *       (sansTrace) mais jamais place. Provenance et date de reference (max des mises a jour du perimetre filtre) servies
 *       avec la couche (RP-F-005) ; liste des prefectures visibles pour le filtre du meme nom (RP-F-002). Borne a 2500.
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/carte/referentiel", requireAuth, async (req, res, next) => {
  try {
    const q = z.object({
      regionId: z.coerce.number().int().positive().optional(),
      classe: liste(CLASSES_ROUTE),
      prefecture: z.string().min(1).max(120).optional(),
      zoom: z.coerce.number().min(1).max(22).optional(),
      limite: z.coerce.number().int().min(1).max(BORNES.referentielMax).optional(),
    }).strict().parse(req.query);
    const r = await referentielCarte({
      regions: await regionsVisibles(req.user!),
      regionId: q.regionId,
      classes: q.classe,
      prefecture: q.prefecture,
      zoom: q.zoom,
      limite: q.limite,
    });
    return res.json(r);
  } catch (err) { return next(err); }
});

/**
 * @openapi
 * /api/v2/roadprogress/carte/ouvrages:
 *   get:
 *     summary: Couche des ouvrages du patrimoine (actifs ponctuels et lineaires), perimetre regional applique
 *     description: >
 *       Meme regle de droits que /carte/referentiel. Un ouvrage sans geometrie (ni point, ni ligne) est compte
 *       (sansLocalisation) mais jamais place. Provenance et date de reference servies avec la couche (RP-F-005). Borne a 1500.
 *     tags: [Roadprogress v2]
 */
roadprogressCarteV2Router.get("/carte/ouvrages", requireAuth, async (req, res, next) => {
  try {
    const q = z.object({
      regionId: z.coerce.number().int().positive().optional(),
      zoom: z.coerce.number().min(1).max(22).optional(),
      limite: z.coerce.number().int().min(1).max(BORNES.ouvragesReferentielMax).optional(),
    }).strict().parse(req.query);
    const r = await ouvragesReferentiel({
      regions: await regionsVisibles(req.user!),
      regionId: q.regionId,
      zoom: q.zoom,
      limite: q.limite,
    });
    return res.json(r);
  } catch (err) { return next(err); }
});
