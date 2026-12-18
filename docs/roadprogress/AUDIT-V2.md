# RoadProgress V2 — audit de départ

La vision V2 élargit le cahier v1.1. La numérotation des lots suit désormais la vision V2. Les travaux déjà réalisés servent de socle et leur recette reste consignée dans le registre v1.1.

| Lot V2 | État observé | Preuve dans le dépôt | Écart à traiter |
|---|---|---|---|
| 0. Audit | Première passe réalisée | Ce document, `docs/reports/ROADPROGRESS-EXECUTION-SUIVI.md` | Confirmer les données disponibles et les volumes sur un environnement représentatif |
| 1. Socle géographique | Partiel | `ExplorerPage.tsx`, `CarteExplorer.tsx`, `Fiches.tsx` et itinéraire interurbain des deux cartes. L’Explorer filtre désormais les chantiers chargés par référence RN et intervalle de PK déclaré | Étendre la navigation aux axes hors des projets chargés et à une localisation au PK seulement lorsque la calibration est disponible |
| 2. Fiches et passeports | Partiel | Fiches projet, section et ouvrage dans `Fiches.tsx`. Les ouvrages ouvrent leur fiche source | Ajouter un passeport d’axe ou de tronçon qui relie les fiches et sources déjà autorisées |
| 3. Mémoire documentaire | Partiel | `GalerieChronologie.tsx` et routes médias, documents et chronologie. Photos paginées, audio à la demande, documents de tronçons et dates distinctes | Recherche et navigation documentaire par axe ou PK. Vérifier la disponibilité d’une source vidéo avant son intégration |
| 4. Évolution et comparaison | Partiel | Frise datée, changements d’état d’ordres de travaux, comparaison côte à côte de deux photos datées choisies et repères carte | Comparer deux états géographiques attestés et proposer des prises proches lorsque leur position et leur orientation sont renseignées |
| 5. Briefing | Partiel | `PresentationProjet.tsx` et `ExportProjet.tsx`. Scènes, cadrage, historique de versions et PDF illustré | Restituer le contexte complet des filtres et couches, construire le film à partir des événements et médias documentés, tester les droits et la navigation sur navigateur |
| 6. Intelligence documentaire | À instruire | L’Explorer recherche les projets par intitulé ou référence. La présente passe n’a pas identifié d’assistant RoadProgress | Définir un test de recherche sur les sources déjà autorisées, avec références vérifiables et gestion des réponses sans résultat |
| 7. Atlas national | À instruire | Le statut des projets est disponible dans les fiches et données cartographiques. La carte publique fournit des couches distinctes | Définir la sélection des réalisations et le circuit de publication institutionnelle. Les autorisations d’Explorer restent applicables aux sources privées |
| 8. Qualité et recette | En cours | Tests API et UI ciblés. Recette Chromium synthétique réussie aux trois tailles. Contrôle des trajets sur l’API publique | Recette sur des données représentatives, test des volumes régionaux et revue des dossiers métier avec les comptes adaptés |

## Choix de mise en œuvre

Trois options ont été envisagées pour le passage à la V2. Un nouveau portail indépendant multiplierait les contrats API et les règles de droits. Un entrepôt consolidé pourrait servir l’Atlas, mais demanderait des règles de fraîcheur et de publication avant d’être exploitable. L’extension de l’Explorer existant réutilise les fiches, droits et identifiants déjà présents. Elle permet de livrer d’abord le parcours par axe et les passeports, puis de valider la recherche transversale et l’Atlas avec les propriétaires des sources.

## Limites de données

- Les positions par PK ne sont affichées que lorsque le référentiel contient un rattachement exploitable. Les périodes non documentées restent visibles comme telles.
- Les photos d’observation relèvent d’un accès authentifié. Les documents de tronçons conservent leur rattachement et leurs droits. Aucun média ne devient public par sa présence dans une présentation.
- Une date de dépôt et un changement de statut documentent des événements distincts. Le visualiseur conserve leurs provenances.

## Contrôles de reprise du 18 décembre 2026

- Géoportail en production : santé HTTP 200. Les trajets Labé–Kankan (451 km), Labé–Siguiri (475 km) et Kamsar–Fria dans les deux sens répondent HTTP 200 et fournissent les références et géométries nécessaires aux fiches. Le commit cartographique `982d6e8` corrige le recouvrement de la liste des tronçons par le panneau de statistiques. Le déploiement a terminé avec 114 migrations appliquées et aucune en attente. Une fiche de Labé–Kankan a été ouverte dans Chromium sur le site public après la bascule.
- RoadProgress local : 52 tests API de chronologie, présentations, droits médias et documents réussis. Le test PDF sur un jeu long vérifie notamment que le dernier événement est présent et que des ouvrages localisés sont reportés sur la carte.
- Recette Chromium sur données synthétiques : trois parcours réussis à 768 × 1024, 1920 × 1080 et 3840 × 2160. Ils couvrent les fiches, la carte Leaflet, la comparaison photographique, la frise, la navigation en présentation et le téléchargement PDF à 1920 × 1080. La config `e2e/playwright.roadprogress.config.ts` lance cette recette indépendante de la production.
