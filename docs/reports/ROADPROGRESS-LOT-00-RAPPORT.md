# ROADPROGRESS VISUALIZER — Lot 0 : audit de l'existant (rapport)

> Livrable exigé par le prompt maître (section « Rapport après chaque lot ») et par le
> § 36 du complément d'architecture du cahier des charges v1.1. **Aucune migration, aucune
> table, aucune route, aucun formulaire n'a été créé pendant ce lot** (§ 36 : « Aucune
> migration ni nouvelle table ne doit être créée avant validation de ce rapport »).
> Lecture seule sur le code ; les seules commandes exécutées sont des tests, sur une copie
> jetable du dépôt.

## 0. Comment cet audit a été fait, honnêtement

Six auditeurs, dont cinq agents spécialisés à périmètres disjoints :

| Périmètre | Qui | Livré |
|---|---|---|
| Travaux / Projets / Chantiers / Inspections / OT / Marchés / Historique | agent | OUI (matrice + 6 réponses) |
| Médias / Missions / Observations / Sync / Capture terrain | agent | OUI (matrice + 6 réponses) |
| Sécurité / RBAC / clés de module / URLs médias / exports / tests | agent | OUI (matrice + inventaire tests) |
| Projets-voirie / réseaux concessionnaires / conflits / GDAL | agent | OUI (matrice + 5 réponses) |
| Référentiel géospatial (tronçons, axes, PK, ouvrages, portions, moteur) | agent | **Interrompu par limite d'usage** (message de service) — complété à la main par l'architecte intégrant, avec vérifications ciblées listées en § 8 |
| Méta-documents, branches, environnement, exécution des suites | architecte | OUI |

Aucun agent non réellement mobilisé n'est revendiqué. Le périmètre SIG complété à la main
couvre ce qui manquait à l'interruption : fonds de plan (`frontend/src/components/decision/carte/fonds.ts`),
types d'ouvrages (`backend/prisma/schema.prisma` l.112-131), portions homogènes (l.2642+),
routes tronçons (`backend/src/modules/troncons/troncons.routes.ts`), tuiles vectorielles
(`backend/src/tuiles/tuiles.routes.ts`), composants cartographiques (`frontend/src/components/geoportail/`),
absence d'entité « axe » (grep vide sur le schéma).

## 1. Environnement d'audit et branche canonique

**Le volume F: (dépôt de travail) est endommagé.** Bit « dirty » posé (`chkdsk F: /f`
recommandé, jamais lancé — accès exclusif requis, action utilisateur), index git corrompu
(`bad signature 0x00000000`), deux objets git illisibles, `packed-refs` tronqué. L'audit a
donc porté sur un **clone propre de GitHub** (`main`, commit `d377e2f`, 02/12/2026,
884 commits, 110 migrations, 129 modèles) ; le dépôt F: n'a subi aucune écriture git de
sauvegarde de résultat (un `read-tree` de récupération et un `fetch` ont été tentés avant
le constat d'endommagement ; le fetch a échoué sur l'objet corrompu, et toute écriture git
sur F: est depuis proscrite).

**Branche canonique : `main`.** Justification : le checkout F: (`fusion-0412`, 01/12) est
un ancêtre direct de `main` (48 commits de retard) ; le relevé de production consigné dans
`infra/deployer-console.sh` (02/12, après déploiement de `79a64fa`) donne **110 migrations
terminées, 0 en attente**, et `79a64fa` est dans `main` ; la pointe de `main` ajoute deux
commits de correctif (`2ddb8ef`, `d377e2f`) non déployés.

