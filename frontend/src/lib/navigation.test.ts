import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ESPACES, TUILES_TERRAIN, entreeEspace, espacePourChemin, espacesDuMenu, espacesVisibles, libelleOnglet, modeTerrainDisponible,
  ongletAutorise, ongletPourChemin, ongletsVisibles, toutesLesRoutesDeLaNavigation, tuilesTerrainVisibles,
} from "./navigation";
import { GLOSSAIRE } from "./glossaire";
import { MODULES } from "./modules";
import type { Role } from "../types";

/**
 * Navigation declarative (chantier « Simplification de la navigation »). Ce que ces tests defendent :
 *   - EXHAUSTIVITE : chacune des 48 entrees de l'ancien menu (Sidebar.tsx au base release/vague3-terrain, 45 liens en 6 sections plus 3 liens
 *     d'administration ; le cahier en annoncait 41) reste atteignable depuis la nouvelle navigation ;
 *   - AUCUNE URL CHANGEE : les routes de App.tsx sont celles d'avant, plus `/terrain` et rien d'autre ;
 *   - AUCUN DROIT INVENTE : chaque onglet porte exactement la garde de sa route dans App.tsx (lue dans le fichier) ;
 *   - le filtrage par role ET par module, le regroupement « Autres espaces » sans retrait, l'espace d'une adresse.
 */

const FRONT = path.resolve(__dirname, "../..");
const SOURCE_APP = fs.readFileSync(path.join(FRONT, "src/App.tsx"), "utf8");

/** L'ancien menu, fige tel qu'il etait au depart du chantier (base release/vague3-terrain, frontend/src/components/layout/Sidebar.tsx). */
const ANCIEN_MENU: readonly [string, string][] = [
  ["/", "Tableau de bord"], ["/control-tower", "Control Tower"], ["/geoportail", "Géoportail"], ["/alertes", "Alertes"],
  ["/rapports", "Rapports"], ["/rapports/bailleur", "Rapport bailleur"], ["/decision", "Aide à la décision"],
  ["/administration/baremes", "Barèmes de coût"], ["/qualite", "Qualité des données"],
  ["/troncons", "Tronçons routiers"], ["/troncons/audit", "Audit du référentiel"], ["/ouvrages", "Ouvrages d'art"],
  ["/points-noirs", "Points noirs"], ["/postes", "Péages / Pesages"],
  ["/chantiers", "Chantiers"], ["/projets-voirie", "Projets de voirie"], ["/ordres-travaux", "Ordres de travaux"], ["/marches", "Marchés"],
  ["/programmation", "Programmation"], ["/programmation/moteur", "Moteur de programmation"], ["/inspections", "Inspections"],
  ["/inspections/missions", "Missions terrain"], ["/inspections/defauts/registre", "Registre des défauts"],
  ["/inspections/defauts/validation", "Validation des relevés"], ["/inspections/mises-a-jour", "Mises à jour à valider"],
  ["/inspections/a-controler", "Points à contrôler"], ["/portions/validation", "Validation des portions"],
  ["/inspections/conflits", "Conflits de synchronisation"], ["/inspections/defauts/catalogue", "Catalogue des défauts"], ["/imports", "Lots d'import"],
  ["/inspections/releve/enregistrer", "Enregistrer en roulant"], ["/inspections/releve/envoyes", "Relevés envoyés"],
  ["/inspections/releve", "Relevé en véhicule"], ["/inspections/terrain", "Inspection terrain"], ["/inspections/terrain/defauts", "Défauts terrain"],
  ["/inspections/terrain/portions", "Portions terrain"], ["/portions/gestion", "Gestion des portions"],
  ["/inspections/terrain/observations", "Observations terrain"],
  ["/exploitation/main-courante", "Main courante"], ["/veille", "Cellule de veille"], ["/exploitation/patrouilles", "Patrouilles"],
  ["/exploitation/info-route", "Info Route et bulletin"], ["/teledetection", "Observation de la Terre"],
  ["/veille/configuration", "Configuration de la veille"], ["/documents", "Base documentaire"],
  ["/utilisateurs", "Utilisateurs"], ["/administration", "Paramètres"], ["/gouvernance", "Validateurs"],
];

