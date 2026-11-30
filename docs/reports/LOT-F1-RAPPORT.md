# Lot F1 : dernier relevé de terrain et mise à jour d'un tronçon depuis un relevé (backend)

Branche `feat/dernier-releve-terrain`, partie de `origin/main` 0782ea4. **Corrigé après revue indépendante : lire la section 8, qui fait foi sur les sections 1 à 7.** Rien n'est déployé, rien n'est poussé, la production n'est pas touchée. Le frontend (jonction partagée) n'est pas modifié : le lot d'interface lit le contrat `docs/terrain/CONTRAT-DERNIER-RELEVE.md`, commité en premier (da1fd49) puis corrigé avant tout code d'interface (9a21872 : `misesAJour` est un tableau).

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

## 8. Corrections après revue (revue indépendante du 22/11/2026, corrections du 23 au 29/11/2026)

Verdict de la revue : fusionnable après corrections, aucun bloquant, 6 majeurs, 11 mineurs. Chaque correction a ses cas de banc exécutés ROUGES avant (hors artefacts V1/V2 du volume réduit), verts après. Les sections 1 à 7 décrivent l'état d'avant la revue ; là où elles divergent, cette section fait foi.

### 8.1 Majeurs

| Constat | Correction | Commit |
|---|---|---|
| M1 validation sans relire relevé ni cible | Sous le verrou : relevé et cible relus ; 409 `RELEVE_PLUS_RETENU` (motif, explication), 409 `CIBLE_SUPPRIMEE` ; superposition et `perimee` suivent la même règle ; `releve.etat` exposé au validateur ; le rejet reste permis. Curseur de liste retrouvé dans le filtre du compte | bd024b5 |
| M2 écrasement par un autre écrivain | Comparaison-échange : 409 `OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION` sauf `confirmerEcart` (audité) ; `bulk-etat` écrit une trace de fraîcheur (réponse inchangée) ; `propagateEtat` n'écrit que si l'inspection n'est pas plus ancienne que l'officiel, et `dateDerniereEvaluation` ne recule jamais | d78d82b |
| M3 inspections hors de la superposition | Décision du DSI non prise : option minimale seulement (provenance non validée rendue avec sa mention, avis `REJETE` qui ne bloque plus). Les inspections ne basculent PAS | d78d82b |
| M4 date d'inspection future | Schéma : au plus maintenant + 1 jour (400) ; un `observedAt` futur n'est plus une référence de fraîcheur. Pas de CHECK en base : avec `now()` elle ferait échouer la restauration d'une sauvegarde et toucherait la table existante `inspections` | d78d82b |
| M5 garde de non-contamination contournable | Motifs dérivés de `schema.prisma` (champs de relation compris), `.ts .mts .js .cjs` de `src`, `scripts`, `prisma`, `tests-integration`, SQL des migrations, descentes et `infra`, concaténations recomposées, `require`, `import()`, réexportation, importation sans barre, accès calculé `prisma[...]`. Mutation hors dépôt (fichiers temporaires supprimés) : l'ancien test ne voyait que la réexportation, le nouveau voit les dix fichiers et la vue SQL | b8bae23 |
| M6 conflits de synchronisation insolubles | Un `CREATE` sur un identifiant pris est un rejet définitif `DEJA_EXISTANTE` : aucun conflit, payload caviardé | 8b5912c |

### 8.2 Mineurs

