# ROADPROGRESS INTELLIGENCE — Lot 0 : Qualification de `main` d1273ca

> Cahier : RoadProgress Intelligence V1.1 (18/12/2026). Référentiel examiné : `main`, révision `d1273ca`.
> Branche : `feat/roadprogress-iq-lot0-qualification`. Aucune migration. Rien déployé par ce lot.
> Livrables du cahier §14 : matrice existant / testé / déployé / à compléter, architecture validée, backlog.

## 1. Ce que le lot a fait

1. Exécuter les preuves que le rapport du Lot 2 précédent laissait ouvertes.
2. Une revue en lecture seule des droits de chaque route RoadProgress, par un agent, puis vérifiée ligne à ligne.
3. Corriger les défauts trouvés, avec un test par défaut.
4. Aligner le travail local des 13-14/12 (un second Explorer) : archivé sur
   `archive/roadprogress-explorer-local-2026-12`, non fusionné. L'Explorer de `main`
   (`/chantiers/evolution`) fait foi.

## 2. Preuves exécutées sur `main` d1273ca

| Preuve | Résultat |
|---|---|
| `tsc` backend | 0 erreur |
| Suite backend complète | 369 fichiers, 7 268 réussis, 1 sauté, **0 échec** |
| Banc PostGIS `roadprogress-carte.integration.mts` (rejoué sur base `replay` neuve, 114 migrations) | **35/35** |
| `tsc` frontend | 0 erreur |
| eslint des fichiers RoadProgress | 0 erreur |
| `vite build` | réussi (37,7 s) |
| Suite frontend complète | 336 fichiers, **7 062 réussis, 11 échecs dans 7 fichiers** (section 4) |
| E2E spec 41 (RoadProgress) et 40 (navigation) | **Non conclue** : premier lancement arrêté avant tout test (Chromium attendu absent), relance interrompue sur décision de ne plus attendre les tests |

Après les correctifs (commit `3eb8b10`) : `tsc` backend 0 erreur ;
`roadprogress.routes.test.ts` 38/38 ; `inventaire-acces`, `routes-authentifiees`,
`defauts.routes` 109/109 ; `EspaceOnglets` + `navigation` 170/170.
**La suite backend complète n'a pas été rejouée après les correctifs.**

## 3. Défauts trouvés et corrigés (`3eb8b10`)

Tous dans `backend/src/api-v2/roadprogress.routes.ts` (Lot 1 du 13/12). Ils n'étaient pas
atteignables depuis l'interface (aucune page de `main` n'appelle ces routes), mais oui par
appel direct à l'API.

| # | Exigence | Défaut | Correctif |
|---|---|---|---|---|
| 1 | P0 (a) sans module source, aucune donnée | Fiche et chronologie servaient observations, photos et missions avec le seul périmètre par affectation, vide pour un GESTIONNAIRE | Module `inspections` exigé, puis affectation ; hors module : `null` |
| 2 | P0 (b) compte régional | Présentations : ancrage sur n'importe quel chantier, figage copiant son intitulé, liste et lecture ignorant la région | Filtre régional à la création, la modification, la liste, la lecture et le figage |
| 3 | P0 (a) | Portefeuille : photos comptées sur des tables entières | Comptées dans le périmètre et le module de leur route ; zéro sans le module, la méthode le dit |
| 4 | fonctionnel | `?debut=` sans `fin` renvoyait aussi l'antérieur | Chaque borne s'applique seule |

Déjà correct sur `main` : périmètre régional du portefeuille (403), de la liste, de la fiche
et de la chronologie ; aucun champ financier ; aucune URL média directe ; objets non
localisés servis et comptés ; aucun PK fabriqué.

## 4. Les 11 échecs de la suite frontend

- **1 échec RoadProgress, corrigé (`d064846`)** : `EspaceOnglets.test.tsx` attendait sept
  onglets ; l'onglet « Évolution des travaux » avait été ajouté sans mettre à jour ce test.
