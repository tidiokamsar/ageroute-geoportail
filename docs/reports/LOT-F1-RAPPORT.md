# Lot F1 : dernier relevé de terrain et mise à jour d'un tronçon depuis un relevé (backend)

Branche `feat/dernier-releve-terrain`, partie de `origin/main` 0782ea4. Rien n'est déployé, rien n'est poussé, la production n'est pas touchée. Le frontend (jonction partagée) n'est pas modifié : le lot d'interface lit le contrat `docs/terrain/CONTRAT-DERNIER-RELEVE.md`, commité en premier (da1fd49) puis corrigé avant tout code d'interface (9a21872 : `misesAJour` est un tableau).

## 1. Ce qui est fait

| Demande | Livré |
|---|---|
| Dernier relevé d'un tronçon et de ses actifs | `GET /api/v2/terrain/troncons/:id/dernier-releve` et `.../actifs` : requête SQL, aucune donnée copiée, classement par date de constat (`observeA`, `constateA`, `dateInspection`, `observeeLe`), jamais par date d'écriture ; auteur, date, source, validation, photos, gravité (rendue telle quelle avec son échelle), rattachement |
| Carte | `GET /api/v2/terrain/carte` : épingles et traces récentes, emprise bornée, fenêtre plafonnée, curseur, 50 traces simplifiées, vignette par identifiant seulement |
| Mise à jour depuis un relevé | Table `mises_a_jour_terrain` et historique en ajout seul (migration `20261105100000`, descente `backend/prisma/descentes/`), routes proposer, valider, rejeter, lister, lire |
| Superposition | `GET /api/v2/terrain/superposition` : valeur officielle et valeur constatée, drapeau `constateNonValide`, distinct de `etatDeclare`. `listGeo` et l'API publique ne changent pas |
| Hors ligne | Type d'entité `MiseAJourTerrain` (CREATE seul) dans `sync/push`, protocole existant inchangé |
| Contrôle d'accès, audit | `CONTROLE-ACCES.md` (neuf routes), bloc « Terrain » de l'inventaire structurel, `MODULE_PAR_ENTITE` (journal lisible), audit de chaque écriture, `DERIVE-SCHEMA.md` 5.9 |

Architecture, comme décidée : une proposition n'écrit RIEN d'officiel. `troncons.etat`, `troncons.revetement` et `ouvrages.etat` ne changent qu'à la validation, dans la même transaction que le statut, la ligne `valeurs_qualite` `OBSERVED` (source `RELEVE_TERRAIN_VALIDE`, date de constat, auteur du relevé, validateur dans la note), l'historique et l'audit (`VALIDATE` sur la mise à jour, `UPDATE` sur la cible avec avant et après). Aucune valeur n'est déduite : une gravité n'est jamais convertie en état, `NON_EVALUE` et `NON_RENSEIGNE` sont refusés (service et base).

## 2. Chiffres réels

| Mesure | Résultat |
|---|---|
| Suite backend complète | 307 fichiers, **6 486 tests passés**, 0 échec ; `tsc --noEmit` propre |
| Tests ajoutés par ce lot | 77 : `terrain/regles.test.ts` 30, `api-v2/terrain.routes.test.ts` 31, `terrain/sync.mise-a-jour.test.ts` 5, `securite/non-contamination.test.ts` 7, bloc « Terrain » de `inventaire-acces.test.ts` 4 |
| Banc PostGIS du lot (`mises-a-jour-terrain.integration.mts`) | **153/153** vérifications, clone jetable, application entière |
| Banc des descentes (migration du lot) | 4 vérifications, 0 échec : schéma identique après descente, aller-retour, garde qui refuse puis passe avec autorisation |
| Outil de dérive du schéma | 0 écart sur les deux tables du lot (4 clés étrangères alignées en `Restrict`) ; 137 écarts préexistants sur la chaîne, hors lot |
| Bancs existants relancés | sync 67/67, conflits-sync 43/43, controle-acces 82/82, territoire 97/97, roulage-consultation 71/71, tableau-de-bord 116/116, aide-decision-kpi 147/147, programmation 106/106, photos-observation 8/8 |
| Volume (poste de développement, base fraîche, 30 000 observations) | carte petite emprise 39 ms (12 épingles), grande emprise 163 ms (500 épingles), dernier relevé d'un tronçon de 3 000 observations 61 ms, superposition 41 ms. Plan : fenêtre d'emprise sur l'index GiST `observations_geom_idx` ; dernier relevé par `observations_tronconId_idx` puis tri. Ce n'est pas une mesure de production |

