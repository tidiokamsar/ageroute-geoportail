# Lot F2 : essai réel dans un navigateur du « dernier relevé de terrain »

Date de l'essai : 29/11/2026. Branche `feat/dernier-releve-terrain-ui` (tête 8b4ec26 au départ : backend et interface fusionnés). Première fois que le backend (Express, Prisma, PostGIS) et l'interface (React, Leaflet) tournent ensemble sur ce lot : jusque-là, tout était prouvé sous jsdom avec une API simulée. Rien n'est poussé, rien n'est déployé, aucun fichier de l'application n'est modifié.

## 1. Résultat en une page

- Les deux scénarios demandés **réussissent**, mais seulement après un contournement de semis (défaut bloquant D1) : sans lui, l'observation envoyée par l'application n'a aucune épingle sur la carte.
- 10 tests passent, 3 sont marqués `test.fixme` (défauts D1, D2, D3). 13 tests écrits, un fichier : `e2e/specs/30-dernier-releve-terrain.spec.ts`.
- Défauts trouvés : 1 bloquant (D1), 1 majeur (D2), 1 mineur à traiter (D3), 1 mineur (D4). Aucun n'a été corrigé.
- Captures : `C:\ageroute-secours\captures-terrain\` (17 images, hors dépôt).

## 2. Environnement et procédure

| Élément | Valeur |
|---|---|
| Base | conteneur jetable `nav-postgis` (`postgis/postgis:17-3.5`, port 127.0.0.1:5488), mot de passe aléatoire lu par `docker inspect`, jamais affiché ni écrit. Supprimé en fin d'essai. Aucun autre conteneur touché. |
| Modèle `replay` | fabriqué par la procédure du dépôt : copie de `e2e/scripts/fabriquer-replay.sh` de `C:\ageroute-secours\w-e2e\e2e` (absent de ce worktree), avec la racine pointée sur `w-terrain-ui` : 100 migrations rejouées, dont le pont de dérive. La copie adaptée n'est pas commitée. |
| API et interface | le code de l'arbre de travail tel quel : API sur 3101, Vite sur 5201 (projet `dev` du harnais, service worker bloqué). Arrêtés par le harnais en fin de lancement ; aucun port ouvert ensuite. |
| Navigateur | Chromium headless de Playwright 1.63.0. La révision attendue (1243) n'étant pas installée, la révision 1248 déjà présente a été utilisée par une variable `PLAYWRIGHT_BROWSERS_PATH` pointant vers un dossier temporaire de jonctions (supprimées ensuite). Rien n'a été téléchargé. |
| Données | synthétiques : 2 régions, 3 tronçons avec géométrie (du harnais), 1 ouvrage et 2 observations semés par le test, 1 agent inspecteur, 2 gestionnaires, 1 lecteur, 1 administrateur. Photo : image PNG de 320 x 240 générée par le test. Comptes et mots de passe tirés au hasard à chaque lancement, dans le dossier temporaire du poste. |

Prérequis de ce worktree : `backend/node_modules` (dossier réel, entrées en jonctions vers `w-terrain`, sauf `.prisma` et `@prisma` copiés) puis `prisma generate`.

Lancement (depuis `frontend/`) :

```
E2E_PG_CONTENEUR=nav-postgis E2E_PG_PORT=5488 E2E_SANS_BUILD=1 E2E_CAPTURES=<dossier> \
  npm run test:e2e -- --project=dev specs/30-dernier