/** Les `path` de App.tsx au depart du chantier (base release/vague3-terrain), tries. La route `index` (« / ») n'a pas d'attribut `path`. */
const PATHS_AVANT = [
  "administration", "administration/baremes", "alertes", "carte", "chantiers", "control-tower", "decision", "documents",
  "embed/carte", "exploitation/info-route", "exploitation/main-courante", "exploitation/patrouilles", "geoportail", "gouvernance", "imports",
  "inspections", "inspections/a-controler", "inspections/conflits", "inspections/defauts/catalogue", "inspections/defauts/registre",
  "inspections/defauts/validation", "inspections/mises-a-jour", "inspections/missions", "inspections/releve", "inspections/releve/enregistrer",
  "inspections/releve/envoyes", "inspections/releve/envoyes/:id", "inspections/terrain", "inspections/terrain/defauts",
  "inspections/terrain/observations", "inspections/terrain/portions", "login", "marches", "ordres-travaux", "ouvrages", "points-noirs",
  "portions/gestion", "portions/validation", "postes", "programmation", "programmation/moteur", "projets-voirie", "projets-voirie/:id",
  "projets-voirie/:id/echanges", "projets-voirie/echanges", "projets-voirie/parametres", "projets-voirie/tableau-de-bord", "qualite",
  "rapports", "rapports/bailleur", "securite", "teledetection", "troncons", "troncons/audit", "utilisateurs", "veille", "veille/configuration",
];

/** Les `path` de App.tsx aujourd'hui (attributs `path="..."`, sans la barre initiale), tries. */
function pathsActuels(): string[] {
  return [...SOURCE_APP.matchAll(/path="([^"]*)"/g)].map((m) => m[1].replace(/^\//, "")).sort();
}

/** Garde de chaque route protegee, lue dans App.tsx : roles et `ouvertAuxDelegants` du `ProtectedRoute` qui l'englobe. */
function gardesDeApp(): Map<string, { roles: Role[] | null; delegants: boolean }> {
  const gardes = new Map<string, { roles: Role[] | null; delegants: boolean }>();
  const blocs = SOURCE_APP.split(/<Route element=\{<ProtectedRoute/).slice(1);
  for (const bloc of blocs) {
    const entete = bloc.slice(0, bloc.indexOf("/>"));
    const roles = /roles=\{\[([^\]]*)\]\}/.exec(entete)?.[1].match(/"([A-Z]+)"/g)?.map((r) => r.replace(/"/g, "") as Role) ?? null;
    const delegants = /ouvertAuxDelegants/.test(entete);
    for (const ligne of bloc.split("\n")) {
      if (ligne.includes("<Route index")) gardes.set("/", { roles, delegants });
      const p = /<Route path="([^"]*)"/.exec(ligne)?.[1];
      if (p) gardes.set(`/${p}`, { roles, delegants });
    }
  }
  return gardes;
}

const TOUS_MODULES = MODULES.map((m) => m.key);
const utilisateur = (role: Role, modulesAutorises: string[] = TOUS_MODULES, peutDeleguerValidation = false) => ({ role, modulesAutorises, peutDeleguerValidation });
const ids = (es: { id: string }[]) => es.map((e) => e.id);

describe("aucune URL ne change", () => {
  // `administration/parametres-collecte` vient du lot des decisions de collecte (01/12/2026), pas du chantier de navigation : un
  // AJOUT de route, comme `terrain`, aucune URL existante ne change.
  // `chantiers/evolution` : RoadProgress Visualizer, mode Explorer (Lot 2, 16/12/2026), un AJOUT sous le prefixe du module chantiers.
  it("les routes de App.tsx sont celles d'avant le chantier, plus `terrain`, `administration/parametres-collecte` et `chantiers/evolution`", () => {
    expect(pathsActuels()).toEqual([...PATHS_AVANT, "terrain", "administration/parametres-collecte", "chantiers/evolution"].sort());
  });

  it("chaque route de la navigation existe dans App.tsx", () => {
    const routes = new Set(["/", ...pathsActuels().map((p) => `/${p}`)]);
    for (const r of toutesLesRoutesDeLaNavigation()) expect(routes.has(r), r).toBe(true);
  });
});

