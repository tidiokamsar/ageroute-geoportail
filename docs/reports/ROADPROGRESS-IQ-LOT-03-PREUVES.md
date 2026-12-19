# ROADPROGRESS INTELLIGENCE -- Lot 3 IQ : Preuves (rapport)

> Cahier : RoadProgress Intelligence v1.1, §14 « Index médias, galerie, vignettes, métadonnées,
> comparaison, vidéo ». Branche : `feat/roadprogress-iq-lot3-preuves`, clone local, base de
> départ `origin/main` `d1ee483` (Lot 2 IQ dossiers 360). Contrat écrit avec le code :
> `docs/roadprogress/CONTRAT-LOT-03-IQ.md`.
> **Rien déployé, rien poussé, aucune migration, aucune écriture métier** (les seules écritures
> admises et réalisées sont les dérivations techniques des vignettes, dans un dossier distinct).

## 1. Audit préalable : ce qui existait déjà (sources de médias)

| Source | Table / modèle | Métadonnées portées | Chaîne de droits | Lecture existante |
|---|---|---|---|---|
| Photos et notes vocales d'observations | `MediaObservation` (`type` PHOTO/AUDIO) | sha256 UNIQUE, mimeType, tailleOctets, lat/lon/precisionM/cap, `capturedA` (capture, défaut = dépôt), createdAt (dépôt), `cheminVignette` (JAMAIS peuplée), analyse vision (non branchée) | `GET /api/photos/:fichier` refait propriétaire (auteur/missions/responsable) + périmètre régional + module `inspections` | Chronologie du projet (lot 3 de Codex) : métadonnées réduites, pas d'empreinte ni de taille ni d'auteur ni de validation |
| Photos de défauts | `MediaDefaut` (même forme) | idem + `defaut.statutValidation`, constatant | idem (`perimetreDefauts`) | Détail d'un défaut (`GET /api/v2/defauts/:id`) seulement : aucun index transversal |
| Photos AVANT/PENDANT/APRES d'OT | `OtPhoto` | fileName, type, lat/lon, `priseLe` (capture), `priseParId` (JAMAIS exposé par le module), pas de createdAt, pas de sha256 ni taille ni MIME | `GET /api/photos/:fichier` : OT + région de l'OT + module `ordres-travaux` | Chronologie du projet |
| Photos d'ouvrages | `Ouvrage.photos String[]` | NOM DE FICHIER SEUL : aucune date, position, empreinte, MIME, taille, auteur | `GET /api/photos/:fichier` : module `ouvrages` | Fiche géoportail ; comptées mais non listées dans la fiche RoadProgress (Lot 2 IQ) |
| Photos d'inspections | `Inspection.photos String[]` | NOM DE FICHIER SEUL | `GET /api/photos/:fichier` : module `inspections` + restriction PAR INSPECTEUR (un non-responsable ne sert que les siennes) | Module Inspections seulement |
| Pièces de tronçons | `Document` | titre, type, année, MIME, sizeBytes, createdAt (dépôt), tronçon | `GET /api/documents/:id/download` : module `documents` + territorial | Chronologie (qualifiées « contexte tronçon », jamais pièces du chantier) |
| Vidéo | -- | **AUCUNE source** : `upload-photo` n'accepte que jpg/jpeg/png/webp, `upload-audio` que les types audio ; aucun `video/` MIME dans le schéma ni les routes ; `MediaObservation.type` ne reçoit que PHOTO et AUDIO. Vérifié par recherche exhaustive (`video/` : zéro occurrence hors un test de terrain). | -- | -- |
| Vignettes | -- | `cheminVignette` sur `MediaObservation` et `MediaDefaut`, JAMAIS écrite (lecture seule dans deux routes, aucune écriture dans le dépôt). Aucune bibliothèque de traitement d'image dans `backend/package.json`. La galerie en production charge les originaux paginés et en `loading="lazy"`. | -- | -- |