**Branches.** Sur 68 branches distantes : 54 fusionnées dans `main` (dont toutes celles
citées par le prompt maître : `feat/projets-voirie`, `feat/reseaux-integration`,
`feat/geoconv-gdal`, `feat/aide-decision`, `feat/observation-terre`,
`integration/depuis-vendredi`, `lot/03-map-matching` à son état fusionné, vagues 1-3,
`feat/ui-reseaux-workflow-v2`, `feat/gdal-branche-v2`). 12 divergentes, toutes périmées ou
reprises : `feat/gdal-branche` et `feat/ui-reseaux-workflow` sont marquées « wip, NON
VERIFIE, ne pas deployer » et leur contenu **intégré via leurs successeurs -v2** (code,
tests et e2e 14/16 présents dans main) ; `deploy/integration`, `fusion/a-terminer`,
`fusion/observation-terre`, `lot/14-consignes-dt`, `fusion-0412` sont des étapes
d'intégration antérieures (le correctif corridor de `fusion-0412` a été repris dans main
par `bdd81cf`/`fdd81cf`/`ea78c09`, message « repris de 6e46435 ») ;
`feat/geoportail-navigation-clavier` a été retirée volontairement (`c2b2b04`) ;
`audit/bdri-2.0` et `claude/optimistic-chaplygin-3c8bdd` sont de début septembre.
**Aucune ne porte de chantier en cours ; aucune fusion n'est nécessaire pour RoadProgress.**
Ne pas fusionner aveuglément : il n'y a rien à fusionner.

## 2. Tests réellement exécutés (commandes et résultats)

| Commande | Où | Résultat |
|---|---|---|
| `npm ci` + `prisma generate` + `npx vitest run` backend | clone main | **361 fichiers : 7 168 passés, 1 échec, 1 sauté** (7 170). Durée 1 093 s |
| `npx vitest run` backend | F: (fusion-0412) | 352 fichiers : **141 non chargés** (environnement F: corrompu), 4 109 passés, 6 échecs — non probants, volume endommagé |
| `npx vitest run` frontend | F: (fusion-0412) | 298 fichiers : **6 568 passés, 4 échecs**, 1 sauté — non rejoués sur le clone dans ce lot (à faire au Lot 7) |
| CI GitHub Actions | — | **Jamais exécutée** (compte verrouillé pour facturation, dit le workflow lui-même) |

L'unique échec backend sur le clone est un **test de performance machine-dépendant**
(`src/projets-voirie/formats/charge.test.ts` : lecture de 50 000 lignes CSV en 8,69 s au
lieu de < 6 s sur un poste de développement chargé). Ce n'est pas un défaut fonctionnel ;
il est à rejouer sur machine au calme avant toute conclusion.

## 3. Matrice exhaustive de l'existant (par module source)

Légende statuts : **présent+testé** (code et fichiers de test non nuls) ; **présent** ;
**partiel** ; **non trouvé** ; « déployé » jamais affirmé (non vérifiable depuis le dépôt).

### 3.1 Référentiel géospatial (tronçons, PK, ouvrages, portions, moteur)

