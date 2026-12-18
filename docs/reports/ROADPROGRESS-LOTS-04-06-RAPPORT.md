# RoadProgress Visualizer — Lots 4 à 6

> État au 17/12/2026 : fonctionnalités intégrées dans la branche, recette opérationnelle incomplète. Ce rapport décrit ce qui est implémenté et les limites qui restent à vérifier.

## Lot 4 — Chronologie cartographique

- La fiche projet affiche une frise d’événements datés, les dates de début et de fin, et des filtres pour travaux, médias et suivi.
- La frise peut avancer/arrêter la lecture, sélectionner un événement et demander son positionnement sur la carte. Les événements sans date restent comptés et séparés de la période filtrée.
- Les activités et changements d’état d’ordres de travaux viennent de l’API de chronologie existante; photos, audio et documents liés sont présentés avec leur date source (capture ou ajout, sans substitution silencieuse).
- Le rapport backend inclut un compteur d’événements sans date. La validation des transitions et trous temporels sur des ordres réels reste à faire.

## Lot 5 — Présentation

- Les scènes de carte sont enregistrables dans une présentation, réordonnables/consultables, puis ouvertes en plein écran avec une navigation clavier et des commandes à l’écran.
- Une scène conserve l’emprise et le niveau de zoom, puis relie ses médias et événements visibles. Les droits sont appliqués par les API de présentation existantes; l’interface ne contourne pas ces routes.
- Les scènes ne figent pas une copie de chaque géométrie historique. Il faut vérifier en recette les droits de lecture/écriture par rôle, les changements de droits après enregistrement, et la cohérence attendue si la géométrie source évolue.
- Aucun essai sur matériel tablette, écran 16:9 ou affichage 4K n’a été exécuté dans cette livraison de code. Ce critère reste ouvert.

## Lot 6 — Exports

- Le PDF A4 paysage contient une carte vectorielle basée sur la géométrie courante, l’emprise/sections, une flèche nord et une échelle approximative, puis les sections, activités documentées, ouvrages, médias/documents accessibles, dates et sources.
- Les documents de tronçon y sont explicitement qualifiés de documents contextuels; ils ne sont pas assimilés à des pièces de chantier. Aucun montant financier n’est ajouté.
- Le navigateur envoie les octets PDF au serveur. Le serveur vérifie le format, le périmètre régional et le droit Chantiers, calcule SHA-256 et écrit l’entrée d’export et l’audit transactionnellement avant de retourner le PDF sans cache.
- CSV et GeoJSON restent sur la route d’export existante et son journal.
- Les vérifications de code couvrent l’autorisation, le refus hors périmètre, la validation PDF et l’empreinte/audit. La recette visuelle de PDF complexes (nombre élevé de sections/événements, géométrie absente ou multiparts) reste nécessaire.

## Résultats de tests observés

- `frontend`: `ExplorerPage.test.tsx`, 11 tests passés, incluant les vues projet, la transmission des bornes temporelles et les contrôles axe-core présents dans ce fichier.
- `frontend`: `npx tsc --noEmit` passé.
- `frontend`: `npm run build` passé (3747 modules transformés, précache de 214 fichiers). Avertissements préexistants sur Browserslist et le chargement mixte de `offlineSync.ts`.
- `backend`: `npm run typecheck` passé.
- `frontend`: ESLint des fichiers modifiés passé après ajout d’une annonce explicite que la source audio n’a pas de transcription.
- `backend`: `roadprogress.routes.test.ts` et `photos.access.test.ts`, 44 tests passés.
- `git diff --check` passé.

## À clôturer avant recette finale

1. Vérifier les transitions et données manquantes OT sur jeux réels, sans inférer de date.
2. Tester permissions par rôle/région pour présentations, photos, audio, documents et PDF.
3. Faire la recette de présentation sur tablette, 16:9 et 4K, et la recette visuelle des exports sur projets longs.
4. Compléter les tests E2E, volume, sécurité et accessibilité du Lot 7.
5. La branche n’est ni commitée, ni poussée, ni déployée en production.