Conclusion de l'audit : les métadonnées exigées par le §8.2 existent dans les sources mais
AUCUNE lecture transversale ne les réunit ; l'index archivé (`archive/roadprogress-explorer-local-2026-12`,
route `/projets/:id/medias` + `GalerieProjet.tsx`) servait un sous-ensemble sans empreinte, sans
validation, sans dépôt pour les OT, sans défauts ni pièces ni photos d'ouvrages, sans filtres de
dates ni d'état : il a servi d'inspiration de forme, sans être réintroduit.

## 2. Décisions prises et justifiées

| Décision | Choix | Justification |
|---|---|---|
| UN index serveur, pas plusieurs lectures parallèles | `GET /projets/:id/medias` recompose les cinq sources, filtres appliqués DANS le SQL de chaque source, comptes dérivés des lectures filtrées | §8.1 « galerie par projet... filtres » + consigne (une route de lecture). Les compteurs respectent donc le périmètre (totaux compris), même règle que `roadprogress-carte.routes.ts` |
| Tout lien servi = `CONFIRME`, jamais de proximité | Le champ `rattachement.typeLien` vaut toujours `CONFIRME`, `detail` décrit la chaîne réelle de clés étrangères ; l'absence de la table « proposés » est SERVIE (`capacites.liensProposes`) et affichée | §8.3 et §5.6 : une proximité ne confirme rien. Construire une correspondance spatiale ou d'intervalle aurait inventé une règle métier non approuvée (§2.3) -- aucune n'est calculée, y compris pour les sections |
| Galeries par section et par activité NON livrées | Écran : « non disponible -- aucun lien média-section ni média-activité n'existe en base » | Aucun lien réel ne le permet (constat déjà posé par le Lot 2 IQ pour les « pièces rattachées » d'activité) ; inventer un rattachement par intervalle ou proximité serait une règle non approuvée |
| Galerie par ouvrage = filtre `?ouvrage=` sur l'index | Clé métier `ouvrageId` (observations, défauts, OT) + photos de l'ouvrage lui-même | C'est le seul objet hors projet qui porte un lien réel vers les médias. La règle est la même que celle du Lot 2 IQ (« jamais la proximité ») |
| Photos d'inspections HORS index | Exclues, raison servie par l'écran | Leur règle d'accès est PAR INSPECTEUR (`photos.routes.ts`) : un index agrégé révélerait leur existence à un compte qui n'y a pas droit. Le refus par défaut prime |
| Auteur = celui que la source expose déjà | `agent.nomComplet` (observation), `constatePar.nomComplet` (défaut) ; `null` pour OT (le module ne l'expose pas, l'index non plus) et ouvrages | Politique de confidentialité du dépôt : ne pas exposer plus que les modules sources (chronologie et fiches exposent déjà ces noms) |
| Trois temps distincts et libellés | `captureLe`, `deposeLe`, `valideLe` servis séparément ; la validation du constat porteur vient de `observations.valideeA` + validateur, ou de la dernière ligne de la table commune `validations` pour les défauts | §8.2 « Temps » : jamais une date à la place d'une autre ; un média sans la date demandée n'entre jamais dans une fenêtre (même règle que la chronologie) |
| Position avec sa source | `position.source` = texte disant « déclarées à la capture par l'appareil, aucune vérification du serveur » | §8.2 « Position ... et source de la position » : le dépôt ne vérifie pas les coordonnées client ; le dire, pas le simuler |
| Statuts dans le vocabulaire de chaque source | Filtre `statut` acceptant les deux vocabulaires (StatutObservation, StatutValidation), chaque valeur appliquée à sa source | §5.7 : afficher les statuts du système source sans les réinterpréter |
| Capacités servies par l'API | `capacites` : `video`, `vignettes`, `liensProposes`, chacune `{ disponible, raison }` | L'écran n'invente jamais une indisponibilité ni sa raison ; la raison est la même pour tous les clients |
| Vignettes : DÉRIVATION LIVRÉE (les conditions de la consigne sont réunies) | sharp 0.35.6 version exacte ; dossier distinct `uploads/photos/vignettes/` même nom ; original jamais modifié ; même chaîne de droits que l'original ; script idempotent ; génération en arrière-plan par l'index + à la première demande ; build Docker prouvé (section 5) | Consigne du lot : chaque condition était vérifiable, chacune est remplie et prouvée. Voir la section 5 pour les preuves et la section 8 pour les risques |
| `cheminVignette` laissée inutilisée | La vignette se déduit du nom de l'original ; la colonne n'est pas peuplée | L'écrire depuis une consultation serait une mutation de table métier non auditée (règle 3 du dépôt : toute écriture est auditée) et redondante avec la convention de nommage. Dit au contrat §2.1 et à l'écran |
| Vidéo : rien ajouté | Écran : « Lecture vidéo : non disponible » + raison servie ; le rapport le consigne | Aucune source (section 1) ; ajouter un lecteur sans source aurait fabriqué une capacité |
| Règle de prudence (§8.3) | Note visible au-dessus des médias de l'index : « une photo géolocalisée est une preuve visuelle de contexte. Elle ne certifie ni quantité exécutée, ni conformité technique, ni réception, ni paiement » | Exigence explicite du lot ; présente aussi dans la `note` de l'API |
| Aperçus : vignette puis original, tout en blobs | `ApercuPreuve` tente `/photos/vignettes/<f>` puis retombe sur `/photos/<f>` ; blobs révoqués ; notes vocales à la demande ; pièces par la route Documents | Jamais d'URL en dur (consigne) ; les deux routes refont les droits à chaque demande (RP-NF-011) |

