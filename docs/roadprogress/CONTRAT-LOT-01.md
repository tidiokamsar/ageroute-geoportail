# RoadProgress : contrat du Lot 1 (unification)

Écrit AVANT la documentation finale du lot. Il fixe les contrats d'intégration de ce que le Lot 1 ajoute PAR-DESSUS
le travail déjà en production (`origin/main` 3510249, lots 3 à 6 de Codex : galerie, chronologie interactive, mode
Présenter, exports PDF). Références : cahier v1.1 §2, §3, §5.1 à 5.4, §11, §13, §14 ; contrat du Lot 2
(`CONTRAT-LOT-02.md`, inchangé) ; `docs/reports/ROADPROGRESS-LOT-03-RAPPORT.md` et
`docs/reports/ROADPROGRESS-LOTS-04-06-RAPPORT.md` pour l'existant réutilisé.

## 1. Périmètre

Inclus : couches de référence du référentiel routier et des ouvrages sous `/api/v2/roadprogress`, filtres de
catégorie (classes réelles du référentiel), de tronçon et de préfecture, panneau des couches (activation,
transparence, provenance, date de référence), fil d'Ariane national-région-projet, inscription du préfixe
`/api/v2/roadprogress` dans `DOMAINES_TERRITORIAUX`.

Exclus (décision documentée, section 5) : couches réseaux concessionnaires et conflits d'emprise du module
`projets-voirie` (RP-F-009) : NON BRANCHÉES. Exclus aussi : tout ce que les lots de Codex livrent déjà (galerie,
chronologie interactive, présentations, exports, parcours RN de l'inventaire) : réutilisé tel quel, rien refait.

Aucune écriture métier : uniquement des routes GET nouvelles ou étendues. AUCUNE migration : toutes les données
lues existent (`troncons`, `ouvrages`, `voiries_locales`).

## 2. Routes backend

### 2.1 GET `/api/v2/roadprogress/carte/referentiel` (nouvelle)

Couche du référentiel routier : tronçons par classe, dans le périmètre du compte.

| Paramètre | Type | Effet |
|---|---|---|
| `regionId` | entier positif, optionnel | Restreint encore le périmètre (jamais l'inverse) : une région hors du périmètre du compte ne rend rien de plus. |
| `classe` | liste parmi `RN, RR, RU, PISTE, NON_CLASSEE` (max 20) | Filtre les classes servies. Une valeur hors enum : 400. |
| `prefecture` | texte 1 à 120 | Égalité insensible à la casse sur `troncons.prefecture` (saisie libre du référentiel). |
| `zoom` | 1 à 22 | Tolérance de simplification (`ST_SimplifyPreserveTopology`), nulle à partir du zoom 12. |
| `limite` | 1 à 2500 (1000 par défaut) | `tronque` dit le dépassement. |

Réponse : `provenance`, `dateReference` (max des `updatedAt` du périmètre FILTRÉ, null = « date de référence non
disponible »), `troncons[]` (`id, code, nom, classe, regionId, region, prefecture, longueurKm, sourceType,
sourceDetectedAt, geometrie` GeoJSON ou null), `total` (périmètre + filtres, tracés ou non), `sansTrace` (comptés,
jamais placés), `tronque`, `limite`, `prefectures` (valeurs DISTINCTES du périmètre du compte, max 200, alimente le
filtre du même nom).

Droits : `requireAuth` SEULEMENT -- c'est la règle de lecture DU MODULE SOURCE (lecture du patrimoine ouverte à tout
compte connecté, décision documentée dans `inventaire-acces.test.ts`), avec le périmètre territorial EN PLUS, plus
strict : `t."regionId" IN (regions du compte)` dans le SQL de la page, du compte et des préfectures ; périmètre vide
= `AND FALSE`. Inscrit dans `SANS_GARDE_TERRITORIALE` avec cette raison (lecture de liste filtrée dans le handler).

### 2.2 GET `/api/v2/roadprogress/carte/ouvrages` (nouvelle)

Couche des ouvrages du patrimoine : actifs ponctuels (`geom`) ET linéaires (`geomLigne`, étendue dérivée des
abscisses par le modèle, jamais recalculée ici).

| Paramètre | Type | Effet |
|---|---|---|
| `regionId` | entier positif, optionnel | Restreint encore le périmètre. |
| `zoom`, `limite` | idem | Limite 1 à 1500 (500 par défaut). |

Réponse : `provenance`, `dateReference` (max des `updatedAt` du périmètre filtré), `ouvrages[]` (`id, nom, type,
etat, pk, code, tronconId, tronconCode, region, lat, lon, ligne, sourceType, sourceDetectedAt, repris
(`sourceReference LIKE 'ouvrage_osm:%'`), derniereInspectionDate, localise`), `total`, `sansLocalisation` (ni point
ni ligne : comptés, jamais placés), `tronque`, `limite`.

Droits : comme 2.1 (`o."regionId" IN (...)` dans le SQL de la page et du compte).

### 2.3 GET `/api/v2/roadprogress/carte/projets` (étendue)

Deux paramètres nouveaux :

| Paramètre | Type | Effet |
|---|---|---|
| `classe` | liste parmi les classes réelles (max 20) | Le chantier y répond quand son TRONÇON PRINCIPAL ou le tronçon d'une de ses sections en vigueur est de cette classe. |
| `troncon` | identifiant (max 64) | Même règle pour un tronçon désigné. |

Cette règle est EXACTEMENT celle déjà servie pour les ouvrages d'un projet (`METHODE_OUVRAGES`) : un rattachement
documenté, pas une emprise. Un tronçon archivé (`deletedAt`) n'est jamais un rattachement. Droits inchangés
(module `chantiers`, périmètre régional en SQL, 404 uniformes).

### 2.4 Aucun champ financier

`coutRehabEstime` et `observations` des tronçons, tous les champs financiers des ouvrages et chantiers : NON lus.
Les SELECT nomment leurs colonnes une à une ; un test éprouve le SQL envoyé.

## 3. Garde structurelle territoriale

`/^\w+ \/api\/v2\/roadprogress(\/|$)/` est inscrit dans `DOMAINES_TERRITORIAUX`
(`backend/src/securite/inventaire-acces.test.ts`) : toute route NOUVELLE sous ce préfixe doit porter une garde
territoriale ou figurer dans `SANS_GARDE_TERRITORIALE` avec sa raison. Toutes les routes actuelles du préfixe
filtrent leur périmètre dans la requête ou le handler ; chacune est listée avec son banc ou son test. Le
commentaire de l'entrée `SANS_MODULE` de roadprogress dit la double règle (module source dans le handler ET domaine
territorial). Au passage, l'exception périmée `GET /api/documents` (tranchée par Codex : garde module posée) est
retirée, et l'export PDF (POST sans rôle, module vérifié dans le handler, remise journalisée) est inscrit dans la
liste des écritures ouvertes documentées.

