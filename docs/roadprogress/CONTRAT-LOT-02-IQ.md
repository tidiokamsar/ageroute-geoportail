# RoadProgress Intelligence : contrat du Lot 2 IQ (dossiers 360)

Écrit APRÈS le code du lot, AVANT toute fusion ou déploiement. Il liste TOUTE route nouvelle et tout
changement de contrat portés par la branche `feat/roadprogress-iq-lot2-dossiers`, avec leurs droits.
Base de départ : `origin/main` `2b13472` (contrat du Lot 1 unification inchangé). Zéro migration,
aucune écriture métier, aucun champ financier servi. Cahier v1.1 §5.4, §6, §11, §13.

## 1. Routes nouvelles (GET uniquement, sous `/api/v2/roadprogress`)

### 1.1 GET `/api/v2/roadprogress/activites/:id` (nouvelle)

Fiche de consultation d'une activité (§6.4) : vue détaillée en LECTURE SEULE avec l'historique de
sa validation. Aucun second formulaire : la décision reste dans le module Chantiers.

Réponse : `activite` (id, sectionId, code, libelle, ordre, debutLe, finLe, source, notes,
statutValidation, auteur, documenteeLe, version), `chantier` (id, intitule, statut, regionId),
`section` (id, debutM, finM, retireLe, troncon) ou null, `validations[]` (id, statutAvant,
statutApres, decideA, decidePar, commentaire, source -- table commune `validations`, ordre
chronologique, plafond 100), `pieces` (`{ disponible: false, raison }` : aucun lien média-activité
dans le schéma, l'absence est dite).

Droits : `requireAuth` + `requireModuleAccess("chantiers")` (la règle de lecture du module des
sections et activités) ; l'activité est retrouvée avec le périmètre régional de SON chantier
(`regionId IN (régions visibles)` et `chantier.deletedAt IS NULL`) -- 404 uniforme hors périmètre,
archivé ou inconnu. Inscrite dans `SANS_GARDE_TERRITORIALE` (`inventaire-acces.test.ts`) avec sa
raison. Test : `roadprogress-dossiers.routes.test.ts`.

### 1.2 GET `/api/v2/roadprogress/ouvrages/:id/ordres-travaux` (nouvelle)

Interventions associées d'un ouvrage (§6.3) : la clé métier `ordres_travaux.ouvrageId`, jamais une
proximité spatiale. Le module Ordres de travaux n'offrait AUCUNE lecture filtrée par ouvrage : c'est
le seul cas du lot où aucune lecture existante ne couvrait le besoin.

Réponse : `ouvrage` (id, nom), `ordres[]` (id, numero, titre, typeIntervention, statut, priorite,
dateEcheance, dateDebutReel, dateFinReelle, createdAt -- plafond 50), `tronque`. AUCUN champ
financier (`coutEstimeGnf`, `coutReelGnf`, `entreprise` ne sont pas lus ; SELECT nommé colonne par
colonne, éprouvé par test).

Droits : `requireAuth` + `requireModuleAccess("ordres-travaux")` ; périmètre du MODULE dans le
`where` (`regionId IN (régions visibles)`) : un OT sans région reste invisible d'un compte régional,
même règle que la liste du module. Ouvrage inconnu ou archivé : 404 uniforme. Inscrite dans
`SANS_GARDE_TERRITORIALE` avec sa raison. Test : `roadprogress-dossiers.routes.test.ts`.

## 2. Extensions de réponses existantes (compatibles, uniquement des ajouts de champs)

| Route | Ajout | Utilité |
|---|---|---|
| GET `/carte/projets/:id` | `projet.updatedAt` (date système du module Chantiers) | Fraîcheur du dossier (§6.1), libellée « mise à jour du module, date système », jamais confondue avec une date métier |
| GET `/carte/projets/:id` | `sectionsRetirees[]` (même forme que `sections`, `retireLe` non null), `comptes.sectionsRetirees`, `tronque.sectionsRetirees` (plafond 100) | §6.1 : liste des sections en vigueur ET retirées avec leur motif de retrait ; jamais dessinées par l'écran |
| GET `/projets/:id/chronologie` | Événements `OBSERVATION` enrichis : `missionId`, `missionCode`, `missionIntitule`, `agent` | Onglet « Inspections et observations » : chaque constat porte sa mission et son auteur ; le détail complet reste servi par le module source |

## 3. Lectures de modules sources réutilisées (AUCUNE route nouvelle pour elles)

| Besoin (§6) | Lecture existante réutilisée | Garde |
|---|---|---|
| Historique des inspections d'un ouvrage (§6.3) | `GET /api/inspections?ouvrageId=` (module Inspections) | `requireAuth` + `requireModuleAccess("inspections")`, règle de la route elle-même ; l'ouvrage consulté vient d'une fiche de projet déjà filtrée régionalement. Nuance documentée : la liste du module ne filtre pas régionalement par ouvrage pour un gestionnaire -- c'est une propriété préexistante du module source, non introduite ici |
| Détail d'une observation (§6.4) | `GET /api/v2/observations/:id` | `requireAuth` + `requireModuleAccess("inspections")` + périmètre d'affectation ET territorial, déjà portés par la route |
| Documents de tronçons liés (§6.1) | inchangé : événements `DOCUMENT` de la chronologie + téléchargement par `GET /api/documents/:id/download` | règle et garde `documents.access` du Lot 3 conservées telles quelles |

## 4. Contrat d'adresse de l'Explorer (`/chantiers/evolution`) -- extensions

| Paramètre | Forme | Portée |
|---|---|---|
| `onglet` | une clé parmi `synthese, sections, activites, ouvrages, mesures, medias, terrain, documents, chronologie, qualite` | Onglet ouvert de la fiche projet. Absent = Synthèse. Clé inconnue = Synthèse. La Synthèse ne s'écrit pas (l'absence du paramètre EST la Synthèse) |
| `activite` | identifiant d'activité | Ouvre la fiche de lecture de l'activité (§6.4). Effacé par tout changement de projet, de section ou d'ouvrage ; le retour conserve `projet`, `section`/`ouvrage`, `onglet` et tous les filtres de données (§5.4) |

Paramètres existants inchangés : `projet`, `section`, `ouvrage`, `region`, `statut`, `activite`,
`etat`, `du`, `au`, `fond`, `axe`, `pk`, `atlas`, `couches`, `opacite`, `classe`, `troncon`,
`prefecture`, `focusLat/focusLon`.

## 5. Ce qui n'est pas branché (décisions documentées)

- **Mesures** : l'onglet existe et dit « non disponible » -- le modèle des relevés quantitatifs
  n'existe pas dans le dépôt (Lot 5). Aucune valeur inventée.
- **Défauts relevés par chantier** : aucune lecture existante ne les liste par chantier ; l'onglet
  Terrain le dit et renvoie au registre du module.
- **Photos des inspections** : comptées dans la fiche ouvrage, consultables depuis le module
  Inspections seulement (aucune lecture média par ouvrage à réutiliser).

## 6. SQL brut nouveau (à passer au banc PostGIS)

Aucun SQL entièrement nouveau. UNE requête existante est réutilisée avec une clause `where`
nouvelle : `lireSections` (`carte.service.ts`) est appelée une deuxième fois par `carteProjet`
avec `s."retireLe" IS NOT NULL` (même fragment `GEOM_SECTION_SQL`, déjà éprouvé 35/35 par le banc
`roadprogress-carte.integration.mts`). Toute autre lecture nouvelle passe par des `findFirst` /
`findMany` Prisma à SELECT nommés.
