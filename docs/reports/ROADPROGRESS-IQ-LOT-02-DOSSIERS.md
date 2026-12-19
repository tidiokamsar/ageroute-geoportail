# ROADPROGRESS INTELLIGENCE -- Lot 2 IQ : Dossiers 360 (rapport)

> Cahier : RoadProgress Intelligence v1.1, §14 « Enrichissement fiches projet/section/ouvrage ; rattachement
> inspections, documents et activités. Fiches consolidées sans doublons ; navigation contextuelle ». Branche :
> `feat/roadprogress-iq-lot2-dossiers`, clone local, base de départ `origin/main` `2b13472` (Lot 1 unification).
> Contrat écrit avec le code : `docs/roadprogress/CONTRAT-LOT-02-IQ.md`.
> **Rien déployé, rien poussé, aucune migration, aucune écriture métier.**

## 1. Décisions prises et justifiées

| Décision | Choix | Justification |
|---|---|---|
| Onglets de la fiche projet | Nouveau composant `Onglets.tsx` (role=tablist, tabindex de déplacement, flèches/Debut/Fin), 10 onglets dont Mesures « non disponible » | Le cahier §6.1 recommande ces onglets ; aucune dépendance nouvelle ; l'état vit dans l'adresse (`?onglet=`), le clavier est premier (§5.9 accessibilité) |
| Panneaux rendus seulement quand actifs | Galerie non montée hors onglet Médias | Un panneau caché mais monté téléchargerait tous les blobs photo ; l'accessibilité et la performance vont dans le même sens |
| Bloc Qualité calculé À L'AFFICHAGE, côté client | `QualiteProjet.tsx` lit `ReponseCarteProjet` + chronologie (une seule requête, clé partagée) | §6.1 : des constats lisibles calculés à la lecture, pas des scores ; tout ce qu'il faut est déjà servi ; une route de plus aurait dupliqué des lectures existantes. Chaque ligne dit sa méthode |
| Fraîcheur : dates métier par source, `updatedAt` dit « date système » | Ajout de `projet.updatedAt` au select de `carteProjet` | Ne jamais présenter une date de mise à jour comme une validation ou un constat (§5.9 « dates ») |
| Sections retirées listées, pas dessinées | Lecture `retireLe IS NOT NULL` dans `carteProjet` (plafond 100, troncature dite) | §6.1 exige la liste des sections en vigueur ET retirées avec leurs motifs ; la suppression logique les conserve, la carte ne doit pas les faire passer pour des travaux en cours |
| Fiche activité = lecture seule + historique `validations` | Nouvelle route `GET /activites/:id` (module `chantiers`, territorial sur le CHANTIER porteur, 404 uniforme) | §6.4 ; aucune lecture existante ne portait l'historique de validation ; le module source est exigé comme pour la décision (même clé que `POST /activites/:id/decision`) ; « pièces rattachées » déclaré non disponible (aucun lien média-activité dans le schéma, constat du Lot 3) |
| Interventions d'un ouvrage par la clé métier `ouvrageId` | Nouvelle route `GET /ouvrages/:id/ordres-travaux` (module `ordres-travaux`, territorial du module, SELECT nommés) | §6.3 ; AUCUNE lecture existante ne filtrait les OT par ouvrage ; la règle « lien métier confirmé, jamais la proximité » est respectée par construction (colonne `ouvrageId`) ; aucun champ financier lu (le modèle des OT en porte : `coutEstimeGnf`, `coutReelGnf`, `entreprise`, éprouvé par test) |
| Inspections d'un ouvrage : réutiliser `GET /api/inspections?ouvrageId=` | Le frontend appelle la route du module source | Consigne : une route RoadProgress nouvelle SEULEMENT si aucune lecture existante ne couvre le besoin -- celle-ci existe (module `inspections`, filtre `ouvrageId`) ; la réutiliser ne contourne aucune garde (elle refait les siennes). La nuance territoriale de cette liste (pas de filtre régional par ouvrage pour un gestionnaire) est une propriété PRÉEXISTANTE du module source, bornée ici par le contexte : l'ouvrage affiché provient d'une fiche de projet déjà filtrée régionalement. Documentée au contrat §3 |
| Détail d'une observation : réutiliser `GET /api/v2/observations/:id` | Idem | Cette lecture porte déjà affectation + territorial + module ; dupliquer serait la troisième implémentation du périmètre des observations (leçon de `/api/search`) |
| Défauts relevés NON agrégés dans la fiche projet | L'onglet Terrain le dit et lie le registre | Aucune lecture existante ne liste les défauts par chantier ; en inventer une règle de rattachement serait contraire au §2.3 du cahier |
| Chronologie : une seule requête pour cinq consommateurs | `useChronologiePartagee` : même clé que la galerie | Galerie, Documents, Chronologie, Terrain et Qualité lisent la même réponse (cache react-query) ; zéro lecture supplémentaire côté serveur |
| Onglet Mesures présent mais « non disponible » | Texte + raison (Lot 5) | Consigne du lot ; proposer des mesures inventées aurait fabriqué des données |