| Objet | Constat vérifié | Statut | Réutilisable RoadProgress |
|---|---|---|---|
| Tronçons | `model Troncon` (261 387 lignes dont 1 691 réseau classé, 21 156,6 km — chiffres du 14/10, base réelle) ; API : liste, `/geo`, **`/itineraire`**, `/export`, `/:id/fiche`, CRUD, import Excel (`troncons.routes.ts:21-41`) ; filtre corridor « deux villes » récemment corrigé (`ea78c09`, `bdd81cf`, `fdd81cf`) | présent+testé | OUI — carte, fiches, itinéraires, corridor |
| PK | `pkDebut/pkFin` sur tronçons et chantiers ; extraction de sections PK (`propositions_localisation.sectionPk`, migration 20260905100000) ; géométrie de chantier dérivée `ST_LineSubstring` à la validation (`lib/geo.ts`) ; calibration partielle (552/1 691 tronçons, doc `docs/rai-v3/08`) | partiel | OUI avec prudence : ne jamais fabriquer un PK (règle du cahier §8 respectée par le code existant) |
| Ouvrages | `enum TypeOuvrage` **13 types** : PONT, DALOT, BUSE, RADIER, PONCEAU, MUR_SOUTENEMENT, TUNNEL, PASSERELLE, VIADUC + 4 linéaires (fossé, caniveau, glissière, signalisation) avec `abscisseDebutM/FinM` et `geomLigne` ; `geom` Point 4326 ; fiche, PK, route | présent+testé | OUI — sélection indépendante des sections, phases à configurer par type |
| Portions homogènes | `model Portion` (l.2642) : `tronconId`, `debutM/finM`, revêtement/état/praticabilité par codes de référentiel administrables, `PortionLignage` ; couche datée `PortionsDateLayer` sur la carte | présent+testé | OUI — distinctes des sections de travaux (distinction du cahier tenue dans le code) |
| Axes | **Non trouvé** : aucune entité Axe/Route/StructureRoute dans le schéma ; les axes sont portés par les noms/codes de tronçons (RN…) | absent | Lacune à traiter par convention de nommage, pas par une nouvelle table |
| Moteur cartographique | Leaflet 1.9.4 + react-leaflet 4.2.1 ; `GeoportailPage.tsx` **95 Ko** (découpage à prévoir) ; `components/geoportail/` : légende état, mesure, dessin de tronçon, déplacement d'ouvrage, **curseur temporel**, portions datées, superposition des constatés, relevés terrain, couches franchissements/voirie locale, symboles, clavier | présent+testé | OUI — c'est le socle Explorer |
| Fonds de plan | 3 réels : Plan clair (Esri gray), OpenStreetMap, **Satellite** (Esri World Imagery) — `fonds.ts` ; pas d'orthophoto nationale ni relief/MNT (non trouvé) | partiel | OUI — pas de fournisseur à ajouter |
| Tuiles vectorielles | `GET /api/public/tuiles/:z/:x/:y.mvt` (MVT du réseau, ETag, cache, plafond 600/min) | présent+testé | OUI — fond performant pour la carte dominante |
| Appariement | `/api/v2/geo/match` + batch ; `geo/appariement.ts` (ST_DWithin, fenêtre 2 km, confiance) ; suggestion/confirmation de rattachement sur observations | présent+testé | OUI |
| Aide à la décision | `components/decision/` : `CarteDecision` avec **`usePleinEcran`**, `BandeauFraiseur` [fraîcheur des données], KPI, filtres, onglets, rapports, simulation ; « frise » : non trouvé sous ce nom, équivalents = `CurseurTemporel` + derniers relevés | présent+testé | OUI — primitives plein écran et fraîcheur directement transférables |

### 3.2 Travaux / Projets / Chantiers / Inspections / OT / Marchés