- **10 échecs hors RoadProgress, non traités**, dans 6 fichiers : `MisesAJourTerrainPage`
  (5), `DefautsValidationPage.auto-validation`, `ProjetVoirieConflits.analyses`,
  `OngletSources`, `OngletExport`, `roulageHote.journal`. Par leurs noms, ils opposent
  l'ancienne règle « l'auteur ne valide pas » à la livraison « ADMIN super-utilisateur »
  (commit `4a1f103`, dont un commit `wip` non revu). Cause non établie au-delà des noms.
  À porter au propriétaire de cette livraison : **`main` n'a pas sa suite frontend verte.**

## 5. Matrice existant / testé / déployé / à compléter

| Composant | Existant | Testé | Déployé | À compléter |
|---|---|---|---|---|
| Tables activités, présentations | Oui (migration 20261213100000 + descente) | Oui | Probable : les constantes de déploiement disent 0 migration en attente sur 114. **Non vérifié** | Rien |
| Agrégateur de lecture (`roadprogress.routes.ts`) | Oui | Oui, + 10 tests | Inconnu | Consommé par aucune page |
| Routes de carte (`roadprogress-carte.routes.ts`) | Oui (5 routes) | Oui (unitaires 14, PostGIS 35) | Inconnu : la « livraison du 16/12 » précède la fusion de l'Explorer | — |
| Explorer `/chantiers/evolution` | Oui : carte, filtres dans l'adresse, fiches projet / section / ouvrage | Unitaires et axe seulement | **Non déployé** à la date du rapport du Lot 2 | E2E ; voirie urbaine, réseaux, conflits |
| Index médias, galerie | Non (archivé, à reprendre) | — | — | **Lot 3** |
| Chronologie interactive | API seule | API oui | — | **Lot 4** |
| Mode Présenter | Serveur seul (présentations, scènes, versions figées) | Oui | — | **Lot 6** |
| Mesures physiques | Non | — | — | **Lot 5**, méthode à approuver |
| LRS, version des tracés | Non | — | — | **Lot 7** |
| IA, satellite, 3D, capteurs | Champs et registres seulement | — | — | Lots 8 et 9, pilotes |

## 6. Points ouverts

1. `/api/v2/roadprogress` est absent de `DOMAINES_TERRITORIAUX` : une route GET ajoutée sans garde passe les gardes structurelles. À ajouter au Lot 1.
2. La suppression d'une scène est physique (seule du routeur).
3. Photos d'ordres de travaux rattachées par `ot.chantierId`, alors que leur module filtre sur `ot.regionId`. Cas non prouvé en base.
4. `roadprogressApi.ts` n'est importé par aucune page.
5. Couches voirie urbaine, réseaux concessionnaires et conflits non branchées (cahier §5.3, RP-F-009).
6. Décisions AGEROUTE du cahier §16.1 non prises : périmètre RN/RP/RU/OA, catalogue et unités, règles de mesure, pilotes.

## 7. Architecture validée

Confirmée telle que `main` la porte : RoadProgress agrégateur de lecture sans source de vérité
métier ; un seul Explorer à `/chantiers/evolution` sous garde du module `chantiers` ; état dans
l'adresse ; géométries de section dérivées à la lecture ; chaque objet servi sous le contrôle de
son module source et du périmètre territorial.

## 8. Backlog du Lot 1 — Unification

- RP-F-002 : filtres région, catégorie (RN / RP / RU / OA), axe, tronçon, projet, période.
- RP-F-004 : couches activables, ordonnables, transparence.
- RP-F-005 : provenance et date de référence des couches.
- RP-F-007 et RP-F-008 : navigation nationale vers région, projet, section, ouvrage ; permalien.
- RP-F-009 : couches réseaux et conflits après contrôle des ACL du module source.
- Garde territorial du préfixe `/api/v2/roadprogress`.
