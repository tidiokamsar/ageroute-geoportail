# Lot G1 : « tronçon en direct »

Branche `feat/troncon-en-direct`, partie de `feat/dernier-releve-terrain-ui` (8b4ec26), puis fusionnée avec `feat/dernier-releve-terrain`
(a0c1eb3, correctif des épingles). Rien n'est poussé. Rien n'est déployé. Contrat : `docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md`.

## 1. En une page

- En ouvrant un écran de terrain, l'agent voit sur quel tronçon il se trouve (code, nom, classe, revêtement, état officiel, abscisse,
  précision GPS, prochains ouvrages), et le bandeau le suit le long du parcours. Cela fonctionne sans réseau, à partir d'un pack
  téléchargé avant de partir.
- Depuis le bandeau, un passager constate un état, prend une photo, pose un constat ou ouvre un défaut. Tout part par les files hors
  ligne existantes. L'état constaté est une proposition (lots F1 et F2) : l'état officiel ne change qu'à la validation.
- L'identification faite sur le téléphone est PROVISOIRE. À l'envoi, le serveur rejoue le rattachement sur sa géométrie et fait foi ;
  quand il enregistre autre chose, l'écart est conservé et montré.
- **Tout est prouvé par des tests (noyau, composants sous jsdom, routes, banc PostGIS). Rien n'a été essayé dans un navigateur réel ni
  sur un téléphone : aucune précision GPS, aucune autonomie, aucun comportement de la fenêtre d'autorisation n'ont été mesurés.**
- Une revue interne en cours de lot a trouvé un défaut réel que mes tests ne voyaient pas (section 9) : la grille spatiale manquait une
  route en biais sur 0,3 % des positions. Corrigé, avec le test qui échouait.

## 2. Ce qui est livré

| Partie | Fichiers | Rôle |
|---|---|---|
| Pack géographique (serveur) | `backend/src/terrain-direct/pack.noyau.ts`, `pack.service.ts`, `backend/src/api-v2/field.routes.ts` | `GET /api/v2/field/pack-troncons` : périmètre, tracé simplifié, ouvrages, empreinte, pagination, délai de base |
| Arbitrage du rattachement (serveur) | `backend/src/terrain-direct/rattachement.ts`, `backend/src/field/observation-sync-payload.ts`, `sync.service.ts` | le serveur rejoue le noyau d'appariement à la création d'une observation qui porte un rattachement local |
| Migration | `20261106100000_observations_rattachement_direct` et sa descente | deux colonnes nullables sur `observations` |
| Noyau local, pur | `frontend/src/terrainDirect/` (5 fichiers) | noyau d'appariement du serveur recopié à l'identique, polyligne, grille, suivi |
| Pack sur l'appareil | `frontend/src/lib/packTroncons.ts`, `session/compteLocal.ts`, `lib/effacementLocal.ts`, `session/useSessionLocale.tsx`, `lib/auth.tsx` | base IndexedDB séparée, état, téléchargement, effacement |
| Bandeau et saisie | `components/terrain/BandeauTronconEnDirect.tsx`, `SaisieDirecteTroncon.tsx`, `PackTronconsPanneau.tsx`, `hooks/useTronconEnDirect.ts`, `lib/saisieDirecte.ts`, `lib/ecartsRattachement.ts` | bandeau partagé, quatre gestes, écarts rendus |
| Cinq écrans | `pages/EnregistrementRoulagePage.tsx`, `ObservationsTerrainPage.tsx`, `DefautTerrainPage.tsx`, `InspectionTerrainPage.tsx`, `TerrainPortionsPage.tsx` | le bandeau, une seule veille GPS par écran |
| Carte embarquée | `components/CarteTraceRoulage.tsx` | tronçon surligné, trace, ouvrages à venir |
| Validation | `pages/DefautsValidationPage.tsx`, `lib/rattachementDirect.ts` | le responsable lit d'où vient le rattachement et ce que le serveur en a fait |
| Défauts de l'essai navigateur | `components/session/PanneauRefusDroits.tsx` (D3), `components/layout/SyncStatusBadge.tsx` (D4) | voir section 8 |