| Objet | Constat vérifié | Statut | Réutilisable RoadProgress |
|---|---|---|---|
| Chantier (l'agrégat « projet » réel) | `Chantier` : tronçon unique + `pkDebut/pkFin` + `geom` dérivée à la validation de proposition ; `avancementPct` entier saisi à la main ; 4 dates ; montants masqués sans module marchés ; `/api/chantiers/geo` GeoJSON prêt | présent+testé | OUI — c'est le « projet » de RoadProgress |
| Sections de travaux | **`ChantierSection` existe** (migration 20261027110000) : lien chantier×(tronçon entier / portion / intervalle `debutM/finM`), retrait logique historisé ; sans avancement ni activités — « le BDRI relie, il ne gère pas les travaux » | présent+testé (lien spatial) | OUI — ne PAS créer de seconde entité section |
| Activités de travaux (débroussaillage→équipements) | **Non trouvé** : ni catalogue, ni enum, ni dates ; seul `TypeInterventionOT` (7 types grossiers, dont DEBROUSSAILLAGE) et du texte libre (`Inspection.defautsConstates`) | absent | **Lacune n° 1** — Lot 1 doit proposer le modèle minimal activité×section |
| Inspections | `Inspection` : tronçon OU ouvrage, `dateInspection` bornée, `etatObserve`, `constatDefauts`, photos texte, **validation v2** (`/v2/inspections/:id/validation` : anti-auto-validation, refus motivé, historique) ; 4 types dont POST_TRAVAUX (exige intervention, état mesuré, ≥1 photo) | présent+testé | OUI — source d'états datés |
| Ordres de travaux | `OrdreTravaux` : statuts complets, photos **AVANT/PENDANT/APRES** géolocalisées et datées (`OtPhoto.priseLe`), `OtHistorique` (chaque transition datée), conversion OT→Chantier | présent+testé | OUI — meilleure matière pour la chronologie et l'avant/après |
| Marchés / avancement | `Marche`, `Decompte`, `AvancementMarche` (4 séries mensuelles physique/financier), courbe-S avec interpolation **théorique** marquée telle ; **modules gelés (B-08)** : hors périmètre RoadProgress, référence contractuelle = DigitalRoad | présent+testé | Lecture de contexte seulement ; jamais dans le visualiseur |
| Historique/audit | `audit_logs` before/after par écriture ; `/api/audit` filtré par module ; `validations` polymorphe ; `valeurs_qualite` (constat≠saisie, confiance) | présent+testé | OUI |

### 3.3 Médias / Missions / Observations / Sync / Capture terrain

| Objet | Constat vérifié | Statut | Réutilisable |
|---|---|---|---|
| Photos | `MediaObservation`/`MediaDefaut` : sha256 unique (dédup), `capturedA` (capture) ≠ `createdAt` (dépôt), lat/lon/précision/cap ; **pas de lecture EXIF** ; **vignettes jamais générées** (`cheminVignette` jamais écrit) ; service authentifié `/api/photos/:filename` (propriétaire→module→permission, 404 uniforme), **URLs permanentes, pas de signées** | présent+testé | OUI — mais galerie volumineuse exige vignettes (Lot 3) |
| Vidéos | **Non trouvé** — aucun MIME vidéo accepté ni lecteur ; le commentaire du schéma promet « video » sans l'implémenter | absent | Lacune à afficher comme limite, pas à masquer |
| Notes vocales | Type AUDIO avec signature binaire vérifiée (5 Mo) | présent+testé | OUI |
| Missions | Cycle complet, périmètre par agent (`perimetre()`), filtre régional, pack hors-ligne corridor | présent+testé | OUI |
| Observations | Statuts BROUILLON→PROPOSEE→VALIDEE/REJETEE/CONVERTIE, validation tierce (`validationPermise`), 3 dates distinctes (constat/saisie/validation), rattachement spatial proposé puis confirmé, `confianceAppariement` | présent+testé | OUI — colonne vertébrale de la chronologie honnête |
| Sync terrain | Idempotence `clientOperationId`, conflits à double payload jamais fusionnés, appareils révoqués refusés, lot ≤100 | présent+testé | Sans objet (visualiseur en lecture) |
| Capture-terrain (02/12) | Photos automatiques par distance/secousses/mode route/ouvrage à l'approche, `natureCapture='PHOTOS_AUTO'` exclue des relevés ; paramètres administrés ; jamais mesuré sur un vrai téléphone (dit par le code) | présent+testé (labo) | Flux de médias futurs |

### 3.4 Voirie urbaine / réseaux concessionnaires / conflits

| Objet | Constat vérifié | Statut | Réutilisable |
|---|---|---|---|
| Voirie urbaine | `VoirieLocale` (OSM promue), couche publique bbox+plafond `/api/public/voirie-locale/geo`, prédicat partagé `fragmentPerimetre("voirie")` | présent+testé | OUI — couche contextuelle |
| Réseaux concessionnaires | Par projet derrière clé module `projets-voirie` : `GET /:id/carte` GeoJSON borné (5 000/20 000 objets, bbox, simplification au zoom, 504, trace de consultation AVANT remise, `no-store`) ; quarantaine ; confidentialité par lignée avec plancher | présent+testé | OUI en couches activables selon droits |
| Conflits d'emprise | `GET /:id/conflits` : **compteurs par statut + liste résolue** (statut synthétique déjà exposé) ; qualification/clôture/décisions restent dans le module | présent+testé | OUI — affichage seul, jamais de workflow parallèle |
| ACL concessionnaires | 7 niveaux réels : clé module (échec fermé) → rôle → périmètre régional 404 masqué → statut des jeux → visibilité dossiers → confinement référents → plancher de confidentialité ; aucune donnée réelle dans le dépôt (fixtures synthétiques) | présent+testé | À respecter telle quelle |
| GDAL | Backend complet mais **inerte** : interrupteur `PROJETS_VOIRIE_GDAL` désactivé par défaut, conteneur `infra/geoconv` hors déploiement | présent (non activé) | Sans objet pour RoadProgress |

### 3.5 Sécurité / RBAC / tests (socle)

Vérifié par l'auditeur sécurité : JWT access/refresh rotatif relu en base à chaque requête ;
4 rôles (ADMIN, GESTIONNAIRE, INSPECTEUR, LECTEUR — le LECTEUR collecte, propose, suit,
ne tranche rien) ; 18 clés de module (liste vide = aucun module, correction du 05/09) ;
`MODULE_PAR_ENTITE` aligne l'audit ; périmètre territorial 404 uniforme ; anti-sondage
photos ; liste blanche publique testée comportementalement (`routes-authentifiees.test.ts`,
>150 routes) ; exports serveur gouvernés (liste blanche SQL, journal + empreinte SHA-256
AVANT remise) ; balayeur de secrets. **Inventaire tests : 348 fichiers backend, 324
frontend, 34 specs e2e, 73 bancs d'intégration (base locale requise), CI 4 jobs jamais
exécutée.**

## 4. Réponses aux six questions du cahier (§ « Le module doit répondre à six questions »)

1. **Où se situe le projet ?** Oui : `Chantier` avec région, tronçon, géométrie dérivée ;
   `/api/chantiers/geo`, `/api/public/carte/geo`, carte Leaflet + fonds 3, MVT réseau.
2. **Quelle portion de route ?** Oui : `pkDebut/pkFin`, `ChantierSection` (tronçon/portion/
   intervalle), `/api/troncons/itineraire`, corridor deux villes ; PK jamais fabriqué.
3. **Quelles activités par section ?** **Non** : aucune entité activité — texte libre et
   7 types OT seulement. C'est la lacune métier majeure (Lot 1).
4. **Quels ouvrages concernés ?** Oui : 13 types dont linéaires, PK/route/GPS, fiche ;
   liaison chantier↔ouvrage à vérifier par géométrie (pas de FK directe) — constaté.
5. **Comment cela a-t-il évolué ?** Partiellement : `audit_logs`, `OtHistorique`,
   `AvancementMarche` mensuel, 3 dates d'observation, curseur temporel du géoportail,
   derniers relevés par tronçon. **Aucun état à date T** : la chronologie devra être un
   service de lecture recomposant ces sources, sans interpolation inventée (les trous de
   données restent visibles — exigence §13).
6. **Quelles images/observations ?** Oui : photos sha256 géolocalisées avec capture≠dépôt,
   AVANT/PENDANT/APRES sur OT, observations validées ; pas de vidéo, pas de vignettes,
   pas d'index global de médias par projet/axe/section (lacune n° 2 — API de lecture à
   créer, sans copie de données).