## 3. Ce qui a été développé

### 3.1 Backend (lecture seule sur les données métier, zéro migration)

- `backend/src/roadprogress/preuves.service.ts` (nouveau) : `lirePreuvesProjet` (cinq sources,
  SELECT nommés colonne par colonne, aucun champ financier ; fenêtres de dates par source ;
  statuts par vocabulaire ; filtre ouvrage par clé métier ; plafonds 300/300/300/200/200 avec
  `tronque` ; tri par ancre décroissante, sans date en dernier ; `capacitesPreuves`),
  `TYPES_PREUVES`, `STATUTS_PREUVES`, `PLAFONDS_PREUVES`.
- `backend/src/api-v2/roadprogress.routes.ts` : route `GET /projets/:id/medias` (zod strict,
  422 sur type ou statut inconnu, 404 uniforme, `filtreRegion` sur le projet).
- `backend/src/modules/photos/vignettes.service.ts` (nouveau) : `genererVignette` (sharp,
  EXIF `rotate()`, 480 px `withoutEnlargement`, jpeg 70, écriture temporaire + renommage,
  idempotente, jamais d'exception remontée), `planifierVignettes` (file séquentielle
  silencieuse), `cheminVignetteDe` (basename : traversée impossible), `vignetteExiste`,
  `estImageTeleversee`, `typeMimeVignette`, `DOSSIER_VIGNETTES`, `LARGEUR_VIGNETTE`.
- `backend/src/modules/photos/photos.routes.ts` : route `GET /vignettes/:fichier`, la même
  chaîne `moduleProprietaire` -> module -> permission que l'original, 404 uniforme,
  `Cache-Control: private, no-store`.
- `backend/scripts/regenerer-vignettes.ts` (nouveau) : reconstitution IDEMPOTENTE des
  dérivations manquantes des trois sources image ; ne modifie jamais un original ; compte
  créées / existantes / en échec.
- `backend/src/securite/inventaire-acces.test.ts` : entrée `SANS_GARDE_TERRITORIALE` de la
  route `/projets/:id/medias` avec sa raison (modules recalculés dans le handler, périmètres
  dans les `where`).
- `backend/package.json` + lockfile : dépendance `sharp` en version EXACTE `0.35.6`
  (registre npm, dernier `latest` au moment de l'écriture ; pin exact volontaire pour des
  binaires préconstruits reproductibles, en écart explicite de la convention `^` du dépôt).

### 3.2 Frontend

- `frontend/src/lib/roadprogressApi.ts` : types `PreuveRp`, `ReponsePreuvesRp`,
  `FiltresPreuves`, `lirePreuvesProjet` (l'unique lecture serveur de l'index).