```

Les tests se suivent (`serial`) : chacun part de l'état laissé par le précédent. Durée : environ 5 minutes, dont 30 à 80 s de préchauffage de Vite.

## 3. Scénario 1 : relevé, épingle, volet, constat non validé

| Étape | Test | Résultat |
|---|---|---|
| Un agent (INSPECTEUR) enregistre en roulant une « observation rapide » avec photo ; elle remonte par `/v2/sync/push` puis la photo suit | 1a | Réussi : observation et média en base. L'observation n'a **pas** de tronçon (voir 4, note de parcours). |
| Un responsable confirme le rattachement dans « Validation des relevés » (Proposer un tronçon, Confirmer) | 1b | Réussi : `tronconId` posé. |
| L'épingle apparaît sur la carte principale avec la couche « Relevés terrain » (active par défaut) | 1c | **Réussi seulement après contournement** : sans `geom`, aucune épingle (D1). |
| Le volet montre auteur, date de constat, photo, rattachement | 1c | Réussi : la photo se charge (320 px de large), auteur « Agent A E2E », date du constat, « tronçon rattaché ». Captures 02, 07. |
| L'agent propose MAUVAIS ; aucun état n'est présélectionné | 1c | Réussi : quatre boutons radio décochés, justification demandée, « Proposition envoyée ». |
| Le tronçon porte « Constaté, non validé », distinct de l'officiel | 1c | Réussi : pastille sur la carte, infobulle « État officiel : Bon ... Mauvais (non validé) », fiche avec deux cases côte à côte (État officiel : Bon, État constaté : Mauvais). `troncons.etat` reste `BON` en base. Captures 03, 04. |
| `/api/public/carte/geo` ne contient pas MAUVAIS | 1c | Réussi. |
| L'inspecteur n'a pas l'entrée « Mises à jour à valider » ; l'URL directe le redirige | 1c | Réussi. |
| La carte publique `/carte` ne montre rien et ne fait aucun appel `/v2/terrain` | 1d | Réussi, en visiteur anonyme et en agent connecté : zéro appel, zéro épingle, zéro pastille, zéro texte « constaté ». Captures 05, 05b. |

## 4. Scénario 2 : validation par un autre, rejet, lecteur

| Étape | Test | Résultat |
|---|---|---|
| Un responsable propose CRITIQUE sur l'ouvrage et sur un second tronçon ; sur ses propres propositions il ne voit ni Trancher, ni Valider, ni Rejeter, et le message « Vous avez proposé cette mise à jour... » | 2a | Réussi. Capture 10. |
| Un lecteur voit le constat (pastilles) mais pas d'épingles ; aucun bouton d'écriture sur la fiche (liste des boutons relevée) ; l'URL de validation le redirige | 2b | Réussi. Capture 11. |
| Un autre responsable ouvre « Mises à jour à valider », voit la photo du relevé d'origine, tranche : « Valider remplacera Bon par Mauvais » | 2c | Réussi. Capture 13. |
| Valider : la valeur officielle change, le marquage disparaît | 2c | Réussi : `troncons.etat = MAUVAIS`, plus de pastille d'état. |
| Rejet sans motif refusé, avec motif accepté ; ouvrage et second tronçon restent `BON` ; l'onglet « Rejetées » montre « Rejetée par ... : motif » | 2c | Réussi. Capture 14. |
| Rejet de la dernière proposition (revêtement) : la carte revient à l'officiel, « Aucun constat en attente de validation » | 2c | Réussi, état final en base : 1 VALIDE, 3 REJETE, revêtement inchangé. Captures 15, 16. |

## 5. Vérifications manuelles (scriptées)

| Contrôle | Résultat |
|---|---|
| Clavier | Réussi : l'épingle s'atteint par Tab (72 à 73 appuis depuis le haut de la page, constaté), Entrée ouvre le volet, Échap le ferme et rend le focus à l'épingle, Espace ouvre aussi. Le nombre d'appuis est élevé : la liste « Relevés de la vue » du panneau est l'accès court. |
| Téléphone 375 px | Réussi : pas de défilement horizontal, le volet est une feuille en bas qui tient dans la largeur, la photo s'affiche. Captures 06, 07. |
| Export de la carte | Réussi : pendant la capture, le document ne contient ni pastille, ni épingle, ni texte « constaté » (mesuré au moment où `html2canvas` clone la page), et tout est restauré ensuite. Le PNG produit (capture 09) n'en montre aucun. Sa mise en page est dégradée (barre d'outils tronquée) : non évalué si c'est antérieur à ce lot. |
| Base locale en version 5 | Réussi : la base des saisies (`bdri-offline-...`) reste en **version 5**, avant et après une proposition passée par la file locale ; les propositions ont leur base séparée (`bdri-maj-...`, version 1). |
| Proposition conservée puis envoyée une fois | Réussi : une coupure réseau pendant l'envoi (requête interrompue, `navigator.onLine` vrai) donne « Proposition enregistrée sur cet appareil », puis une seule ligne en base, sans doublon après rejeu de l'événement `online`. Capture 08. |

## 6. Défauts

### D1. BLOQUANT : une observation créée par l'application n'a pas d'épingle sur la carte

- Reproduction : tests 1a et 1b (une observation avec GPS envoyée par `POST /api/v2/sync/push`), puis `SELECT lat, lon, geom FROM observations` : `lat` et `lon` remplis, `geom` NULL. Test `test.fixme` « DEFAUT : l'observation envoyee par l'application apparait sur la carte ».
- Cause lue dans le code : `backend/src/field/sync.service.ts` (création de l'observation, `tx.observation.create`, vers la ligne 651) ne pose jamais `geom`, alors qu'il le fait pour les défauts (`setPointGeom("defauts", ...)`). `backend/src/terrain/carte.service.ts` exige `o."geom" IS NOT NULL` ; `dernier-releve.service.ts` l'exige aussi pour les candidats « à confirmer ». Il n'existe pas de création directe (`POST /v2/observations` n'existe pas) : `/sync/push` est le seul chemin.
- Effet : aucune observation de terrain n'apparaît sur la carte ni dans la liste « Relevés de la vue », ni comme candidate « à confirmer ». Ce qui reste visible : défauts et inspections. Les observations déjà en production sont dans le même cas : un correctif devra aussi rattraper le passé (`geom` depuis `lat` et `lon`).
- Contournement dans l'essai, étiqueté comme tel (test 1b bis) : `UPDATE observations SET geom = ST_MakePoint(lon, lat)` par le test. Les tests de jsdom ne pouvaient pas le voir : l'API était simulée.

### D2. MAJEUR : « proposer hors ligne » est inatteignable depuis la carte

- Reproduction : agent connecté, session déverrouillée, volet d'un relevé ouvert, réseau coupé (`context.setOffline(true)`). Le Géoportail est remplacé par « Disponible en ligne seulement » : le volet et la proposition disparaissent. Test `test.fixme` « DEFAUT : proposer une mise a jour hors ligne depuis le volet ».
- Conséquence : le scénario B proposé dans `LOT-F2-RAPPORT.md` (section 12) ne peut pas se jouer tel qu'écrit. La file locale des propositions n'est atteinte que si la coupure survient pendant l'envoi.
- Décision à prendre : autoriser la proposition hors ligne depuis un volet déjà chargé, ou retirer cette promesse de l'interface et du rapport.

### D3. MINEUR À TRAITER : faux message « Saisies refusées : droits modifiés (0) »

- Reproduction : tout compte (agent ou gestionnaire) ouvre `/geoportail` après un chargement de page. Un cadre ambre « Saisies refusées : droits modifiés (0). Le serveur a refusé ces saisies parce que vos droits ont changé... » s'affiche dans la rubrique « Relevés terrain », sans aucune saisie. Visible sur les captures 01 à 04 et 15. Test `test.fixme` « DEFAUT : pas de « Saisies refusees ... (0) » ... ».
- Cause lue : `PanneauRefusDroits` (`files=["misesAJour"]`) s'affiche dès qu'il y a une erreur de lecture, et la session locale verrouillée en est une. Le message est faux et alarmant, et le cadre n'offre aucune action.

### D4. MINEUR : le verrouillage de la session locale n'a pas d'issue sur la carte (bureau)

- Après un rechargement, la session locale est verrouillée. Sur la carte en 1280 px, la pastille « Verrouillé » n'est pas un bouton, et une proposition qui doit passer par la file échoue avec « saisissez votre code PIN » sans champ pour le faire. Sur téléphone, un bandeau « Déverrouiller » existe (capture 07). Pour l'essai, le test arrive sur la carte sans recharger (navigation interne depuis l'écran qui déverrouille).

### Notes de parcours (pas des défauts)

- Un agent n'a aucun écran pour envoyer une observation **avec photo ET rattachée à un tronçon** : « Observations terrain » n'a ni photo ni tronçon ; la seule saisie avec photo est l'observation rapide en roulant, qui n'a pas de tronçon. Le chemin réel est donc : agent, puis confirmation du rattachement par un responsable, puis proposition. C'est ce que le test 1a et 1b rejoue. Tant qu'un responsable n'a pas confirmé, aucune mise à jour ne peut en être tirée.
- La coupure du réseau verrouille la session locale (« vos droits seront revérifiés ») : voulu.
- L'écran « Mises à jour à valider » est protégé par rôle dans le routage : un inspecteur ou un lecteur est redirigé, pas montré en lecture seule.

## 7. Ce qui n'a pas été essayé

- Aucun lecteur d'écran. Aucun vrai téléphone (émulation 375 px d'un Chromium de bureau). Volumes (m6 du rapport) : 3 épingles, aucune mesure de charge.
- Le projet `build` du harnais (service worker actif) n'a pas été lancé.
- Les onglets « Photos » et « Docs » de la fiche d'un tronçon n'ont pas été examinés pour un lecteur (seuls les boutons portant un mot d'écriture ont été cherchés).
- Variante « écart de valeur officielle entre la proposition et la validation » (scénario B, point 5) : non rejouée.
- La validation d'une proposition par l'auteur d'un relevé (autre qu'auteur de proposition) n'a pas été jouée.

## 8. Fichiers et commits

- `e2e/specs/30-dernier-releve-terrain.spec.ts` : les 13 tests.
- `docs/reports/LOT-F2-ESSAI-NAVIGATEUR.md` : ce rapport.
- Aucun fichier d'application modifié.