## 5. Distinctions métier du § 34, vérifiées dans le code

| Distinction exigée | Vérifié |
|---|---|
| Tronçon ≠ portion homogène ≠ section de travaux | OUI : trois entités distinctes (`Troncon`, `Portion`, `ChantierSection`), chacune avec son rôle |
| Section ≠ activité ; plusieurs activités par section | Modèle prêt pour les activités multiples ; l'entité activité n'existe pas encore |
| Ouvrage ≠ réseau concessionnaire | OUI : `Ouvrage` (référentiel) ≠ `ObjetProjet` (jeux de données projets-voirie) |
| Réseau ≠ conflit d'emprise | OUI : `ObjetProjet` ≠ `ConflitProjet` (clé SHA-256 stable, jamais supprimé) |
| Avancement physique ≠ financier ≠ couverture documentaire | OUI : `avancementPct` (physique saisi), `AvancementMarche` (4 séries), aucun calcul pondéré global (non trouvé — conforme au refus du cahier) |
| Déclaré ≠ constaté ≠ vérifié ≠ validé | OUI : `valeurs_qualite` (OBSERVED/IMPORTED_UNVERIFIED/DERIVED/CONFLICTING/UNKNOWN), `StatutValidation`, `validations` ; le vocabulaire réel du dépôt est « saisie/relevé/validé », à utiliser tel quel |
| Capture ≠ import ≠ enregistrement ≠ validation | OUI : `capturedA`/`createdAt`/`observeA`/`valideeA` ; photos Inspection/Ouvrage (tableaux) sans dates — écart constaté et à afficher comme limite |