## 2. Ce qui a été développé

### 2.1 Backend (lecture seule, zéro migration) -- commit `52124fb`

- `backend/src/roadprogress/carte.service.ts` : `activiteDetail()` (activité + chantier + section + historique
  `validations`, SELECT nommés), `ordresTravauxOuvrage()` (OT par `ouvrageId`, SELECT nommés sans aucun champ
  financier), `carteProjet()` enrichie (sections retirées via `lireSections` avec `retireLe IS NOT NULL`,
  `updatedAt` du projet) ; `carte.regles.ts` : bornes `sectionsRetirees` (100) et `ordresTravauxParOuvrage` (50).
- `backend/src/api-v2/roadprogress-carte.routes.ts` : `GET /activites/:id`, `GET /ouvrages/:id/ordres-travaux`.
- `backend/src/api-v2/roadprogress.routes.ts` : événements `OBSERVATION` de la chronologie enrichis (mission
  code/intitulé, auteur).
- `backend/src/securite/inventaire-acces.test.ts` : deux entrées `SANS_GARDE_TERRITORIALE` nouvelles avec leur
  raison.

### 2.2 Frontend -- commits `0882936`, `e124ae3`, `1b5cd7f`

- `frontend/src/lib/roadprogressCarte.ts` : types des nouvelles réponses, `ONGLETS_PROJET` / `LIBELLES_ONGLET` /
  `lireOnglet` ; `roadprogressCarteApi.ts` : `useActivite`, `useOrdresTravauxOuvrage`, `useInspectionsOuvrage`,
  `useObservationDetail`, `messageErreurModule` ; `roadprogressApi.ts` : type `EvenementRp` OBSERVATION enrichi.
- `frontend/src/pages/roadprogress/Onglets.tsx` (nouveau) : onglets accessibles, panneaux rendus à l'activation.
- `Fiches.tsx` : `FicheProjet` réorganisée en onglets (Synthèse avec emprise, dernier constat et fraîcheur ;
  Carte et sections avec les retirées ; Activités par section + hors section, chaque activité ouvrant sa fiche ;
  Ouvrages avec la règle rappelée et la mention « jamais présentée comme une association confirmée » ; Mesures
  non disponible ; Médias / Inspections et observations / Documents / Chronologie / Qualité en contenu servi) ;
  `FicheSection` enrichie (contexte patrimonial qualifié « état de la route, pas l'avancement », historique du
  lien, activités cliquables) ; `FicheOuvrage` enrichie (historique des inspections du module source, règles
  explicitées, interventions par `ouvrageId`) ; `FicheActivite` (nouvelle, lecture seule, historique de validation,
  pièces non disponibles, lien module).
- `QualiteProjet.tsx` (nouveau) : complétude bloc par bloc, fraîcheur par type de donnée, conflits (bornes au-delà
  du tracé, portions remplacées, sections retirées), localisation incertaine (motifs servis), données sans date ;
  aucun score, méthode affichée.
- `TerrainProjet.tsx` (nouveau) : observations (statut, date métier, auteur, mission) avec détail relu au module
  source (GPS, précision, méthode de rattachement, historique de validation), missions, renvois vers les écrans
  des modules Inspections / Missions / Défauts.
- `ChronologieOnglet.tsx` (nouveau) : onglet Chronologie (événements datés, sans date groupés à part) et onglet
  Documents (pièces de tronçons liés, règle du Lot 3 conservée, `PieceTroncon` réexporté).
- `ExplorerPage.tsx` : `onglet` et `activite` dans l'adresse ; tout changement de sélection efface `activite` et
  conserve `onglet` et les filtres ; chronologie partagée ; composants branchés.

## 3. Blocs du §6 : couverts / partiels / non couverts