## 3. Le pack : mesures de taille et de temps

Mesuré par `backend/tests-integration/perf/pack-troncons-volume.mts` sur un conteneur PostGIS 17 jetable du poste de développement, avec
un réseau SYNTHÉTIQUE à l'échelle du registre : 1 690 tronçons classés (621 nationales à 12 sommets par km, 1 029 régionales à 2,2,
40 urbaines : 124 132 sommets, 21 378 km), 260 000 voies promues, 1 172 ouvrages, 8 régions. **La répartition par région et la forme
des tracés sont supposées.** Ce sont des ordres de grandeur, pas la production ; le script se rejoue tel quel sur une copie du réseau réel.

### 3.1 Réseau classé d'une région (207 tronçons, 146 ouvrages), selon la tolérance

| Tolérance | Sommets | Octets bruts (JSON) | Compressé (gzip) | Temps serveur | Écart max du tracé | Erreur d'abscisse max (95e centile) |
|---|---|---|---|---|---|---|
| 0 m (aucune) | 15 519 | 145 ko | 49 ko | 193 ms | 0 m | 0 m |
| 2 m | 8 027 | 119 ko | 42 ko | 120 ms | 2,00 m | 0,1 m (0,0 m) |
| **5 m** | **5 466** | **110 ko** | **36 ko** | **131 ms** | **5,00 m** | **0,2 m (0,1 m)** |
| 10 m | 3 689 | 104 ko | 32 ko | 151 ms | 10,00 m | 0,6 m (0,3 m) |
| 20 m | 2 567 | 100 ko | 28 ko | 230 ms | 20,00 m | 0,8 m (0,4 m) |

**Tolérance proposée : 5 m.** Elle divise les sommets par 2,8 et laisse 45 m de marge sur le seuil de rattachement de 50 m. Aller à
10 ou 20 m ne gagne presque rien (4 à 8 ko compressés) et consomme la marge. Constat honnête : à cette échelle, le tracé n'est pas ce
qui pèse. Les attributs (identifiants, noms, états) font l'essentiel des 110 ko ; la simplification vaut surtout pour la mémoire et la
vitesse de l'index sur le téléphone, et pour les régions à tracés très détaillés.

### 3.2 Autres périmètres (tolérance 5 m)

| Périmètre | Tronçons | Octets bruts | Compressé | Temps |
|---|---|---|---|---|
| Région dense, réseau classé seul | 245 | 126 ko | 40 ko | 149 ms |
| Région avec sa voirie (`reseau=tout`) | 24 492 | 7 048 ko | 1 245 ko | 13,5 s en 25 pages (page la plus longue : 0,8 s) |
| Région dense avec sa voirie (plus de 90 000 voies) | refusé | | | 422 `PACK_TROP_GRAND` |
| Corridor de 5 km d'un itinéraire de 120 km, classé | 36 | 20 ko | 7 ko | 235 ms |
| Corridor de 20 km, classé | 114 | 61 ko | 20 ko | 1,0 s |
| Corridor de 5 km, avec la voirie | 2 497 | 723 ko | 132 ko | 1,9 s |
| En-tête seul (`resume=1`), classé / avec voirie | | | | 30 ms / 275 ms |

