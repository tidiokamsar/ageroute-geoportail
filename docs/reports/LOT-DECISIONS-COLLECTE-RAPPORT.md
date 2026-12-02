# Lot « décisions de collecte » (D-C1-1 à D-C1-4 collecte, D-C1-6) et corrections de la revue G2 : rapport

Branche `feat/decisions-collecte` (worktree `w-dc1`), au-dessus du lot G2 (`83a5ea2`). Rien n'est poussé, rien n'est déployé.
Décisions consignées le 01/12/2026 dans `docs/terrain/DECISIONS-RELEVE-ET-VISION.md` ; règles dans `docs/terrain/CONTRAT-CAPTURE-TERRAIN.md`,
section 14 (commitée avant le code). Les identifiants D-C1-1 à D-C1-4 « (collecte) » ne sont pas ceux de `CONTROLE-ACCES.md`.

## 1. Décisions implémentées

| Décision | Comment |
|---|---|
| D-C1-1 conservation | Inventaire (contrat 14.5) : aucune suppression automatique serveur ni appareil ; seul retrait local = après confirmation serveur. Politique d'archivage consignée « à venir », non construite |
| D-C1-2 capacité locale | `capture/plafonds.ts` : avec `navigator.storage.estimate()`, la capacité suit la part occupée (alerte 70 %, arrêt de la capture automatique à 85 %, seuils administrés), estimation des photos restantes, aucun plafond de 400 ; repli 400 photos / 120 Mo si le stockage est inconnu ; filet 50 Mo ; stockage persistant demandé au démarrage et dit. Rien n'est supprimé pour faire de la place |
| D-C1-3 envoi | `capture/reseau.ts` + `offlineSync.ts` : photos seulement sur `connection.type` `wifi`/`ethernet` ; type inconnu = pas Wi-Fi ; réglage par compte « photos en données mobiles » (seule issue, bouton compris) ; l'entité part, ses photos attendent sans erreur ni tentative (observations, défauts, inspections) ; un lot de photos automatiques attend en entier ; note vocale = donnée légère (part sur tout réseau, choix à confirmer) ; relance sur `connection` `change` ; ancien « envoi différé » sans effet. Écran : `ReglageEnvoiPhotos` (capture, observations) |
| D-C1-4 seuils | Tables `configuration_collecte` + historique en ajout seul (modèle T1), routes `/api/v2/parametres-collecte` (lecture module `inspections` ; écriture ADMIN, justification ≥ 10, bornes et invariants, comparer-et-échanger, audit `ConfigurationCollecte`), profils `DEFAUT` et `EXPERIMENTATION_RN1`, écran ADMIN `/administration/parametres-collecte`. Appareil : lus et gardés par compte (hors ligne), pas proposé, seuil de précision du déclenchement, classe GPS affichée, seuils de stockage |
| D-C1-6 LECTEUR | `ROLES_COLLECTE` (liste fermée) : le LECTEUR crée observations, lots, photos, notes, constats d'ouvrage, propose (route et sync) et lit SES relevés et propositions (portée « les siens et ses missions ») ; valider, trancher, inspection, saisie d'autrui, rattachement, arbitrage restent fermés. Écrans : capture et « Proposer » ouverts au LECTEUR ; décisions jamais |

## 2. Corrections de la revue G2 (chacune vue échouer avant, passer après)

