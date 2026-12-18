# ROADPROGRESS VISUALIZER — Lot 2-3 : l'Explorer (carte, fiches, chronologie, germe présentation)

> **ARCHIVE — NE PAS FUSIONNER TEL QUEL (18/12/2026).** Ce lot a été écrit du 13 au 14/12 dans un clone
> resté sur le Lot 1 (`cb9aaf0`). En parallèle, `feat/roadprogress-lots-2-7` a livré sur `main`
> (`d1273ca`) un Explorer différent à `/chantiers/evolution` (rapport `ROADPROGRESS-LOT-02-RAPPORT.md`),
> qui fait foi : même chemin de fichier `ExplorerPage.tsx`, adresse et gardes différentes. La branche
> qui porte ce document est un archivage ; les pièces réutilisables (périmètre régional de
> `roadprogress.routes.ts`, index médias et galerie du « Lot 4 ») sont à reprendre sur `main`, dans
> l'architecture de l'Explorer fusionné, au titre du Lot 0 (qualification) puis du Lot 3 (Preuves) du
> cahier RoadProgress Intelligence V1.1. Suite frontend complète : non exécutée en vert sur cet état.

> Suite des Lots 0 (audit) et 1 (fondations, commit cb9aaf0). Ce lot livre l'interface
> Explorer : la carte dominante, la liste des projets, la fiche de consultation, la
> chronologie honnête, et le germe du mode présentation (plein écran + scènes).
> Le module reste un visualiseur : aucune gestion de travaux n'y entre.

## 0. Décisions prises (mandat d'exécution autonome)

| Décision | Choix | Justification |
|---|---|---|
| Où vit la page | Espace « Travaux et budget », onglet `Évolution des travaux` (`/roadprogress`) | Il se navigue en continu à côté des chantiers qu'il visualise ; Rapports est pour des documents consommés une fois. L'entrée est ouverte à tout rôle : l'agrégateur applique les droits par objet (Lot 0 §7), le LECTEUR consulte et projette |
| Géométrie des chantiers | `GET /api/chantiers/geo` (GeoJSON existant, authentifié) — **bascule faite au Lot 4** vers `GET /api/v2/roadprogress/projets/geo` (voir ROADPROGRESS-LOT-04-RAPPORT.md) | Aucune seconde source de géométrie ; le test l'exige. La v1 sert les champs financiers aux comptes qui ont le droit : l'agrégateur ne le peut pas |
| Mode présentation | Plein écran ACCESSIBLE via le hook existant `usePleinEcran` (`inert` autour, Échap, retour du focus) | Le même composant, les mêmes données, les mêmes permissions — c'est le contrat du cahier §6, et le hook l'a déjà éprouvé pour la carte de l'Aide à la décision |
| Scènes | « Nouvelle + scène courante » : crée la présentation ET enregistre la vue telle que la carte la tient (centre/zoom lus de l'instance Leaflet, sélection courante) | Une scène qui enregistrerait des constantes ne serait pas une scène. La vue vient toujours de ce que l'utilisateur voit |
| Libellés | `/roadprogress` ajouté au glossaire (source unique) | `glossaire.ts` est la règle du chantier navigation : un libelle ne vit qu'ici |

## 1. Ce qui a été développé

### 1.1 Client typé — `frontend/src/lib/roadprogressApi.ts`

Les types reproduisent EXACTEMENT ce que sert le routeur v2 : ils ne peuvent pas
contenir de champ financier puisque le `select` du serveur n'en demande aucun (test
backend Lot 1). Les erreurs deviennent `ErreurRoadprogress` : le motif et le message
serveur remontent à l'écran, pas seulement en console.

### 1.2 Explorer — `frontend/src/pages/roadprogress/ExplorerPage.tsx`

- **Bandeau portefeuille** : 7 indicateurs, chacun portant sa méthode en `title`, et
  l'avertissement « couverture documentaire n'est pas un avancement » rendu comme une
  donnée du contrat (testé comme un chiffre).