- `frontend/src/pages/roadprogress/PreuvesProjet.tsx` (nouveau) : index des preuves avec
  filtres (type, état du constat porteur par optgroup de vocabulaire, ouvrage par clé métier,
  capture du/au, dépôt du/au, effacer), comptes du périmètre, mentions de troncature et de
  modules absents, règle de prudence en note visible, carte par média (aperçu vignette puis
  original en blobs authentifiés, note vocale à la demande, pièce téléchargée par la route
  Documents, pagination 12), métadonnées complètes dans un `details` (« Toutes les
  métadonnées ») avec « Non renseigné » pour toute valeur absente, capacités non disponibles
  repliées avec leurs raisons servies, galeries par section/activité dites indisponibles avec
  leur raison.
- `frontend/src/pages/roadprogress/ExplorerPage.tsx` : l'index précède `GalerieChronologie`
  dans l'onglet Médias ; les archives existantes (chronologie, comparaison, film, notes,
  documents) restent inchangées.

## 4. Exigences de la section 8 : couvertes / partielles / non couvertes

| Exigence (§8) | État | Détail et raison |
|---|---|---|
| §8.1 Galerie par projet | **Couvert** | Index du projet, une lecture, pagination |
| §8.1 Galerie par section | **Non couvert, dit** | Aucun lien média-section en base ; aucune règle d'intervalle approuvée : rien d'inventé |
| §8.1 Galerie par activité | **Non couvert, dit** | Aucun lien média-activité en base (déjà constaté au Lot 2 IQ) |
| §8.1 Galerie par ouvrage | **Couvert** | Filtre `?ouvrage=` par clé métier (`ouvrageId`), photos de l'ouvrage incluses |
| §8.1 Galerie par mission | **Non couvert, dit** | Aucun lien média-mission direct (les médias passent par l'observation ou le défaut) ; non demandé par la consigne du lot |
| §8.1 Galerie par période | **Couvert** | Fenêtres de capture et de dépôt, bornes indépendantes |
| §8.1 Filtres date de capture / dépôt / type / état de validation | **Couvert** | Voir contrat §1.1 ; un média sans la date demandée n'y entre jamais |
| §8.1 Filtres auteur / activité / PK | **Non couvert, dit** | Aucune colonne d'auteur unique sur les médias ; le PK porte sur l'observation, pas le média : ces filtres créeraient des règles non approuvées |
| §8.1 Vignettes générées en arrière-plan, chargement progressif | **Couvert** | File d'arrière-plan alimentée par l'index + génération à la première demande + script idempotent ; originaux en `loading="lazy"`, paginés |
| §8.1 Lecture vidéo et formats autorisés | **Non couvert, dit** | Aucune source vidéo dans les modules (section 1) ; l'écran porte la raison servie par l'API |
| §8.1 Comparaison avant/après | **Couvert (existant repris)** | Côte à côte de `GalerieChronologie` (production), inchangée ; le curseur n'existe pas dans l'existant non plus (écart hérité, dit dans son rapport) |
| §8.1 Navigation chronologique d'une série | **Couvert (existant repris)** | Film et frise de `GalerieChronologie`, inchangés |
| §8.1 Téléchargement et partage selon les droits | **Couvert** | Pièces par la route Documents ; photos/audio par `/api/photos` ; aucun partage direct nouveau |
| §8.2 Identité (identifiant, SHA-256, MIME, taille, format) | **Couvert** | Servi quand la source le porte ; `null` sinon (OT, ouvrages, pièces sans empreinte), « Non renseigné » à l'écran |
| §8.2 Temps (capture, dépôt, validation séparées) | **Couvert** | Trois champs distincts et libellés ; la validation vient de la source (valideeA / table `validations`) ; « version du média » : seule la version du CONSTAT existe (observations.version) -- non affichée, non exigée par la consigne du lot |
| §8.2 Position (lat/lon, précision, cap, source) | **Couvert** | Servis avec `position.source` ; absent quand la source ne porte pas (OT : sans précision ni cap ; ouvrages : rien) |
| §8.2 Auteur selon la politique de confidentialité | **Couvert** | Agent / constatant exposés comme dans les modules ; OT et ouvrages : `null` assumé et dit à l'écran |
| §8.2 Rattachement avec type de lien | **Couvert** | `CONFIRME` + détail + identifiants cibles ; « proposé » : table inexistante, dit ; « proximité indicative » : rien n'est servi par proximité, donc rien à étiqueter |
| §8.2 Traçabilité (original préservé, transformations, journal d'accès) | **Partiel** | Original préservé (testé : octets identiques) ; dérivations identifiées par convention ; le journal d'accès aux médias n'existe pas dans le dépôt (aucune table), dit -- non créé (écriture hors périmètre) |
| §8.3 Règle de prudence | **Couvert** | Note affichée au-dessus des médias + `note` API |
| RP-NF-011 (aucun fichier privé par URL publique, droits revalidés au téléchargement) | **Couvert** | Vignettes servies par la même chaîne que l'original, `private, no-store` ; aucun dossier statique ; testé |

## 5. Tests réellement exécutés (résultats chiffrés)

| Commande | Résultat |
|---|---|
| `npx tsc -p tsconfig.json --noEmit` (backend) | 0 erreur |
| `npx tsc --noEmit -p .` (frontend) | 0 erreur |
| `npx tsc --noEmit --strict ... scripts/regenerer-vignettes.ts` (le script est hors `tsconfig.json`, vérifié seul) | 0 erreur |
| **Passe FINALE backend** : `npx vitest run roadprogress-preuves (26, nouveau) + vignettes (12, nouveau) + photos.access (12) + observations.photos (10) + inventaire-acces (27) + roadprogress.routes (48) + roadprogress-dossiers (10) + roadprogress-carte (25) + routes-authentifiees (9)` | **179 passés, 0 échec** |
| **Passe FINALE frontend** : `npx vitest run PreuvesProjet.test.tsx (7, nouveau) + ExplorerPage.test.tsx (25) + GalerieChronologie.test.tsx (2) + archives.test.ts (2)` | **36 passés, 0 échec** |
| `npx eslint` sur PreuvesProjet.tsx, PreuvesProjet.test.tsx, ExplorerPage.tsx, roadprogressApi.ts | 0 erreur, 0 avertissement |
| sharp local : génération d'une vignette 480 px depuis une image synthétique 800x600 | OK (1 304 octets produits) |
| **`docker build -t bdri-backend-lot3-preuves .` depuis `backend/` (image `node:20-alpine`, `npm ci` incluant sharp 0.35.6 et ses binaires `@img/sharp-linuxmusl-x64` 0.35.6, puis `tsc`)** | **RÉUSSI, image de 188 MB, deux fois (avant et après le correctif final de format de dérivation)** |
| **`docker run --rm bdri-backend-lot3-preuves node -e "...génération sharp d'une vignette 480 px..."`** | **SHARP_DANS_IMAGE_OK 480x360, 1 302 octets produits DANS le conteneur** |

Note de la passe finale : la garde structurelle `inventaire-acces.test.ts` a DÉTECTÉ la route
nouvelle `GET /api/photos/vignettes/:filename` sans exception documentée pendant cette passe --
l'entrée `SANS_MODULE` a été ajoutée avec sa raison (même chaîne que l'original, rappelée dans
le motif partagé `/^GET \/api\/photos(\/vignettes)?\/:filename$/`), et la garde est repassée
verte. La garde a joué son rôle exactement.

Ce que les tests nouveaux défendent : chaque source porte SON module (sans `inspections` ni
médias d'observations ni de défauts, sans `ordres-travaux` aucune photo d'OT, sans
`documents`+`troncons` aucune pièce, sans `ouvrages` aucune photo d'ouvrage -- `modules`
dit « hors de vos modules », jamais zéro) ; OT sans région invisible d'un compte régional,
pièces filtrées par la région de leur tronçon, ouvrages par la leur ; trois temps distincts ;
empreinte servie seulement quand la source la porte ; `CONFIRME` partout, aucune proximité ;
fenêtres posées sur les bonnes colonnes, sources sans la colonne non lues du tout ; 422 sur
type ou statut inconnu ; aucun champ financier dans aucun select ; vignettes : original
jamais modifié (octets identiques), dossier distinct, dérivation AU FORMAT de l'original,
idempotence (mtime inchangé), rien pour un refus de droits, 404 uniforme, traversée de
répertoire impossible.

## 6. Non exécuté (et pourquoi)

- Suites complètes backend et frontend, E2E (41, 40), `vite build` : non lancés (consigne :
  pas de longues suites). Les fichiers touchés et leurs voisins directs sont verts (section 5).
- Banc PostGIS `roadprogress-carte.integration.mts` : rien à passer -- **aucun SQL brut
  nouveau** (toutes les lectures nouvelles sont des `findMany` Prisma à SELECT nommés).
- Recette navigateur réelle de l'index (clic, clavier, lecteur d'écran) : non faite, comme
  les lots précédents.