describe("exhaustivite : chaque entree de l'ancien menu a une destination", () => {
  it("l'ancien menu comptait 48 entrees (45 liens en 6 sections + 3 d'administration), toutes des routes de App.tsx", () => {
    expect(ANCIEN_MENU).toHaveLength(48);
    expect(new Set(ANCIEN_MENU.map(([to]) => to)).size).toBe(48);
    const routes = new Set(["/", ...pathsActuels().map((p) => `/${p}`)]);
    for (const [to] of ANCIEN_MENU) expect(routes.has(to), to).toBe(true);
  });

  it.each(ANCIEN_MENU)("%s (« %s ») est atteignable : menu, onglet, mode terrain, administration ou cloche", (to) => {
    expect(toutesLesRoutesDeLaNavigation()).toContain(to);
  });

  it("chaque entree de l'ancien menu reste visible pour un ADMIN (qui voyait tout l'ancien menu)", () => {
    const admin = utilisateur("ADMIN", []);
    const visibles = new Set([
      ...ESPACES.flatMap((e) => ongletsVisibles(e, admin).map((o) => o.to as string)),
      ...tuilesTerrainVisibles(admin).flatMap((t) => [t.to as string, ...t.secondaires.map((s) => s.to as string)]),
    ]);
    for (const [to] of ANCIEN_MENU) expect(visibles.has(to), to).toBe(true);
  });

  it("une meme route n'est l'onglet que d'un seul espace (la reponse de espacePourChemin est unique)", () => {
    const vues = new Map<string, string>();
    for (const e of ESPACES) for (const o of e.onglets) {
      expect(vues.get(o.to), `${o.to} dans ${vues.get(o.to)} et ${e.id}`).toBeUndefined();
      vues.set(o.to, e.id);
    }
  });

  it("chaque onglet et chaque tuile a son libelle et sa phrase dans le glossaire", () => {
    for (const r of toutesLesRoutesDeLaNavigation()) {
      const g = (GLOSSAIRE as Record<string, { libelle: string; description: string }>)[r];
      expect(g?.libelle, r).toBeTruthy();
      expect(g?.description, r).toBeTruthy();
    }
  });
});

describe("aucun droit invente : chaque onglet porte la garde de sa route dans App.tsx", () => {
  const gardes = gardesDeApp();

  it("App.tsx est bien lu (garde-fou du lecteur : des routes de chaque garde sont trouvees)", () => {
    expect(gardes.get("/troncons")).toEqual({ roles: null, delegants: false });
    expect(gardes.get("/utilisateurs")).toEqual({ roles: ["ADMIN"], delegants: false });
    expect(gardes.get("/gouvernance")).toEqual({ roles: ["ADMIN"], delegants: true });
    expect(gardes.get("/imports")).toEqual({ roles: ["ADMIN", "GESTIONNAIRE"], delegants: false });
    expect(gardes.get("/terrain")).toEqual({ roles: null, delegants: false });
  });

  it.each(ESPACES.flatMap((e) => e.onglets.map((o) => [o.to, o] as const)))("%s", (to, onglet) => {
    const garde = gardes.get(to);
    expect(garde, `${to} absente des routes protegees`).toBeDefined();
    expect(onglet.roles ? [...onglet.roles].sort() : null).toEqual(garde!.roles ? [...garde!.roles].sort() : null);
    expect(onglet.ouvertAuxDelegants === true).toBe(garde!.delegants);
  });

  it("les tuiles du mode terrain menent a des routes ouvertes a tout compte connecte (aucune garde de role a reproduire)", () => {
    for (const t of TUILES_TERRAIN) for (const to of [t.to, ...t.secondaires.map((s) => s.to)]) expect(gardes.get(to)?.roles, to).toBeNull();
  });
});

