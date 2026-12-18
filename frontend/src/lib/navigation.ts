import type { LucideIcon } from "lucide-react";
import { Bell, FileBarChart, HardHat, Home, Inbox, Landmark, Map as IconeCarte, Radar, Settings, ShieldCheck, Smartphone } from "lucide-react";
import type { Role, User } from "../types";
import { hasModuleAccess, moduleForPath } from "./modules";
import { titre, type CheminGlossaire } from "./glossaire";

/**
 * Navigation de la Console BDRI : CONFIGURATION DECLARATIVE UNIQUE.
 *
 * Chantier « Simplification de la navigation » (docs/ux/PROMPT_MAITRE_SIMPLIFICATION_NAVIGATION.md, sections 4, 6 et 8).
 * Le menu lateral, la barre d'onglets d'espace, le fil d'Ariane, l'accueil du mode terrain et le test d'exhaustivite lisent
 * tous cette configuration. Les pages existantes deviennent des ONGLETS de leur espace : un onglet est un lien vers la route
 * existante, AUCUNE adresse ne change.
 *
 * DROITS : CE FICHIER N'EN INVENTE AUCUN
 *
 * `roles` et `ouvertAuxDelegants` reprennent EXACTEMENT la garde de la route dans `App.tsx` (un test lit App.tsx et compare) ;
 * le module est deduit de l'adresse par `moduleForPath`, comme le fait `ProtectedRoute`. Un onglet n'est donc montre que si la
 * route l'ouvrirait. Masquer un lien n'est jamais une protection : la garde de route reste la seule barriere.
 *
 * MENU ADAPTE AU ROLE (section 6) SANS RIEN CACHER
 *
 * Chaque role a ses espaces « principaux », montres d'emblee. Les autres espaces AUTORISES ne disparaissent pas : ils sont
 * regroupes sous « Autres espaces », a un clic. Retirer du menu un espace dont la route est ouverte reviendrait a cacher une
 * fonction derriere un role sans que la route le fasse (section 13 du cahier) ; le regrouper allege le menu sans rien retirer.
 */

export type IdEspace =
  | "accueil" | "carte" | "patrimoine" | "travaux" | "surveillance" | "a-valider" | "rapports"
  | "alertes" | "terrain" | "administration" | "compte";

/** Ou l'espace se presente : dans le menu, epingle en bas du menu, dans l'en-tete, ou par le bouton « mode terrain ». */
export type Emplacement = "menu" | "bas" | "entete" | "terrain" | "utilisateur";

export interface Onglet {
  /** Route existante de App.tsx (jamais modifiee). */
  to: CheminGlossaire;
  /** Libelle de l'onglet. Par defaut, celui du glossaire. */
  libelle?: string;
  /** Roles de la garde de la route dans App.tsx. Absent : tout compte connecte. */
  roles?: readonly Role[];
  /** La route admet aussi un compte qui porte `peutDeleguerValidation` (App.tsx, `ouvertAuxDelegants`). */
  ouvertAuxDelegants?: boolean;
}

export interface Espace {
  id: IdEspace;
  libelle: string;
  /** La question a laquelle l'espace repond (infobulle du menu). */
  question: string;
  icone: LucideIcon;
  emplacement: Emplacement;
  onglets: readonly Onglet[];
  /** Pas de barre d'onglets (carte plein ecran, ecrans de terrain). */
  sansOnglets?: boolean;
}

const AG: readonly Role[] = ["ADMIN", "GESTIONNAIRE"];
const A: readonly Role[] = ["ADMIN"];