- Reconstitution des vignettes sur données réelles de production : non exécutée (aucun accès
  production depuis ce dépôt) ; le script est prêt et idempotent.
- Performance de la génération sur volumétrie réelle : non mesurée (section 8).

## 7. Écarts au cahier (assumés et dits)

- §8.1 : galeries par section, activité et mission non livrées (aucun lien réel en base) ;
  filtres auteur et PK non livrés (aucune colonne de média à filtrer sans règle nouvelle) ;
  comparaison « par curseur » non livrée (l'existant sert la comparaison côte à côte seulement,
  écart hérité des lots 3 à 6 de Codex, non repris dans ce lot).
- §8.2 « version du média » : les sources ne portent pas de version de média (la version porte
  sur l'observation ou le défaut) ; non affichée.
- §8.2 « journal d'accès si requis » : aucune table d'accès médias dans le dépôt ; non créée
  (écriture hors périmètre de lecture du lot).
- « Liens proposés » et workflow d'association (§5.5, §5.7) : la table n'existe pas ; rien
  n'est inventé, l'écran et l'API le disent.

## 8. Risques

- **Vignettes et quota disque** : `octetsDuRepertoire` (`lib/quota-photos.ts`) mesure le
  dossier des originaux SANS récursion : les dérivations de `uploads/photos/vignettes/` ne
  comptent pas dans le plafond disque des téléversements. À arbitrer avant déploiement
  (rendre la mesure récursive ou plafonner les dérivations séparément).
- **Volume de la génération** : un projet au plafond (300 + 300 + 300 originaux image listés)
  met autant de fichiers en file à chaque consultation d'index ; la file est séquentielle et
  saute ce qui existe déjà, mais la première consultation d'un gros projet génère en tâche de
  fond un lot d'écritures disque. Non mesuré sur volumétrie réelle.
- **Migration des dérivations existantes** : les photos déjà en production n'ont pas de
  vignette ; le script `regenerer-vignettes.ts` est la procédure de reconstitution, à lancer
  lors d'un déploiement (idempotent, sans risque, mais à planifier).
- **Contributeur régional et photos d'ouvrages** : les photos d'ouvrages suivent la région de
  l'ouvrage (filtre appliqué), mais l'ouvrage lui-même n'est pas revérifié contre la règle
  « tronçon du projet » côté compte régional au-delà du `where` régional -- le lien au projet
  reste la règle du tronçon (Lot 1), la région borne l'exposition.
- **Version exacte de sharp** : pin sans `^`, en écart de la convention du dépôt, assumé pour
  la reproductibilité des binaires ; une montée de version demandera un nouveau build Docker
  prouvé.

## 9. État

**Rien n'est déployé.** Aucune migration : le déploiement du lot ne changerait pas le compte
des migrations. La nouvelle dépendance (`sharp`) exige une reconstruction de l'image Docker du
backend lors du déploiement (build prouvé localement, section 5). Production non vérifiable
depuis ce dépôt.

## 10. Commits

| Hash | Message |
|---|---|
| `4b8bc56` | feat(roadprogress): index des preuves d'un projet (Lot 3 IQ) -- metadonnees, rattachements confirmes, filtres |
| `991cca9` | feat(roadprogress): index des preuves dans l onglet Medias (Lot 3 IQ) |
| `e8ab355` | feat(roadprogress): vignettes des preuves (Lot 3 IQ) -- sharp, derivation idempotente, meme chaine de droits |
| `b1e2138` | docs(roadprogress): contrat et rapport du Lot 3 IQ (preuves) |