Lecture : le réseau classé d'une région tient dans **36 à 40 ko compressés**, en une requête. La voirie multiplie le pack par 35
(1,2 Mo compressé, 7 Mo sur l'appareil) : c'est pour cela qu'elle est une option décochée, et que le pays entier n'est jamais servi.

### 3.3 Identification sur l'appareil

Mesuré sous Node (poste de développement, pas un téléphone) : **0,02 à 0,04 ms par identification** sur 5 000 tronçons (25 102 cellules
de grille), 2 000 positions. Un téléphone d'entrée de gamme est plus lent d'un ordre de grandeur environ ; cela reste très en dessous
de la seconde qui sépare deux positions. Non mesuré sur appareil.

## 4. Règles respectées, et comment c'est prouvé

- **Module `inspections`, pas `geoportail`** : test de route (la garde traversée est nommée) et banc (un inspecteur sans `geoportail`
  reçoit le pack, un inspecteur sans `inspections` reçoit 403).
- **Périmètre régional strict** : `resoudrePerimetre` (12 tests) et banc B1 à B14. Un compte régional dont la mission déborde dans la
  région voisine ne reçoit aucun tronçon ni ouvrage de cette région ; l'en-tête dit seulement combien ont été écartés.
- **Jamais tout le pays** : compte national sans région ni mission : 400 `PERIMETRE_REQUIS` (test et banc).
- **Aucun constat non validé dans le pack** : le service ne lit aucune table de constat (test par le code source existant, que ce
  fichier n'a pas le droit de contourner : il n'est pas dans sa liste blanche) ; banc D1 à D3 : une proposition en attente ne change ni
  le contenu ni l'empreinte du pack, la validation les change.
- **Mêmes seuils que le serveur** : le noyau d'appariement est le fichier du serveur, recopié ; un test compare les deux fichiers et
  échoue à la moindre différence.
- **Ne jamais inventer un tronçon** : 2 000 positions pseudo-aléatoires, tout tronçon désigné est dans le pack, à 50 m au plus, avec
  une précision de 50 m au plus ; hors réseau, la saisie part avec la position seule.
- **Base locale séparée** : `bdri-pack-<empreinte>`, version 1 ; un test ouvre ensuite la base des saisies en version 5.
- **Rien en localStorage ni dans une URL** : test statique sur 13 fichiers, et test qui remplace `localStorage` par un témoin pendant
  un téléchargement.
- **État officiel, « déclaré », « constaté non validé »** : trois affichages distincts, testés ensemble sur contenu chargé.
- **Aucune valeur présélectionnée, deux appuis** : testé (les quatre boutons sont à `aria-pressed="false"`, le bouton de confirmation
  est inactif).
- **Accessibilité** : axe sans violation dans chaque état du bandeau (recherche, refus, pack absent, hors réseau, précision, ambigu,
  trouvé, saisie ouverte, écart) et sur l'écran de roulage ; cibles de 44 px au moins ; annonce du changement de tronçon dans une zone
  `aria-live` unique. Le contraste n'est pas mesurable sous jsdom : les classes employées sont celles déjà mesurées dans le dépôt.
- **Sobriété** : une seule veille GPS par écran (testé sur roulage, défauts, portions) ; pas de recalcul sous 5 m ni sous une seconde ;
  la veille propre au bandeau est suspendue quand la page est cachée.

## 5. Limites honnêtes de la précision

1. **Aucune mesure sur appareil.** Les cas de test sont géométriques et exacts. Sur le terrain, un téléphone annonce 5 à 15 m à
   découvert, bien plus en ville, sous couvert ou dans un véhicule. Le bandeau affiche la précision annoncée, pas la précision réelle.
2. **Deux routes à moins de la précision annoncée ne se départagent pas par la position.** Le suivi garde la route d'où l'on vient ;
   s'il n'y a pas d'historique (ouverture de l'écran, trou de signal), le bandeau dit « plusieurs tronçons possibles » et l'agent choisit.
3. **Le noyau ne tient pas compte de l'erreur du tracé.** Il compare la distance au tracé à la précision annoncée par le GPS. Avec un
   GPS annoncé à 3 m et un tracé numérisé à 10 m de la chaussée (les régionales sont cinq fois plus grossières que les nationales),
   la position est jugée incohérente avec la route où l'on roule : « plusieurs tronçons possibles » au lieu du tronçon. C'est la règle
   du serveur, reprise telle quelle ; elle n'a jamais été calibrée sur des traces réelles.
4. **Le changement de tronçon est annoncé en retard, par construction** : 22 à 33 m après une jonction ou un virage (deux désignations
   franches). C'est le prix de l'absence d'oscillation.
5. **L'abscisse locale est indicative** : tracé simplifié, erreur mesurée sous 1 m sur le réseau synthétique, mais le tracé du pack
   peut dater. Le PK n'est donné que si le tronçon porte un intervalle exploitable.