export const ESPACES: readonly Espace[] = [
  {
    id: "accueil", libelle: "Accueil", question: "Où en est le réseau ?", icone: Home, emplacement: "menu",
    onglets: [{ to: "/" }, { to: "/control-tower" }],
  },
  {
    id: "carte", libelle: "Carte", question: "Où est-ce ?", icone: IconeCarte, emplacement: "menu", sansOnglets: true,
    onglets: [{ to: "/geoportail" }],
  },
  {
    id: "patrimoine", libelle: "Patrimoine", question: "Qu'est-ce qu'on possède ?", icone: Landmark, emplacement: "menu",
    onglets: [
      { to: "/troncons" }, { to: "/ouvrages" }, { to: "/points-noirs" }, { to: "/postes" },
      { to: "/portions/gestion" }, { to: "/troncons/audit" },
    ],
  },
  {
    id: "travaux", libelle: "Travaux et budget", question: "Que faut-il faire, avec quel argent ?", icone: HardHat, emplacement: "menu",
    onglets: [
      { to: "/chantiers" }, { to: "/ordres-travaux" }, { to: "/marches" }, { to: "/programmation" }, { to: "/decision" },
      { to: "/programmation/moteur", roles: AG }, { to: "/projets-voirie" },
      // RoadProgress : la carte d'evolution des travaux. Dans l'espace Travaux -- aux cotes
      // des chantiers qu'il visualise -- et non dans Rapports : il se navigue en continu, il
      // ne se consomme pas comme un document. Toute role y a acces : l'agregateur applique
      // les droits par objet, le LECTEUR consulte et projette, il ne prepare pas de scenes.
      { to: "/roadprogress" },
    ],
  },
  {
    id: "surveillance", libelle: "Surveillance", question: "Que se passe-t-il sur la route ?", icone: Radar, emplacement: "menu",
    onglets: [
      { to: "/inspections" }, { to: "/inspections/releve/envoyes" }, { to: "/exploitation/main-courante" }, { to: "/veille" },
      { to: "/exploitation/patrouilles" }, { to: "/exploitation/info-route" }, { to: "/teledetection" },
      { to: "/inspections/missions", roles: AG }, { to: "/inspections/defauts/registre", roles: AG },
    ],
  },
  {
    id: "a-valider", libelle: "À valider", question: "Qu'est-ce qui attend ma décision ?", icone: Inbox, emplacement: "menu",
    onglets: [
      { to: "/inspections/defauts/validation", roles: AG }, { to: "/inspections/mises-a-jour", roles: AG },
      // Route ouverte a tout compte connecte (App.tsx) : pas de filtre de role ici non plus.
      { to: "/portions/validation" },
      { to: "/inspections/a-controler", roles: AG }, { to: "/inspections/conflits", roles: AG }, { to: "/imports", roles: AG },
    ],
  },
  {
    id: "rapports", libelle: "Rapports", question: "Que dois-je présenter ?", icone: FileBarChart, emplacement: "menu",
    onglets: [{ to: "/rapports" }, { to: "/rapports/bailleur" }, { to: "/qualite" }, { to: "/documents" }],
  },
  {
    id: "alertes", libelle: "Alertes", question: "Qu'est-ce qui doit m'alerter ?", icone: Bell, emplacement: "entete", sansOnglets: true,
    onglets: [{ to: "/alertes" }],
  },
  {
    id: "terrain", libelle: "Mode terrain", question: "Que fais-je sur la route ?", icone: Smartphone, emplacement: "terrain", sansOnglets: true,
    onglets: [
      { to: "/terrain" }, { to: "/inspections/terrain" }, { to: "/inspections/terrain/defauts" }, { to: "/inspections/terrain/observations" },
      { to: "/inspections/releve/enregistrer" }, { to: "/inspections/terrain/portions" }, { to: "/inspections/releve" },
    ],
  },
  {
    id: "administration", libelle: "Administration", question: "Qui a accès à quoi, et avec quels réglages ?", icone: Settings, emplacement: "bas",
    onglets: [
      { to: "/utilisateurs", roles: A },
      // AGEROUTE a confie la designation des validateurs a la Direction Technique, qui n'est pas administrateur : le droit est
      // porte par le compte (`peutDeleguerValidation`), comme la garde de route et le serveur (delegations.controller.ts).
      { to: "/gouvernance", roles: A, ouvertAuxDelegants: true },
      { to: "/administration", roles: A },
      { to: "/administration/parametres-collecte", roles: A },
      { to: "/administration/baremes", roles: AG },
      { to: "/inspections/defauts/catalogue", roles: AG },
      { to: "/veille/configuration", roles: AG },
    ],
  },
  {
    id: "compte", libelle: "Mon compte", question: "Mon compte", icone: ShieldCheck, emplacement: "utilisateur", sansOnglets: true,
    onglets: [{ to: "/securite" }],
  },
];