## 6. Écarts documentation vs code (à corriger ou à assumer)

1. Commentaire du schéma promet « video » : aucun support vidéo. À corriger au Lot 3 ou
   afficher « non supporté ».
2. `Chantier.statutValidation` + « Chantier » dans `ENTITES_VALIDABLES` sans aucun
   endpoint qui l'écrive ; `ValeurQualite` jamais écrite pour Chantier. Brancher ou retirer
   (décision AGEROUTE, hors Lot 0).
3. Rapports de lots (LOT-UI-B, LOT-B2, ETAT-GLOBAL, PLAN-EXECUTION, AGENTS.md) décrivent
   UI réseaux/workflow et GDAL comme non fusionnés : le contenu est intégré dans main via
   les vagues -v2 ; seule l'activation GDAL reste à faire. Les docs de déploiement se
   bornent eux-mêmes à juste titre (« jamais sur ce document »).
4. « navigation.ts 7 espaces » vs 15 espaces réels ; compteur migrations périmé dans
   DEPLOIEMENT-MODULE.md (08/11) devant le relevé du 02/12.
5. Pseudo-statut « EN_RETARD » calculé côté client, absent de l'enum — affichage seulement.

## 7. Architecture d'intégration recommandée (pour validation avant Lot 1)

**Principe directeur : RoadProgress est une couche de lecture et de mise en scène.** Il
n'écrit jamais dans les modules sources (aucune écriture métier), ne crée aucun second
registre, et chaque objet servi porte le contrôle d'accès de son module source, recalculé
côté serveur à chaque requête.

1. **Consommation par les API/services internes existants** : chantiers (`/api/chantiers`,
   `/geo`, sections v2), tronçons (`/geo`, `/itineraire`, `/fiche`, MVT), ouvrages,
   observations/missions v2, photos (`/api/photos`), conflits (`/api/v2/projets-voirie/:id/conflits`
   — compteurs), voirie publique. Contrats d'échange : identifiant stable (UUID/cle SHA-256),
   géométrie 4326, dates métier, provenance (`valeurs_qualite`), statut de validation,
   pagination curseur (déjà la norme v2), filtres, et **contrôle d'accès par objet**.
2. **Pas de cache maître** : toute projection technique (vignettes, tuiles privées,
   instantané de scène) est identifiée, traçable, actualisable, non éditable — conforme §33.
3. **Deux options d'accès, tranchées au Lot 1** : (a) agrégateur `/api/v2/roadprogress/*`
   en lecture pure, filtrant chaque objet par le module de son entité (pattern `/api/search`
   et `moduleProprietaire`) — recommandé ; (b) clé de module `roadprogress` en interrupteur
   d'administration, jamais en super-clé (l'incident `/api/search` est la leçon).