6. **Une boucle sans historique** : dans une zone où un tronçon repasse à moins de la précision de lui-même, la première position
   prend le passage le plus proche. Ensuite l'abscisse suit le parcours.
7. **Le cap du navigateur** est absent à l'arrêt et sur certains appareils : le noyau reste alors neutre (il ne pénalise pas).

## 6. Écarts par rapport à la demande, ou à l'existant

1. **Le GPS est demandé à l'ouverture des cinq écrans**, sans geste (demande : « dès qu'un agent ouvre l'application »). Le critère A1
   de « Portions terrain » disait l'inverse (« rien n'est demandé tant que l'agent ne le demande pas ») : son test a été réécrit et
   l'écart est écrit dans le fichier de test et au contrat (7.1). Le navigateur affiche sa fenêtre d'autorisation à la première ouverture.
2. **Pas de saisie directe sur « Inspection terrain ».** Une inspection écrit l'état officiel sans tiers ; y ajouter un bouton « État »
   qui, lui, propose, mettrait deux sens du mot « état » sur le même écran. Le bandeau y informe, et « Inspecter ce tronçon » reprend
   le tronçon et la position sur un geste (jamais d'office).
3. **Le rattachement d'un défaut pré-rempli n'est pas arbitré par le serveur** et ne porte pas son origine : le contrat des défauts n'a
   pas été étendu. L'écran le dit (« en enregistrant, vous le confirmez »). Seules les observations (état, photo, constat) sont arbitrées.
4. **Une migration a été nécessaire** (`20261106100000`, deux colonnes nullables, descente vérifiée par le banc des descentes : schéma
   identique après aller-retour, garde éprouvée). Sans elle, l'origine du rattachement et l'écart auraient disparu dès la réponse de
   synchronisation ; le journal d'audit ne se lit pas avec l'observation.
5. **Le pack n'est pas chiffré.** Données de référence officielles, sans saisie d'agent ; cela permet au bandeau de fonctionner pendant
   que la session locale est verrouillée. Il est cloisonné par compte et effacé à la déconnexion.
6. **Les écarts de rattachement ne sont pas conservés sur l'appareil** : montrés pendant la session d'écran. La trace durable est sur
   le serveur, lue par le validateur.
7. **Tests existants modifiés**, tous pour la même raison (le bandeau vit maintenant dans la page) : routeur autour de deux pages,
   compte de veilles GPS, un titre nommé au lieu d'un motif, et deux courses rendues déterministes (positions simulées sous `act` ;
   le test « 403 sans code » du roulage attend maintenant les deux demandes d'appareil, soit la fin du renvoi automatique, avant de
   lire le message : il relisait un noeud que ce renvoi venait de remplacer, et échouait dans la suite complète, section 7.1).
   Aucune assertion de fond n'a été affaiblie ; le détail est dans les commentaires des fichiers.

## 7. Preuves

### 7.1 Suites et compilations (30/11/2026)

Tout est mesuré sur le poste de développement, le 30/11/2026. Ce poste était partagé avec d'autres sessions de travail pendant les
passes (processeur relevé à 100 % puis 32 %, 8 coeurs logiques, 52 à 64 processus Node) : cela pèse sur la suite frontend, voir 7.1.1.

| Vérification | Résultat |
|---|---|
| `tsc` backend (`tsc -p tsconfig.json --noEmit`) | 0 erreur |
| Suite backend complète (`vitest run`) | 311 fichiers, 6 581 tests, tous passés (227 s) |
| Build backend (`npm run build`) | réussi |
| `tsc` frontend (`tsc --noEmit -p tsconfig.json`) | 0 erreur |
| Build frontend (`npm run build`) | réussi (précache du service worker : 196 fichiers, 7 090 ko) |
| Suite frontend complète (`vitest run`) | 274 fichiers, 5 898 tests ; **trois passes, détail et lecture en 7.1.1** |
| Banc PostGIS `pack-troncons` | 51 sur 51 |
| Mesure de volume du pack (`perf/pack-troncons-volume.mts`) | 11 sur 11 |
| Bancs `sync`, `conflits-sync`, `mises-a-jour-terrain` | 67 sur 67, 43 sur 43, 199 sur 199 |
| Bancs `photos-observation`, `territoire`, `roulage` | 8 sur 8, 97 sur 97, 50 sur 50 |
| Banc des descentes (`verifier.sh --seulement`, migration 20261106100000) | 4 vérifications réussies |

