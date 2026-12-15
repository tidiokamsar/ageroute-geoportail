# PROMPT MAÎTRE — ROADPROGRESS VISUALIZER
Dépôt : https://github.com/tidiokamsar/ageroute-geoportail

## Mission
Développer un module de VISUALISATION géographique, spatiale et temporelle des travaux routiers. Ce n’est ni un centre de supervision, ni un outil de contrôle de gestion, ni un ERP de chantier.

Résultat attendu : ouvrir un projet, voir son tracé, explorer ses sections PK et ouvrages, consulter activités/photos/vidéos, comparer deux dates et passer en plein écran sans perdre le contexte. Explorer et Présenter sont deux modes d’une seule expérience, avec les mêmes données, filtres, sélection et droits.

## Mobilisation des agents
Utilise le maximum d’agents spécialisés réellement disponibles pour réduire le délai, en répartissant les tâches : (1) architecte/intégration, (2) données PostGIS, (3) backend/API, (4) frontend cartographie, (5) UX grand écran, (6) médias/vidéo, (7) temporalité, (8) export, (9) sécurité, (10) QA navigateur/4K, (11) documentation. Définis des périmètres de fichiers disjoints, évite les modifications concurrentes, utilise branches/worktrees séparés si possible et fais intégrer les travaux par l’architecte. Ne prétends jamais avoir utilisé des agents indisponibles.

## Lot 0 obligatoire : audit
Lire AGENTS.md, README, documentation BDRI, PROJECT_STATUS, tracker autonome, décisions en attente, schéma Prisma, migrations et modules projets/chantiers, tronçons, ouvrages, inspections, médias, missions, portions homogènes, historiques et tâches internes. Examiner les branches main, lot/03-map-matching, feat/projets-voirie, feat/reseaux-integration, feat/geoconv-gdal, feat/aide-decision et feat/observation-terre, après vérification de leur existence et état actuel. Ne pas fusionner aveuglément. Identifier la branche canonique et justifier. Distinguer existant, partiel, absent, testé, non testé et production non vérifiée.

## Réutilisation
Réutiliser les projets/chantiers, tronçons, axes, ouvrages, missions, inspections, médias, observations et historiques existants. Ne pas dupliquer les entités. Distinguer tronçon du référentiel, portion homogène d’état et section de travaux. Une section peut porter plusieurs activités. Les contrats, marchés, décomptes et paiements restent dans DigitalRoad. Le module consomme uniquement les données autorisées.

## Modèle minimal à compléter après audit
Si absent, proposer : section de travaux (projet, axe, PK début/fin, géométrie, longueur, source, méthode de localisation, validité) ; association activité-section (activité, état visuel, période, provenance) ; scènes de présentation ; instantanés de présentation reproductibles. Migrations réversibles. Ne jamais fabriquer un PK ou un avancement.

## Explorer
Carte dominante, liste/recherche de projets, axes, filtres, couches, repères PK, symboles d’ouvrages, sélection par clic, fiche latérale, galerie média, chronologie. Afficher tracé, sections, ouvrages, emprises et couches autorisées. Légende, échelle, nord, coordonnées, attribution, transparence et ordre des couches. Conserver le moteur cartographique actuel à court terme ; benchmark avant migration.

## Présenter
Plein écran 16:9/4K, carte dominante, commandes discrètes, scènes enregistrées (vue nationale, projet, axe, section, ouvrage, comparaison), navigation clavier/souris/télécommande/tablette, séquence manuelle ou guidée, médias grand format, légende, date de référence et fraîcheur des données. Passer Explorer/Présenter sans perdre le contexte. Mêmes permissions.

## Activités, médias et temporalité
Une section peut contenir plusieurs activités simultanées ou successives. Ne pas les réduire à un état unique si cela masque l’information. Les médias portent, si disponibles, date de capture et date de dépôt séparées, auteur, GPS, précision, projet/axe/section/PK/ouvrage/activité. Conserver les originaux, protéger les accès, produire miniatures et transcodages asynchrones. Comparaison côte à côte, curseur avant/après, galerie chronologique et comparaison de dates. Signaler les limites d’alignement et de géolocalisation. Chronologie avec lecture/pause/vitesse ; distinguer observation, capture, saisie, validation et validité. Ne pas interpoler les périodes sans données.

## Provenance
Distinguer Déclaré, Constaté, Vérifié et Validé selon le vocabulaire réel du dépôt. Une photo ne prouve pas une quantité ni une conformité. Ne pas calculer un avancement global pondéré sans méthode approuvée. Ne pas confondre physique, financier et couverture documentaire.

## Technique et sécurité
Conserver React/TypeScript, Express, PostgreSQL/PostGIS, Prisma et le moteur cartographique actuel sous réserve d’audit. API de lecture, requêtes spatiales/temporelles indexées, pagination, URL médias protégées, exports asynchrones. Appliquer droits utilisateur/projet/territoire ; journaliser exports ; aucun contournement en plein écran. Tester PK incohérents, géométries invalides, médias sans date/GPS, réseau lent, vidéo absente, droits révoqués et historique incomplet. Afficher les lacunes explicitement.

## Lots
0 audit ; 1 modèle section/activité/provenance si nécessaire ; 2 carte et fiches ; 3 galerie et comparaisons ; 4 chronologie ; 5 mode présentation/scènes ; 6 exports ; 7 performance, sécurité, recette et documentation. Les analyses peuvent être parallèles ; les modifications sont intégrées de façon coordonnée.

