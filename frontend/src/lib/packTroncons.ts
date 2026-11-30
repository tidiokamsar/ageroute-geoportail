/**
 * Pack geographique du « troncon en direct » (lot G1) sur l'appareil : telechargement, stockage, etat.
 *
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, sections 2 et 3.
 *
 * UNE BASE INDEXEDDB SEPAREE, `bdri-pack-<empreinte du compte>`, version 1. Elle ne touche ni la base des saisies (version 5), ni celle
 * des propositions (version 1) : monter la version de la base de saisie empecherait une application anterieure de l'ouvrir apres un
 * retour arriere (revue du lot F2, M4). Une application anterieure ignore simplement cette base.
 *
 * EN CLAIR, ET SANS CLE. Le pack ne contient que des donnees de REFERENCE officielles (aucune saisie d'agent, aucun constat non
 * valide). Il se lit donc pendant que la session locale est verrouillee : le bandeau « Vous etes sur... » n'a pas besoin du code PIN.
 * Il est cloisonne par compte par son nom, et efface a la deconnexion demandee par l'agent, a l'effacement local et a la
 * reinitialisation du PIN.
 *
 * RIEN DANS localStorage NI DANS UNE URL. Les parametres du telechargement partent en parametres de requete (identifiant de region,
 * identifiant de mission : aucune donnee du pack).
 *
 * UN TELECHARGEMENT NE CASSE JAMAIS UN PACK COMPLET. Les pages sont gardees en memoire et ecrites en UNE transaction a la fin. Une
 * coupure en route laisse le pack precedent intact ; sans pack precedent, ce qui a ete recu est garde et dit INCOMPLET.
 */
import { api } from "./api";
import { compteCourant } from "./compteCourant";
import { nomBasePack } from "../session/compteLocal";
import { construireIndex, type IndexPack } from "../terrainDirect/indexPack";
import { VERSION_PACK_LUE, type EnTetePack, type OuvragePack, type TronconPack } from "../terrainDirect/types";

export const VERSION_BASE_PACK = 1;
const MAGASIN_META = "meta";
const MAGASIN_TRONCONS = "troncons";
const MAGASIN_OUVRAGES = "ouvrages";
const CLE_META = "pack";

/** Au-dela, le pack est dit PERIME : l'etat officiel d'un troncon a pu changer. Il reste utilisable, et c'est dit. */
export const PEREMPTION_MS = 7 * 24 * 3600 * 1000;
/** Tronçons par page demandes au serveur (plafond du contrat : 1 000). */
const LIMITE_PAGE = 1000;
/** Garde-fou : 80 000 troncons au plus par pack (plafond du serveur), donc 80 pages. */
const PAGES_MAX = 100;

export interface DemandePack {
  regionId?: number;
  missionId?: string;
  reseau?: "reference" | "tout";
}

/** Ce qui est garde a cote des troncons : l'en-tete du serveur, la demande, et ce que l'appareil sait de son telechargement. */
export interface MetaPack {
  cle: typeof CLE_META;
  enTete: EnTetePack;
  demande: DemandePack;
  /** Faux : telechargement interrompu, le pack n'a pas tout. */
  complet: boolean;
  troncons: number;
  ouvrages: number;
  ouvragesTronques: boolean;
  /** Octets JSON recus (avant compression), pour dire la taille a l'agent. */
  octets: number;
  telechargeLe: string;
  /** Vrai quand le serveur, interroge depuis, annonce une autre empreinte. */
  perimeServeur: boolean;
  verifieLe: string | null;
}

export type EtatDuPack = "ABSENT" | "INCOMPLET" | "COMPLET" | "PERIME";

export interface ResumePack {
  etat: EtatDuPack;
  troncons: number;
  /** Total annonce par le serveur (pour dire « 412 sur 1 030 » quand le pack est incomplet). */
  tronconsAttendus: number | null;
  ouvrages: number;
  octets: number;
  telechargeLe: string | null;
  empreinte: string | null;
  regions: string[];
  mission: string | null;
  reseau: "reference" | "tout" | null;
  /** Pourquoi le pack est perime : son age, ou une empreinte differente sur le serveur. */
  motifPerime: "AGE" | "SERVEUR" | null;
  demande: DemandePack | null;
}

export const RESUME_ABSENT: ResumePack = {
  etat: "ABSENT", troncons: 0, tronconsAttendus: null, ouvrages: 0, octets: 0, telechargeLe: null, empreinte: null, regions: [], mission: null, reseau: null, motifPerime: null, demande: null,
};