Précisions :

- La suite backend, `tsc` et le build backend ont tourné sur le commit a7ffaa1. Les commits suivants ne touchent que des tests du
  frontend et ce rapport (`git diff a7ffaa1..HEAD -- backend/` est vide).
- Les huit bancs PostGIS ont été relancés en fin de lot (commit 4b0abf2), sur un conteneur PostGIS 17 jetable et une base `replay` à
  102 migrations fabriquée par le script du dépôt. Aucune donnée réelle.
- Le banc des descentes a été lancé à l'écriture de la migration ; ses deux fichiers n'ont pas changé depuis. Il n'a pas été relancé.
- **Banc `inspection-terrain` : en échec sur ce `replay`, et ce n'est pas ce lot.** Il applique lui-même la migration 20261027120000,
  que le `replay` complet porte déjà (`MergeWithExistingConstraint`). Constaté, non corrigé, non lié aux fichiers du lot.
- Les autres bancs du dépôt n'ont pas été relancés : le lot ne touche pas leurs modules.

#### 7.1.1 Suite frontend complète : trois passes, et ce qu'elles valent

| Passe | Commit | Fichiers passés | Tests passés | Échecs |
|---|---|---|---|---|
| 1 | e09fecb | 272 sur 274 | 5 895 (1 sauté) | 2 : roulage « un 403 SANS code (autre refus) » ; `ProjetsVoirie.nonStockage` |
| 2 | ab36ece | 271 sur 274 | 5 894 (1 sauté) | 3 : `TerrainPortionsPage` « met en file quand la requête n'aboutit PAS » ; `InspectionTerrainPage` « une inspection ecrite est annoncee » ; `ProjetsVoirie.nonStockage` |
| 3 | 4b0abf2 | 273 sur 274 | 5 896 (1 sauté) | 1 : `ProjetVoirieConflits` « filtre axe différé comme la recherche : une requête par pause » |

Le test sauté est une mesure de débit facultative, déjà sautée avant le lot.

Lecture, échec par échec :

- **Roulage, « 403 sans code »** (passe 1). Cause trouvée : après un échec retentable, la page renvoie une fois, sans geste ; le
  message disparaît le temps du renvoi. Le test relisait le noeud trouvé avant ce renvoi. Corrigé dans le test (ab36ece) : il attend
  les deux demandes d'appareil, puis lit le message. Passé à la passe 2 et seul (94 sur 94). Le code de la page n'est pas en cause.
- **Portions, « met en file »** (passe 2). Cause trouvée : la position simulée et l'avance de l'horloge se faisaient hors `act` ;
  React rendait alors sur de vraies tâches de fond que l'horloge simulée n'attend pas, et le bouton n'était pas encore là sur un
  poste saturé. Cette écriture existait avant le lot ; le bandeau alourdit l'écran et la rend plus fragile. Corrigé dans l'aide du
  test (4b0abf2). Seul : 34 sur 34.
- **Inspection, « une inspection écrite »** (passe 2). Une option de liste attendue une seconde au plus n'était pas encore rendue ;
  c'est le premier test du fichier. Le fichier de test n'est pas modifié par le lot ; la page, si (elle porte le bandeau, donc plus
  de rendu). Seul : 17 sur 17. Non corrigé : je n'ai pas trouvé de défaut, seulement un délai d'une seconde dépassé.