- **Liste des projets** : recherche par intitulé, filtre région (`/api/regions`
  existant), drapeau « tracé » pour les chantiers géoréférencés.
- **Carte dominante** : fonds du dépôt (clair/OSM/satellite Esri — aucun fournisseur
  ajouté), GeoJSON des chantiers colorés selon la sélection, recentrage au tracé du
  projet sélectionné (jamais au premier rendu : la vue nationale se garde), échelle.
- **Fiche latérale** : identité, PK, avancement DÉCLARÉ (dit tel quel), sections
  (ChantierSection), activités avec badge de statut de validation, comptages de relevés
  — avec « photos d'OT hors de vos modules » quand le module manque : null dit « pas
  dans votre périmètre », pas « aucun ».
- **Formulaire d'activité** (ADMIN/GESTIONNAIRE/INSPECTEUR) : 12 types du catalogue,
  section facultative, provenance fixée `saisie_console` ; le refus serveur (motif
  SECTION_FOREIGN, bornes inversées…) s'affiche en alerte, testé.
- **Décision** (ADMIN/GESTIONNAIRE) : Valider / Corriger (commentaire exigé par le
  serveur) sur les activités en attente.
- **Chronologie** : onglet qui sert les événements recomposés, la note
  non-interpolation, et le compte des sans-date visible.
- **Présentations** : visible seulement des rôles qui préparent (`peutPreparer`) ;
  création + scène courante en un geste, ajout de scène, figage (version reproductible).
- **Plein écran** : bouton dans la carte ; en plein écran, seuls la carte et ses
  commandes restent (l'`inert` du hook coupe le reste) — Explorer et Presenter sont la
  même page.

### 1.3 Montage

`App.tsx` : route lazy `/roadprogress` (gabarit protégé standard). `navigation.ts` :
onglet dans l'espace travaux. `glossaire.ts` : libellé + description. Le double
Leaflet du dépôt (`leaflet.testutil.tsx`) est étendu de `getCenter/on/off` pour les
scènes (sans toucher aux usages existants).

## 2. Tests exécutés et résultats

| Commande | Résultat |
|---|---|
| `npx tsc --noEmit` (frontend) | 0 erreur |
| `npx vitest run src/pages/roadprogress` | **9/9 passés** au moment du commit (les tests ajoutés au Lot 4 — galerie, bascule géo — y sont) |
| `npx vitest run` frontend complet | Voir le message de commit (régression navigation/glossaire vérifiée) |

Les tests de la page couvrent : l'avertissement non-avancement rendu ; la sélection ouvre la
fiche avec sections/activités/comptages ; le LECTEUR sans outils de préparation (et
sans formulaire) ; le refus 422 SECTION_FOREIGN à l'écran ; la chronologie et sa note ;
la décision part au serveur ; la carte lit ses traces dans l'agrégateur (aucune seconde
source de géométrie, aucune URL v1) ; le recentrage ne s'active qu'au changement de
sélection ; la galerie rend capture distincte du dépôt.

## 3. Ce que ce lot ne fait pas (assumé, planifié)

- La comparaison avant/après côte à côte et le curseur : Lot 5 (les vignettes et
  l'index médias sont livrés au Lot 4).
- La lecture d'une version figée rejouée scène par scène en plein écran : le figage
  existe (Lot 1), le lecteur de version vient au Lot 6.
- L'export de planches : Lot 7, sur le contrat `export.routes.ts` (journal + empreinte).
- Le tracé par l'agrégateur v2 : FAIT au Lot 4 (`/projets/geo`, bascule de la carte,
  test exigeant qu'aucune URL `/chantiers*` ne parte).

## 4. Fichiers concernés

Nouveaux : `src/lib/roadprogressApi.ts`, `src/pages/roadprogress/ExplorerPage.tsx`,
`ExplorerPage.test.tsx`.
Modifiés : `src/App.tsx` (route), `src/lib/navigation.ts` (onglet), `src/lib/glossaire.ts`
(libellé), `src/components/decision/carte/leaflet.testutil.tsx` (double étendu).