4. **Invariants sécurité non négociables** (issus de l'audit) : chaque route derrière
   `requireAuth` (la liste blanche testée attrape tout oubli) ; périmètre recalculé serveur
   en Explorer, en Présenter et à l'export ; médias uniquement via la chaîne
   propriétaire→module (jamais d'URL `<img src>` directe) ; exports = contrat
   `export.routes.ts` (journal + empreinte AVANT remise) ; masquage avant capture plein
   écran (pattern `GeoportailPage.masquerPourExport`) ; 404 uniforme hors périmètre.
5. **Le plein écran** réutilise `usePleinEcran` (Aide à la décision) ; la fraîcheur des
   données réutilise `BandeauFraicheur` ; le curseur temporel réutilise `CurseurTemporel`.

## 8. Extensions strictement nécessaires (liste fermée proposée pour le Lot 1)

| Extension | Justification (lacune confirmée par audit) | Forme |
|---|---|---|
| **Activité de travaux sur section** | Aucune entité activité nulle part ; le cahier §9 exige plusieurs activités simultanées/successives par section, avec état documentaire et dates | Modèle minimal : activité×`ChantierSection`, type administrable, état visuel, dates début/fin, provenance, statut de validation — migration réversible, reliée à `Troncon`/`Ouvrage` existants |
| **Scène de présentation / Présentation / Version figée** | Rien n'existe (non trouvé) ; §15 exige zoom, couches, date, sélection, média, commentaire, reproductibilité | 3 tables visualiseur pures (aucune donnée métier copiée ; la version figée conserve identifiants+versions des sources) |
| **API de lecture « galeries/chronologie »** | Aucun index de médias par projet/axe/section/PK/date (lacune n° 2) ; aucun état à date T | Routes de lecture recomposant jointures existantes ; **aucune table de copie** |
| **Vignettes (technique)** | `cheminVignette` jamais écrit ; galerie de milliers de clichés impossible en blob plein format | Pipeline asynchrone, projection technique non-maître (§33) — Lot 3 |

**Ne crée PAS** (couvert ou interdit) : registre de projets (Chantier), sections de
travaux (ChantierSection), ouvrages, réseaux, conflits, médias, missions, observations,
avancement pondéré (interdit sans méthode approuvée), et aucune table `rai_`/parallèle.

## 9. Plan de fichiers prévisionnel (lots 1-7), pour validation

- Backend : `backend/src/api-v2/roadprogress.routes.ts` (+ `.service.ts`, `.test.ts`) ;
  modèle activités/scènes dans `backend/prisma/schema.prisma` + migration + **descente**
  (la norme du dépôt l'exige) ; journal d'export via `ExportJournal` existant.
- Frontend : `frontend/src/pages/roadprogress/` (Explorer), composants extraits de
  `GeoportailPage.tsx` (95 Ko — le découpage est l'occasion, pas l'objectif), mode Présenter
  réutilisant `usePleinEcran`/`BandeauFraicheur`/`CurseurTemporel` ; galerie étendant
  `PhotoGallery` (blob authentifié).
- Tests : unitaires par route (pattern vitest du dépôt), e2e Playwright dédiés
  (specs 41+), bancs SQL si requêtes spatiales nouvelles.
- Lots dans l'ordre du cahier : 1 modèle minimal (activités/scènes), 2 carte+fiches,
  3 galerie+comparaison, 4 chronologie, 5 présentation/scènes, 6 exports, 7
  performance/sécurité/recette/documentation. Rapport `ROADPROGRESS-LOT-XX-RAPPORT.md`
  à chaque lot.

## 10. Risques, points en attente, état production

- **F: à réparer avant tout développement local** : `chkdsk F: /f` (accès exclusif,
  action utilisateur), puis re-cloner proprement depuis GitHub. Jusque-là, travailler
  depuis un clone sain.
- Chantiers/marchés/décomptes **gelés** (B-08, décision AGEROUTE) : RoadProgress les lit
  (statut, avancement, géométrie) mais n'en fait aucune gestion.
- Pas de vidéo, pas d'EXIF, métadonnées photos Inspection/Ouvrage pauvres : afficher
  « non renseigné » plutôt que d'inventer (§22 du cahier).
- Export image/PDF navigateur non journalisé : le Lot 6 devra soit passer par les exports
  serveur gouvernés, soit tracer déclarativement.
- GDAL inerte (sans objet ici) ; production **non vérifiable** depuis le dépôt — dernier
  relevé consigné : 02/12, 110 migrations, 0 en attente, module projets-voirie absent
  de la prod au 08/11 et aucune donnée plus fraîche ; tout déploiement restera soumis à
  validation humaine explicite et au script `infra/deployer-console.sh`.

## 11. Décisions attendues avant le Lot 1

1. Valider la présente architecture d'intégration (§7) et la liste fermée des extensions (§8).
2. Trancher l'option d'accès : agrégateur de lecture seul (recommandé) vs clé de module
   `roadprogress` en plus.
3. Vocabulaire et nomenclature des activités (12 activités du cahier §3.3 vs 7 types OT
   existants) : liste administrable à figer avec la DT.
4. Statut des chantiers non validés à l'écran (brancher `statutValidation` chantier ou
   l'afficher comme limite).
5. Lancement du `chkdsk F: /f` par l'utilisateur, puis re-clone du poste de travail.