/** L'etat affiche, calcule a partir de ce qui est garde. Pure : `maintenantMs` est injecte. */
export function resumerPack(meta: MetaPack | null, maintenantMs: number): ResumePack {
  if (!meta || meta.enTete.version !== VERSION_PACK_LUE) return RESUME_ABSENT;
  const age = maintenantMs - Date.parse(meta.telechargeLe);
  const motifPerime = meta.perimeServeur ? "SERVEUR" as const : !Number.isFinite(age) || age > PEREMPTION_MS ? "AGE" as const : null;
  return {
    // Incomplet l'emporte sur perime : un pack incomplet peut faire dire « route non referencee » a tort, c'est le plus grave.
    etat: !meta.complet ? "INCOMPLET" : motifPerime ? "PERIME" : "COMPLET",
    troncons: meta.troncons, tronconsAttendus: meta.enTete.totaux.troncons, ouvrages: meta.ouvrages, octets: meta.octets,
    telechargeLe: meta.telechargeLe, empreinte: meta.enTete.empreinte,
    regions: meta.enTete.perimetre.regions.map((r) => r.nom), mission: meta.enTete.perimetre.mission?.code ?? null, reseau: meta.enTete.perimetre.reseau,
    motifPerime: meta.complet ? motifPerime : null, demande: meta.demande,
  };
}

// ---------------------------------------------------------------------------------------------------
// Base
// ---------------------------------------------------------------------------------------------------

function ouvrir(nom: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("INDEXEDDB_INDISPONIBLE")); return; }
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(nom, VERSION_BASE_PACK); } catch (e) { reject(e instanceof Error ? e : new Error("INDEXEDDB_INDISPONIBLE")); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MAGASIN_META)) db.createObjectStore(MAGASIN_META, { keyPath: "cle" });
      if (!db.objectStoreNames.contains(MAGASIN_TRONCONS)) db.createObjectStore(MAGASIN_TRONCONS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(MAGASIN_OUVRAGES)) db.createObjectStore(MAGASIN_OUVRAGES, { keyPath: "id" });
    };
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
    req.onerror = () => reject(req.error ?? new Error("INDEXEDDB_INDISPONIBLE"));
  });
}

function transaction<T>(db: IDBDatabase, magasins: string[], mode: IDBTransactionMode, travail: (tx: IDBTransaction) => () => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try { tx = db.transaction(magasins, mode); } catch (e) { reject(e); return; }
    let lire: (() => T) | null = null;
    tx.oncomplete = () => { try { resolve((lire as () => T)()); } catch (e) { reject(e); } };
    // Un abandon par quota ne declenche ni `oncomplete` ni `onerror` : sans `onabort`, la promesse resterait pendante.
    tx.onerror = () => reject(tx.error ?? new Error("TRANSACTION_ECHOUEE"));
    tx.onabort = () => reject(tx.error ?? new Error("TRANSACTION_ANNULEE"));
    try { lire = travail(tx); } catch (e) { reject(e); try { tx.abort(); } catch { /* deja terminee */ } }
  });
}

/** Le nom de la base du compte COURANT, ou `null` sans compte ouvert : jamais de base « commune ». */
function baseCourante(): string | null {
  const ctx = compteCourant();
  return ctx ? nomBasePack(ctx.empreinte) : null;
}

async function avecBase<T>(nom: string, travail: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await ouvrir(nom);
  try { return await travail(db); } finally { db.close(); }
}

/** Lire l'etat ne doit pas CREER la base : quand le navigateur sait lister ses bases, une base absente est dite absente sans l'ouvrir. */
async function baseExiste(nom: string): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  if (typeof indexedDB.databases !== "function") return true;
  try { return (await indexedDB.databases()).some((d) => d.name === nom); } catch { return true; }
}

async function lireMeta(nom: string): Promise<MetaPack | null> {
  if (!(await baseExiste(nom))) return null;
  return avecBase(nom, (db) => transaction(db, [MAGASIN_META], "readonly", (tx) => {
    const r = tx.objectStore(MAGASIN_META).get(CLE_META);
    return () => (r.result as MetaPack | undefined) ?? null;
  }));
}

// ---------------------------------------------------------------------------------------------------
// Index en memoire
// ---------------------------------------------------------------------------------------------------

let cache: { nom: string; marque: string; index: IndexPack | null } | null = null;
const ecouteurs = new Set<() => void>();

/** S'abonne aux changements du pack (telechargement, suppression) : le bandeau recharge son index. */
export function surChangementPack(rappel: () => void): () => void {
  ecouteurs.add(rappel);
  return () => { ecouteurs.delete(rappel); };
}