Corrigés : m1 (date future après les relevés plausibles ; le test unitaire et le cas A6 qui affirmaient l'inverse sont réécrits), m3 (`constatePar` et `source.id` réservés à l'auteur et aux responsables), m4 (clé `troncons` ou `ouvrages` exigée à la validation, `MODULE_NON_AUTORISE`), m5 (une inspection fonde une proposition d'état), m6 (caractère nul : 400), m8 (confirmation à valeur égale : `dateDerniereEvaluation` inchangée), m10 (clés étrangères `ON UPDATE RESTRICT`, migration non déployée modifiée sur place, descente et dérive revérifiées), m11 (vignette rendue seulement si la route des photos la servirait) (554516a, b9df024, d78d82b).

Restent ouverts, et pourquoi :

- **m2 (oracles d'existence)** : le curseur de liste est corrigé (bd024b5). Restent le 422 `RELEVE_NON_RATTACHE` pour un relevé d'une autre région (contre 404 pour un inconnu) et 409 `OPERATION_NON_AUTORISEE` pour la clé d'un autre. Identifiants UUID v4 non devinables ; masquer le premier obligerait à dériver la région de chaque type de relevé avant toute règle ; le second suit le protocole de synchronisation existant. Risque jugé bas.
- **m7 (plafond après rejet, tolérance de 24 h)** : demande une décision produit (combien de re-propositions par jour ?). Réduire la tolérance à quelques minutes refuserait les relevés de téléphones sans synchronisation d'heure, fréquents hors couverture. Une date de relevé jusqu'à +24 h peut donc encore passer devant les autres pendant un jour.
- **m9 (ajout seul contre le propriétaire de la table)** : les déclencheurs gardent contre l'accident et le code applicatif, pas contre un acte volontaire avec le compte propriétaire. La correction (rôle applicatif sans propriété, `REVOKE`) concerne le déploiement et tous les journaux en ajout seul du projet (`infra/securite/s4-reduire-bdri-app.sql` va dans ce sens) : hors de ce lot.

### 8.3 Limites des corrections

- La comparaison-échange explique un écart par une trace datée plus ancienne que le constat. Un écrivain qui modifierait la colonne SANS trace alors qu'une trace ancienne existe passerait pour expliqué. Les écrivains connus (inspections, validation, `bulk-etat`, fiche via la fabrique CRUD) en laissent une.
- La provenance (`traces.noyau.ts`) retrouve l'inspection par sa date exacte et sa cible : deux inspections de même date sont indiscernables (l'avis `VALIDE` l'emporte).
- La superposition ne montre la provenance que des cibles qui ont un constat : une couche carte « états écrits par inspection non validée » sans proposition n'existe pas.
- `bulk-etat` compte désormais comme « observé » dans les KPI de provenance et la programmation (comme une saisie dans la fiche).
- Comportement existant modifié, à annoncer : `POST /api/inspections` refuse une date au-delà de demain ; une inspection plus ancienne que l'officiel n'écrit plus l'état.

### 8.4 Option pour le DSI : faire passer les inspections par la superposition (non mise en œuvre)

1. Drapeau `INSPECTION_VERS_SUPERPOSITION` (défaut faux, aucune migration de schéma : la table accepte déjà `releveType = 'Inspection'`).
2. Drapeau vrai : `propagateEtat` n'écrit plus ni colonne ni qualité ; après création ou modification d'une inspection avec un `etatObserve` autre que `NON_EVALUE`, le service appelle `proposer` (champ `etat`, auteur = l'inspecteur, `constateLe = dateInspection`).
3. Une seule file : l'avis d'un responsable sur l'inspection (`POST /v2/inspections/:id/validation`) appelle `trancher` pour la proposition liée.
4. Les états déjà écrits restent (aucune reprise de l'historique), avec leur mention.
5. À mesurer avant : volume de la file en saison, effet sur les KPI et la programmation (l'état n'avance plus sans validation), délégation (un domaine `INSPECTION` serait une valeur d'énumération irréversible).

### 8.5 Chiffres après corrections

| Mesure | Résultat |
|---|---|
| Suite backend complète | 308 fichiers, **6 517 tests passés**, 0 échec ; `tsc --noEmit` propre (après correction du typage d'un test, 50ccbd0) |
| Banc du lot (`mises-a-jour-terrain.integration.mts`, 30 000 observations) | **188/188** (153 avant la revue) |
| Bancs existants relancés | sync 67/67, conflits-sync 43/43, controle-acces 82/82, territoire 97/97, roulage 50/50, roulage-consultation 71/71, tableau-de-bord 116/116, aide-decision-kpi 147/147, aide-decision-priorites 76/76, aide-decision-securite 61/61, programmation 106/106, ppe 80/80, inspection-terrain 9/9 (replay ramené avant 20261027120000), photos-observation 8/8, tuiles 9/9, metadonnees 9/9, chemin 13/13 |
| Descente de la migration du lot (après m10) | 4/4 |
| Dérive du schéma | 0 écart sur les deux tables ; 137 écarts préexistants |

Mutations après corrections (chacune restaurée par `git checkout`, arbre vide après chacune) :

| Garde cassée | Détectée par |
|---|---|
| M1, relecture du relevé | banc : R-M1.3 (deux), R-M1.4, R-M1.5, R-M1.6, R-M1.8 |
| M1, cible supprimée | banc : R-M1.7 |
| M2, comparaison-échange | banc : R-M2.3, R-M2.4 |
| M2, fraîcheur des inspections | banc : R-M2.5 ; 1 test unitaire |
| M2, trace de `bulk-etat` | banc : R-M2.1, R-M2.2 ; 2 tests unitaires |

Volume mesuré pendant ces vérifications, sur une machine chargée par les conteneurs d'autres travaux : carte petite emprise 880 ms, grande emprise 1 954 ms, dernier relevé 1 137 ms, superposition 1 104 ms. Les chiffres de la section 2 (39, 163, 61, 41 ms) avaient été pris au repos, avant les corrections. Les corrections ajoutent des requêtes à ces lectures (état des relevés, provenance) et je n'ai PAS refait la mesure au repos : on ne peut pas dire quelle part de l'écart vient de la charge.

### 8.6 Performance des lectures après corrections (29/11/2026)

Signalement : sur la même machine, banc du lot à 30 000 observations, avant corrections (d2e9b62) carte petite emprise 98 ms, grande 506 ms, dernier relevé 489 ms, superposition 145 ms ; après (342c135) 1 273, 1 318, 1 346 et 302 ms.

**Méthode.** `tests-integration/perf/terrain-lectures.mts` : les versions sont interrogées EN ALTERNANCE dans la même boucle, sur la même base (30 000 observations, `VACUUM ANALYZE`), à travers `createApp()` ; médiane et nombre d'opérations Prisma par appel. Le banc, lui, ne mesure chaque lecture qu'UNE fois, juste après l'insertion massive : sur cette machine chargée, ses chiffres varient d'un facteur 3 à 6 d'une passe à l'autre.

**Constats.**

- Carte : le x13 n'est pas dû au code. Entre d2e9b62 et 342c135, le SQL de la carte est le même (seul l'ordre PAR DÉFAUT change, la carte passe un ordre explicite) et la migration ne change que des actions `ON UPDATE` de clés étrangères, aucun index. 9 opérations avant, 9 après, mêmes temps en alternance. L'écart mesuré n'a pas été reproduit ; la charge et le cache au moment de la mesure unique sont l'explication probable, non démontrée.
- Dernier relevé et superposition : régression réelle, plus modeste. Une lecture par type de relevé (jusqu'à quatre), une seconde lecture de `valeurs_qualite` et des inspections pour la provenance, en partie en série : 15 puis 17 opérations (dernier relevé), 8 puis 15 (superposition).

**Correction** (chemin d'AFFICHAGE seulement) : les propositions en attente et l'état de leur relevé en une requête jointe ; une seule lecture des traces de qualité avec le résumé des inspections, partagée entre fraîcheur et provenance ; lectures indépendantes en parallèle. La règle reste `diagnosticReleve`. La VALIDATION relit toujours le relevé par `lireReleves` et la cible sous verrou. Filtre des relevés non retenus, périmètre et non-contamination inchangés. Les deux nouvelles requêtes passent par des index (`EXPLAIN` sur base vide, parcours séquentiel désactivé : plan possible, pas plan de production).

| Médiane (passe 1 de 21 répétitions / passe 2 de 31) | avant corrections | après revue | optimisé | opérations |
|---|---|---|---|---|
| Carte petite emprise | 290 / 56 ms | 250 / 56 ms | 318 / 65 ms | 9 / 9 / 9 |
| Carte grande emprise | 732 / 926 ms | 858 / 982 ms | 773 / 803 ms | 9 / 9 / 9 |
| Dernier relevé | 92 / 119 ms | 94 / 124 ms | 74 / 107 ms | 15 / 17 / 15 |
| Superposition | 58 / 74 ms | 73 / 92 ms | 49 / 58 ms | 8 / 15 / 8 |

La passe 1 de la carte petite emprise est bruitée (minimum 72, 63 et 62 ms ; passe 2 : 42, 43 et 38 ms) : même chemin dans les trois versions. La superposition d'avant les corrections rend 11 éléments contre 7 ensuite : elle montrait des constats dont le relevé n'était plus retenu.

**Preuves.** Section P du banc (P1 à P6) : constats masqués quand le relevé est rejeté, supprimé, remplacé, hors terrain ou rattaché ailleurs ; requête jointe identique à `lireReleves` pour chaque proposition en attente ; choix de l'inspection de référence, rejet partiel, trace sans date. Mutations (restaurées) : filtre des relevés non retenus retiré, détecté par R-M1.1, R-M1.5, P2, P3 ; colonne « remplacé » de la requête jointe neutralisée, par P4 ; choix de l'inspection de référence sans la priorité à l'avis VALIDE, par P5.

**Après optimisation.** Banc du lot à 30 000 observations : **195/195** ; mesure unique du banc : carte petite emprise 953 ms, grande 1 877 ms, dernier relevé 499 ms, superposition 97 ms. Un premier passage, processeur à 100 %, avait donné 193/195 (le cas P1 mal construit, et la grande emprise à 3 133 ms pour un seuil de 3 000). `tsc --noEmit` propre. Suite backend complète : 308 fichiers, 6 520 tests passés, 0 échec.

**Constat signalé puis corrigé (29/11/2026).** Une proposition fondée sur une inspection qui avait elle-même écrit la valeur officielle était acceptée et validable, mais masquée de la superposition et marquée `perimee` : la trace de cette inspection n'était écartée qu'à la proposition et à la validation. `officielHorsReleve` s'applique maintenant aussi dans `choisirConstatAffiche` et `estPerimee`. Une inspection plus récente, une mise à jour validée de même date ou une autre source gardent leur effet. Avant correction, le test unitaire ajouté et les vérifications P1, P7 et P8 du banc échouaient ; après : banc **198/198**. Mutation (`estPerimee` seul revenu à l'ancienne règle, restaurée) : détectée par P8 seul (hors V1 et V2, dus au volume réduit à 100). Suite backend : 308 fichiers, 6 521 tests passés ; `tsc --noEmit` propre.
