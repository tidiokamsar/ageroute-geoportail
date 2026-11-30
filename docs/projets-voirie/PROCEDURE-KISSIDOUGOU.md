# Pilote de Kissidougou : mise en service après le déploiement

Procédure d'exploitation du 30/11/2026, pour un compte **ADMIN**, à suivre **après** le déploiement de la vague 3. Décision : `DECISIONS-DSI.md`, section 8. Elle ne contient aucune donnée du pilote : le plan d'axes et le réseau du concessionnaire ne sont jamais copiés dans le dépôt, les tests ni les rapports.

## 1. Ce que le déploiement a déjà créé

La migration `20261103100000_territoires_referentiels` crée la chaîne des territoires de Kissidougou, avec une emprise approximative :

- préfecture `GN-PREF-KISSIDOUGOU` ;
- commune `GN-COM-KISSIDOUGOU`.

Rien n'est à recréer. Vérifier seulement, dans **Projets de voirie**, puis **Paramètres du module**, onglet **Territoires**, que la commune existe. Vérifier aussi que sa région est celle des comptes du pilote.

## 2. Comptes

1. Donner la clé de module `projets-voirie` aux comptes du pilote, dans l'administration des comptes de la Console.
2. Prévoir **deux personnes** : celle qui dépose les jeux et celle qui les autorise. Le contrat ne l'impose pas pour un plan d'axes, mais l'audit relève le même auteur (`memePersonne`, `API.md`, m5).

## 3. Projet

**Projets de voirie**, puis **Nouveau projet**, territoire `GN-COM-KISSIDOUGOU`. Si une catégorie est choisie, garder ses largeurs par défaut, sauf valeurs connues du dossier.

## 4. Plan d'axes (fichier de 36 axes tel que livré)

1. Choisir le rôle `AXES_TRAVAUX` et la confidentialité `RESTREINT_PROJET`.
2. Cliquer sur **Simuler** d'abord. Contrôler :
   - le nombre d'objets : 36 axes attendus ;
   - le CRS source ;
   - les objets signalés hors du territoire.
3. Cliquer ensuite sur **Déposer le lot**. Le jeu entre en quarantaine (`CONTROLE`).
4. Faire autoriser le jeu par la seconde personne (**Autoriser ce jeu**).

L'écart avec les 31 axes du plan d'origine reste ouvert. Le noter dans la justification du dépôt.

## 5. Réseau du concessionnaire (KML)

1. Créer le concessionnaire, avec son type de réseau, s'il n'existe pas encore. Il est national.
2. Déposer le KML avec le rôle `RESEAU_TIERS` et la confidentialité `CONFIDENTIEL_CONCESSIONNAIRE`.
3. Suivre le même ordre : **Simuler**, puis **Déposer le lot**, puis autorisation par une autre personne.

Ce niveau n'est pas exportable en GeoJSON sans dérogation nominative (`CONTRAT-EXPORTS.md`).

## 6. Contrôles après dépôt

- La fiche du projet affiche les deux jeux `AUTORISE` et leur complétude (`GET /:id/completude`).
- L'analyse 2D et l'analyse de conflits aboutissent. Les volumes du pilote sont loin des plafonds de 5 000 objets linéaires et 200 000 sommets ; au-delà, la réponse serait un refus 422 `ANALYSE_TROP_VOLUMINEUSE`, sans calcul.
- Un compte d'une autre région ne voit ni le projet ni le territoire (404).

## 7. Version CAO ultérieure

Une version DXF ou LandXML du plan d'axes se dépose comme un nouveau lot du même projet, avec le rôle `AXES_TRAVAUX`. Elle suit ce circuit :

1. **Simuler** d'abord : vérifier que la réponse désigne le jeu d'axes en vigueur comme jeu remplacé (`remplace`), et lire le delta (ajoutés, modifiés, retirés).
2. Le jeu entre en quarantaine.
3. Les axes retirés imposent une revue explicite des suppressions (409 `SUPPRESSIONS_A_REVOIR` tant qu'elle manque).
4. Une autre personne autorise le jeu.

Le retour à la version précédente reste possible (`POST /:id/jeux/:jeuId/retour-arriere`, avec une justification). Le DXF exige le conteneur GDAL, désactivé tant que les décisions de `DECISIONS-DSI.md`, section 6, ne sont pas prises. Le LandXML n'en a pas besoin.
