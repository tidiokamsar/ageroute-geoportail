/**
 * Glossaire de la Console BDRI : SOURCE UNIQUE des libelles d'ecran et de leur phrase d'explication.
 *
 * Chantier « Simplification de la navigation » (docs/ux/PROMPT_MAITRE_SIMPLIFICATION_NAVIGATION.md, sections 5 et 8).
 * Le menu (`navigation.ts`), les onglets d'espace, le fil d'Ariane, le titre d'en-tete (`handle.title` des routes de
 * `App.tsx`) et l'accueil du mode terrain lisent leurs libelles ICI. Changer un libelle se fait donc a un seul endroit.
 *
 * REGLES
 *  - Un libelle ne change JAMAIS une adresse : les cles sont les chemins de `App.tsx`, inchanges.
 *  - Une phrase dit a quoi sert l'ecran, en une phrase, sans jargon ni anglais. Elle sert de sous-titre et d'infobulle.
 *  - Les termes reglementaires ou contractuels (bailleur, marche, ONR) restent tels quels.
 *  - Le mot « troncon » reste dans les ecrans : seul l'onglet du patrimoine s'appelle « Routes ».
 */

export interface EntreeGlossaire {
  /** Libelle de l'ecran : titre d'en-tete, onglet, fil d'Ariane. */
  libelle: string;
  /** Une phrase : a quoi sert cet ecran. */
  description: string;
}