function annoncer(): void {
  cache = null;
  for (const e of [...ecouteurs]) { try { e(); } catch { /* un abonne defaillant ne bloque pas les autres */ } }
}

/** Etat du pack du compte courant. Ne leve jamais : sans compte, sans IndexedDB ou base illisible, le pack est ABSENT. */
export async function etatPack(maintenantMs: number = Date.now()): Promise<ResumePack> {
  const nom = baseCourante();
  if (nom === null) return RESUME_ABSENT;
  try { return resumerPack(await lireMeta(nom), maintenantMs); } catch { return RESUME_ABSENT; }
}

export interface PackCharge { index: IndexPack; resume: ResumePack }

/**
 * L'index du pack du compte courant, construit une fois puis garde en memoire tant que le pack ne change pas. `null` : pas de pack
 * (ou pack d'une version inconnue). Ne leve jamais.
 */
export async function chargerIndexPack(maintenantMs: number = Date.now()): Promise<PackCharge | null> {
  const nom = baseCourante();
  if (nom === null) return null;
  try {
    const meta = await lireMeta(nom);
    const resume = resumerPack(meta, maintenantMs);
    if (!meta || resume.etat === "ABSENT") return null;
    const marque = `${meta.enTete.empreinte}|${meta.telechargeLe}|${meta.troncons}`;
    if (cache && cache.nom === nom && cache.marque === marque) return cache.index ? { index: cache.index, resume } : null;
    const { troncons, ouvrages } = await avecBase(nom, (db) => transaction(db, [MAGASIN_TRONCONS, MAGASIN_OUVRAGES], "readonly", (tx) => {
      const t = tx.objectStore(MAGASIN_TRONCONS).getAll();
      const o = tx.objectStore(MAGASIN_OUVRAGES).getAll();
      return () => ({ troncons: t.result as TronconPack[], ouvrages: o.result as OuvragePack[] });
    }));
    const index = construireIndex(meta.enTete, troncons, ouvrages);
    cache = { nom, marque, index };
    return index ? { index, resume } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------
// Telechargement
// ---------------------------------------------------------------------------------------------------

interface PagePack extends EnTetePack {
  page: { limite: number; suivant: string | null };
  troncons: TronconPack[];
  ouvrages: OuvragePack[];
  ouvragesTronques: boolean;
}

export type IssueTelechargement =
  | { ok: true; resume: ResumePack }
  | { ok: false; code: string; message: string; resume: ResumePack };

export interface OptionsTelechargement {
  surProgression?: (recus: number, total: number | null) => void;
  maintenant?: () => number;
}

function parametres(d: DemandePack, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...(d.regionId !== undefined ? { regionId: d.regionId } : {}),
    ...(d.missionId ? { missionId: d.missionId } : {}),
    ...(d.reseau ? { reseau: d.reseau } : {}),
    ...extra,
  };
}

/** La phrase a montrer a l'agent pour un refus du serveur. Les codes sont ceux du contrat (section 2.1). */
export function messageRefusPack(code: string | undefined, statut: number | undefined): string {
  switch (code) {
    case "PERIMETRE_REQUIS": return "Votre compte couvre tout le pays : choisissez une région ou une mission, le pack ne télécharge jamais tout le réseau.";
    case "HORS_PERIMETRE": return "Cette région est hors de votre périmètre.";
    case "INTROUVABLE": return "Cette mission est introuvable, ou elle ne vous est pas attribuée.";
    case "CORRIDOR_INDEFINI": return "Cette mission n'a ni itinéraire ni région : choisissez une région.";
    case "PACK_TROP_GRAND": return "Ce périmètre compte trop de tronçons pour un téléphone : choisissez le réseau classé seul, ou une mission.";
    case "PACK_TROP_LONG": return "Le serveur a mis trop de temps à préparer le pack : réessayez, ou choisissez un périmètre plus petit.";
    default:
      if (statut === 403) return "Votre compte n'a pas le droit de télécharger ce pack (module Inspections et rôle de terrain requis).";
      if (statut === undefined) return "Pas de réponse du serveur : le pack ne peut être téléchargé qu'avec du réseau.";
      return "Le pack n'a pas pu être téléchargé. Réessayez avec du réseau.";
  }
}

function lireErreur(e: unknown): { code?: string; statut?: number } {
  const r = (e as { response?: { status?: number; data?: { code?: string } } })?.response;
  return { code: r?.data?.code, statut: r?.status };
}

async function ecrire(nom: string, meta: MetaPack, troncons: readonly TronconPack[], ouvrages: readonly OuvragePack[]): Promise<void> {
  await avecBase(nom, (db) => transaction(db, [MAGASIN_META, MAGASIN_TRONCONS, MAGASIN_OUVRAGES], "readwrite", (tx) => {
    const t = tx.objectStore(MAGASIN_TRONCONS);
    const o = tx.objectStore(MAGASIN_OUVRAGES);
    t.clear(); o.clear();
    for (const x of troncons) t.put(x);
    for (const x of ouvrages) o.put(x);
    tx.objectStore(MAGASIN_META).put(meta);
    return () => undefined;
  }));
}

/**
 * Telecharge le pack du perimetre demande et le range sur l'appareil. Ne leve jamais : l'issue dit ce qui s'est passe, avec l'etat du
 * pack APRES l'operation.
 *
 * Le compte courant est releve AU DEBUT : si l'agent change de compte pendant le telechargement, rien n'est ecrit (jamais le pack d'un
 * compte dans la base d'un autre).
 */
export async function telechargerPack(demande: DemandePack, options: OptionsTelechargement = {}): Promise<IssueTelechargement> {
  const maintenant = options.maintenant ?? (() => Date.now());
  const nom = baseCourante();
  if (nom === null) return { ok: false, code: "AUCUN_COMPTE", message: "Aucun compte n'est ouvert sur cet appareil.", resume: RESUME_ABSENT };

  const avant = await etatPack(maintenant());
  const troncons: TronconPack[] = [];
  let ouvrages: OuvragePack[] = [];
  let enTete: EnTetePack | null = null;
  let ouvragesTronques = false;
  let octets = 0;
  let echec: { code: string; message: string } | null = null;
  let recommencements = 0;

  try {
    let curseur: string | null = null;
    for (let page = 0; page < PAGES_MAX; page += 1) {
      // `transformResponse` garde le texte brut pour en mesurer la taille exacte, puis l'analyse.
      const reponse: { data: PagePack & { __octets?: number } } = await api.get("/v2/field/pack-troncons", {
        params: parametres(demande, { limite: LIMITE_PAGE, ...(curseur ? { curseur } : {}) }),
        transformResponse: [(brut: unknown) => {
          if (typeof brut !== "string") return brut;
          // Une reponse d'erreur qui n'est pas du JSON (page d'un mandataire) est rendue telle quelle : l'echec est traite plus bas.
          try {
            const objet = JSON.parse(brut) as PagePack & { __octets?: number };
            if (objet && typeof objet === "object") objet.__octets = brut.length;
            return objet;
          } catch { return brut; }
        }],
      });
      const p = reponse.data;
      if (p.version !== VERSION_PACK_LUE) { echec = { code: "VERSION_INCONNUE", message: "Le serveur rend un pack d'un format que cette application ne sait pas lire : mettez l'application à jour." }; break; }
      if (enTete && p.empreinte !== enTete.empreinte) {
        // Le reseau a change pendant le telechargement : les pages deja recues ne vont plus avec les suivantes. On recommence, une fois.
        if (recommencements >= 1) { echec = { code: "PACK_INSTABLE", message: "Le réseau routier change sur le serveur pendant le téléchargement : réessayez dans quelques minutes." }; break; }
        recommencements += 1; troncons.length = 0; ouvrages = []; enTete = null; octets = 0; curseur = null; page = -1;
        continue;
      }
      if (!enTete) {
        enTete = { version: p.version, genereLe: p.genereLe, empreinte: p.empreinte, perimetre: p.perimetre, simplification: p.simplification, totaux: p.totaux };
        ouvrages = p.ouvrages ?? [];
        ouvragesTronques = p.ouvragesTronques === true;
      }
      octets += p.__octets ?? JSON.stringify(p).length;
      troncons.push(...(p.troncons ?? []));
      options.surProgression?.(troncons.length, enTete.totaux.troncons);
      curseur = p.page?.suivant ?? null;
      if (curseur === null) break;
      if (page === PAGES_MAX - 1) echec = { code: "PLAFOND_PAGES", message: "Le pack dépasse la taille que cette application accepte : choisissez un périmètre plus petit." };
    }
  } catch (e) {
    const { code, statut } = lireErreur(e);
    echec = { code: code ?? (statut === undefined ? "HORS_LIGNE" : `HTTP_${statut}`), message: messageRefusPack(code, statut) };
  }

  // Le compte a change pendant le telechargement : rien n'est ecrit.
  if (baseCourante() !== nom) return { ok: false, code: "COMPTE_CHANGE", message: "Le compte a changé pendant le téléchargement : rien n'a été enregistré.", resume: await etatPack(maintenant()) };

  if (echec) {
    // Un pack complet existant n'est JAMAIS remplace par un pack partiel. Sans pack utilisable, ce qui a ete recu est garde, INCOMPLET.
    const gardable = enTete !== null && troncons.length > 0 && (avant.etat === "ABSENT" || avant.etat === "INCOMPLET");
    if (gardable && enTete) {
      try {
        await ecrire(nom, { cle: CLE_META, enTete, demande, complet: false, troncons: troncons.length, ouvrages: ouvrages.length, ouvragesTronques, octets, telechargeLe: new Date(maintenant()).toISOString(), perimeServeur: false, verifieLe: null }, troncons, ouvrages);
        annoncer();
      } catch { /* le stockage refuse : l'etat d'avant demeure, et l'echec est dit ci-dessous */ }
    }
    return { ok: false, ...echec, resume: await etatPack(maintenant()) };
  }
  if (!enTete) return { ok: false, code: "REPONSE_VIDE", message: "Le serveur n'a rien rendu.", resume: avant };

  try {
    await ecrire(nom, {
      cle: CLE_META, enTete, demande, complet: true, troncons: troncons.length, ouvrages: ouvrages.length, ouvragesTronques, octets,
      telechargeLe: new Date(maintenant()).toISOString(), perimeServeur: false, verifieLe: new Date(maintenant()).toISOString(),
    }, troncons, ouvrages);
  } catch (e) {
    const plein = (e as { name?: string })?.name === "QuotaExceededError";
    return {
      ok: false, code: plein ? "STOCKAGE_PLEIN" : "ECRITURE_ECHOUEE",
      message: plein ? "Stockage de l'appareil plein : le pack n'est PAS enregistré. Libérez de la place puis réessayez." : "Le pack n'a pas pu être enregistré sur cet appareil.",
      resume: await etatPack(maintenant()),
    };
  }
  annoncer();
  return { ok: true, resume: await etatPack(maintenant()) };
}

/**
 * Demande au serveur l'empreinte du meme perimetre (en-tete seul) et note si le pack de l'appareil est perime. Sans reseau ou sans
 * pack : ne fait rien. Ne leve jamais.
 */
export async function verifierFraicheurPack(maintenantMs: number = Date.now()): Promise<ResumePack> {
  const nom = baseCourante();
  if (nom === null) return RESUME_ABSENT;
  try {
    const meta = await lireMeta(nom);
    if (!meta || !meta.complet) return resumerPack(meta, maintenantMs);
    const { data } = await api.get<{ empreinte?: string }>("/v2/field/pack-troncons", { params: parametres(meta.demande, { resume: 1 }) });
    if (typeof data?.empreinte !== "string" || baseCourante() !== nom) return resumerPack(meta, maintenantMs);
    const suivante: MetaPack = { ...meta, perimeServeur: data.empreinte !== meta.enTete.empreinte, verifieLe: new Date(maintenantMs).toISOString() };
    await avecBase(nom, (db) => transaction(db, [MAGASIN_META], "readwrite", (tx) => { tx.objectStore(MAGASIN_META).put(suivante); return () => undefined; }));
    if (suivante.perimeServeur !== meta.perimeServeur) annoncer();
    return resumerPack(suivante, maintenantMs);
  } catch {
    return etatPack(maintenantMs);
  }
}

/**
 * Supprime le pack du compte d'EMPREINTE donnee (deconnexion demandee par l'agent). Les autres comptes ne sont pas touches : le nom
 * de la base est derive de l'empreinte, rien n'est supprime « par motif ». Ne leve jamais.
 */
export function supprimerPackDuCompte(empreinte: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let nom: string;
    try { nom = nomBasePack(empreinte); } catch { resolve(false); return; }
    if (typeof indexedDB === "undefined") { resolve(false); return; }
    let req: IDBOpenDBRequest;
    try { req = indexedDB.deleteDatabase(nom); } catch { resolve(false); return; }
    const fin = (ok: boolean) => { annoncer(); resolve(ok); };
    req.onsuccess = () => fin(true);
    req.onerror = () => fin(false);
    // Une connexion ouverte dans un autre onglet retarde la suppression : elle aboutira a sa fermeture, on n'attend pas.
    req.onblocked = () => fin(false);
  });
}

/** Taille lisible : « 36 ko », « 1,2 Mo ». */
export function tailleLisible(octets: number): string {
  if (octets < 1024 * 1024) return `${Math.max(1, Math.round(octets / 1024))} ko`;
  return `${(octets / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}
