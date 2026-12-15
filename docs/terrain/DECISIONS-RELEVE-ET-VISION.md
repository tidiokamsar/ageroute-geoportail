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
| 01/12/2026 | D-C1-1 (collecte) : conservation des photos | Aucune suppression automatique. Tout est conservé jusqu'à une politique définitive : originaux, métadonnées et associations (tronçon, mission). La politique d'archivage reste à définir (non construite) | Utilisateur |
| 01/12/2026 | D-C1-2 (collecte) : capacité locale | 400 photos n'est qu'une capacité initiale indicative, pas un plafond universel. La capacité suit le stockage réellement disponible sur l'appareil (repli prudent quand il est inconnu), avec alertes de stockage. Une photo non synchronisée n'est jamais supprimée ; l'espace local d'une photo n'est libéré qu'après confirmation serveur de sa sauvegarde | Utilisateur |
| 01/12/2026 | D-C1-3 (collecte) : synchronisation différée | Observations et données légères peuvent partir en réseau mobile ; les photos partent en Wi-Fi seulement par défaut ; l'agent peut activer l'envoi des photos en données mobiles (réglage par compte). Commande manuelle conservée, reprise après interruption sans doublon, confirmation serveur avant libération locale | Utilisateur |
| 01/12/2026 | D-C1-4 (collecte) : seuils provisoires configurables | Espacement photo 100 m ; précision GPS souhaitée ≤ 10 m, acceptable ≤ 20 m, dégradée de 20 à 50 m, non fiable au-delà de 50 m ; alerte de stockage à 70 %, critique à 85 %. Jamais figés dans le code : un jeu de paramètres administré (ADMIN, justification, audit), avec un profil « Expérimentation RN1 » | Utilisateur |
| 01/12/2026 | D-C1-6 : compte Lecteur en collecte | Un LECTEUR doté du module `inspections` consulte ce qui lui est autorisé, crée une observation ordinaire, signale une anomalie, ajoute une photo, propose une correction (proposition de mise à jour, lot F1) et consulte le statut de ses observations. Il ne modifie pas directement les données officielles, ne supprime pas les observations d'autrui, ne valide pas d'inspection officielle, ne valide ni ne rejette de proposition. Tout reste soumis à la validation d'un tiers et tracé | Utilisateur |
| 01/12/2026 | Télédétection et lots de photos automatiques | Un lot `PHOTOS_AUTO` ne fonde jamais seul un verdict de télédétection (refus typé) ; il peut rester une pièce jointe. Application de « aucun état déduit d'une photo » | Architecte, selon la décision de l'utilisateur |
| 15/12/2026 | ADMIN super-utilisateur (révise, pour le seul rôle ADMIN, la ligne du 21/11/2026 « la validation par une autre personne » et la ligne D-C1-6 du 01/12/2026) | « En tant qu'ADMIN on doit avoir tous les droits et valider tout. La règle s'applique aux autres comptes, pas à ADMIN. ADMIN est le super-utilisateur : il valide tout, modifie tout, fait tout ce qui est possible dans tous les modules et a accès à tout. » Conséquences : un ADMIN valide ou rejette une mise à jour qu'il a proposée ou issue de son propre relevé, une observation, un défaut, une portion, une inspection qu'il a produits ; la séparation des tâches reste inchangée pour GESTIONNAIRE, INSPECTEUR et LECTEUR. Restent pour tous, ADMIN compris : audit de toute écriture (avec la mention `autoValidationAdmin: true` quand un ADMIN tranche sa propre production), suppression logique seulement, migrations versionnées, contrôles de cohérence (transitions, versions concurrentes, valeurs). Détail : `docs/securite/CONTROLE-ACCES.md` section 4.3 | Utilisateur |

**Identifiants « D-C1-n ».** Les identifiants D-C1-1 à D-C1-4 des lignes du 01/12/2026 sont ceux que l'utilisateur a donnés à ses
décisions de collecte ; ils sont suivis ici de « (collecte) ». Ils ne désignent PAS les décisions homonymes de
`docs/securite/CONTROLE-ACCES.md` (D-C1-1 confidentialité financière, D-C1-2 enveloppes nationales, D-C1-3 documents, D-C1-4
exploitation), qui restent ouvertes et inchangées. Seule D-C1-6 est la même décision dans les deux documents : elle y est tranchée.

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
| Durée de conservation des photos | À fixer par AGEROUTE. En attendant (D-C1-1 collecte, 01/12/2026) : tout est conservé, aucune suppression automatique ; la politique d'archivage est à venir |
| Seuils de collecte définitifs (espacement, précision GPS, stockage) | Provisoires (D-C1-4 collecte) : à réviser après l'expérimentation RN1 |
| Licence des jeux d'images étrangers (RDD2022 : CC BY ou CC BY-SA selon la source) | À lever avant de s'en servir |
| Langues nationales pour la note vocale | Non vérifiées ; l'enregistrement audio est toujours conservé, la transcription n'est qu'une aide |

## 4. Ordre de construction

1. Tronçon identifié en direct et pack hors ligne (lot G1, en cours).
2. Capture sur le téléphone : photos automatiques, secousses, mode route, note vocale, ouvrage à l'approche.
3. Photothèque dans la Console, floutage, relecture de la route au bureau, annotation, carte de fraîcheur.
4. Annotation assistée, puis entraînement en location ; détection au bureau, précision mesurée sur des images guinéennes jamais vues.
5. Avant et après entre deux passages, note par section.
6. Détection en direct sur le téléphone, pour les appareils qui tiennent la charge.