/**
 * Tuiles de l'accueil du mode terrain (`/terrain`). Chaque tuile et chaque acces secondaire est une route existante.
 * « Importer une trace GPS » (`/inspections/releve`) est une action secondaire de « Mes envois » : importer une trace
 * produit un releve, qui rejoint ensuite la liste des envois (choix justifie dans docs/ux/RAPPORT_SIMPLIFICATION.md).
 */
export interface TuileTerrain {
  id: "inspecter" | "roulant" | "portion" | "envois";
  libelle: string;
  description: string;
  to: CheminGlossaire;
  secondaires: readonly { libelle: string; to: CheminGlossaire }[];
}

export const TUILES_TERRAIN: readonly TuileTerrain[] = [
  {
    id: "inspecter", libelle: "Inspecter ici", description: "Inspecter le tronçon où vous êtes.", to: "/inspections/terrain",
    secondaires: [{ libelle: "Relever un défaut", to: "/inspections/terrain/defauts" }, { libelle: "Noter une observation", to: "/inspections/terrain/observations" }],
  },
  { id: "roulant", libelle: "Enregistrer en roulant", description: "Enregistrer la trace et les observations pendant le trajet.", to: "/inspections/releve/enregistrer", secondaires: [] },
  { id: "portion", libelle: "Qualifier ma portion", description: "Qualifier la portion de route sur laquelle vous êtes.", to: "/inspections/terrain/portions", secondaires: [] },
  {
    id: "envois", libelle: "Mes envois", description: "Les relevés envoyés et ce qui attend encore le réseau.", to: "/inspections/releve/envoyes",
    secondaires: [{ libelle: "Importer une trace GPS", to: "/inspections/releve" }],
  },
];

/**
 * Espaces montres d'emblee selon le role (section 6). Les autres espaces autorises vont sous « Autres espaces ».
 * GESTIONNAIRE et ADMIN : tous.
 */
const PRINCIPAUX: Record<Role, readonly IdEspace[]> = {
  LECTEUR: ["accueil", "carte", "patrimoine", "travaux", "rapports"],
  INSPECTEUR: ["carte", "patrimoine", "surveillance"],
  GESTIONNAIRE: ["accueil", "carte", "patrimoine", "travaux", "surveillance", "a-valider", "rapports"],
  ADMIN: ["accueil", "carte", "patrimoine", "travaux", "surveillance", "a-valider", "rapports"],
};

type Utilisateur = Pick<User, "role" | "modulesAutorises" | "peutDeleguerValidation"> | null | undefined;

/** Forme comparable d'un chemin : le routeur ignore la casse et la barre finale. */
function normaliser(chemin: string): string {
  const c = chemin.toLowerCase().replace(/\/{2,}/g, "/");
  return c.length > 1 ? c.replace(/\/+$/, "") : c;
}

/** Vrai si `chemin` est `base` ou une adresse sous `base` (frontiere de segment : /veille ne couvre pas /veilleur). */
export function sousChemin(chemin: string, base: string): boolean {
  const c = normaliser(chemin);
  if (base === "/") return c === "/";
  return c === base || c.startsWith(`${base}/`);
}

/**
 * La route de cet onglet serait-elle ouverte a cet utilisateur ? Meme regle que `ProtectedRoute` : role (ou droit de
 * designer quand la route l'admet), puis module deduit de l'adresse.
 */
export function ongletAutorise(onglet: Onglet, user: Utilisateur): boolean {
  if (!user) return false;
  if (onglet.roles && !onglet.roles.includes(user.role)) {
    if (!(onglet.ouvertAuxDelegants && user.peutDeleguerValidation === true)) return false;
  }
  const module = moduleForPath(onglet.to);
  return !module || hasModuleAccess(user.modulesAutorises, user.role, module);
}