describe("filtrage par role et par module", () => {
  it("un onglet reserve n'est pas propose a un role exclu ; la garde de module s'ajoute a celle du role", () => {
    const imports = { to: "/imports" as const, roles: ["ADMIN", "GESTIONNAIRE"] as Role[] };
    expect(ongletAutorise(imports, utilisateur("INSPECTEUR"))).toBe(false);
    expect(ongletAutorise(imports, utilisateur("GESTIONNAIRE"))).toBe(true);
    expect(ongletAutorise({ to: "/teledetection" }, utilisateur("GESTIONNAIRE", ["dashboard"]))).toBe(false);
    expect(ongletAutorise({ to: "/teledetection" }, utilisateur("GESTIONNAIRE", ["teledetection"]))).toBe(true);
    expect(ongletAutorise({ to: "/troncons" }, null)).toBe(false);
  });

  it("liste de modules vide : aucun onglet de module (meme regle que le serveur, E2E-EO-3) ; ADMIN reste exempte", () => {
    const vide = utilisateur("GESTIONNAIRE", []);
    const tous = ESPACES.flatMap((e) => ongletsVisibles(e, vide).map((o) => o.to));
    expect(tous).not.toContain("/teledetection");
    expect(tous).not.toContain("/troncons");
    expect(tous).not.toContain("/geoportail");
    expect(ids(espacesVisibles(vide))).not.toContain("carte");
    expect(ESPACES.flatMap((e) => ongletsVisibles(e, utilisateur("ADMIN", [])).map((o) => o.to))).toContain("/teledetection");
  });

  it("un espace dont tous les onglets sont refuses n'apparait pas", () => {
    // Carte n'a qu'un onglet, du module geoportail. (Patrimoine, lui, garde « Gestion des portions », route sans module.)
    expect(ids(espacesVisibles(utilisateur("LECTEUR", ["dashboard"])))).not.toContain("carte");
    expect(ongletsVisibles(ESPACES.find((e) => e.id === "patrimoine")!, utilisateur("LECTEUR", ["dashboard"])).map((o) => o.to)).toEqual(["/portions/gestion"]);
    expect(ids(espacesVisibles(utilisateur("LECTEUR")))).not.toContain("administration");
  });

  it("« Validateurs » : ADMIN ou compte qui porte le droit de designer ; les ecrans reserves a ADMIN restent absents", () => {
    const dt = utilisateur("GESTIONNAIRE", [], true);
    const admin = ESPACES.find((e) => e.id === "administration")!;
    // Le catalogue des defauts suit en plus le module Inspections, que ce compte n'a pas.
    expect(ongletsVisibles(admin, dt).map((o) => o.to)).toEqual(["/gouvernance", "/administration/baremes", "/veille/configuration"]);
    expect(ongletsVisibles(admin, utilisateur("GESTIONNAIRE", ["inspections"], true)).map((o) => o.to)).toContain("/inspections/defauts/catalogue");
    expect(ongletsVisibles(admin, utilisateur("GESTIONNAIRE", [], false)).map((o) => o.to)).not.toContain("/gouvernance");
    expect(ongletsVisibles(admin, utilisateur("LECTEUR", [], true)).map((o) => o.to)).toEqual(["/gouvernance"]);
    expect(ongletsVisibles(admin, utilisateur("ADMIN", [])).map((o) => o.to)).toContain("/gouvernance");
  });

  it.each(["LECTEUR", "INSPECTEUR", "GESTIONNAIRE", "ADMIN"] as Role[])("%s atteint « Portions à valider » (route ouverte a tout compte connecte)", (role) => {
    const espace = ESPACES.find((e) => e.id === "a-valider")!;
    expect(ongletsVisibles(espace, utilisateur(role, [])).map((o) => o.to)).toContain("/portions/validation");
  });

  it("« Envois à réconcilier » : responsables seulement ; « Observations terrain » : tout agent du module Inspections", () => {
    const aValider = ESPACES.find((e) => e.id === "a-valider")!;
    expect(ongletsVisibles(aValider, utilisateur("INSPECTEUR")).map((o) => o.to)).not.toContain("/inspections/conflits");
    expect(ongletsVisibles(aValider, utilisateur("GESTIONNAIRE")).map((o) => o.to)).toContain("/inspections/conflits");
    expect(ongletsVisibles(aValider, utilisateur("GESTIONNAIRE", ["dashboard"])).map((o) => o.to)).not.toContain("/inspections/conflits");
    const inspecter = tuilesTerrainVisibles(utilisateur("INSPECTEUR")).find((t) => t.id === "inspecter")!;
    expect(inspecter.secondaires.map((s) => s.to)).toContain("/inspections/terrain/observations");
    expect(tuilesTerrainVisibles(utilisateur("GESTIONNAIRE", ["dashboard"]))).toEqual([]);
    expect(modeTerrainDisponible(utilisateur("GESTIONNAIRE", ["dashboard"]))).toBe(false);
  });

  it("la liste des releves envoyes s'appelle « Mes envois » pour un agent, « Relevés reçus » pour les autres roles", () => {
    const onglet = { to: "/inspections/releve/envoyes" as const };
    expect(libelleOnglet(onglet, utilisateur("INSPECTEUR"))).toBe("Mes envois");
    expect(libelleOnglet(onglet, utilisateur("GESTIONNAIRE"))).toBe("Relevés reçus");
  });

  it("l'entree d'un espace est son premier onglet autorise", () => {
    const aValider = ESPACES.find((e) => e.id === "a-valider")!;
    expect(entreeEspace(aValider, utilisateur("GESTIONNAIRE"))).toBe("/inspections/defauts/validation");
    expect(entreeEspace(aValider, utilisateur("LECTEUR"))).toBe("/portions/validation");
  });
});

