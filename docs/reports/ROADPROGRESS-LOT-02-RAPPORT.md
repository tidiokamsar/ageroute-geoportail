# ROADPROGRESS VISUALIZER : Lot 2, carte et fiches (rapport)

> Suite des Lots 0 et 1 (`ROADPROGRESS-LOT-00-RAPPORT.md`, `ROADPROGRESS-LOT-01-RAPPORT.md`). Contrat écrit avant le code :
> `docs/roadprogress/CONTRAT-LOT-02.md`. Branche `feat/roadprogress-lots-2-7`, worktree `D:\ageroute-travail\w-roadprogress`,
> base `0ea3446` (main du 15/12 au soir, 114 migrations, chantiers issus de l'inventaire du réseau national compris).
> **Aucune migration, aucune écriture métier, rien poussé, rien déployé.** La branche n'a pas été rebasée sur le main plus récent
> (consigne du coordinateur : fusion par lui).

## 0. Agents réellement mobilisés

Un seul agent (celui-ci) a écrit le code, les tests et ce rapport. Un relecteur (« advisor ») a été consulté avant le code ; ses
remarques ont été appliquées (fichier de routes séparé, pas de consommation de `/api/chantiers/geo`, règle des ouvrages par tronçon
plutôt que par proximité, garde du module source pour sections et activités, adresse sous `/chantiers`). Aucun autre agent n'est
revendiqué.

## 1. Décisions prises et justifiées

| Décision | Choix | Justification |
|---|---|---|
| Fichier des nouvelles routes | `api-v2/roadprogress-carte.routes.ts`, monté sur le même préfixe `/roadprogress` par une ligne de `api-v2/index.ts` | `roadprogress.routes.ts` est modifié en parallèle par `feat/admin-super-utilisateur` ; ce lot n'y touche que le correctif de garde (section 2.3), hors des zones de l'autre branche |
| Adresse et espace | `/chantiers/evolution`, onglet « Évolution des travaux » de « Travaux et budget » | Le préfixe `/chantiers` donne la garde frontend du module `chantiers` (`moduleForPath`), la même que la lecture serveur des sections. Une adresse sans module aurait rendu l'espace visible au LECTEUR sans module et cassé l'e2e 40. Aucune adresse existante ne change |
| Source de la carte des travaux | Les chantiers (`chantiers`), y compris ceux de l'inventaire du réseau national (`referenceReseauNational`) ; emprise = géométrie du chantier si posée, sinon réunion de ses sections en vigueur | Les chantiers du réseau national n'ont pas de géométrie propre mais des liens `chantier_sections` par tronçon (`reseau-national/chantiers.sync.ts`) : ils sont dessinés par ces liens, sans rien dupliquer |
| Géométrie des sections | Dérivée à la lecture (portion, intervalle `ST_LineSubstring` en fraction de la longueur géodésique, tronçon entier), jamais stockée | Convention de `portions.service.ts` et `sections.service.ajouter` ; pas de seconde source de vérité. Fragment SQL unique (`GEOM_SECTION_SQL`) partagé par toutes les lectures |
| Bornes d'une section | Libellées « abscisses en mètres depuis l'origine du tracé », jamais « PK » | Cahier 8 : pas de PK fabriqué depuis une distance |
| Ouvrages d'un projet | Règle énoncée et servie : ouvrages rattachés au tronçon principal du chantier ou au tronçon d'une section en vigueur | Pas de clé chantier/ouvrage ; une proximité spatiale serait une règle métier non approuvée |
| Fiche d'ouvrage | Résumé de consultation + lien vers la fiche existante du géoportail (`/geoportail?select=ouvrage&id=`) | Consigne : ne pas refaire la fiche des ouvrages (une autre session y travaille). Aucun fichier des ouvrages n'a été modifié ; icônes réutilisées telles quelles (`ouvrageIcon`) |
| Recherche PK | Sur PK déclarés seulement (intervalle du chantier, PK des ouvrages), aucune conversion en position | Calibration PK partielle (cahier 8) ; on dit ce que disent les déclarations |
| État visuel d'une activité | Statut de validation (gouvernance commune) : symbole + libellé + motif de trait ; repère de section qui compte par état | Cahier 9 : plusieurs activités jamais fusionnées en une couleur ; WCAG 1.4.1 |
| Provenance « inventaire » | Situation, mention et date de référence lues dans l'import actif du référentiel national, servies seulement avec le module `troncons` | Règle de lecture de `reseau-national.routes.ts` ; rien n'est copié |
| Avancement | `avancementPct` servi sous le nom `avancementSaisi` et libellé « saisi à la main dans le module Chantiers, non calculé ici » | Aucun avancement global calculé (cahier 23) |
| Statut des chantiers | Palette du géoportail adoucie + motif de trait distinct par statut | La couleur seule (CHANTIER_COLORS) ne suffit pas à l'accessibilité |

## 2. Ce qui a été développé

### 2.1 Backend (lecture seule)

- `backend/src/roadprogress/carte.regles.ts` : règles pures (chevauchement d'une activité avec une période sans dater ce qui ne l'est
  pas, résumé par état, méthode de localisation et motif sans géométrie, tolérance de simplification par zoom, bornes).
- `backend/src/roadprogress/carte.service.ts` : lectures SQL (carte des projets, carte d'un projet, ouvrages d'un projet, fiche de
  section, provenance inventaire, catalogue). Colonnes nommées une à une : aucun champ financier.
- `backend/src/api-v2/roadprogress-carte.routes.ts` :

| Route | Sert | Droits |
|---|---|---|
| GET `/api/v2/roadprogress/catalogue-activites` | Catalogue (légende, filtres) | Auth |
| GET `/carte/projets` | Chantiers avec emprise dérivée, méthode d'emprise, résumé par état, sections en vigueur ; `total`, `nonLocalises`, `tronque` ; filtres région, statut, activité, état, période ; limite 1 à 500 | Auth + module `chantiers` ; périmètre régional en SQL |
| GET `/carte/projets/:id` | Projet, provenance, emprise, sections (géométrie dérivée, méthode, longueur, repère, motif sans géométrie, bornes au-delà du tracé) avec leurs activités filtrées, activités hors section, compteurs | Auth + `chantiers` ; 404 uniforme hors périmètre ; inventaire avec `troncons` |
| GET `/carte/projets/:id/ouvrages` | Ouvrages du projet avec la règle de rattachement | Auth + `chantiers` ; projet visible |
| GET `/sections/:id` | Fiche de consultation d'une section (retirée comprise, marquée), portion homogène en contexte, activités | Auth + `chantiers` ; 404 hors périmètre |

### 2.2 Frontend

- `frontend/src/pages/roadprogress/ExplorerPage.tsx` : carte dominante, filtres, fond de plan et légende à gauche, liste ou fiche à
  droite ; tout l'état dans l'adresse (`projet`, `section`, `ouvrage`, `region`, `statut`, `activite`, `etat`, `du`, `au`, `fond`).
- `CarteExplorer.tsx` : Leaflet, fonds du géoportail (`decision/carte/fonds.ts`), icônes d'ouvrages du géoportail, échelle, Nord,
  coordonnées, attribution ; vue nationale (emprises par statut) et vue projet (sections, repère par état, ouvrages) ; marqueurs hors
  tabulation (`ElementsCarteHorsTabulation`), la voie clavier étant les listes du volet.
- `Fiches.tsx` (projet, section, ouvrage, recherche PK), `PanneauFiltres.tsx`, `Etats.tsx` (badge d'état, résumé, légende).
- `frontend/src/lib/roadprogressCarte.ts` (types, états visuels, filtres d'adresse, formats, recherche PK, lecture défensive des
  géométries) et `roadprogressCarteApi.ts` (requêtes).
- `App.tsx` (route ajoutée), `glossaire.ts`, `navigation.ts` (onglet), `navigation.test.ts` (liste des routes), `docs/ux/NAVIGATION.md`.
- `GeoportailPage.tsx` n'a pas été découpé : rien de ce lot ne l'exigeait.

### 2.3 Correctif d'un écart du Lot 1

`GET /projets/:id` et `GET /projets/:id/chronologie` (`roadprogress.routes.ts`) servaient sections et activités avec la seule
authentification, alors que la route source des sections exige le module `chantiers`. Elles rendent désormais `null` (fiche) ou
omettent les événements d'activité (chronologie) hors de ce module, sur le modèle de `photosOrdresTravaux`. 12 lignes, hors des
zones modifiées par `feat/admin-super-utilisateur`.

## 3. Commits

| Hash | Message (résumé) |
|---|---|
| `06a08f8` | feat(roadprogress): Lot 2, contrat et routes de lecture de la carte |
| `e3df335` | fix(roadprogress): fiche et chronologie, sections et activités seulement avec le module chantiers |
| `c73efd2` | test(roadprogress): banc PostGIS de la carte, 35/35 |
| `8dfb73f` | feat(roadprogress): écran Explorer `/chantiers/evolution` |
| `f5ecce2` | test(e2e): spec 41 (écrite, non lancée) ; docs(navigation) |
| (ce rapport) | docs(roadprogress): rapport du Lot 2 |

Migrations : **aucune**. Aucune lacune de schéma démontrée : toutes les données lues existent.

## 4. Tests réellement exécutés

| Commande | Résultat |
|---|---|
| `npx tsc -p tsconfig.json --noEmit` (backend) | 0 erreur |
| `npx tsc --noEmit -p .` (frontend) | 0 erreur |
| `tsc --noEmit -p e2e/tsconfig.json` | 0 erreur |
| `npx eslint` sur les fichiers frontend du lot | 0 erreur |
| `vitest` backend ciblé : `roadprogress-carte.routes.test.ts` (14), `carte.regles.test.ts` (11), `roadprogress.routes.test.ts` (28, dont 3 nouveaux), `securite/inventaire-acces.test.ts` (27), `securite/routes-authentifiees.test.ts` (9) | 89 passés |
| `vitest` backend complet (après les commits backend) | **369 fichiers, 7 263 passés, 1 sauté, 0 échec** (232 s) |
| Banc PostGIS `tests-integration/roadprogress-carte.integration.mts` (service réel, clone `essai_roadprogress_carte` de `replay`, conteneur jetable `rp-postgis`, replay : 114 migrations appliquées) | **35/35** : tronçon entier, intervalle (600 m à 2 m près), portion, sans tracé, tracé invalide, fin au-delà du tracé (ramenée et signalée), début au-delà (aucune géométrie), section retirée, emprise par sections, non localisé compté, périmètre régional, filtres, troncature, ouvrages par tronçon, provenance, absence de champs financiers |
| `vitest` frontend ciblé : `roadprogressCarte.test.ts` (10), `ExplorerPage.test.tsx` (10, dont 2 axe-core), `CarteExplorer.test.tsx` (4), `navigation.test.ts` (150) | 174 passés ; axe-core : 0 violation (vue nationale ; vue projet + fiche de section) |
| `vitest` frontend complet et `vite build` | voir section 4 bis |

### 4 bis. Suite frontend complète et build

RESULTAT_FRONTEND

### Non exécuté

- E2E `e2e/specs/41-roadprogress-carte.spec.ts` : écrite, **non lancée** (consigne). À lancer par l'architecte.
- Aucun essai en navigateur réel (pas de capture) ; contraste mesuré par aucun outil dans ce lot (jsdom ne le calcule pas).
- Aucun essai sur données réelles ni en production.

## 5. Écarts au cahier (assumés et dits)

- §7 : recherche PK limitée aux PK déclarés ; pas de « zoom vers un PK » sur le tracé (calibration partielle). Pas d'orthophoto ni
  de relief (aucune source licenciée dans le dépôt) ; pas de transparence ni d'ordre de couches réglables (une seule couche métier
  par vue dans ce lot).
- §7 et §37 : **couches Voirie urbaine et réseaux concessionnaires non branchées**. Il n'existe aucun lien chantier / projet de
  voirie dans le dépôt ; la superposition des réseaux suppose de choisir quel projet de voirie montrer sur quel chantier (décision
  attendue). La voirie locale publique (`VoirieLocaleLayer`) pourrait être ajoutée sans décision : reportée au Lot 5 pour ne pas
  charger cette vue.
- §10 : phases d'ouvrage absentes du dépôt : la fiche affiche « Non renseignées ».
- §6 et §14 : pas de mode Présenter (Lot 5). L'état est porté par l'adresse pour que le Lot 5 le reprenne.
- §8 : versions du tracé non affichées (le dépôt ne versionne pas `troncons.geom`) ; une portion remplacée est signalée.
- Numérotation des lots : le rapport du Lot 1 (section 6) décale les lots ; ce rapport suit le cahier §25 (Lot 3 = médias et
  comparaisons).

## 6. Risques

- Chantiers du réseau national liés à des tronçons entiers : leur emprise est celle des tronçons rapprochés (correspondance de
  l'import), pas l'emprise contractuelle des travaux. La fiche le dit par sa provenance ; l'écran n'en tire aucune mesure.
- Performance : la carte nationale collecte les géométries des sections de chaque chantier (borne 500 chantiers, simplification au
  zoom 9). Non mesuré sur la volumétrie réelle ; à mesurer au Lot 7.
- Statut des chantiers : palette propre à RoadProgress (motifs ajoutés) ; à harmoniser avec le géoportail si souhaité.

## 7. Décisions attendues

1. Lien chantier / projet de voirie (ou règle d'affichage) pour superposer les réseaux concessionnaires (cahier 37).
2. Phases d'ouvrage configurables par type (cahier 10) : modèle à décider, hors visualiseur.
3. Règle de positionnement d'un PK sur le tracé (calibration) avant toute « recherche PK » cartographique.
4. Le correctif de garde du Lot 1 (section 2.3) change une réponse existante (`null` hors module) : à valider avec la fusion.

## 8. État production

Rien de ce lot n'est déployé. Aucune migration : le déploiement du lot ne changerait pas le compte des migrations. Production non
vérifiée depuis ce dépôt.

## 9. Pour enchaîner le Lot 3 (médias et comparaisons)

- **Point d'accroche** : la fiche de section et la fiche de projet (`Fiches.tsx`) ont la place d'une galerie ; l'adresse peut porter
  `media=<id>` comme `section` et `ouvrage`.
- **Sources des médias** (inventaire du Lot 0) : `MediaObservation` (capture `capturedA` distincte du dépôt `createdAt`, GPS,
  précision, cap), `OtPhoto` (AVANT/PENDANT/APRÈS, `priseLe`, module `ordres-travaux`), photos d'ouvrages et d'inspections (tableaux
  de noms, sans dates). Le fichier passe toujours par `/api/photos/:fichier` (chaîne propriétaire, module, permission), en blob
  authentifié comme `PhotoGallery` ; jamais d'URL directe.
- **Lacunes connues** : aucune vignette générée (`cheminVignette` jamais écrit), pas d'EXIF, pas de vidéo. Le rattachement d'un média
  à une section n'existe pas en base : il passe par l'observation (chantier, tronçon) ; un rattachement spatial à une section serait
  une règle à faire approuver, ou une proximité affichée comme telle.
- **Droits** : périmètre des observations (`perimetreObservations`), module `ordres-travaux` pour les photos d'OT, module
  `chantiers` pour tout ce qui passe par les sections ; le patron de test « aucun champ financier sur le SQL brut » et le banc
  `roadprogress-carte.integration.mts` sont à prolonger.
- **Conteneur** : `rp-postgis` supprimé avec son volume à la fin de ce lot ; le banc se rejoue avec `fabriquer-replay.sh`.