| Bloc | État | Détail et raison |
|---|---|---|
| §6.1 Identification, Localisation, Synthèse physique | **Couvert** | Onglet Synthèse : statut, région, PK déclarés, dates, avancement saisi qualifié, source, inventaire, emprise, dernier constat, fraîcheur ; résumé par état (jamais fusionné) |
| §6.1 Sections | **Couvert** | En vigueur + retirées avec motif ; longueurs et méthodes ; portions homogènes en contexte sur la fiche de section |
| §6.1 Activités | **Couvert** | Par section et hors section, chacune ouvrant sa fiche (dates, auteur, provenance, validation et historique) |
| §6.1 Ouvrages | **Couvert** | Règle de rattachement servie et rappelée ; accès aux inspections et interventions |
| §6.1 Preuves (Médias) | **Couvert (existant repris)** | Galerie du Lot 3 en onglet Médias, reprise telle quelle ; aucune refonte |
| §6.1 Terrain (missions, inspections, observations, défauts) | **Partiel** | Observations + missions couverts ; inspections portées par les ouvrages (onglet Ouvrages) ; DÉFAUTS non agrégés : aucune lecture existante par chantier, absence dite |
| §6.1 Historique | **Couvert (existant repris)** | Onglet Chronologie sur la chronologie existante ; événements sans date groupés à part |
| §6.1 Qualité | **Couvert** | Complétude, fraîcheur, conflits, localisation incertaine, données sans date ; constats, aucun score |
| §6.1 Mesures | **Non couvert, dit** | Modèle des mesures inexistant (Lot 5) ; l'onglet porte la raison |
| §6.2 Fiche section | **Couvert, mesures exclues** | Identité, localisation (méthode, motifs), contexte patrimonial qualifié, activités successives ou simultanées avec auteur et provenance, historique du lien (liée le, retirée le, motif) ; mesures : Lot 5 ; preuves rattachées à la section : aucun lien média-section en base (les médias passent par les observations) |
| §6.3 Fiche ouvrage | **Partiel** | Référencement, résumé patrimonial, lien fiche géoportail (existant), inspections du module source (date, inspecteur, état, défauts, recommandations, GPS), interventions par clé métier ; COMPOSANTS : fiche géoportail (hors périmètre) ; photos des inspections comptées mais consultables seulement dans leur module ; phases : non configurées, dit |
| §6.4 Fiche activité | **Couvert** | Lecture seule, catalogue, dates distinctes (métier / saisie / décision), auteur, provenance, statut + historique, pièces non disponibles dites, lien module |
| §6.4 Fiche inspection/observation | **Partiel** | Observation : détail complet au module source (mission, GPS, précision, méthode de rattachement, validation) ; inspection : affichée dans l'historique de l'ouvrage, SANS fiche individuelle dédiée (la fiche du module reste l'écran de gestion) |
| Navigation contextuelle (§5.4) | **Couvert** | `onglet` et `activite` dans l'adresse ; projet, section, ouvrage, filtres et période déjà conservés par l'adresse |
| Rattachement inspections/documents | **Couvert** | Documents : règle et garde du Lot 3 conservées ; inspections : lecture du module réutilisée |

## 4. Tests réellement exécutés (résultats chiffrés)

| Commande | Résultat |
|---|---|
| `npx tsc -p tsconfig.json --noEmit` (backend) | 0 erreur |
| `npx tsc --noEmit -p .` (frontend) | 0 erreur |
| `npx vitest run` backend : `roadprogress-dossiers.routes.test.ts` (10, nouveau), `roadprogress.routes.test.ts` (48, dont 1 nouveau sur la chronologie), `roadprogress-carte.routes.test.ts` (25), `carte.regles.test.ts` (11), `inventaire-acces.test.ts` (27), `routes-authentifiees.test.ts` (9) | **130 passés, 0 échec** |
| `npx vitest run` frontend : `ExplorerPage.test.tsx` (25, dont 2 axe-core sans violation) | **25 passés, 0 échec** |
| `npx vitest run` frontend : `roadprogressCarte.test.ts` (17), `navigation.test.ts` (150), `GalerieChronologie.test.tsx` (2), `CarteExplorer.test.tsx` (4), `archives.test.ts` (2) | **175 passés, 0 échec** |
| `npx eslint` sur les 11 fichiers frontend touchés | 0 erreur, 0 avertissement |

Ce que les tests nouveaux défendent : module `chantiers` exigé et 404 uniforme sur la fiche d'activité (y compris
chantier archivé) ; module `ordres-travaux` exigé, filtre régional du module dans le `where`, OT sans région
invisible d'un compte régional ; AUCUN champ financier dans les SELECT des deux routes nouvelles ; sections
retirées jamais confondues avec les en vigueur (et jamais inventées) ; historique de validation servi ; onglets
dans l'adresse, pilotables au clavier ; onglet Mesures non disponible avec sa raison ; bloc Qualité sans score ;
événements sans date groupés à part ; refus de module nommé (« module Inspections, absent de vos modules »).

