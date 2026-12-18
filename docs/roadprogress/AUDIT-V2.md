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

## Rapport par lot du 18 décembre 2026

La matrice initiale décrit le point de départ. Les résultats suivants la complètent. Voir également [la décision d’architecture](../architecture/ADR-ROADPROGRESS-V2.md).

| Lot | Parcours à vérifier | Limites |
|---|---|---|
| 0 | Matrice de départ, contrat réseau et contrôle des droits de lecture | Volumes réels à mesurer sous compte habilité |
| 1 | Activer « Inclure les RN sans chantier », choisir une RN, ouvrir une section par rang. La carte cadre la géométrie disponible | Le PK filtre les chantiers. Le référentiel RN ne fournit pas de calibration |
| 2 | Passeport d’axe, tronçons du géoportail, fiches projet, section, ouvrage et sources | Les liens dépendent des correspondances du référentiel |
| 3 | Rechercher un titre, une année ou un tronçon dans les archives du projet, consulter les sources datées et les pièces jointes | Vidéo et transcription absentes du contrat. Les pièces du tronçon gardent cette provenance |
| 4 | Comparer deux photos, situer chaque position, lire les écarts GPS et de cap. Choisir une date de séparation pour comparer les volumes documentés par type | Aucune déduction d’avancement ou de géométrie ancienne |
| 5 | Présenter la sélection nationale ou régionale, ouvrir un projet, enregistrer une scène et relire ses filtres. Cocher Film historique puis Lire la chronologie. Exporter le PDF | Diaporama interactif. Les données sont relues avec les droits courants |
| 6 | Essayer « Quelles photos en 2026 ? ». Vérifier les effectifs, dates, pièces et le résultat vide | Recherche par mots et résumé chiffré des sources chargées, recherche interprojets paginée par titres de chantiers et documents autorisés, sans analyse du contenu binaire |
| 7 | Activer Atlas des réalisations, filtrer par région, période et axe, présenter la sélection | Consultation interne, publication institutionnelle distincte à définir. Les limites de la liste de projets restent affichées |
| 8 | Tests de droits, carte, exports, navigation, écran tablette simulé, HD et 4K | Les données synthétiques ne couvrent pas la recette physique et les comptes métier réels |

Mesure locale du filtre lexical avec 10 000 métadonnées synthétiques de plans réparties entre dix axes. La requête « Quels plans sur RN8 en 2026 ? » a renvoyé 1 000 éléments à chaque passage en 142,5 ms, 86,7 ms et 98,5 ms. Cette mesure exclut le réseau, le rendu et la base de données.

### Preuves locales du 18 décembre

- API et règles métier, 111 tests réussis dans 10 fichiers avec les sélecteurs Vitest roadprogress, documents.access, photos.access et reseau-national. Le contrôle TypeScript du serveur a réussi.
- Interface, 36 tests réussis dans 7 fichiers avec les sélecteurs roadprogress et reseauNational. ESLint a réussi sur les pages RoadProgress et le client API modifié.
- Playwright, trois parcours réussis via playwright.roadprogress.config.ts avec Chrome et des réponses synthétiques. La recette couvre le filtre des archives, les deux périodes, le film et les scènes. À 1920 × 1080 elle vérifie aussi le briefing, le retrait du projet en cours dans l’Atlas, une RN sans chantier, le lien tronçon et le téléchargement PDF.
- Avant publication, la santé du serveur a répondu HTTP 200. Les routes des projets cartographiques, sections RN et documents ont renvoyé HTTP 401 sans authentification. Aucune migration ajoutée par la livraison.

## Contrôle national complémentaire du 18 décembre 2026

Le catalogue local OSM contient 12 433 localités ponctuelles. Un sondage de 13 liaisons entre villes de plusieurs régions a répondu en production avant le présent correctif. Le premier sondage a choisi une localité homonyme au nord de la ville N’Zérékoré et a renvoyé `EMPRISE_TROP_LARGE` pour deux couples. Avec les coordonnées de la ville N’Zérékoré, Kankan–N’Zérékoré et N’Zérékoré–Kissidougou répondent HTTP 200 en production après correction. Mamou–Labé, Labé–Boké et Faranah–Kankan ont renvoyé des détours importants et/ou une distance de raccordement supérieure à 1 km. Un appel a rencontré la limite de débit. Ce sondage ne prouve pas la couverture de toutes les localités.

Le moteur conserve le plafond de 20 000 tronçons chargés. Les longs trajets essaient désormais deux corridors bornés avant la zone complète. Une réponse n'est rendue que si tous les segments sont raccordés dans le graphe et sur leurs géométries. Les trous du référentiel exigent une source routière vérifiée avant correction. La disponibilité des vidéos et le circuit de publication Atlas restent à documenter avec les responsables métier.