/** Libelle affiche d'un onglet. La liste des releves envoyes s'appelle « Mes envois » pour un agent de terrain. */
export function libelleOnglet(onglet: Onglet, user?: Utilisateur): string {
  if (onglet.to === "/inspections/releve/envoyes" && user?.role === "INSPECTEUR") return "Mes envois";
  return onglet.libelle ?? titre(onglet.to);
}

export function ongletsVisibles(espace: Espace, user: Utilisateur): Onglet[] {
  return espace.onglets.filter((o) => ongletAutorise(o, user));
}

/** Adresse d'entree d'un espace : son premier onglet autorise. */
export function entreeEspace(espace: Espace, user: Utilisateur): string | undefined {
  return ongletsVisibles(espace, user)[0]?.to;
}

/** Espaces dont au moins un onglet est autorise, dans l'ordre de la configuration. Un espace sans onglet autorise n'apparait pas. */
export function espacesVisibles(user: Utilisateur, emplacement?: Emplacement): Espace[] {
  return ESPACES.filter((e) => (!emplacement || e.emplacement === emplacement) && ongletsVisibles(e, user).length > 0);
}

/** Espaces du menu, separes entre ceux montres d'emblee pour ce role et les autres (regroupes, jamais retires). */
export function espacesDuMenu(user: Utilisateur): { principaux: Espace[]; autres: Espace[] } {
  const visibles = espacesVisibles(user, "menu");
  const ids = user ? PRINCIPAUX[user.role] ?? [] : [];
  return {
    principaux: visibles.filter((e) => ids.includes(e.id)),
    autres: visibles.filter((e) => !ids.includes(e.id)),
  };
}

export function tuilesTerrainVisibles(user: Utilisateur): TuileTerrain[] {
  return TUILES_TERRAIN
    .filter((t) => ongletAutorise({ to: t.to }, user))
    .map((t) => ({ ...t, secondaires: t.secondaires.filter((s) => ongletAutorise({ to: s.to }, user)) }));
}

/** Le bouton « Passer en mode terrain » n'est propose que si au moins une tuile est ouverte a l'utilisateur. */
export function modeTerrainDisponible(user: Utilisateur): boolean {
  return tuilesTerrainVisibles(user).length > 0;
}

/**
 * Onglet qui porte cette adresse : celui dont la route est le PLUS LONG prefixe (frontiere de segment), tous espaces
 * confondus. `/inspections` est le prefixe de routes de quatre espaces : sans la regle du plus long prefixe,
 * `/inspections/a-controler` tomberait dans Surveillance. Une fiche (`/inspections/releve/envoyes/:id`, `/projets-voirie/:id`)
 * reste sur l'onglet de sa liste.
 *
 * `/inspections/releve/envoyes` n'est l'onglet que d'un seul espace (Surveillance) : la tuile « Mes envois » du mode terrain
 * y mene sans en etre proprietaire, la reponse est donc toujours la meme.
 */
export function ongletPourChemin(pathname: string): { espace: Espace; onglet: Onglet } | undefined {
  let meilleur: { espace: Espace; onglet: Onglet } | undefined;
  for (const espace of ESPACES) {
    for (const onglet of espace.onglets) {
      if (!sousChemin(pathname, onglet.to)) continue;
      if (!meilleur || onglet.to.length > meilleur.onglet.to.length) meilleur = { espace, onglet };
    }
  }
  return meilleur;
}

/** Espace auquel appartient une adresse (undefined : hors espace, par exemple la connexion). */
export function espacePourChemin(pathname: string): Espace | undefined {
  return ongletPourChemin(pathname)?.espace;
}

/** Toutes les routes atteignables depuis la navigation : onglets de tous les espaces et tuiles du mode terrain. */
export function toutesLesRoutesDeLaNavigation(): string[] {
  const routes = new Set<string>();
  for (const e of ESPACES) for (const o of e.onglets) routes.add(o.to);
  for (const t of TUILES_TERRAIN) {
    routes.add(t.to);
    for (const s of t.secondaires) routes.add(s.to);
  }
  return [...routes];
}