export const GLOSSAIRE = {
  // ---- Accueil ----
  "/": { libelle: "Vue d'ensemble", description: "Les chiffres clés du réseau routier et l'activité récente, en un coup d'œil." },
  "/control-tower": { libelle: "Synthèse d'exploitation", description: "Ce qui est à traiter dans chaque module, lu sur les données enregistrées, avec son périmètre." },
  // ---- Carte ----
  "/geoportail": { libelle: "Géoportail", description: "La carte du réseau : routes, ouvrages, points noirs, chantiers et relevés, à l'endroit où ils sont." },
  // ---- Patrimoine ----
  "/troncons": { libelle: "Routes", description: "La liste des tronçons routiers, leur état et leur fiche." },
  "/ouvrages": { libelle: "Ouvrages d'art", description: "Les ouvrages d'art du réseau, leur état et leur fiche." },
  "/points-noirs": { libelle: "Points noirs", description: "Les points noirs recensés sur le réseau et leur fiche." },
  "/postes": { libelle: "Péages et pesages", description: "Les postes de péage et de pesage du réseau." },
  "/portions/gestion": { libelle: "Gestion des portions", description: "Découper, fusionner ou requalifier les portions d'un tronçon ; chaque changement part en validation." },
  "/troncons/audit": { libelle: "Audit du référentiel", description: "Les anomalies relevées dans le référentiel des tronçons et les corrections proposées." },
  // ---- Travaux et budget ----
  "/chantiers": { libelle: "Chantiers", description: "Les chantiers en cours et terminés, leur avancement et leurs délais." },
  "/roadprogress": { libelle: "Évolution des travaux", description: "Où en sont les chantiers sur la carte et dans le temps : sections, activités, photos et chronologie, en consultation et en présentation." },
  "/ordres-travaux": { libelle: "Ordres de travaux", description: "Les ordres de travaux émis et leur suivi." },
  "/marches": { libelle: "Marchés", description: "Les marchés de travaux et leur exécution." },
  "/programmation": { libelle: "Programmation", description: "La programmation budgétaire des travaux, par année et par bailleur." },
  "/decision": { libelle: "Priorités d'entretien", description: "Quels tronçons entretenir en premier, avec la justification de chaque rang." },
  "/programmation/moteur": { libelle: "Scénarios budgétaires", description: "Simuler un programme annuel ou pluriannuel sous une enveloppe donnée, ligne par ligne." },
  "/projets-voirie": { libelle: "Projets de voirie", description: "Les projets de voirie et de réseaux des concessionnaires, et leurs échanges avec AGEROUTE." },
  // ---- Surveillance ----
  "/inspections": { libelle: "Inspections", description: "Les inspections réalisées sur le réseau et leurs constats." },
  "/inspections/releve/envoyes": { libelle: "Relevés reçus", description: "Les relevés en roulant envoyés au serveur, avec leur trace et leurs observations." },
  "/exploitation/main-courante": { libelle: "Main courante", description: "Le journal des événements d'exploitation." },
  "/veille": { libelle: "Cellule de veille", description: "Les événements actifs, les astreintes en cours et les patrouilles à faire." },
  "/exploitation/patrouilles": { libelle: "Patrouilles", description: "Les programmes de patrouille et leur exécution." },
  "/exploitation/info-route": { libelle: "Info Route", description: "Les bulletins d'information routière." },
  "/teledetection": { libelle: "Images satellite", description: "Ce que les images satellite laissent voir du réseau, à confirmer sur le terrain." },
  "/inspections/missions": { libelle: "Missions terrain", description: "Les missions confiées aux équipes de terrain et leur avancement." },
  "/inspections/defauts/registre": { libelle: "Registre des défauts", description: "Tous les défauts relevés, validés ou non, et leur traitement." },
  // ---- A valider ----
  "/inspections/defauts/validation": { libelle: "Relevés terrain à valider", description: "Les défauts et observations remontés du terrain qui attendent une décision." },
  "/inspections/mises-a-jour": { libelle: "Mises à jour à valider", description: "Les changements d'état proposés depuis un relevé, à accepter ou à rejeter." },
  "/portions/validation": { libelle: "Portions à valider", description: "Les découpages et requalifications de portions proposés, à accepter ou à rejeter." },
  "/inspections/a-controler": { libelle: "Tronçons à vérifier", description: "Les tronçons à regarder en premier d'après les constats de terrain : une aide au contrôle, pas une décision." },
  "/inspections/conflits": { libelle: "Envois à réconcilier", description: "Les saisies arrivées en conflit avec une version déjà enregistrée : choisir la version à garder." },
  "/imports": { libelle: "Imports de données", description: "Recevoir un lot de données, le contrôler puis l'intégrer." },
  // ---- Rapports ----
  "/rapports": { libelle: "Rapports", description: "L'état du réseau par région, prêt à imprimer." },
  "/rapports/bailleur": { libelle: "Rapport bailleur", description: "Le rapport destiné aux bailleurs de fonds." },
  "/qualite": { libelle: "Qualité des données", description: "Ce qui manque ou se contredit dans les données, pour savoir quoi corriger." },
  "/documents": { libelle: "Base documentaire", description: "Les documents rattachés au patrimoine routier." },
  // ---- Alertes (cloche de l'en-tete) ----
  "/alertes": { libelle: "Alertes", description: "Ouvrages critiques, chantiers en retard et tronçons critiques jamais inspectés." },
  // ---- Mode terrain ----
  "/terrain": { libelle: "Mode terrain", description: "Les quatre gestes du terrain, en gros boutons. Sans réseau, l'inspection, les défauts, les observations, la portion et l'enregistrement en roulant fonctionnent ; vos envois et l'import d'une trace GPS exigent le réseau." },
  "/inspections/terrain": { libelle: "Inspection terrain", description: "Inspecter le tronçon où vous êtes : défauts, observations, photos." },
  "/inspections/terrain/defauts": { libelle: "Défauts terrain", description: "Relever un défaut sur la route, avec sa position et sa photo." },
  "/inspections/terrain/observations": { libelle: "Observations terrain", description: "Noter une observation rapide sur la route, avec sa position." },
  "/inspections/terrain/portions": { libelle: "Portions terrain", description: "Qualifier la portion de route sur laquelle vous êtes." },
  "/inspections/releve/enregistrer": { libelle: "Enregistrer en roulant", description: "Enregistrer la trace du véhicule et ses observations pendant le trajet." },
  "/inspections/releve": { libelle: "Importer une trace GPS", description: "Analyser une trace GPS déjà enregistrée et la rattacher au réseau routier." },
  // ---- Administration ----
  "/utilisateurs": { libelle: "Utilisateurs", description: "Les comptes, leurs rôles et les modules auxquels ils ont accès." },
  "/gouvernance": { libelle: "Validateurs", description: "Désigner les comptes habilités à valider." },
  "/administration": { libelle: "Paramètres", description: "Les paramètres de la plateforme." },
  "/administration/parametres-collecte": { libelle: "Paramètres de collecte", description: "Les seuils de la collecte terrain (espacement des photos, précision GPS, alertes de stockage), modifiés par un administrateur avec justification." },
  "/administration/baremes": { libelle: "Prix unitaires", description: "Les barèmes de coût des travaux (prix unitaires), posés puis approuvés par un autre compte." },
  "/inspections/defauts/catalogue": { libelle: "Catalogue des défauts", description: "La liste des défauts que le terrain peut relever." },
  "/veille/configuration": { libelle: "Configuration de la veille", description: "Le paramétrage de la cellule de veille." },
  // ---- Compte ----
  "/securite": { libelle: "Sécurité du compte", description: "La protection de votre compte." },
} as const satisfies Record<string, EntreeGlossaire>;

export type CheminGlossaire = keyof typeof GLOSSAIRE;

/** Libelle d'un ecran (titre d'en-tete, onglet). */
export function titre(chemin: CheminGlossaire): string {
  return GLOSSAIRE[chemin].libelle;
}

/** Phrase d'explication d'un ecran. */
export function description(chemin: CheminGlossaire): string {
  return GLOSSAIRE[chemin].description;
}

/** Entree du glossaire pour un chemin quelconque (undefined si l'ecran n'y figure pas, par exemple une fiche). */
export function entreeGlossaire(chemin: string): EntreeGlossaire | undefined {
  return (GLOSSAIRE as Record<string, EntreeGlossaire>)[chemin];
}