## 4. Contrat d'adresse de l'Explorer (`/chantiers/evolution`)

L'état vit dans l'ADRESSE. Paramètres EXISTANTS inchangés : `projet`, `section`, `ouvrage`, `region`, `statut`,
`activite`, `etat`, `du`, `au`, `fond`, `axe`, `pk`, `atlas`, `focusLat/focusLon`. Paramètres NOUVEAUX :

| Paramètre | Forme | Portée |
|---|---|---|
| `couches` | CSV de cles parmi `voirie, referentiel, travaux, ouvrages` | Absent = défaut (travaux, référentiel, ouvrages actifs ; voirie désactivée). Présent = EXACTEMENT ces couches. Une cle inconnue est ignorée. |
| `opacite` | CSV `cle:pourcent` (5 à 100) | Seules les valeurs DIFFÉRENTES du défaut (voirie 60, référentiel 60, travaux 100, ouvrages 100) s'écrivent. Valeur illisible ou hors bornes : retombe au défaut. |
| `classe` | CSV de classes réelles | Filtre les chantiers ET la couche référentiel (mêmes valeurs que l'API). |
| `troncon` | identifiant | Filtre les chantiers (règle 2.3). |
| `prefecture` | texte | Ne filtre que la couche référentiel (les chantiers ne portent pas de préfecture ; l'écran le dit). |

Ordre de dessin, FIXE et affiché : voirie locale, référentiel, travaux (parcours RN de l'inventaire puis
chantiers/sections), ouvrages. Les couches de référence ne captent pas le clic ; la consultation passe par les
listes et les fiches du volet. Un ouvrage du référentiel, cliqué depuis la vue nationale, ouvre la MÊME fiche de
consultation que dans un projet (`FicheOuvrage`, retour libellé « Retour à la carte nationale »).

Fil d'Ariane (RP-F-007) : National › Région › Projet › Section/Ouvrage. Chaque étape remonte d'un niveau dans
l'adresse sans toucher aux filtres de données ; National efface aussi la région.

## 5. RP-F-009 : réseaux concessionnaires et conflits NON BRANCHÉS

Décision : la couche n'est pas chargée, et le panneau des couches ne propose AUCUNE entrée pour elle (pas de
bouton pour une capacité indisponible, cahier §5.4). Raisons, vérifiées dans le code :

1. Il n'existe AUCUN lien chantier / projet de voirie dans le schéma ; aucune règle d'affichage approuvée ne dit
   quel projet de voirie montrer sur quel chantier ou quel territoire de la carte (une proximité spatiale serait
   une règle métier non approuvée, cahier §2.3).
2. La seule lecture cartographique du module est PAR PROJET (`/api/v2/projets-voirie/:id/carte`) : garde module
   `projets-voirie` + garde territoriale masquée (`regionsDuProjet`) + plafonds + traçage de consultation des jeux
   sensibles. Aucune route ne sert les réseaux par région ou par emprise sans désigner un projet ; en créer une
   côté RoadProgress exigerait une décision d'affichage qui n'existe pas.
3. Les données sont CONFIDENTIELLES : en l'absence de règle sûre, ne pas brancher est la seule option qui ne
   risque aucune fuite. Le rapport du Lot 1 détaille ce qui serait nécessaire pour brancher.

## 6. Ce que le Lot 1 ne refait pas (déjà en production par Codex)

Galerie de photos et notes audio (`GalerieChronologie.tsx`, route `/api/photos/:fichier` ré-authentifiée),
chronologie interactive avec frise et lecture, présentations plein écran avec scènes (`PresentationProjet.tsx`),
export PDF journalisé avec empreinte (`ExportProjet.tsx`, `POST /projets/:id/export-pdf`), parcours RN de
l'inventaire (« Inclure les RN sans chantier », `/api/v2/reseau-national/sections`, module `troncons`), recherche
transversale, atlas. La couche « référentiel routier » du Lot 1 est COMPLÉMENTAIRE du parcours RN de Codex :
l'inventaire national sert les sections PAR ROUTE du fichier source (module `troncons`) ; la couche du Lot 1 sert
les tronçons du référentiel, toutes classes, périmètre territorial appliqué (plus strict que la lecture ouverte).
Les deux se superposent sans se remplacer.
