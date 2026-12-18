# ROADPROGRESS VISUALIZER — Lot 4 : traces et médias dans l'agrégateur, galerie

> **ARCHIVE — NE PAS FUSIONNER TEL QUEL (18/12/2026).** Voir l'avertissement de
> `ROADPROGRESS-LOT-02-03-RAPPORT.md`. Ce lot a été prouvé sur la base `cb9aaf0` (backend
> 36/36 sur les routes roadprogress, tsc propre des deux côtés) mais jamais reporté sur `main`
> (`d1273ca`), où `roadprogress.routes.ts` et `ExplorerPage.tsx` ont depuis changé. La numérotation
> « Lot 4 » est locale à cette branche ; dans le cahier Intelligence V1.1, les médias sont le Lot 3.
> À vérifier sur `main` avant reprise : le périmètre régional (`regionsVisibles`) y est-il toujours
> absent du portefeuille, de la liste et de la chronologie ; la route `/carte/projets` y remplace-t-elle
> `/projets/geo`.

> Suite des Lots 0 (audit), 1 (fondations, commit cb9aaf0) et 2-3 (Explorer). Ce lot
> ferme la boucle du visualiseur côté données de lecture : les traces géographiques et
> l'index des médias passent par l'agrégateur v2, la galerie les consomme.
>
> **Ce lot corrige aussi un défaut du Lot 1**, trouvé en vérifiant celui-ci : le
> périmètre territorial n'était pas appliqué (section 2). Le correctif est inclus ici
> parce que le Lot 4 ajoutait précisément les routes qui l'ont exposé.

## 0. Décisions prises (mandat d'exécution autonome)

| Décision | Choix | Justification |
|---|---|---|
| Source des traces de la carte | `GET /api/v2/roadprogress/projets/geo` (bascule depuis `/api/chantiers/geo` v1) | La v1 sert les champs financiers aux comptes qui ont le droit financier (`sansDroitFinancier ? masquer : servir`) ; l'agrégateur ne peut pas les servir (select clos, testé). Une seule source de géométrie, à périmètre identique à la liste |
| Index des médias | `GET /api/v2/roadprogress/projets/:id/medias` : métadonnées seulement | Le fichier passe par `/api/photos/:fichier`, qui refait la chaîne propriétaire → module → permission à chaque demande. L'index ne suffit jamais à ouvrir un média, et le note |
| Périmètre territorial | `regionsVisibles` sur TOUTES les lectures (portefeuille, liste, geo, fiche, medias, chronologie) | La convention du dépôt est écrite dans `territoire.lecture.ts` et répétée par 9 routeurs v2 + le module chantiers v1 : « un compte régional ne compte que les chantiers de ses régions, aucun total national ». L'agrégateur rouvre les mêmes chantiers : il ne peut pas les rouvrir plus largement |
| Comptages médias du portefeuille | Chaque photo comptée dans le périmètre de la route qui la liste : `perimetreObservations`, `perimetreDefauts` (exporté pour l'occasion), module `ordres-travaux` pour les OT | « Couverture documentaire » mesurée sur le périmètre du compte, pas sur le pays. La méthode servie avec l'indicateur le dit |
| Missions de la fiche | Comptées seulement avec le module `inspections`, sinon `null` | La chronologie (Lot 1) appliquait déjà ce module ; la fiche ne peut pas compter ce qu'elle refuserait. `null` = « pas dans votre périmètre », pas « aucun » |

## 1. Ce qui a été développé

### 1.1 Backend — deux routes de lecture

- **`GET /projets/geo`** : FeatureCollection des chantiers géoréférencés (`ST_AsGeoJSON`),
  propriétés `id, intitule, statut, avancementPct, statutValidation` — aucun champ
  financier n'est demandé, donc aucun ne peut partir. Prédicat territorial en SQL brut.
- **`GET /projets/:id/medias`** : index des photos d'observations (périmètre
  `perimetreObservations`) et d'ordres de travaux (module + chantier), avec
  `captureLe` distinct de `deposeLe` — les deux dates sont des faits différents — et
  le drapeau `ordresTravauxVisibles` qui dit `false` quand le module manque, pas
  « aucune photo ».
- **Correctif Lot 1** : `regionsVisibles` appliqué au portefeuille (prédicat SQL sur
  chaque comptage, `ouvrages` par sa propre colonne `regionId`), à la liste (le filtre
  de requête `regionId` INTERSECTE le périmètre via l'`IntFilter` Prisma — `equals`
  + `in` se cumulent ; un spread de clés identiques se serait écrasé), à la fiche,
  aux médias et à la chronologie (chantier hors région = 404, même réponse que
  l'inconnu, sans révéler qu'il existe).

### 1.2 Frontend — la galerie et la bascule des traces