## Rapport après chaque lot
Créer docs/reports/ROADPROGRESS-LOT-XX-RAPPORT.md : objectif, agents réellement mobilisés, fichiers examinés/modifiés, réutilisation, changements, migrations, décisions, commandes/tests et résultats, tests non exécutés, captures, risques, points en attente, état production. Distinguer implémenté, testé unitairement, intégration, navigateur, données réelles et production.

## Première action et garde-fous
Commencer par Lot 0. Pas de déploiement, migration destructive, fusion aveugle ou réécriture des modules existants. Après audit, présenter architecture, branche canonique et plan de fichiers avant changements structurels. Le livrable final est une visualisation claire et datée de l’évolution des travaux, utilisable en exploration et en présentation, sans devenir un outil de supervision ou de gestion contractuelle.


# ADDENDUM ARCHITECTURE OBLIGATOIRE — INTÉGRATION DES MODULES EXISTANTS

## Décision non négociable
RoadProgress Visualizer est une expérience transversale de visualisation géographique et temporelle. Ce n’est PAS un nouveau gestionnaire de travaux. Il doit réutiliser les modules métier et le référentiel du Géoportail AGEROUTE.

## Modules à auditer et responsabilités à préserver
1. **Géoportail / référentiel géospatial** : routes, tronçons, axes, PK, ouvrages, géométries, couches et métadonnées géographiques.
2. **Module Travaux** : source métier des projets/chantiers, opérations, activités, états, observations, pièces et historiques dans la limite de ce qui existe réellement dans le code.
3. **Module Voirie urbaine** : voirie urbaine et couches de réseaux concessionnaires prévues/implémentées dans ce module.
4. **Module Réseaux concessionnaires et conflits d’emprise** (si distinct dans le dépôt) : import et qualification des réseaux, provenance, conflits, dossiers de coordination et récolement. Ne pas dupliquer ces fonctions dans le visualiseur.
5. **DigitalRoad** : marchés, contrats, décomptes, attachements, paiements et certification. Le visualiseur ne gère pas ces processus.

Ces responsabilités sont des frontières d’architecture à vérifier dans le dépôt. Ne présume jamais qu’une fonction mentionnée dans la documentation est déjà opérationnelle.

## Lot 0 — inventaire avant tout développement
Produis une matrice exhaustive pour Travaux, Voirie urbaine, Réseaux concessionnaires, Projets/Chantiers, Tronçons, Ouvrages, Médias, Observations et Historique :
- Fonction et écran/menu existant
- Route frontend et composants
- API/endpoints/services
- Tables et modèles Prisma
- Relations et identifiants stables
- Permissions/RBAC et confidentialité
- Stockage et métadonnées des médias
- Tests existants et résultats exécutés
- Statut séparé : documenté / présent dans le code / partiel / testé / déployé en production (ce dernier uniquement si vérifié)
- Réutilisation possible et lacunes.

**Interdiction de créer une nouvelle table, un nouveau CRUD ou un nouveau workflow avant d’avoir démontré que le besoin n’est pas couvert par un module existant.** Aucune migration au Lot 0.

## Architecture d’intégration
- Une seule source de vérité par objet métier.
- Privilégier les API/services internes documentés ; éviter les accès directs croisés aux tables.
- Ne pas dupliquer projets, chantiers, tronçons, ouvrages, réseaux, conflits, observations ou médias.
- Un cache de lecture n’est acceptable que s’il est explicitement technique, non maître, actualisable, traçable et non éditable comme source de vérité.
- Respecter les ACL du module source en mode Explorer, Présenter, partage et export.
- La sélection d’un objet ouvre sa fiche métier source ou une fiche de consultation en lecture seule ; pas de second formulaire concurrent.
- Définir les contrats d’échange : ID stable, géométrie/référence spatiale, provenance, dates, statut de validation, confidentialité, filtres et pagination.

## Distinctions métier à conserver
- Tronçon du référentiel routier ≠ portion homogène d’état ≠ section de travaux.
- Section de travaux ≠ activité ; plusieurs activités peuvent exister sur une même section.
- Ouvrage ponctuel/linéaire ≠ réseau concessionnaire.
- Réseau concessionnaire ≠ conflit d’emprise.
- Avancement physique ≠ avancement financier ≠ couverture documentaire.
- Déclaré ≠ observé ≠ contrôlé ≠ validé.
- Date de capture/observation ≠ date d’import ≠ date d’enregistrement ≠ date de validation.
Une photo contextualise un état ; elle ne prouve pas à elle seule une quantité, une conformité ou un paiement.

## Visualisation contextuelle
Dans la carte du projet, l’utilisateur peut activer/désactiver les couches de Voirie urbaine et réseaux concessionnaires auxquelles il a droit. Le visualiseur peut afficher un statut synthétique de conflit si le module source l’expose, mais toute qualification, décision de déplacement, coordination et clôture restent dans le module propriétaire.

## Séquence de livraison renforcée
- Lot 0 : audit et matrice d’existant, sans migration.
- Lot 1 : contrat d’intégration et modèle minimal uniquement pour les lacunes confirmées.
- Lots suivants : carte, médias, chronologie, mode Présenter, scènes et exports.
À la fin de chaque lot, rapport `docs/reports/ROADPROGRESS-LOT-XX-RAPPORT.md` avec preuves, fichiers, API, tests réellement exécutés, risques, éléments non testés et statut de déploiement. Ne pas fusionner aveuglément les branches. Aucun déploiement, migration destructive ou changement de production sans autorisation explicite.