## 5. Non exécuté (et pourquoi)

- Banc PostGIS `roadprogress-carte.integration.mts` : NON rejoué (consigne : pas de longues suites). La seule
  requête SQL touchée réutilise `lireSections` avec une clause `where` nouvelle (`retireLe IS NOT NULL`) : à
  passer au banc avant tout déploiement.
- Suites complètes backend et frontend, E2E (41, 40), `vite build`, essai navigateur réel : non lancés, même
  décision.
- Aucun essai sur données réelles ; aucun essai de contraste (jsdom ne le calcule pas).

## 6. SQL brut nouveau (déclaration explicite)

**Aucun SQL entièrement nouveau.** Une requête existante est réutilisée avec une clause `where` nouvelle :
`lireSections` (`backend/src/roadprogress/carte.service.ts`), appelée une deuxième fois par `carteProjet`
avec `s."retireLe" IS NOT NULL` -- même fragment `GEOM_SECTION_SQL` (déjà éprouvé 35/35 par le banc du
Lot 2 de Codex). Toutes les autres lectures nouvelles sont des `findFirst` / `findMany` Prisma à SELECT nommés.

## 7. Écarts au cahier (assumés et dits)

- §6.1 « Mesures » : onglet non disponible (consigne) ; « mesures disponibles » des activités : non servies, le
  modèle n'existe pas.
- §6.1 Terrain : défauts du module Défauts non agrégés (aucune lecture par chantier) ; recommandations portées
  par les inspections d'ouvrages seulement.
- §6.2 « Preuves » de section : aucun rattachement média-section en base ; les médias restent portés par les
  observations (Lot 3), la fiche ne prétend pas le contraire.
- §6.3 « Composants » et comparaisons temporelles de l'ouvrage : fiche complète du géoportail, hors périmètre de
  ce visualiseur ; §6.3 « phases configurées par type » : inexistantes dans le dépôt, dit.
- §6.4 fiche inspection individuelle : non créée ; l'inspection se lit dans l'historique de l'ouvrage et dans son
  module (pas de second écran de gestion).
- Les sections retirées sont listées mais non dessinées (choix : ne pas faire passer un lien retiré pour des
  travaux en cours) ; l'écran l'explique.

## 8. Risques

- **Nuance territoriale de la liste des inspections** (`GET /api/inspections` ne filtre pas régionalement par
  ouvrage pour un gestionnaire) : l'exposition est bornée aux ouvrages déjà servis par des fiches de projet
  régionalement filtrées, mais si la règle « un compte régional ne reçoit rien hors de ses régions » doit
  s'appliquer à cette liste ELLE-MÊME, le correctif est à faire côté module source. À arbitrer.
- **Banc PostGIS** : la lecture des sections retirées n'a été éprouvée que sur mocks (cf. §5).
- **Volume du bloc Qualité** : les comptes se calculent sur les données déjà servies (aucune requête
  supplémentaire), mais la chronologie reste plafonnée à 200 documents et 2 000 activités : un projet au-delà
  affiche des constats sur la partie servie, troncature dite.
- **Onglets et mode Présenter** : les scènes enregistrées portent la sélection (section/ouvrage) mais pas
  l'onglet ; le mode Présenter reprendra l'adresse telle quelle (comportement inchangé pour lui).

## 9. État

**Rien n'est déployé.** Aucune migration : le déploiement du lot ne changerait pas le compte des migrations.
Production non vérifiable depuis ce dépôt. Les lectures des modules sources réutilisées (`/api/inspections`,
`/api/v2/observations/:id`) sont déjà en production pour leurs propres écrans ; leur consommation par l'Explorer
n'existe que dans cette branche.

## 10. Commits

| Hash | Message |
|---|---|
| `52124fb` | feat(roadprogress): lectures des dossiers 360 (Lot 2 IQ) -- fiche d'activite, ordres de travaux d'un ouvrage, sections retirees |
| `0882936` | feat(roadprogress): socle des dossiers 360 -- types, lectures d'API et onglets accessibles |
| `e124ae3` | feat(roadprogress): fiche projet en onglets, qualite des donnees, terrain, chronologie (Lot 2 IQ) |
| `1b5cd7f` | test(roadprogress): dossiers 360 -- onglets, qualite, fiche d'activite, inspections d'ouvrage |
| (ce rapport) | docs(roadprogress): contrat et rapport du Lot 2 IQ (dossiers 360) |