## 3. Preuves demandées

- **Non-contamination.** Onze lecteurs (API publique `/api/public/carte/geo`, `GET /api/troncons/geo`, `listGeo`, KPI état du réseau, KPI par bailleur, synthèse, rapport par région, candidats et faits du moteur de programmation, exports CSV des tronçons et des ouvrages) rendent exactement la même réponse avant et pendant quatre propositions en attente, et une réponse différente après la validation (la comparaison n'est donc pas vide). Le test `non-contamination.test.ts` lit en plus le code source : aucun fichier hors du lot et d'une liste de cinq exceptions motivées ne mentionne la table ou n'importe les services du lot ; le service n'écrit une colonne officielle que dans `trancher`. Le RCI n'a aucun lecteur en base hors `portions` et référentiels : il est couvert par le balayage source, pas par une réponse comparée (voir section 5).
- **Auteur ne valide pas** : refusé par le service (403 `AUTO_VALIDATION`, auteur de la proposition ET auteur du relevé d'origine, ADMIN compris, rejet compris) et par la base (contrainte CHECK `mut_separation`, éprouvée par UPDATE direct).
- **Rejet** : la colonne officielle n'avait pas changé, l'affichage retombe sur l'officiel ou la proposition suivante, la ligne, l'historique (`REJETEE`) et l'audit (`REJECT`) restent.
- **Périmètre** : même 404 pour inconnu et hors région, sur lectures, proposition, validation, rejet ; listes filtrées dans la requête.
- **Historique en ajout seul** : UPDATE, DELETE et TRUNCATE refusés par déclencheur ; une décision est définitive, aucune suppression.
- **Idempotence** : même clé rend la proposition créée (200), clé réutilisée avec un autre contenu 409, quatre envois simultanés une seule ligne, lot de synchronisation renvoyé : `REJOUEE` sans doublon, proposition acceptée en ligne puis renvoyée par la file : `REJOUEE`.
- **Jamais d'écrasement muet** : une mise à jour plus ancienne qu'une mise à jour validée, ou qu'une valeur officielle constatée (une inspection, qui écrit tout de suite), est refusée en 409 avec explication, à la proposition comme à la validation ; l'égalité de date est refusée aussi.

## 4. Mutations (gardes cassées, bancs et tests relancés, code restauré après chacune)

| Garde cassée | Détecté par |
|---|---|
| L'auteur ne valide pas (`validation.ts`, vérification retirée) | 5 tests unitaires ; le banc : F4b rend 500 (la contrainte CHECK de la base arrête l'écriture), les cas où l'auteur de la proposition est aussi celui du relevé restent retenus par la seconde couche (deux couches indépendantes dans le service, plus la base) |
| Filtre public (`listGeo` lit le constat) | banc : 6 échecs (API publique, `listGeo` interne et service, contrat de l'API publique et de `listGeo`, état servi après validation) ; `non-contamination.test.ts` : 3 échecs |
| Périmètre (garde 404 masqué des mises à jour retirée) | banc : K2 (deux vérifications) et K4 ; 1 test de routes, 2 tests de l'inventaire structurel |
| Extra : la proposition écrit la colonne officielle | banc : 18 échecs hors volume (D4, D6, E1 sur huit lecteurs, E2, E3, E4, G1, G4, I2, L2, L10) ; `non-contamination.test.ts` : 1 échec |
| Extra : fraîcheur neutralisée | banc : 9 échecs (G7, G8, G9, H1, H3, I2, I4, J2) ; 5 tests unitaires |

Les échecs M1 et M2 qui apparaissent pendant les mutations viennent du volume réduit à 200 observations pour aller vite (la page n'est pas pleine, le plan choisit un parcours séquentiel) : ils ne sont pas dus aux mutations. Le banc complet passe à 30 000.

## 5. Écarts avec la demande, et limites dites

1. **Les inspections gardent leur écriture immédiate** de `Troncon.etat` et `Ouvrage.etat` (`inspections.service.ts`) : le lot ne la modifie pas, elle n'était pas demandée. C'est la seule incohérence avec le principe « la colonne officielle ne change qu'à la validation ». Une inspection peut être l'origine d'une proposition.
2. **Drapeau** : `constateNonValide` (camelCase, comme `etatDeclare`), et non `constate_non_valide`.
3. **Rattachement `CONFIRME`** veut dire « le lien existe dans la donnée » : le modèle ne distingue pas un lien posé par l'agent d'un lien confirmé par un responsable. `A_CONFIRMER` : candidats à moins de 60 m (tronçon) ou 50 m (point noir, poste), jamais comptés comme dernier relevé.
4. **Points noirs et postes** : aucun lien de relevé dans le modèle ; `dernierReleve` est `null` avec `AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE`. Ils n'ont pas d'état patrimonial : aucune mise à jour possible. Les chantiers sont ceux de `chantiers.tronconId` (les liens `chantier_sections` ne sont pas lus).
5. **RCI** : pas de lecteur en base qui comparer ; couvert par le balayage du code source uniquement.
6. **Pas de retrait d'une proposition par son auteur, pas de `deletedAt`** : un responsable rejette avec motif (les propositions ne sont pas des entités patrimoniales ; DELETE est refusé par la base).
7. **Conflits de synchronisation** `MiseAJourTerrain` : créés (`DEJA_EXISTANTE`) mais `sync/resolve` répond « type non pris en charge » comme pour tout type hors observation et défaut.
8. **Lecture** : LECTEUR n'a pas le détail des relevés (403), seulement la superposition. Une page de superposition peut compter moins d'éléments que `limite` quand une cible n'a que des propositions périmées.
9. **Index** : aucune table existante n'est modifiée. Une paire d'index `(tronconId, observeA)` accélérerait le dernier relevé d'un tronçon de plus de 10 000 observations ; les inspections n'ont pas d'index spatial (volume faible, fenêtre de temps bornée).

## 6. Décisions pour le DSI

1. **Inspections** : faut-il les faire passer par la même superposition (état constaté non validé jusqu'à validation par un tiers) ? Aujourd'hui elles contaminent les colonnes officielles dès la saisie, ce que le lot refuse pour tous les autres relevés.
2. **Délégations** : le lot consulte maintenant les domaines `TRONCON` et `OUVRAGE`, jusqu'ici sans route de validation. Dès qu'un validateur est désigné pour l'un d'eux, lui seul valide (resserrement existant) : désigner sans y penser bloquerait la file (démontré au banc).
3. **`dateDerniereEvaluation`** d'un tronçon prend la date du constat validé (maximum, ne recule jamais), comme une inspection : le moteur de programmation la lit.
4. **`valeurs_qualite`** garde une ligne par champ : la validation remplace la provenance précédente ; l'audit et l'historique conservent la valeur remplacée.
5. **Une proposition peut confirmer la valeur officielle** (même valeur) : elle met à jour la date et la provenance, sans changer la colonne. À interdire si ce n'est pas voulu.
6. **Déploiement** : la migration est additive (deux tables, descente vérifiée, avec garde). La production a 5 migrations en attente (rapport du 08/11) ; celle-ci s'ajoute. Aucun `db push` : les CHECK, l'index partiel et les déclencheurs n'existent que dans la migration. Le lot d'interface ne doit pas lire `listGeo` pour le constaté.

## 7. Reproduire

Conteneur jetable `f1-postgis` (PostGIS 17-3.5, port 127.0.0.1:5486), base `replay` fabriquée par `fabriquer-replay.sh` (100 migrations), supprimé en fin de lot. `bash tests-integration/run.sh` (banc ajouté) ou `npx tsx tests-integration/mises-a-jour-terrain.integration.mts` ; `TERRAIN_VOLUME` règle la section volume. Tests : `npx vitest run src/terrain src/api-v2/terrain.routes.test.ts src/securite`.
