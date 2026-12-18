# ROADPROGRESS INTELLIGENCE — Lot 1 : Unification

> Cahier : RoadProgress Intelligence V1.1 (18/12/2026), §14 « Carte multi-catégories, filtres, couches et navigation
> nationale-régionale-projet ». Branche : `feat/roadprogress-iq-lot1-unification`, clone local, base de départ
> `a1cf894` (Lot 0). **Rien déployé, rien poussé, aucune migration, aucune écriture métier.**
> Contrat écrit avant la documentation : `docs/roadprogress/CONTRAT-LOT-01.md`.

## 0. Fusion de `origin/main` 3510249 (priorité du coordinateur, faite en cours de lot)

Pendant le lot, `origin/main` est passée de `d1273ca` à `3510249` : Codex y a livré les lots 3 à 6 du visualiseur
(galerie de photos et notes audio, documents de tronçons, chronologie interactive avec frise et lecture,
présentations plein écran avec scènes, export PDF avec journal et empreinte, parcours RN, recette), **déjà déployé
en production le 18/12 à 08 h 52**. Fusion faite par un `git merge origin/main` (pas de rebase, pas de stash), après
commit local du travail en cours (`wip(lot1):`).

### Conflits rencontrés et résolution

Deux fichiers en conflit, tous deux côté agrégateur :

