# Relevé de terrain et caméra : décisions de l'utilisateur et de l'architecte

Registre daté des décisions prises en conversation (novembre 2026) pour le relevé de terrain, le roulage et la détection des
dégradations par caméra. Chaque ligne dit qui a décidé. Une décision se révise par une nouvelle ligne datée, jamais en réécrivant
l'ancienne. Les critères d'acceptation d'un modèle restent ceux de `docs/pilotage/CRITERES-VISION.md`.

## 1. Décisions

| Date | Sujet | Décision | Décidé par |
|---|---|---|---|
| 21/11/2026 | Relevé de terrain sur la carte | Un relevé s'affiche immédiatement, marqué « constaté, non validé » ; la validation par une autre personne le rend officiel ; un rejet le retire ; rien n'est effacé | Utilisateur |
| 21/11/2026 | Portée de « immédiat » | Superposition d'affichage pour les comptes internes ; la colonne officielle, l'API publique et les calculs (RCI, programmation, KPI, exports) ne changent qu'à la validation ; aucun état déduit d'une gravité | Architecte |
| 29/11/2026 | Pack de mission | Région du compte, plus le corridor de la mission ; jamais le pays entier par défaut | Utilisateur |
| 29/11/2026 | Inspections | Elles ne passent pas par la validation d'un tiers : comportement actuel conservé (écriture directe de l'état officiel), avec une mention de provenance « écrit directement par une inspection, non validé par un tiers » | Utilisateur |
| 29/11/2026 | Caméra et intelligence artificielle | Trois étapes : capture de photos sur le téléphone, détection au bureau sur le serveur, détection en direct sur le téléphone seulement après un modèle validé au bureau | Utilisateur, sur proposition de l'architecte |
| 29/11/2026 | Fonctions de terrain retenues | Note vocale, mode route (gros boutons, contraste fort), ouvrage à l'approche avec son dernier état, carte de fraîcheur des relevés | Utilisateur |
| 30/11/2026 | Photothèque | Construite dans la Console (pas de logiciel tiers de photothèque) | Utilisateur |
| 30/11/2026 | Moteur de détection | Famille sous licence Apache 2.0 (RF-DETR ou équivalent) ; pas de modèle sous AGPL 3.0 | Architecte |
| 30/11/2026 | Calcul pour l'entraînement | Location de cartes graphiques à l'heure, au moment de l'entraînement seulement ; aucun achat de matériel | Utilisateur |
| 30/11/2026 | Sortie des photos | Les photos peuvent sortir du pays le temps d'un entraînement, **une fois floutées** (visages et plaques) ; la détection en exploitation tourne sur le serveur d'AGEROUTE | Utilisateur |

## 2. Conditions attachées à la sortie des photos (architecte)

- Le floutage est fait sur le serveur d'AGEROUTE **avant** toute sortie ; une photo non floutée ne sort jamais.
- Seules sortent les photos et leurs annotations ; aucune autre donnée de la base (comptes, positions précises au-delà de ce que
  la photo montre, rattachements, états officiels).
- Les données envoyées sont supprimées du service loué à la fin de chaque entraînement ; la suppression est consignée.
- Chaque envoi est tracé : date, nombre de photos, service, personne qui l'a lancé.
- Le modèle entraîné revient sur le serveur d'AGEROUTE ; il n'est conservé chez le loueur que le temps de l'entraînement.

## 3. Encore ouvert

| Sujet | État |
|---|---|
| Compte rendu de tournée rédigé automatiquement | Réponse attendue ; choix par défaut de l'architecte : solution locale, aucune donnée ne sort |
| Durée de conservation des photos | À fixer par AGEROUTE |
| Licence des jeux d'images étrangers (RDD2022 : CC BY ou CC BY-SA selon la source) | À lever avant de s'en servir |
| Langues nationales pour la note vocale | Non vérifiées ; l'enregistrement audio est toujours conservé, la transcription n'est qu'une aide |

## 4. Ordre de construction

1. Tronçon identifié en direct et pack hors ligne (lot G1, en cours).
2. Capture sur le téléphone : photos automatiques, secousses, mode route, note vocale, ouvrage à l'approche.
3. Photothèque dans la Console, floutage, relecture de la route au bureau, annotation, carte de fraîcheur.
4. Annotation assistée, puis entraînement en location ; détection au bureau, précision mesurée sur des images guinéennes jamais vues.
5. Avant et après entre deux passages, note par section.
6. Détection en direct sur le téléphone, pour les appareils qui tiennent la charge.
