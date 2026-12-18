# ROADPROGRESS VISUALIZER — Lot 3, médias et comparaison

> État au 17/12/2026 : **intégré, recette incomplète**. Ce rapport décrit le code présent dans la branche; il ne vaut pas validation sur tablette ni déclaration de production.

## Périmètre livré dans cet incrément

- L’écran projet consomme la chronologie agrégée existante et affiche les photos auxquelles l’utilisateur a accès, leurs dates de capture et de dépôt distinctes lorsqu’elles existent, ainsi que les coordonnées et la précision déclarées.
- Les images sont chargées avec l’API authentifiée `/api/photos/:filename`; les URL Blob sont révoquées à la fermeture du composant. Les fichiers audio ne sont pas présentés comme des photos.
- Une comparaison visuelle des prises les plus anciennes et les plus récentes est proposée lorsque deux photos existent. L’interface prévient qu’elles ne sont ni alignées ni calibrées et n’en tire aucune mesure.
- La chronologie existante peut être parcourue au curseur et lue/arrêtée. Les événements sans date restent signalés hors de la période documentée.
- Les notes audio d’observation sont servies via le même endpoint authentifié et affichées comme audio, séparément des photos. La source ne fournit pas de transcription; cette absence est indiquée dans l’interface.
- Les documents du référentiel sont proposés seulement pour les tronçons principal/sections explicitement associés, avec date d’ajout et libellé de contexte; aucune pièce n’est présentée comme directement rattachée au chantier.
- Les lectures et téléchargements du module Documents exigent maintenant le droit du module à chaque requête; leur filtrage territorial reste appliqué côté serveur.
- Le contrôle territorial des photos d’ordres de travaux suit désormais la région de l’ordre source. Les fichiers servis portent `Cache-Control: private, no-store`.

## Fichiers concernés

- `backend/src/modules/photos/photos.routes.ts`
- `backend/src/modules/photos/photos.access.test.ts`
- `backend/src/api-v2/roadprogress.routes.ts`
- `backend/src/api-v2/roadprogress.routes.test.ts`
- `frontend/src/lib/roadprogressApi.ts`
- `frontend/src/pages/roadprogress/ExplorerPage.tsx`
- `frontend/src/pages/roadprogress/ExplorerPage.test.tsx`
- `frontend/src/pages/roadprogress/CarteExplorer.tsx`
- `frontend/src/pages/roadprogress/GalerieChronologie.tsx`
- `frontend/src/pages/roadprogress/PresentationProjet.tsx`
- `frontend/src/pages/roadprogress/ExportProjet.tsx`

## Limites encore ouvertes

- Aucune source vidéo ni transcription audio n’a été trouvée dans les modules consultés. Les seuls documents affichés sont des documents de tronçons liés, pas des pièces chantier.
- Les miniatures ne sont pas produites par le système source. Le composant utilise donc les images originales et le chargement différé natif du navigateur; les versions pleine résolution peuvent coûter cher en données.
- Les photos sans date de capture sont affichées avec la mention correspondante et ne sont pas datées par leur date de dépôt.
- La comparaison avant/après est un aperçu côte à côte, pas une comparaison géométrique; le rapprochement automatique par ouvrage/section/PK n’est pas fait faute de lien de données explicite.
- Il reste à tester les médias d’OT par rôle et région, les erreurs/révocations de droits, ainsi que l’expérience responsive sur tablette.

## Vérifications observées

- Backend ciblé : `photos.access.test.ts` et `roadprogress.routes.test.ts`, **44 tests réussis**, incluant accès et audit PDF, séparation PHOTO/AUDIO, documents liés et dates/GPS.
- Frontend : `ExplorerPage.test.tsx`, **11 tests réussis**, couvrant l’accès des blocs médias/présentation/export, les bornes temporelles transmises à l’API et l’accessibilité axe-core de l’écran.
- Frontend : `npm run build` réussi (TypeScript + Vite). Avertissements observés : base Browserslist âgée et découpage dynamique/statique de `offlineSync.ts`.
- Backend : `npm run typecheck` réussi.
- ESLint des six fichiers frontend modifiés et `git diff --check` réussis.

## Recette restant à faire

Exécuter les essais avec des comptes de rôles et régions distincts, confirmer l’affichage sur tablette et contrôler le coût réseau des images originales. Aucun déploiement n’est attesté par ce rapport.