| Fichier | Conflit | Résolution |
|---|---|---|
| `backend/src/api-v2/roadprogress.routes.ts` | 11 hunk : comptages de la fiche projet, commentaire de périmètre, `dansFenetre`, boucles observations/photos de la chronologie, bloc missions/documents, `where` de la liste des présentations, `presentationVisible`, ancrage de la modification | Côté `origin/main` conservé INTÉGRALEMENT partout où il couvre nos correctifs (souvent plus strict) ; une seule accolade de boucle rétablie ; nos commentaires d'historique reportés sur les helpers de Codex ; `perimetreAncrage` (notre version) supprimé comme contrôle redondant |
| `backend/src/api-v2/roadprogress.routes.test.ts` | mock Prisma de `presentation` (nous : enregistrement des `where` ; Codex : mock comportemental `presentationSiVisible`) | Mock comportemental de Codex conservé, `mediaDefaut` (nécessaire au correctif du portefeuille) gardé ; nos deux tests structurels des présentations supprimés car couverts par le test comportemental de Codex (« un responsable régional ne lit, ne crée et ne modifie pas d'ancrage hors de sa région ») ; un seul test nouveau conservé pour le cas absent de chez Codex : le FIGAGE d'une présentation ancrée hors région rend 404 et n'écrit aucune version |

Les fichiers `roadprogress-carte.*`, `carte.regles.ts`, `carte.service.ts` et `inventaire-acces.test.ts` n'ont PAS
été touchés par Codex entre `d1273ca` et `3510249` (vérifié par `git diff d1273ca origin/main --stat`) : la fusion y
a été triviale.

### État des quatre points du correctif `3eb8b10` après fusion

| Point | État dans le fichier fusionné | Preuve |
|---|---|---|
| (a) fiche `/projets/:id` et chronologie : observations, photos et missions exigeaient le module `inspections` | **Déjà couvert par Codex, plus strict** : la fiche porte `inspections ? ... : null` (lignes 328 à 340) et ajoute le filtre `filtreRegion` au comptage des missions ; la chronologie porte `voitMissions = moduleAutorise(modules, "inspections")` (ligne 408) sur observations, photos et missions | `roadprogress.routes.test.ts` : « n'interroge ni les observations, ni les médias, ni les documents sans les modules sources » |
| (b) ancrage des présentations filtré par région (création, modification, liste, lecture, figage) | **Déjà couvert par Codex, légèrement plus strict** : `filtrePresentationsVisibles` (ligne 943) applique le périmètre par rôle ET la région du chantier d'ancrage, avec `deletedAt: null` sur le chantier, sur la liste (ligne 966) comme sur l'accès direct par identifiant (`presentationVisible`, ligne 945) ; le figage résout le libellé avec `filtreRegion` (ligne ~1336). Notre `perimetreAncrage` a été SUPPRIMÉ : un seul contrôle, avec son test | Tests comportementaux Codex + notre test du figage hors région (404, aucune version écrite) |
| (c) portefeuille : photos comptées dans le périmètre de leur route, zéro hors module | **Conservé par notre correctif** (Codex n'avait pas touché ces lignes) : lignes 150 à 166, `perimetreObservations` / `perimetreDefauts` / module `ordres-travaux`, hors module le comptage vaut 0 et la méthode le dit | `roadprogress.routes.test.ts` « GET /portefeuille » (mocks `mediaDefaut` conservés) |
| (d) `?debut=` sans `fin` renvoyait aussi l'antérieur | **Déjà couvert par Codex, sémantique identique** : `dansFenetre = d !== null && (debut === undefined || d >= debut) && (fin === undefined || d <= fin)` (ligne 422) ; chaque borne s'applique seule et un événement sans AUCUNE date n'entre jamais dans une fenêtre | `roadprogress.routes.test.ts` « applique même une borne finale seule… » |

Aucun contrôle redondant conservé : (a), (b), (d) en version Codex ; (c) en version `3eb8b10`.

### Réutilisé de Codex (rien refait)

Galerie et notes audio, chronologie interactive, présentations et scènes, export PDF journalisé, parcours RN
(« Inclure les RN sans chantier », `/api/v2/reseau-national/sections`, module `troncons`), recherche transversale,
atlas, `vueInitiale`/`onVueChange` de la carte. La couche « référentiel routier » du Lot 1 est COMPLÉMENTAIRE du
parcours RN : l'inventaire national sert les sections par route du fichier source (module `troncons`) ; la couche du
Lot 1 sert les tronçons du référentiel, toutes classes, périmètre territorial appliqué. Les deux se superposent.

Conséquence sur la garde structurelle : les routes nouvelles de Codex (`GET /recherche`, `POST /projets/:id/export-pdf`)
tombent dans le domaine territorial créé par ce lot ; leurs périmètres étant appliqués dans le handler (vérifié ligne
à ligne), elles sont inscrites dans `SANS_GARDE_TERRITORIALE` avec leur raison, et l'export PDF dans la liste des
écritures ouvertes documentées. L'exception `GET /api/documents` devenue périmée (Codex a posé la garde module) est
retirée. Un correctif du Lot 0 a été retrouvé et conservé tel quel par la fusion : l'onglet `EspaceOnglets`
(`d064846`) ; la suite `EspaceOnglets` reste verte (20 tests).

## 1. Décisions prises et justifiées

| Décision | Choix | Justification |
|---|---|---|
| Couches du référentiel sous `/api/v2/roadprogress` | Deux routes GET nouvelles (`/carte/referentiel`, `/carte/ouvrages`) au lieu de réutiliser `GET /api/troncons` et `/api/ouvrages/geo` | Ces lectures ouvertes existantes n'appliquent PAS le périmètre territorial (décision documentée « lecture ouverte du patrimoine ») ; la règle du Lot 1 exige qu'un compte régional ne reçoive ni objet ni total hors de ses régions. Les nouvelles routes reprennent la règle de lecture du module source (ouverte à tout compte connecté) et y ajoutent le périmètre : plus strict, jamais plus laxiste |
| Droits des couches : `requireAuth` seule | Pas de `requireModuleAccess("troncons")` | C'est la règle de lecture DU MODULE SOURCE : la liste des tronçons est ouverte à tout compte connecté (entrée `SANS_MODULE` de `inventaire-acces.test.ts`). Exiger le module `troncons` serait PLUS strict que le module lui-même, et casserait l'usage existant (sélecteurs, cartes). La provenance « inventaire » du réseau national, elle, reste derrière le module `troncons` (règle du Lot 2, inchangée) |
| Classes servies = classes réelles | `RN, RR, RU, PISTE, NON_CLASSEE` ; pas de classe « RP » | L'enum `ClasseRoute` du schéma ne porte pas de RP : les routes préfectorales sont RR. Le panneau l'explique ; aucune classe n'est traduite dans une autre |
| Filtre catégorie sur les chantiers | `classe` répond par tronçon principal OU tronçon d'une section en vigueur | Exactement la règle déjà servie pour les ouvrages d'un projet (`METHODE_OUVRAGES`) : rattachement documenté, pas une emprise ; étendre la règle existante plutôt qu'en inventer une seconde |
| Préfecture | Filtre et liste DISTINCTES limitées au périmètre du compte, ne s'applique qu'à la couche référentiel | `troncons.prefecture` est une saisie libre ; les chantiers ne portent pas de préfecture. Dire ce que le dépôt porte, ne rien simuler (RP-F-002) |
| Voirie locale (RU) | Réutilisation stricte de `VoirieLocaleLayer` et de `/api/voirie-locale/geo` (authentifié), une seule extension : multiplicateur d'opacité | Consigne : réutiliser ce qui applique déjà les droits. La couche reste grise, bornée par emprise, refusée sous le zoom 12 côté client ET côté serveur ; l'opacité est un multiplicateur, jamais un remplacement du registre |
| Voirie locale désactivée par défaut | `couches` absent = voirie éteinte | 262 656 objets : la couche ne se charge qu'à la demande, par emprise, à partir du zoom 12 |
| Ordre des couches | Fixe (voirie, référentiel, travaux, ouvrages) et AFFICHÉ, non réordonnable | RP-F-004 (P1) est couvert pour activation et transparence ; l'ordonnancement libre n'apporte rien de sûr aujourd'hui (les couches de contexte doivent rester sous les travaux) : écart assumé et affiché |
| Couches de référence non cliquables | `interactive: false`, consultation par les listes/fiches | Le premier plan doit rester aux chantiers et sections ; la fiche d'un tronçon vit dans le géoportail (lien existant), pas dans ce visualiseur. Un ouvrage du référentiel, lui, est cliquable et ouvre la même fiche de consultation que dans un projet |
| RP-F-009 | Couche réseaux/conflits NON branchée | Voir contrat §5 et section 4 ci-dessous |
| Zéro migration | Aucune | Toutes les données lues existent ; aucune nécessité démontrée |

## 2. Ce qui a été développé

### 2.1 Backend (lecture seule, zéro migration)

- `backend/src/roadprogress/carte.regles.ts` : `CLASSES_ROUTE`, `LIBELLES_CLASSE`, bornes des couches
  (`referentielMax` 2500, `ouvragesReferentielMax` 1500).
- `backend/src/roadprogress/carte.service.ts` : `referentielCarte()` (tronçons par classe, total, sansTrace, date de
  référence = max des `updatedAt` du périmètre filtré, préfectures DISTINCTES du périmètre), `ouvragesReferentiel()`
  (ponctuels + linéaires, sansLocalisation), filtre `toucheTroncon()` (tronçon principal ou section en vigueur) pour
  `classe`/`tronconId` de `carteProjets`. Aucun champ financier : `coutRehabEstime` et `observations` des tronçons
  non lus ; SELECT nommés colonne par colonne.
- `backend/src/api-v2/roadprogress-carte.routes.ts` : `GET /carte/referentiel`, `GET /carte/ouvrages`,
  `classe`+`troncon` sur `GET /carte/projets`, `regionId` sur les deux couches ; commentaires de droits mis à jour.
- `backend/src/securite/inventaire-acces.test.ts` : `DOMAINES_TERRITORIAUX` + `/api/v2/roadprogress`, huit entrées
  `SANS_GARDE_TERRITORIALE` (les routes du préfixe filtrent leur périmètre dans la requête ou le handler, chacune
  avec sa raison et son banc/test), entrée `SANS_MODULE` roadprogress mise à jour, exception documents périmée
  retirée, export PDF inscrit dans les écritures ouvertes documentées.

### 2.2 Frontend

- `frontend/src/pages/roadprogress/PanneauCouches.tsx` (nouveau) : activation/désactivation, transparence,
  provenance et date de référence par couche (« date de référence non disponible » quand le dépôt n'en porte pas),
  comptes (tronqués, sans tracé, sans localisation), catégories de réseau, préfecture, état de chargement de la
  voirie locale. AUCUNE entrée réseaux concessionnaires / conflits (RP-F-009).
- `frontend/src/lib/roadprogressCarte.ts` : types des couches, `styleTroncon` (classe lisible au trait, pas à la
  couleur seule), `lireCouches/ecrireCouches`, `lireOpacites/ecrireOpacites`, `filtresExplorer` étendus
  (`classe`, `tronconId`, `prefecture`), `parametresReferentiel`.
- `frontend/src/lib/roadprogressCarteApi.ts` : `useReferentielCarte`, `useOuvragesReferentiel` (chargées seulement
  quand la couche est active ; la couche ouvrages du référentiel n'est chargée qu'en vue nationale).
- `frontend/src/pages/roadprogress/CarteExplorer.tsx` : dessin des couches dans l'ordre fixe, opacités appliquées
  (plancher 0.05), `VoirieLocaleLayer` monté dans la carte quand activée, ouvrages du référentiel cliquables en vue
  nationale, couches de référence non interactives.
- `frontend/src/pages/roadprogress/ExplorerPage.tsx` : état des couches et opacités dans l'adresse, panneau des
  couches, fil d'Ariane National › Région › Projet › Section/Ouvrage (RP-F-007), fiche d'un ouvrage du référentiel
  depuis la vue nationale, filtre tronçon alimenté par la couche référentiel.
- `frontend/src/pages/roadprogress/PanneauFiltres.tsx` : filtre tronçon (règle servie rappelée, avertissement de
  troncature), bouton « Effacer » étendu aux filtres de catégorie.
- `frontend/src/pages/roadprogress/Fiches.tsx` : `FicheOuvrage` accepte un libellé de retour (vue nationale).
- `frontend/src/pages/geoportail/VoirieLocaleLayer.tsx` : prop `opacite` optionnelle (multiplicateur), défaut 1 ;
  comportement inchangé pour le géoportail et la carte publique.

## 3. Exigences : couvert / partiellement / non couvert

| Exigence | État | Détail |
|---|---|---|
| RP-F-002 filtres | **Couvert, avec deux « non disponibles » dits** | Région (existant), catégorie (classes réelles, chantiers + référentiel), tronçon (règle servie), projet (sélection existante), type d'intervention (activité, existant), période (existante), préfecture (couche référentiel seulement -- les chantiers ne la portent pas, l'écran le dit). AXE : filtre par axe RN livré par Codex sur les références d'inventaire et les parcours (aucune entité Axe en base : le cahier §2.2 le constate, non disponible au sens strict) ; LOCALITÉ : non disponible (aucune colonne exploitable côté chantiers ; `commune` des tronçons est servie par le référentiel existant, pas portée par les chantiers) |
| §5.3 catégories en couches | **Couvert** | Référentiel routier par classe, ouvrages ponctuels et linéaires, voirie locale (RU) : couches distinctes et activables. Le parcours RN de l'inventaire (Codex) reste disponible par sa case dédiée |
| RP-F-009 réseaux/conflits | **Non couvert, décision documentée** | Non branché : aucun lien chantier/projet de voirie, aucune règle d'affichage sûre (contrat §5). Aucune donnée concessionnaire ne transite par les routes du Lot 1 |
| RP-F-004 (P1) couches | **Couvert sauf l'ordre libre** | Activation, désactivation, transparence par couche ; ordre fixe affiché (écart assumé, P1) |
| RP-F-005 provenance et date | **Couvert** | Servies par l'API pour référentiel et ouvrages (max des `updatedAt` du périmètre filtré) ; « date de référence non disponible » pour travaux et voirie, jamais de date inventée ; la date de l'inventaire national reste portée par chaque fiche de projet (Lot 2) |
| RP-F-007 navigation | **Couvert sauf le PK calibré** | National › Région › Projet › Section/Ouvrage au fil d'Ariane ; ouvrage du référentiel ouvrable depuis la nationale ; le « PK calibré » reste impossible (aucune calibration : le filtre PK sur bornes déclarées de Codex est conservé tel quel) |
| RP-F-008 (P1) permalien | **Couvert pour ce que le lot ajoute** | Couches (`couches=`), transparence (`opacite=`), catégories, tronçon, préfecture dans l'adresse ; sélection et filtres existants inchangés ; le zoom n'est pas porté par l'adresse (écart P1 assumé : risque de boucle cadrage/vue, à reprendre par le mode Présenter qui porte déjà `vueInitiale`) |
| Garde territoriale du préfixe | **Couvert** | `/api/v2/roadprogress` dans `DOMAINES_TERRITORIAUX`, exceptions documentées, test structurel vert |

## 4. Tests réellement exécutés (résultats chiffrés)

| Commande | Résultat |
|---|---|
| `npx tsc -p tsconfig.json --noEmit` (backend) | 0 erreur |
| `npx tsc --noEmit` (frontend) | 0 erreur |
| `npx vitest run` backend ciblé : `inventaire-acces.test.ts` (27), `routes-authentifiees.test.ts` (9), `roadprogress.routes.test.ts` (47), `roadprogress-carte.routes.test.ts` (25), `carte.regles.test.ts` (11) | **119 passés, 0 échec** (dont 25 tests sur les routes de carte : 14 hérités du Lot 2 + 11 nouveaux) |
| `npx vitest run` backend fusion (modules touchés par Codex) : `documents.access.test.ts`, `photos.access.test.ts`, `geo.routes.test.ts` | 30 passés, 0 échec |
| `npx vitest run` frontend ciblé : `roadprogressCarte.test.ts` (17), `ExplorerPage.test.tsx` (18, dont 2 axe-core sans violation), `CarteExplorer.test.tsx` (4), `GalerieChronologie.test.tsx` (2), `ExportProjet.test.ts` (1), `archives.test.ts` (2), `EspaceOnglets.test.tsx` (20), `navigation.test.ts` (150) | **214 passés, 0 échec** |
| `npx eslint` sur les 10 fichiers frontend touchés | 0 erreur, 1 avertissement PRÉEXISTANT sur `origin/main` (`react-hooks/exhaustive-deps`, `VoirieLocaleLayer.tsx` ligne 400, désactivation mal placée héritée) |

### Non exécuté (et pourquoi)

- **Banc PostGIS** `roadprogress-carte.integration.mts` : le service réel des NOUVELLES couches n'a pas été exécuté
  sur base `replay` (conteneur jetable non lancé, décision de ne pas lancer les longues suites). Le SQL des couches
  n'est donc éprouvé que sur les mocks : les fragments simplification/périmètre réutilisent le fragment déjà prouvé
  35/35 par le banc du Lot 2, mais les requêtes nouvelles (préfectures DISTINCTES, `FILTER (WHERE geom IS NULL)`)
  restent à passer au banc -- à faire avant tout déploiement.
- Suites complètes backend et frontend, E2E (41, 40, recette navigateur de Codex), `vite build` : non lancées,
  même décision.
- Aucun essai en navigateur réel ni sur données réelles.

## 5. Écarts au cahier (assumés et dits)

- §5.2/5.3 : « RP » n'existe pas comme classe ; la couche sert RR et l'écran l'explique. Pas d'entité Axe : le filtre
  d'axe reste celui des références d'inventaire (Codex), pas un référentiel d'axes.
- §5.3 « Autres actifs : architecture extensible par catalogue de types » : non traité dans ce lot ; l'ajout d'une
  couche reste aujourd'hui un travail de code (routes + panneau), pas un catalogue.
- §5.4 : le fil d'Ariane porte région/projet/section/ouvrage ; la « période de référence » de la barre supérieure
  reste portée par les filtres `du`/`au` existants, pas par un champ dédié.
- RP-F-004 : ordonnancement libre des couches non livré (fixe affiché), P1.
- RP-F-008 : zoom et centre hors adresse (P1), cf. tableau section 3.
- RP-F-009 : non branché (décision, contrat §5).

## 6. Risques

- **Performance de la couche référentielle nationale** : jusqu'à 1000 tronçons simplifiés au zoom national (2500
  max), plus le parcours RN de Codex si activé. Non mesuré sur la volumétrie réelle (1 690 tronçons d'après le
  rapport du Lot 0) ; le banc PostGIS de la section 4 est le garde-fou à passer avant déploiement.
- **Préfecture en égalité de chaîne** : saisie libre du référentiel, variantes orthographiques possibles (Coyah /
  COYAH passent, « Coyah préf. » non). La liste proposée limite le risque côté écran.
- **La production tourne sur 3510249** ; tout ce lot est local et non déployé. Le préfixe devenu domaine
  territorial, toute route future sous `/api/v2/roadprogress` est désormais tenue de justifier son périmètre --
  c'est le but, mais cela signifie qu'une branche parallèle qui ajouterait une route sans garde fera échouer
  `inventaire-acces.test.ts` à sa prochaine fusion.
- Le mock comportemental des présentations (Codex) dépend de la forme du `where` servi par
  `filtrePresentationsVisibles` : un changement de cette forme demandera de relire `presentationSiVisible`.

## 7. État

**Rien n'est déployé.** Aucune migration : le déploiement du lot ne changerait pas le compte des migrations. La
fusion de `origin/main` 3510249 (déjà en production) est dans l'historique local de la branche ; aucun push, aucune
validation humaine obtenue. Production non vérifiable depuis ce dépôt.

## 8. Commits

| Hash | Message |
|---|---|
| `d8e7964` | test(securite): /api/v2/roadprogress inscrit dans les domaines territoriaux |
| `59f54f5` | feat(roadprogress): couches de reference du referentiel et filtres de categorie (Lot 1) |
| `60dc2c4` | wip(lot1): les couches de reference acceptent la region choisie de l'ecran (regionId) |
| `c734f70` | wip(lot1): fusion de origin/main 3510249 (lots 3 a 6 de Codex) -- conflits resolus sur l'agregateur et sa garde structurelle |
| `7b49ea0` | feat(roadprogress): couches activables avec transparence, filtres de categorie et fil d'Ariane (Lot 1) |
| (ce rapport) | docs(roadprogress): contrat du Lot 1 et rapport d'unification |
