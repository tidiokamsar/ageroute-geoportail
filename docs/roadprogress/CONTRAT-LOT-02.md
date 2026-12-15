# RoadProgress Visualizer : contrat du Lot 2 (carte et fiches)

Écrit AVANT le code du lot. Il fixe ce que l'écran Explorer montre, d'où vient chaque donnée, sous quel droit,
et ce qui n'est jamais montré. Références : cahier v1.1 (§6 à §10, §17, §18, §20 à §24, §30 à §35, §37),
rapports des Lots 0 et 1, `AGENTS.md`, `docs/ux/NAVIGATION.md`.

## 1. Périmètre

Inclus : écran Explorer (carte dominante des chantiers et de leurs sections de travaux, activités documentées et
leurs états, ouvrages du projet), fiches de consultation (projet, section, ouvrage en consultation courte avec renvoi
vers la fiche source), filtres, légende, recherche par PK déclaré.

Exclus de ce lot : galerie et comparaison de médias (Lot 3), chronologie interactive (Lot 4), mode Présenter et scènes
(Lot 5), exports (Lot 6). Le passage Explorer/Présenter n'est pas réalisé ici ; l'état de l'Explorer est porté par
l'adresse (`?projet=`, `?section=`, filtres) pour que le Lot 5 le reprenne sans perte de contexte.

Aucune écriture : le lot n'ajoute que des routes GET. Aucune migration : toutes les données existent (section 3).

## 2. Placement et adresse

- Adresse ajoutée : `/chantiers/evolution` (aucune adresse existante ne change).
- Espace : « Travaux et budget », onglet « Évolution des travaux ».
- Garde frontend : le préfixe `/chantiers` rattache l'écran au module `chantiers` (`moduleForPath`), le même module
  que la lecture des sections de chantier côté serveur (`chantier-sections.routes.ts`). Aucune clé de module nouvelle.
  Un compte sans le module `chantiers` ne voit ni l'onglet ni l'espace de plus qu'aujourd'hui (e2e 40 inchangée).

## 3. Sources : une seule source de vérité par objet