describe("menu adapte au role (section 6), sans rien retirer", () => {
  /**
   * Compte d'entrees visibles d'emblee : bouton du mode terrain + espaces principaux + administration (le bouton « Autres
   * espaces » n'est pas une destination, il est compte a part). Hypothese : le compte a TOUS les modules.
   */
  function compte(user: ReturnType<typeof utilisateur>) {
    const { principaux, autres } = espacesDuMenu(user);
    const visibles = (modeTerrainDisponible(user) ? 1 : 0) + principaux.length + espacesVisibles(user, "bas").length;
    return { visibles, principaux: ids(principaux), autres: ids(autres) };
  }

  it("LECTEUR : Accueil, Carte, Patrimoine, Travaux et budget, Rapports ; Surveillance et À valider regroupes, pas retires", () => {
    const c = compte(utilisateur("LECTEUR"));
    expect(c.principaux).toEqual(["accueil", "carte", "patrimoine", "travaux", "rapports"]);
    expect(c.autres).toEqual(["surveillance", "a-valider"]);
    // Le mode terrain s'ouvre a tout compte du module Inspections, LECTEUR compris (routes sans garde de role).
    expect(c.visibles).toBe(6);
  });

  it("LECTEUR sans le module Inspections (profil de decideur) : 5 entrees", () => {
    const c = compte(utilisateur("LECTEUR", TOUS_MODULES.filter((m) => m !== "inspections")));
    expect(c.visibles).toBe(5);
  });

  it("INSPECTEUR : le mode terrain en premier, puis Carte, Patrimoine, Surveillance", () => {
    const c = compte(utilisateur("INSPECTEUR"));
    expect(c.principaux).toEqual(["carte", "patrimoine", "surveillance"]);
    expect(c.autres).toEqual(["accueil", "travaux", "a-valider", "rapports"]);
    expect(c.visibles).toBe(4);
  });

  it("GESTIONNAIRE : mode terrain, les 7 espaces et l'administration partielle (9 entrees au plus)", () => {
    const c = compte(utilisateur("GESTIONNAIRE"));
    expect(c.principaux).toHaveLength(7);
    expect(c.autres).toEqual([]);
    expect(c.visibles).toBe(9);
  });

  it("ADMIN : tout, 9 entrees", () => {
    const c = compte(utilisateur("ADMIN", []));
    expect(c.principaux).toHaveLength(7);
    expect(c.visibles).toBe(9);
  });
});

describe("espacePourChemin et ongletPourChemin : le plus long prefixe, une seule reponse", () => {
  it.each([
    ["/", "accueil", "/"],
    ["/control-tower", "accueil", "/control-tower"],
    ["/geoportail", "carte", "/geoportail"],
    ["/troncons/audit", "patrimoine", "/troncons/audit"],
    ["/troncons", "patrimoine", "/troncons"],
    ["/programmation/moteur", "travaux", "/programmation/moteur"],
    ["/programmation", "travaux", "/programmation"],
    ["/projets-voirie/0f0e/echanges", "travaux", "/projets-voirie"],
    ["/inspections", "surveillance", "/inspections"],
    ["/inspections/a-controler", "a-valider", "/inspections/a-controler"],
    ["/inspections/defauts/catalogue", "administration", "/inspections/defauts/catalogue"],
    ["/inspections/defauts/registre", "surveillance", "/inspections/defauts/registre"],
    ["/inspections/releve", "terrain", "/inspections/releve"],
    ["/inspections/releve/enregistrer", "terrain", "/inspections/releve/enregistrer"],
    ["/inspections/releve/envoyes", "surveillance", "/inspections/releve/envoyes"],
    ["/inspections/releve/envoyes/11111111-2222-4333-8444-555555555555", "surveillance", "/inspections/releve/envoyes"],
    ["/inspections/terrain/defauts", "terrain", "/inspections/terrain/defauts"],
    ["/veille", "surveillance", "/veille"],
    ["/veille/configuration", "administration", "/veille/configuration"],
    ["/administration", "administration", "/administration"],
    ["/administration/baremes", "administration", "/administration/baremes"],
    ["/alertes", "alertes", "/alertes"],
    ["/terrain", "terrain", "/terrain"],
    ["/securite", "compte", "/securite"],
    ["/Inspections/A-Controler/", "a-valider", "/inspections/a-controler"],
  ])("%s -> %s (%s)", (chemin, espace, onglet) => {
    expect(espacePourChemin(chemin)?.id).toBe(espace);
    expect(ongletPourChemin(chemin)?.onglet.to).toBe(onglet);
  });

  it("une adresse hors espace (connexion, carte publique) ou un faux prefixe n'a pas d'espace", () => {
    expect(espacePourChemin("/login")).toBeUndefined();
    expect(espacePourChemin("/carte")).toBeUndefined();
    expect(espacePourChemin("/veilleur")).toBeUndefined();
  });
});
