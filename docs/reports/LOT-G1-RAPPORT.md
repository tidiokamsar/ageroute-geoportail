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
| Migration | `20261106100000_observations_rattachement_direct` et sa descente | trois colonnes nullables sur `observations` (la troisième après la revue, section 12) |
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
4. **Une migration a été nécessaire** (`20261106100000`, trois colonnes nullables depuis la revue, descente vérifiée par le banc des descentes : schéma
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

**Ces chiffres sont ceux d'AVANT la revue indépendante.** Les corrections qui l'ont suivie ont changé le code du serveur, la migration
et sa descente : les chiffres d'après sont en section 12.2, et ce qui est dit ci-dessous du banc des descentes (« non relancé ») et du
serveur (« inchangé depuis a7ffaa1 ») ne vaut que pour l'état d'avant.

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
   lisait. Ramené à la règle écrite : dans ce cas l'observation n'est pas rattachée. **La revue indépendante a montré que ce n'était
   vrai qu'en partie** : un tronçon déclaré « choisi par l'agent » restait gardé, sans écart, contre une désignation franche du serveur
   dans une autre région (section 12, M3).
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
4. ~~Observation non rattachée par le serveur : faut-il lui garder une région ?~~ **Tranché après la revue (section 12, M1)** : elle
   garde la région du tronçon proposé. J'avais présenté ce point comme une question ouverte ; c'était un contournement de la règle A10
   (un compte régional écrivait une fiche de région inconnue), et la revue a eu raison de le dire.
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
de `docker-compose.yml` ni de `nginx.conf`. Une application antérieure ignore les trois colonnes et la base locale du pack.

**La migration `20261106100000` a changé après la revue** (troisième colonne, section 12) : elle n'était appliquée nulle part hors des
bases d'essai jetables. Toute base d'essai qui portait sa première version (branche d'essai de fusion comprise) doit être refabriquée.

## 12. Corrections après la revue indépendante (30/11/2026)

Revue : `REVUE-LOT-G1.md`, verdict « à corriger avant livraison », trois constats majeurs sur « le serveur fait foi ». Les trois sont
corrigés, avec les deux mineurs simples. Chaque correction a un test écrit AVANT elle, vu échouer, puis vu passer.

### 12.1 Ce qui est corrigé

**M1. Une observation non rattachée sortait du périmètre de son auteur régional.** Elle n'avait plus de tronçon, donc plus de
région : un compte régional écrivait une fiche de région inconnue (interdit par la règle A10), ne la retrouvait ni au pull, ni dans
la liste, ni sur la carte, et ne pouvait plus la modifier ; aucun responsable régional ne pouvait la rattacher.

- Règle retenue : l'observation garde la région du tronçon PROPOSÉ, celle que le contrôle territorial a jugée avant l'écriture
  (`observations.regionSaisieId`), sans garder le tronçon contredit. Elle n'est écrite que par l'arbitrage, pour une décision
  `NON_RATTACHE`. Aucune région n'est déduite de la position ; un tronçon proposé inconnu donne une région nulle.
- Ordre : tronçon, région de la saisie, ouvrage, chantier, mission. La région de la saisie passe avant l'ouvrage et la mission parce
  que le contrôle territorial ne juge que le premier lien : sans cela, une observation envoyée avec un tronçon de la région 1 et un
  ouvrage de la région 2 aurait hérité, non rattachée, d'une région que personne n'avait jugée (cas F7 du banc).
- Les quatre dérivations de la région d'une observation sont alignées : écritures (`territoire.v2.regionObservation`), lectures
  Prisma (`territoire.lecture.filtreRegionObservation` : liste, détail, pull, et les défauts qui en héritent), SQL de la carte et du
  dernier relevé (`terrain/lecture.ts`), SQL de l'observation de la Terre (`teledetection/observation.perimetre.ts`).
- La migration `20261106100000` porte la colonne, sa clé étrangère, son index et une contrainte (pas de région de saisie sans origine
  de rattachement). Sa descente les retire ; la garde existante les couvre.
- Ce qui ne change PAS : une observation envoyée sans tronçon ni mission par un compte régional reste refusée `REGION_INCONNUE`
  (m1, point ouvert).

**M2. L'auteur pouvait défaire l'arbitrage par une simple modification.** Un `UPDATE { tronconId }` remettait le tronçon que le
serveur avait refusé ; le détail lu par le validateur mentait, et la proposition d'état jusque-là refusée passait. Le banc l'a montré
avant correction : la proposition sur le tronçon du téléphone répondait 201.

- Règle retenue : REFUS, pas de nouvel arbitrage. Sur une observation arbitrée, une modification venue de l'appareil ne change ni le
  tronçon, ni la position, ni la précision, ni le PK : `REJETE`, motif `RATTACHEMENT_ARBITRE`. Le reste (description, type, gravité)
  reste modifiable, y compris en renvoyant les champs arbitrés à l'identique. Le tronçon se change par la voie qui existait : le
  rattachement confirmé par un responsable, qui rejoue l'appariement.
- Le refus tombe AVANT les branches de conflit : une version périmée ne crée plus de conflit qui porterait le tronçon refusé jusqu'à
  l'arbitrage d'un responsable. En défense, `sync/resolve` n'applique pas ces champs sur une observation arbitrée.
- Pourquoi le refus plutôt que le nouvel arbitrage : l'appareil n'envoie aucune modification d'observation de lui-même, le bloc
  `rattachement` est refusé sur `UPDATE`, et un second arbitrage aurait demandé de réécrire un détail daté de la création.

**M3. Un « choix de l'agent » tenait contre une désignation franche du serveur, sans écart.** À une limite de région, le serveur
désignait franchement le tronçon de l'autre région, ne pouvait pas l'adopter, et retombait dans « je ne tranche pas » : un tronçon
déclaré `CHOISI_PAR_L_AGENT` était alors gardé avec `ecart: false`. Mon rapport disait l'arbitrage « ramené à la règle écrite » : ce
n'était pas vrai pour ce cas, et aucun de mes tests ne le couvrait.

- Règle retenue, celle du contrat 6.2 : une désignation franche que le serveur ne peut pas adopter donne `NON_RATTACHE`, motif
  `TRONCON_SERVEUR_AUTRE_REGION`, `ecart: true`, quelle que soit l'origine déclarée. `CHOIX_AGENT_RETENU` et `LOCAL_RETENU`
  n'existent plus que si le noyau n'a rien présélectionné. `ecart` n'est faux que si le tronçon enregistré est celui du téléphone.
- La sonde de la revue est devenue un test unitaire, et un cas du banc par l'application entière (F19).

**m2. Un rejeu ne rendait pas l'arbitrage.** Corrigé : une création rejouée rend `REJOUEE` avec la décision enregistrée à la
création, pour le seul compte auteur. L'appareil la lisait déjà sur `REJOUEE` : aucun changement côté téléphone.

**m3. Motif inexact pour un tronçon proposé inconnu du serveur.** Corrigé : `TRONCON_LOCAL_HORS_PORTEE`, même quand le serveur
désigne franchement un autre tronçon. La phrase lue par le validateur le dit (« ou ce tronçon n'y existe plus »).

### 12.2 Preuves

Tests écrits avant la correction, et leur résultat avant puis après :

| Test | Avant | Après |
|---|---|---|
| `backend/src/terrain-direct/rattachement.test.ts` (M3, m3, région de la saisie, puis M2 et m2) | 5 échecs sur 23 | 27 sur 27 |
| `backend/src/securite/controle-acces.test.ts` (accord écriture / lecture / SQL sur la région de la saisie) | 2 échecs sur 35 | 35 sur 35 |
| Banc PostGIS `pack-troncons` (section F : 23 cas, par l'application entière) | 55 sur 73, 18 échecs | 74 sur 74 |
| `frontend/src/lib/rattachementDirect.test.ts` (phrases des deux motifs) | 2 échecs sur 21 | 21 sur 21 |

À dire sur ces chiffres : au passage « avant » du banc, la correction de M3 était déjà dans le code (son test unitaire venait
d'échouer puis de passer) ; les cas F18 et F19 n'y échouaient donc que sur la région de la saisie. Le cas F9 (règle inchangée) y
échouait pour une mauvaise raison : mon assertion lisait le motif au mauvais endroit de la réponse ; elle a été corrigée, pas le code.
Trois choses n'ont PAS été vues échouer avant de passer : le cas F7b du banc (ajouté après la correction), et les quatre tests
unitaires de M2 et de m2 (écrits en même temps que leurs fonctions) ; pour M2 et m2, la preuve « avant / après » est celle du banc
(cas F10 à F17, F20 et F21). Le cas F17 (arbitrage d'un conflit ancien)
fabrique son conflit directement en base : par l'API, un tel conflit ne peut plus être créé. L'équivalence existante entre le filtre
de lecture et la dérivation des écritures (600 combinaisons tirées au hasard) tire maintenant aussi des régions de saisie.

Vérifications d'ensemble après correction (poste de développement, conteneur PostGIS jetable, `replay` à 102 migrations refabriqué
avec la migration modifiée, aucune donnée réelle) :

| Vérification | Résultat |
|---|---|
| `tsc` backend, `tsc` frontend | 0 erreur, 0 erreur |
| Suite backend complète | 310 fichiers sur 311 ; 6 592 tests passés sur 6 594 (249 s) ; 2 échecs de mesure de durée hors du lot, détail sous le tableau |
| Tests frontend des fichiers touchés et de leurs voisins | 22 fichiers, 595 tests, tous passés (voir 12.4) |
| Bancs `pack-troncons`, `sync`, `conflits-sync` | 74 sur 74, 67 sur 67, 43 sur 43 |
| Bancs `mises-a-jour-terrain`, `territoire`, `controle-acces` | 199 sur 199, 97 sur 97, 82 sur 82 |
| Bancs `photos-observation`, `roulage`, `eo-api` (SQL de l'observation de la Terre) | 8 sur 8, 50 sur 50, 93 sur 93 |
| Banc des descentes, migration `20261106100000` modifiée | 4 vérifications réussies (schéma identique après descente, aller-retour, garde refusée puis autorisée) |

Les deux échecs de la suite backend sont deux mesures de DURÉE du même fichier, `src/projets-voirie/lecture.charge.test.ts` (lecture
de 50 000 objets « en moins de deux secondes ») : 6,3 s et 9,8 s mesurées pour des seuils de 5,8 s et 8,7 s. Le lot ne touche pas ce
module. Relancé seul : un échec sur 15 la première fois (processeur du poste relevé à 96 %, 59 processus Node d'autres sessions), puis
15 sur 15. À la passe complète du matin (section 7.1), ce fichier passait. Je ne le compte pas comme vert pour autant : la suite
backend complète de ce soir n'est pas entièrement verte.

Non refait après ces corrections : la suite frontend complète (seuls les 22 fichiers de test du lot et des écrans qu'il touche ont
été relancés, voir 12.4), les preuves par mutation (section 7.2 : elles valent pour le code d'avant la revue ; le nouveau code n'a
pas été muté), la mesure de volume du pack (le pack n'est pas touché).

### 12.3 Points ouverts, non corrigés

1. **m1. Saisie « position seule » d'un compte régional sans mission.** Hors réseau, ambigu, signal perdu : le bandeau enregistre la
   position sans tronçon, et le serveur refuse `DROITS_MODIFIES` / `REGION_INCONNUE` (règle A10, antérieure au lot). La saisie part en
   quarantaine sur le téléphone, et rien ne le dit à l'agent avant l'envoi. Le lot fait de ce chemin un chemin courant. À trancher :
   prévenir l'agent avant la saisie, exiger une mission, ou donner une région à ces saisies par une autre règle.
2. **P1 (antérieur au lot, décision D-C1-6 en attente). Un compte LECTEUR doté du module `inspections` écrit des observations** par
   `sync/push`, qui ne contrôle le rôle que pour les propositions. Depuis ce lot, ces créations passent aussi par l'arbitrage. Le
   pack, lui, refuse le LECTEUR, et les composants du bandeau ne filtrent pas par rôle.
3. **m4. L'empreinte du pack est recalculée à chaque page** (hachage de toutes les géométries du périmètre). Juste, coûteux sur un
   grand périmètre. Non touché.
4. **La règle de région s'applique aussi à un compte national**, que rien n'oblige à restreindre : à une limite de région, son
   observation n'est pas rattachée au lieu d'être rattachée au tronçon de l'autre région. Choix de simplicité, écrit au contrat.
5. ~~Le rattachement confirmé par un responsable ne juge que la région actuelle de l'observation et ne réécrit pas le détail.~~
   **Corrigé après la contre-revue (12.5, C2 et C5).** Je l'avais présenté comme antérieur au lot ; la contre-revue a montré que la
   région de la saisie (M1) et la désignation franche (M3) en faisaient le chemin nominal.
6. **Une observation non rattachée dont le tronçon proposé est inconnu du serveur** n'a aucune région : seul un compte national
   l'atteint (un compte régional est refusé avant), et seul un compte national la voit.
7. **La décision de validation d'une observation ne connaît pas la région de la saisie.** `POST /observations/:id/validate` laisse
   passer le responsable de la région de la saisie (garde territoriale, alignée), mais calcule la région des DÉLÉGATIONS à sa façon,
   antérieure au lot : tronçon, sinon mission (`observations.routes.ts`, même écriture pour les défauts). Pour une observation non
   rattachée et sans mission, cette région est inconnue : si des délégations existent pour le domaine, un validateur désigné pour
   la seule région concernée est refusé `HORS_DELEGATION`, et seul un validateur désigné au niveau national passe. Le refus est par
   excès de prudence (rien n'est validé à tort). Lu dans le code, non éprouvé par un test, non corrigé : c'est une cinquième
   dérivation de région, que la revue n'avait pas relevée et que je n'ai vue qu'en fin de correction. **Corrigé après la
   contre-revue (12.5, C1).**

### 12.4 Un défaut de mes propres tests, trouvé pendant ces vérifications

En relançant les tests du bandeau le 30/11 au soir, le test « Constat : l'observation rapide existante » échouait, seul comme en
groupe. Cause : l'horloge du faux GPS de deux fichiers de test (`BandeauTronconEnDirect.test.tsx`, `TronconEnDirect.ecrans.test.tsx`)
était FIXÉE au 30/11/2026 à 9 h, alors que la saisie directe compare l'horodatage de la position à l'heure réelle. Dès que l'heure
réelle a dépassé cette date, la position est devenue « ancienne » et la description du constat a changé : le test aurait échoué pour
toujours, chez tout le monde. Les trois passes complètes de la section 7.1 avaient eu lieu avant 9 h : elles ne pouvaient pas le voir.

Corrigé dans les deux fichiers (l'horloge part de l'heure réelle, à chaque test). Le code de l'application n'est pas en cause. Pour
chercher d'autres défauts du même genre, les 22 fichiers de test frontend du lot et des écrans qu'il touche ont été relancés après
cette heure : 22 fichiers, 595 tests, tous passés. La suite backend complète a tourné elle aussi après cette heure (tableau 12.2).
Ce que cela ne couvre pas : les 252 autres fichiers de test du frontend, non relancés ce soir.

### 12.5 Corrections après la contre-revue (30/11/2026)

Contre-revue : `CONTRE-REVUE-LOT-G1.md`, verdict « à corriger », trois constats majeurs (C1, C2, C3) et deux mineurs (C4, C5). C1, C2,
C3 et C5 sont corrigés ; C4 est consigné. Aucune migration nouvelle, `20261106100000` inchangée. Chaque correction a son test, vu
échouer sur le code d'avant, puis passer.

**C1. Une seule dérivation de la région d'une observation, appelée aussi par les délégations.** `POST /observations/:id/validate`
calculait sa propre région (tronçon, sinon mission) : une observation non rattachée sans mission, ou rattachée à un ouvrage, était de
région inconnue, et le délégué de SA région était refusé `HORS_DELEGATION`. La route appelle maintenant `territoire.v2.regionObservation`
(tronçon, région de la saisie, ouvrage, chantier, mission). Même famille, corrigée de même : la décision sur un défaut
(`defauts.routes.ts`) calculait tronçon, sinon mission, et ignorait l'ouvrage et l'observation conteneur ; elle appelle
`territoire.v2.regionDefaut`. La fonction `regionTronconOuMission` (exportée, utilisée nulle part, qui décrivait l'ancienne
dérivation) est supprimée. Conséquence voulue, à connaître : un défaut ou une observation dont la région était inconnue pour les
délégations (ouvrage seul, observation conteneur) a maintenant une région ; un délégué régional de cette région peut le trancher, un
délégué d'une autre région non.

**C2. Le rattachement confirmé juge aussi la région du tronçon posé.** Nouvelle garde `territoireConfirmationObservation` (région
actuelle de l'observation et région du tronçon posé, comme `territoireDefaut`) : un responsable régional reçoit 403 `HORS_PERIMETRE`
pour un tronçon d'une autre région (`REGION_INCONNUE` pour un tronçon sans région), rien n'est écrit ; un compte national pose un
tronçon de toute région. La suggestion n'est pas filtrée : elle peut montrer un tronçon que le responsable ne peut pas poser.

**C3. Un choix déclaré n'est gardé que si le serveur tient lui-même ce tronçon pour possible.** Règle retenue (la plus prudente des
pistes de la contre-revue qui garde l'usage prévu) : `CHOIX_AGENT_RETENU`, avec `ecart: false`, seulement si le tronçon choisi est à
portée, de qualité au moins 0,35, ET s'il est le premier candidat du serveur ou si le noyau rend lui-même une liste de candidats à
trancher (issue `CHOIX_AGENT`). Sinon, l'issue est exactement celle d'un `LOCAL_PROVISOIRE` : non rattachée, écart enregistré. Les
sondes S1, S2, S3 de la contre-revue sont des tests : S1 (rang 3, qualité 0) et S3 (qualité 0,25 derrière deux routes) ne sont plus
gardées, et S1 rend exactement la même issue que S2. Une propriété sur 400 tirages vérifie qu'un choix gardé est toujours crédible et
au premier rang ou dans la liste du noyau. Le cas prévu reste couvert : deux routes parallèles que le noyau ne départage pas (E10 du
banc), le choix de l'agent est gardé.

**C5. La confirmation écrit le détail.** Sur une observation arbitrée, `rattachementDetail` garde la décision de l'envoi et gagne
`confirmation` (tronçon, tronçon d'avant, PK, confiance, auteur, date) ; `regionSaisieId` s'efface ; l'audit porte l'avant et l'après de
ces champs. La phrase du validateur dit « rattachée ensuite par un responsable », puis ce que le serveur avait décidé à l'envoi. Une
observation saisie par formulaire ne reçoit pas de détail (la contrainte de la base l'interdirait).

**C4, consigné, non corrigé.** `sync/resolve` sur une observation arbitrée : une version locale qui ne portait que des champs arbitrés
s'applique comme `{ version + 1 }`, l'opération passe synchronisée sans rien changer ; et le contrôle territorial de la résolution juge
le `tronconId` local, qui ne sera pas écrit (refus 403 possible d'une résolution qui n'aurait appliqué que le texte). Les deux erreurs
vont dans le sens prudent. Corriger demande de lire l'observation avant le contrôle territorial : pas trivial, laissé ouvert. Un tel
conflit ne se crée plus par l'API depuis la correction de M2.

Preuves, avant puis après :

| Test | Avant | Après |
|---|---|---|
| `backend/src/api-v2/observations.routes.test.ts` et `defauts.routes.test.ts` (C1 : 4 + 2 cas) | 6 échecs sur 85 | 85 sur 85 |
| `backend/src/api-v2/observations.appariement.routes.test.ts` (C2 : 5 cas, C5 : 2 cas) | 3 échecs sur 16 | 16 sur 16 |
| `backend/src/terrain-direct/rattachement.test.ts` (C3 : S1, S2, S3, deux gardes, un cas, une propriété) | 5 échecs sur 34 | 34 sur 34 |
| `frontend/src/lib/rattachementDirect.test.ts` (phrase de la confirmation, phrase du choix gardé) | 3 échecs sur 23 | 23 sur 23 |
| Banc `pack-troncons`, section G (7 cas par l'application entière : C1, C2, C3, C5) | non lancé avant | 81 sur 81 |

Les cas G du banc n'ont été vus que verts : leur version « avant » est prouvée par les tests unitaires ci-dessus, pas par le banc. Le
premier passage du banc a échoué sur G1 par une attente fausse de ma part (rang 2 attendu, rang 3 réel : la route T1D, ajoutée plus haut
dans le banc, passe aussi devant) ; le comportement était le bon, l'attente est corrigée.

Vérifications d'ensemble (conteneur PostGIS jetable `g1-postgis`, `replay` à 102 migrations refabriqué, aucune donnée réelle) :

| Vérification | Résultat |
|---|---|
| `tsc` backend, `tsc` frontend | 0 erreur, 0 erreur |
| Suite backend complète | 311 fichiers sur 311, 6 614 tests passés (457 s, commit c9f7936). Une première passe (commit 84909e2) avait 310 fichiers sur 311 : `observations.photos.routes.test.ts` ne se chargeait plus, son faux module territorial ne déclarait pas la nouvelle garde ; corrigé (c9f7936), d'où la seconde passe |
| Bancs `sync`, `conflits-sync`, `mises-a-jour-terrain`, `territoire`, `controle-acces` | 67 sur 67, 43 sur 43, 199 sur 199, 97 sur 97, 82 sur 82 |
| Tests frontend des fichiers touchés et voisins | 10 fichiers, 199 tests, tous passés (bandeau, écrans, saisie directe, validation, synchronisation) |

Non refait : la suite frontend complète, les preuves par mutation, le banc des descentes (migration inchangée).