| Objet montré | Source métier | Table / service lus | Jamais |
|---|---|---|---|
| Projet (chantier) | Module Chantiers ; chantiers issus de l'inventaire du réseau national (`referenceReseauNational`, `reseau-national/chantiers.sync.ts`) | `chantiers` (champs d'identité, statut, dates, PK déclarés) | entreprise, bailleur, montant, n° de contrat, observations libres |
| Emprise du projet | Géométrie du chantier si posée (validation d'une proposition) ; sinon réunion des géométries de ses sections en vigueur | `chantiers.geom`, section 3.1 | position inventée (ancre régionale, centroïde) |
| Section de travaux | `ChantierSection` (lot G) | `chantier_sections` + `troncons` + `portions` | seconde entité section, copie de géométrie |
| Activité documentée | Lot 1 RoadProgress | `activites_chantier` + `catalogue_activites_travaux` | état ou avancement inventé |
| Provenance « inventaire » | Référentiel du réseau national (import actif) | `reseau_national_sections` (situation, mention, date de référence) | copie dans une table RoadProgress |
| Ouvrage | Référentiel des ouvrages | `ouvrages` (champs de `/api/ouvrages/geo`) | seconde fiche : la fiche complète reste celle du géoportail (`/geoportail?select=ouvrage&id=`) |
| Catalogue des activités | Lot 1 (administrable) | `catalogue_activites_travaux` | liste codée en dur |

### 3.1 Géométrie d'une section : dérivée à la lecture, jamais stockée

Même convention que `portions.service.ts` et `sections.service.ajouter` (abscisse = fraction x longueur géodésique) :

| Définition de la section | Géométrie servie | Méthode affichée |
|---|---|---|
| Portion (`portionId`) | `portions.geom` | « Portion homogène du tronçon » |
| Intervalle (`debutM`, `finM`) | `ST_LineSubstring(troncon.geom, debutM / L, finM / L)`, fractions bornées à [0, 1], L = `ST_Length(geom::geography)` | « Intervalle en mètres depuis l'origine du tracé » |
| Tronçon entier | `troncons.geom` | « Tronçon entier » |
| Tronçon sans tracé, tracé invalide, portion sans géométrie | `null` | « Localisation non disponible » avec son motif ; la section reste listée, jamais dessinée |

Les bornes `debutM`/`finM` sont des ABSCISSES EN MÈTRES le long du tracé : elles ne sont jamais libellées « PK ».
Une fin au-delà du tracé est ramenée à la fin du tracé ET signalée (« bornes au-delà du tracé »).

### 3.2 Ouvrages d'un projet : règle énoncée

Pas de clé étrangère chantier/ouvrage. Règle servie avec la réponse : « ouvrages du référentiel rattachés au tronçon
principal du chantier ou au tronçon d'une de ses sections en vigueur ». Ce n'est pas une affirmation que l'ouvrage est
dans l'emprise des travaux. Aucune règle de proximité spatiale (elle serait une règle métier non approuvée).

### 3.3 Recherche PK

Sur des PK DÉCLARÉS seulement : intervalle PK saisi du chantier, PK saisi des ouvrages du projet. La recherche dit si le
PK est dans l'intervalle déclaré et quels ouvrages portent le PK déclaré le plus proche. Aucun PK n'est converti en
position sur le tracé (calibration partielle, cahier §8).

## 4. États visuels et provenance

L'état d'une activité est son statut de validation (gouvernance commune, Lot 1) ; il est toujours montré par une forme,
un symbole et un libellé, jamais par la couleur seule :

| Statut | Libellé | Symbole | Trait |
|---|---|---|---|
| `A_VALIDER` | Déclarée, à valider | `?` | pointillé |
| `VALIDE` | Validée | `✓` | continu |
| `A_CORRIGER` | Renvoyée en correction | `!` | tirets longs |
| `REJETE` | Rejetée | `✗` | pointillé fin |

Plusieurs activités sur une section ne sont jamais fusionnées en une couleur : la section porte un repère qui compte
ses activités PAR ÉTAT (symbole + nombre), et la fiche les liste une par une avec dates documentées, source et auteur.
Une section sans activité est dessinée en trait gris pointillé avec la mention « Aucune activité documentée ».
Le pourcentage `avancementPct` du chantier, s'il est montré, est libellé « avancement saisi dans le module Chantiers ».
Les dates absentes sont « Non renseignée » ; une activité non datée est exclue d'un filtre de période et COMPTÉE.

## 5. Droits (recalculés côté serveur à chaque requête)

| Donnée | Règle | Hors droit |
|---|---|---|
| Toute route | `requireAuth` | 401 |
| Carte des projets, carte d'un projet, fiche de section, ouvrages d'un projet | module `chantiers` (règle de lecture de `chantier-sections.routes.ts`) | 403 |
| Projet, section | périmètre régional du compte (`filtreRegion`, région du CHANTIER) | 404 uniforme |
| Provenance « inventaire du réseau national » | module `troncons` (règle de `reseau-national.routes.ts`) | `null` (« hors de vos modules ») |
| Catalogue des activités | `requireAuth` (référentiel sans donnée sensible) | 401 |
| Ouvrages | lecture ouverte du référentiel (comme `/api/ouvrages/geo`), atteints seulement par un projet visible | via le projet |

Correctif du Lot 1 inclus dans ce lot : `GET /projets/:id` et `GET /projets/:id/chronologie` servaient sections et
activités sans le module `chantiers`. Elles rendent désormais `null` (fiche) ou omettent les activités (chronologie)
hors de ce module, sur le modèle déjà en place pour `photosOrdresTravaux`.

## 6. Bornes et performance

- Carte des projets : `limite` 1 à 500 (300 par défaut), `tronque` et `total` servis ; géométries simplifiées selon le
  `zoom` demandé (`ST_SimplifyPreserveTopology`, tolérance nulle à partir du zoom 12) ; projets sans emprise comptés
  dans `nonLocalises`, jamais placés.
- Carte d'un projet : sections bornées à 500, activités à 2 000, ouvrages à 300 ; dépassement signalé (`tronque`).
- Aucune réponse `/api/` n'est mise en cache par le service worker (règle existante de `public/sw.js`).

## 7. Ce qui n'est jamais montré

Aucun champ financier ou contractuel (entreprise, bailleur, montant, numéro de contrat, marché, décompte) : les requêtes
ne les demandent pas et un test le vérifie sur le SQL envoyé. Aucun avancement global pondéré. Aucune position, aucun
PK, aucune date ni aucun état extrapolés. Aucune donnée de réseau concessionnaire : il n'existe pas de lien
chantier / projet de voirie dans le dépôt (écart documenté, couche reportée).

## 8. Tests exigés

Routes : droits (module, région, 404 uniforme), filtres, bornes, absence de champs financiers (y compris SQL brut),
provenance masquée sans le module `troncons`. Règles pures : chevauchement de période, résumé par état, méthode de
localisation. Banc PostGIS (clone de `replay`) exécutant le service réel : tronçon entier, portion, intervalle,
sans tracé, fin au-delà du tracé, section retirée, chantier sans géométrie dessiné par ses sections. Composants :
légende et états sans couleur seule, fiches, filtres, axe-core sans violation. E2E `41-roadprogress-carte.spec.ts`
écrite, non lancée.
