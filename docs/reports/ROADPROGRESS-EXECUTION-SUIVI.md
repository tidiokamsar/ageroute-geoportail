# RoadProgress Visualizer — registre d’exécution

Mise à jour : 17/12/2026. Référence fonctionnelle : cahier v1.1 et rapports des Lots 0–2. Les lots 3–7 sont conduits dans l’ordre demandé; les entrées « partiel » ne constituent pas une recette de lot.

| Lot | État observé | Preuve ou travail | Reste avant clôture |
|---|---|---|---|
| 0 — Audit | Réalisé | `ROADPROGRESS-LOT-00-RAPPORT.md` | Actualiser si un domaine source nouveau est ajouté |
| 1 — Fondations | Réalisé | `ROADPROGRESS-LOT-01-RAPPORT.md`, migration/API existantes | Vérifier les contrats au fil de l’intégration |
| 2 — Carte et fiches | Implémenté, recette métier ouverte | Rapport du lot 2, tests Explorer, carte et fiches en Chromium sur données synthétiques | Vérifier sur un jeu représentatif et mesurer les volumes |
| 3 — Médias et comparaison | Intégré, recette incomplète | Galerie authentifiée des photos et notes audio; documents de tronçons explicitement liés, dates/GPS, comparaison côte à côte; contrôles de lecture et métadonnées; `ROADPROGRESS-LOT-03-RAPPORT.md` | Aucune source vidéo ni pièce directement rattachée au chantier dans les modules inspectés; recette effective par rôles/régions et tablette encore requise; transcription audio non disponible |
| 4 — Chronologie | Intégrée, recette incomplète | Frise datée avec fenêtre temporelle, catégories, lecture/arrêt, sélection d'événement et localisation sur la carte; événements sans date comptés; documents datés à leur dépôt | Confirmer les transitions OT et trous temporels sur données réelles; recette tablette et contrôle métier |
| 5 — Présentation | Intégrée, recette métier ouverte | Scènes et cadrage sauvegardés, plein écran, navigation clavier vérifiée en Chromium à trois tailles et gardes API régionales testées | Vérifier sur matériels et comptes métier. Les scènes gardent des références de versions et ouvrent la géométrie courante |
| 6 — Exports | Intégrés, recette métier ouverte | PDF vectoriel illustré avec ouvrages, activités, médias et sources, journal serveur et empreinte. Pagination d’un dossier synthétique long et téléchargement Chromium testés | Inspecter des PDF issus de dossiers autorisés et vérifier les autres navigateurs |
| 7 — Performance, sécurité, recette | En cours | Contrôle territorial OT renforcé, en-tête privé sans cache; builds, lint et tests ciblés | Tests complets API/UI/E2E, benchmark de volume, tests droits régionaux, accessibilité et document de recette finale |

## Recette du 18 décembre 2026

- 52 tests API ciblant la chronologie, les présentations, les droits sur les photos et les documents ont réussi.
- Chromium a validé trois tailles d’écran sur données synthétiques (768 × 1024, 1920 × 1080 et 3840 × 2160). Les parcours couvrent carte, ouvrages, galerie, chronologie et présentation. Un téléchargement PDF est inclus à 1920 × 1080.
- Le test d’export vérifie la pagination d’un dossier long et la localisation des ouvrages sur la carte. La recette métier sur données représentatives et les mesures en charge restent à faire.
- La répartition des lots de la vision V2 est donnée dans `docs/roadprogress/AUDIT-V2.md`.

## Garde de publication

La publication cartographique suit son propre candidat. La recette RoadProgress décrite ici reste locale et ses résultats ne constituent pas une validation métier en production.

## Hors de la responsabilité du visualiseur

- Le visualiseur n’invente pas les sections, données de travaux, photos, dates, PK ou mesures absentes des modules sources.
- Les documents accessibles dans le visualiseur sont des pièces du référentiel de tronçons explicitement reliés au projet; ils ne sont pas présentés comme pièces du chantier. Aucune source vidéo ni transcription audio n’a été trouvée dans les modules consultés.
- Une photo ne démontre ni quantité exécutée, ni conformité, ni avancement physique.