- **`ProjetsVoirie.nonStockage`** (passes 1 et 2). Le lot ne touche aucun fichier de ce module (`git diff` vide). Ce test est déjà
  consigné « échec sous charge qui passe isolé » dans `docs/reports/ETAT-GLOBAL-PROJET.md`. Le 30/11, lancé seul deux fois de suite :
  un échec puis un succès (délai d'une seconde sur l'ouverture d'un dialogue). Non modifié.
- **`ProjetVoirieConflits`, « une requête par pause »** (passe 3). Le lot ne touche aucun fichier de ce module. Le test mesure une
  pause de frappe en temps réel ; sur un poste saturé, une frappe a dépassé la pause et une requête de plus est partie. Seul : 60 sur
  60. Non modifié.

**Ce que cela vaut.** Aucune passe n'est entièrement verte, et je ne l'écris pas autrement. Les trois passes n'ont aucun échec en
commun sur les fichiers du lot ; les deux échecs dont la cause tenait à l'écriture d'un test sont corrigés et ne se sont pas reproduits ;
à la passe 3, tous les tests des écrans touchés par le lot passent, et le seul échec est dans un module que le lot ne touche pas.
Ce qui reste vrai : la suite frontend complète est sensible à la charge du poste (délais d'une seconde, pauses mesurées en temps
réel), et le bandeau alourdit cinq écrans. Une passe sur un poste au repos, ou en intégration continue, reste à faire.

### 7.2 Preuves par mutation

Méthode : un script hors dépôt applique UNE modification à UN fichier suivi (elle doit s'appliquer exactement une fois), lance le test
désigné, qui DOIT échouer, puis restaure le fichier par `git checkout` dans un `trap` (même si le test plante ou si le script est
interrompu). Avant et après chaque mutation, `git status --porcelain` doit être vide, sinon le script s'arrête. Aucune mutation n'a été
commitée ; le dépôt était propre à la fin.

**41 mutations, 41 tuées.** Chacune a été tuée par une assertion d'un test nommé (les autres tests du fichier passaient : aucune n'a
été « tuée » par une erreur de compilation).

| Mutation | Ce qui est cassé | Tests en échec |
|---|---|---|
| S1 | le périmètre régional n'est plus imposé (`restreintA: null`) | 4 sur 14 (`pack.noyau.test.ts`) |
| S2 | un compte national reçoit un pack sans avoir choisi | 1 sur 14 |
| S3 | un compte régional demande la région d'un autre | 1 sur 14 |
| S4 | la route exige `geoportail` au lieu de `inspections` | 1 sur 30 (`field.pack.routes.test.ts`) |
| S5 | un lecteur obtient le pack | 1 sur 30 |
| S6 | le serveur adopte un tronçon d'une autre région | 1 sur 16 (`rattachement.test.ts`) |
| S7 | le serveur garde un tronçon local qu'il classe second | 3 sur 16 |
| S8 | l'arbitrage accepte une précision de 5 000 m | 1 sur 16 |
| S9 | un bloc de rattachement incohérent avec le tronçon est accepté | 1 sur 16 |
| S10 | le pack lit un état non validé dans la table des propositions | 1 sur 23 (`non-contamination.test.ts`) |
| L1 | distance maximale portée à 80 m | 3 sur 37 (`identification.test.ts`) |
| L2 | précision maximale portée à 500 m | 4 sur 37 |
| L3 | changement de tronçon dès la première désignation | 3 sur 37 |
| L4 | la continuité survit à un trou de GPS | 2 sur 37 |
| L5 | plus de maintien du tronçon courant au carrefour | 6 sur 37 |
| L6 | le choix de l'agent est oublié | 1 sur 37 |
| L7 | la boucle oublie l'abscisse précédente | 1 sur 37 |
| L8 | marge de la grille ramenée à 10 m | 2 sur 14 (`indexPack.test.ts`) |
| L9 | un seuil du noyau local diffère du serveur | 2 sur 13 (`noyau.garde.test.ts`) |
| L10 | recalcul à chaque oscillation du GPS | 3 sur 37 |
| P1 | un pack complet est écrasé par un téléchargement partiel | 1 sur 28 (`packTroncons.test.ts`) |
| P2 | des pages de deux empreintes sont mélangées | 1 sur 28 |
| P3 | le pack n'est pas effacé à l'effacement local | 3 sur 45 (`effacementLocal.test.ts`, `packTroncons.test.ts`) |
| P4 | le pack n'est pas effacé à la déconnexion | 2 sur 71 (`useSessionLocale.test.ts`) |
| P5 | le compte change pendant le téléchargement, l'écriture continue | 1 sur 28 |
| P6 | un pack périmé côté serveur est dit à jour | 2 sur 28 |
| B1 | un état est présélectionné à l'ouverture du volet | 1 sur 33 (`BandeauTronconEnDirect.test.tsx`) |
| B2 | l'état part au premier appui, sans confirmation | 3 sur 33 |
| B3 | la saisie part avec le tronçon mais sans l'origine du rattachement | 2 sur 33 |
| B4 | hors réseau, un tronçon est inventé | 2 sur 52 |
| B5 | un constat non validé est affiché comme l'état officiel | 3 sur 33 |
| B6 | la mention « déclaré » est masquée | 1 sur 33 |
| B7 | deux veilles GPS quand l'écran fournit déjà la position | 1 sur 33 |
| B8 | la veille GPS n'est pas fermée au démontage | 1 sur 33 |
| B9 | le changement de tronçon n'est plus annoncé | 2 sur 33 |
| B10 | « pack absent » est dit avant la lecture du stockage | 1 sur 33 |
| B11 | l'inspection reprend le tronçon d'office, sans geste | 1 sur 5 (`TronconEnDirect.ecrans.test.tsx`) |
| B12 | le défaut garde le tronçon d'une position remplacée | 1 sur 26 (`DefautTerrainPage.test.tsx`) |
| B13 | un écran équipé sort des routes ouvertes hors ligne | 1 sur 29 (`bandeau.ecrans.test.ts`) |
| D3 | le cadre « (0) » revient quand la session est verrouillée | 2 sur 25 (`PanneauRefusDroits.test.tsx`) |
| D4 | la pastille « Verrouillé » n'ouvre plus la saisie du code | 1 sur 19 (`SyncStatusBadge.test.tsx`) |

Deux mutations ont dû être réécrites, et c'est dit ici :

- **B1, première écriture : mutant équivalent.** Elle changeait la valeur initiale de l'état (`useState("BON")`) et survivait : le
  volet remet le choix à zéro à chaque ouverture, donc cette valeur initiale n'est jamais vue. Réécrite sur la remise à zéro
  elle-même (`setChoix("BON")` à l'ouverture) : tuée par l'assertion `aria-pressed="false"`.
- **S4, première écriture : non appliquée.** La chaîne cherchée commençait par `"/pack-troncons"`, que l'interpréteur de commandes
  du poste (Git Bash) transmettait réécrite en chemin Windows (vérifié en affichant l'argument reçu) ; aucune modification n'était
  faite (le script le signale et n'écrit rien). Réancrée sur la ligne de la garde.

Le script des mutations et ses journaux sont dans un dossier temporaire de la session, hors dépôt ; ils ne sont pas livrés.

### 7.3 Ce qui n'a pas été fait

- Aucun essai dans un navigateur réel, aucun essai sur téléphone, aucun lecteur d'écran, aucun essai de la carte embarquée (Leaflet ne
  se teste pas sous jsdom : le composant est remplacé par un témoin qui expose ce qu'il reçoit).
- Aucune mesure sur le réseau réel ; aucune mesure de batterie.
- Aucune passe entièrement verte de la suite frontend complète sur ce poste (section 7.1.1) : à refaire sur un poste au repos.
- Le scénario de bout en bout « constat hors ligne, retour du réseau, écart du serveur, proposition en attente, confirmation par un
  responsable » est couvert par morceaux (banc PostGIS d'un côté, composants de l'autre), pas d'un seul tenant.

## 8. Défauts de l'essai navigateur du lot F2

| Défaut | Traitement |
|---|---|
| D1, observation sans épingle | corrigé en amont (a0c1eb3), fusionné ; le chemin de création de ce lot passe par la même fonction, et le banc vérifie le point |
| D2, « Disponible en ligne seulement » | les cinq écrans équipés sont des routes de la file locale, ouvertes hors ligne : test qui lit `App.tsx` et échoue si un écran équipé sort de cette liste. Le Géoportail lui-même n'est pas changé |
| D3, cadre « Saisies refusées (0) » session verrouillée | corrigé : file inaccessible et compteur à zéro, rien n'est affiché ; compteur non nul, le panneau reste avec le geste à faire, sans « (0) ». Une vraie erreur de lecture reste dite |
| D4, pas d'issue pour saisir le PIN sur grand écran | corrigé : la pastille « Verrouillé » de l'en-tête est un bouton qui ouvre la saisie du code |

## 9. Ce que la revue interne a trouvé

1. **Grille spatiale : une route en biais manquée.** Les segments étaient rangés par des points espacés d'une demi-cellule, chacun avec
   sa marge ; entre deux points, les marges ne se recouvraient pas. Un balayage complet (40 calages, tous les 2 m, à 0 et 50 m du tracé)
   a trouvé 631 positions sur 200 000 où la route n'était pas vue : « route non référencée » sur une route du pack. Mon test contre la
   recherche exhaustive tirait ses positions autour des sommets, là où le défaut ne peut pas se produire. Corrigé (chaque morceau est
   rangé par son rectangle élargi) ; le balayage est devenu un test.
2. **L'arbitrage s'était écarté du contrat** : il gardait un tronçon que le serveur classait second, avec un drapeau que personne ne
   lisait. Ramené à la règle écrite : dans ce cas l'observation n'est pas rattachée.
3. Le bandeau annonçait « pack absent » pendant la lecture du stockage ; « recherche du signal » sans fin après un arrêt du suivi ;
   une précision inconnue devenait 0 ou 1 m dans deux pré-remplissages. Corrigés, avec tests.
4. **Signal GPS perdu** : le bandeau gardait le dernier tronçon comme s'il était courant, et « État » restait proposé sur une position
   qui ne l'était plus. Corrigé : le bandeau dit que la position n'est plus à jour ; « État » attend le retour du signal ; photo et
   constat partent avec la dernière position seule, sans tronçon.
5. **Un module s'abonnait à la session dès son chargement** (`ecartsRattachement.ts`) : un test existant de la synchronisation ne
   se chargeait plus. La vérification du compte se fait maintenant à l'usage. Trouvé par la suite complète, pas par mes tests.

## 10. Décisions à prendre

1. **Tolérance de simplification** : 5 m est proposé (section 3.1). À confirmer sur le réseau réel.
2. **Voirie dans le pack** : aujourd'hui une option, refusée au-delà de 80 000 tronçons. Faut-il la servir par corridor seulement ?
3. **Mission qui déborde de la région du compte** : aujourd'hui le pack s'arrête à la limite de région (périmètre strict). Une mission
   assignée par un responsable devrait-elle ouvrir son corridor dans la région voisine ?
4. **Observation non rattachée par le serveur** : elle n'a plus de tronçon, donc plus de région, sauf par sa mission. Un compte
   régional (agent ou responsable) peut alors ne plus la voir ; seul un compte national la rattache. Faut-il lui garder une région
   (celle du tronçon proposé) ?
5. **Erreur du tracé dans le noyau** (section 5, point 3) : faut-il un plancher d'incertitude (par exemple 10 m) pour les régionales ?
   Cela touche la règle du serveur, pas seulement le téléphone.
6. **Arbitrage des défauts et des portions** : étendre leur contrat comme celui des observations ?
7. **GPS demandé à l'ouverture** (section 6, point 1) : confirmer, notamment pour « Portions terrain ».
8. **Chiffrement du pack** : confirmer qu'il reste en clair.
9. **Péremption du pack** : 7 jours, choisis sans mesure.
10. **Essai sur téléphone** avant tout déploiement : précision, autonomie, fenêtre d'autorisation, vibration, carte sans tuiles.

## 11. Déploiement

Rien n'est déployé et rien ne doit l'être sans validation humaine. Le lot ajoute une migration (`20261106100000`) : le script de
déploiement devra en tenir compte dans son compte de migrations en attente. La route du pack et le bandeau n'exigent aucun changement
de `docker-compose.yml` ni de `nginx.conf`. Une application antérieure ignore les deux colonnes et la base locale du pack.