| Constat | Correction | Preuve rouge puis verte |
|---|---|---|
| MAJEUR 1 | `historique.service.ts` : `natureCapture: null` (historique et « à contrôler ») ; ligne ajoutée au tableau 8.3 ; autres lecteurs recherchés (aucun autre comptage) | test service 3/3 (rouge 3) ; banc R1 (rouge sur le code d'avant) |
| MOYEN 1 | 409 doublon typé `PHOTO_DEJA_RATTACHEE` ; le client ne retire que sur ce code ; le 409 du plafond laisse la photo | route 2 assertions (rouge) ; client « PLAFOND_PAR_OBJET » (rouge) ; banc R2 |
| MOYEN 2 | verdict définitif fondé sur des lots seuls refusé 400 `CONSTAT_CAPTURE_AUTOMATIQUE` ; lot = pièce jointe | route (rouge), noyau |
| MOYEN 3 | `nginx.conf` : `camera=(self), microphone=(self)`, `media-src 'self' blob:` ; AndroidManifest : `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `ACCESS_NETWORK_STATE` | non testable ici (voir 5) |
| MOYEN 4 | `ObservationsTerrainPage` lit la file `sansPhotos`, relit entière seulement pour une relance | test (rouge sur l'écran d'avant) |
| Mineurs | verrou Web Locks par compte (second onglet refusé et dit ; lot orphelin fermé par la synchronisation) ; micro libéré si `MediaRecorder` échoue ; `releveDeTerrain` exclut les lots (banc R3 rouge puis vert) ; signature audio vérifiée côté serveur (415) | route, unitaires, banc D4 |

Infrastructure : `nginx.conf` part avec l'image frontend ; ses en-têtes n'atteignent toujours pas les pages HTML tant que
`location = /index.html` remplace les `add_header` (défaut connu du 06/10/2026, signalé, non corrigé). Durée audio de 120 s : contrôlée
sur l'appareil seulement.

## 3. Migration

`20261201110000_configuration_collecte` (additive : deux tables, une fonction de déclencheurs) ; descente gardée
`backend/prisma/descentes/20261201110000_configuration_collecte.sql`. `verifier.sh --seulement` (dc1-postgis, 110 migrations) :
**4 vérifications, 0 échec**. `infra/deployer-console.sh` non modifié : 2 migrations de plus en attente au prochain déploiement (G2 et celle-ci).

## 4. Tests exécutés

| Vérification | Résultat |
|---|---|
| `tsc --noEmit` backend, frontend | 0 erreur |
| Suite backend complète (vitest) | 7 146 passés, 1 ignoré (un échec d'isolation projets-voirie dû à un commentaire, corrigé et rejoué : 9/9) |
| Frontend, fichiers touchés et voisins (25 fichiers) | 497/497 |
| Build frontend (`vite build`) | réussi |
| Banc `capture-terrain` (revue R, matrice LECTEUR L, paramètres P) | 56/56 ; sur le code d'avant : R1 x2 et R3 en échec |
| Banc `mises-a-jour-terrain` | 199/199 |
| `verifier.sh` de la migration | 4/4 |
| Non rejoués | bancs `sync`, `conflits-sync`, `controle-acces` (libellé seul changé), `photos-observation`, `territoire`, `tableau-de-bord`, `teledetection` ; tsc e2e ; e2e (consigne) |

## 5. Non prouvé, et restant

- Rien sur un vrai téléphone : `connection.type` dans la WebView Capacitor (dépend d'`ACCESS_NETWORK_STATE`, ajouté), demande des
  permissions caméra et micro par Capacitor, `storage.estimate`/`persist` réels, Web Locks sur l'appareil, iPhone (pas d'API réseau : photos
  retenues sauf réglage).
- Postes de bureau : type de réseau inconnu, les photos y attendent sauf réglage (règle prudente voulue).
- E2E à adapter, non fait : spec 30 test « 2b » (le LECTEUR voit désormais SES épingles et le bouton « Proposer » sur ses relevés ;
  ses assertions sur les relevés d'autrui restent vraies) et spec 32 (case « envoi différé » remplacée par le réglage données mobiles).
- Un doublon exact (409 `PHOTO_DEJA_RATTACHEE`) libère la photo locale : ses octets sont sur le serveur, mais l'association à ce second
  lot n'est pas enregistrée (cas d'image identique, rare).
- Audio : durée non vérifiée côté serveur. Choix « note vocale = donnée légère » à confirmer.
- Matrice `CONTROLE-ACCES.md` : lignes ajoutées, total des routes (§5) non recompté.

## 6. Lancer l'expérimentation RN1

1. Déployer (migrations 20261201100000 et 20261201110000, image frontend avec `nginx.conf`, APK reconstruit avec le manifeste).
2. Un ADMIN applique le profil « Expérimentation RN1 » (écran Paramètres de collecte, justification).
3. Comptes : agents INSPECTEUR ou LECTEUR avec le module `inspections` et la région de la RN1 ; un GESTIONNAIRE (autre que les agents)
   pour valider ; missions créées sur le corridor ; pack de mission téléchargé.
4. Appareil : autoriser caméra, micro, position, capteur de mouvement ; accepter le stockage persistant ; décider le réglage « photos en
   données mobiles » (désactivé par défaut) ; mode route ; Wi-Fi au retour.
5. À relever pendant l'essai pour réviser les seuils : précision GPS annoncée (part des positions par classe), espacement réel et
   photos écartées, taille réelle des photos, part de stockage atteinte et capacité restante affichée, durée en attente du Wi-Fi et
   volume envoyé, déclenchement des alertes 70/85 %, batterie et chauffe, propositions par rôle et taux de validation.

## 7. Commits

`d2f5e0b` docs (décisions, contrat 14) ; `1fd9a41` corrections serveur de la revue et D-C1-6 ; `5eeb842` paramètres administrés
(migration, routes) ; commit suivant : appareil (capacité, Wi-Fi, paramètres, LECTEUR, corrections client, nginx, manifeste) et ce rapport.

## 8. Corrections de la revue du lot (02/12/2026)

Revue : `REVUE-LOT-DECISIONS-COLLECTE.md` (hors dépôt). Règles : contrat G2, section 14.7.

| Constat | Correction | Preuve (rouge sur le code d'avant, puis verte) |
|---|---|---|
| MAJEUR 1 | Manifeste Android : `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` ; caméra, micro, GPS en `required="false"`. Vérifié dans `@capacitor/android` 8.5.3 : la WebView active la géolocalisation (`Bridge.setGeolocationEnabled`) et `onGeolocationPermissionsShowPrompt` demande ces deux permissions ; rien d'autre n'est requis | `src/test/manifesteAndroid.test.ts` : 3 échecs sur l'ancien manifeste, 8/8 |
| MOYEN 1 | Verrou rendu après la chaîne d'écritures (`rendreApresEcritures`) ; fermeture d'un lot orphelin en comparer-puis-écrire (photos et octets relus) | `verrouCapture.test.ts` 2/2 (aide nouvelle : pas d'état « avant ») ; `offlineSync.capture.test.ts` « lot qui change » : rouge puis vert |
| MOYEN 2 | `ReglageEnvoiPhotos` sur les écrans d'inspection et de défaut ; réglage renommé « Envoyer les photos sur tout réseau, y compris en données mobiles » ; rôle `status` seulement quand des photos attendent | 2 tests d'écran : rouges, puis verts |
| MOYEN 3 | Paramètre `capaciteMaxMo` (défaut 2 048 Mo) : capacité = minimum(quota, borne), alertes sur elle ; écran ADMIN ; version ancienne lue avec le défaut | `plafonds.test.ts` « borne absolue » : rouge puis vert ; route : rouge puis vert |
| Mineur 1 | Note vocale envoyée même derrière une photo retenue ; le test qui figeait l'inverse est corrigé | rouge puis vert |
| Mineur 3 | `sync/resolve` refuse le LECTEUR (403 `ROLE_INSUFFISANT`) | `sync.routes.test.ts` : rouge puis vert |
| Mineur 4 | LECTEUR : proposition depuis SON relevé seulement | `mises-a-jour.lecteur.test.ts` : rouge (règle retirée), vert |
| Mineur 5 | 409 `MODIFICATION_CONCURRENTE` sur la première version ; approbateur et justification réservés à l'ADMIN | route : 2 rouges, verts |
| Mineur 6 | `change` filtré (relance seulement quand les photos deviennent permises) ; relance après un cycle en cours | filtre : rouge puis vert ; relance : verte, mais le cas « avant » passait aussi (le test ne prouve pas l'écart) |

Consignés sans changement (contrat 14.7) : association du doublon exact (migration nécessaire), seuil de 50 m figé hors des photos,
historique limité à 50 versions, défense de type `SansPhotos`, liste fermée des rôles, e2e (autre agent), `ATTENDUES_EN_ATTENTE`,
rotation des sauvegardes. Infra : `nginx.conf` inchangé depuis le commit précédent ; le manifeste part avec l'APK reconstruit.

Exécuté : `tsc` backend et frontend 0 erreur ; suite backend 359 fichiers, 7 152 passés, 1 ignoré ; frontend, 29 fichiers touchés et
voisins, 557/557 ; build réussi ; banc `capture-terrain` 56/56 (conteneur jetable dc1-postgis, base `replay` refaite). Rien sur un
téléphone : la position dans l'APK reste à éprouver avec la caméra, le micro et `connection.type`.

## 9. Défaut trouvé par l'e2e 32 (02/12/2026) : photos automatiques perdues sans mission

Le tronçon désigné arrivait dans la capture un rendu APRÈS la position (le bandeau G1 le transmet par un effet) : le pas était consommé au
rendu de la position, et la capture sortait en silence faute de lieu, l'écran affichant « Capture en cours, 0 photo ». Correction
(`hooks/useCaptureTerrain.ts`) : un pas atteint sans lieu capturable est GARDÉ (la position qui l'a atteint) et l'écran le dit ; dès que le
lieu arrive, la photo est prise à cette position ; si un nouveau pas arrive en même temps, la photo en attente est prise d'abord. Test
`hooks/useCaptureTerrain.lieu.test.tsx` (ordre des rendus de l'e2e) : 2 échecs sur le hook d'avant, 3/3 après. `tsc` frontend 0 erreur ;
tests de capture voisins 208/208 ; build réussi.