- **`GalerieProjet.tsx`** : photos servies en blob authentifié (`URL.createObjectURL`,
  jamais `<img src="/api/photos/...">` : l'URL directe ne porte pas le Bearer),
  légendes « capture / déposée » distinctes, filtre AVANT/PENDANT/APRES des photos
  d'OT, masquage du panneau OT quand `ordresTravauxVisibles` est faux.
- **`ExplorerPage.tsx`** : onglet Galerie dans la fiche ; `lireGeoProjets()` remplace
  l'appel v1 — la même `useQuery` alimente la carte, la sélection colore les traces
  par `properties.id`, et le test exige qu'aucune URL `/chantiers*` ne parte.
- **`roadprogressApi.ts`** : `lireGeoProjets`, types `MediasProjetRp`/`PhotoOtRp`,
  `comptages.missions` devient `number | null` (rendu « missions hors de vos
  modules »).

## 2. Le défaut du Lot 1, et comment le test l'a attrapé

`predicatSqlRegions` interpole le nom de colonne : `AND ${colonne} IN (...)`. Or
l'interpolation d'une chaîne dans `Prisma.sql` crée un PARAMÈTRE, pas du SQL :
`AND $1 IN (2,3)` compare la chaîne 'c."regionId"' à des entiers — toujours faux,
compte régional servi vide. Le test qui relit le texte SQL (extraiteur récursif des
fragments imbriqués : les chaînes d'un `Prisma.sql` niché ne sont pas dans le
`strings` externe) l'a exhibé avant tout déploiement. Correctif : `Prisma.raw(colonne)`
— le nom de colonne vient du code appelant, jamais de la requête.

Le Lot 1 avait aussi laissé `modules/admin/delegations.routes.test.ts` sur trois
domaines actifs : `ACTIVITE_CHANTIER` a été ajouté avec SON chemin de validation le
même jour, le total `sansChemindeValidation` restait à 5 et l'écart passait inaperçu.
Corrigé : la liste attendue cite les quatre, avec la date de chaque entrée.

## 3. Tests exécutés et résultats

| Commande | Résultat |
|---|---|
| `npx tsc --noEmit` (backend) | 0 erreur |
| `npx vitest run src/api-v2/roadprogress.routes.test.ts` | **36/36** — dont : comptages médias dans les périmètres (12 = 5+3+4, puis 8 sans le module OT) ; SQL territorial du portefeuille ; `equals`+`in` cumulés sur la liste ; fiche 404 hors région ; missions null sans module ; galerie et chronologie 404 hors région |
| `npx vitest run src/modules/admin/delegations.routes.test.ts` | **18/18** (après correctif du Lot 1) |
| `npx vitest run` backend complet | **7 217 réussis / 1 échec** avant correctifs ; l'échec (domaines actifs) est à moi et corrigé ci-dessus, vérifié isolément. Le banc de charge CSV `projets-voirie` (préexistant au Lot 0, dépendant de la machine) est passé sur cette exécution |
| `npx tsc --noEmit` (frontend) | 0 erreur |
| `npx vitest run src/pages/roadprogress` | **9/9** — dont : la carte lit `/v2/roadprogress/projets/geo` et AUCUNE URL `/chantiers*` ; la galerie rend capture ≠ déposée |

La suite frontend complète est relancée après ces modifications ; son résultat va au
message de commit (la régression éventuelle sur navigation/glossaire/App, qui portent
des tests structurels, est ce qu'elle doit trancher).

## 4. Ce que ce lot ne fait pas (assumé, planifié)

- La comparaison avant/après (côte à côte, curseur, deux dates sur la carte) : Lot 5.
- Le lecteur de versions figées rejouées en plein écran : Lot 6 (le figage existe).
- Les exports de planches sur le contrat `export.routes.ts` : Lot 7.
- L'API publique `/api/public/carte/geo` ne dessert PAS ces traces : le visualiseur
  est authentifié, ses données suivent le périmètre du compte.

## 5. Fichiers concernés

Backend — modifiés : `src/api-v2/roadprogress.routes.ts` (deux routes + périmètre
partout), `src/api-v2/defauts.routes.ts` (`perimetreDefauts` exporté, inchangé par
ailleurs), `src/api-v2/roadprogress.routes.test.ts` (+9 tests), `src/modules/admin/
delegations.routes.test.ts` (relief Lot 1).
Frontend — nouveaux : `src/pages/roadprogress/GalerieProjet.tsx`. Modifiés :
`src/lib/roadprogressApi.ts` (`lireGeoProjets`, types médias, missions nullable),
`src/pages/roadprogress/ExplorerPage.tsx` (onglet galerie, bascule v2, missions
null), `src/pages/roadprogress/ExplorerPage.test.tsx` (bascule + galerie).
