# Lot G2 « capture sur le téléphone » : rapport

Branche `feat/capture-terrain`, issue de `main` (`9536b40`). Contrat : `docs/terrain/CONTRAT-CAPTURE-TERRAIN.md` (commité avant le
code, `fd380f4` ; précisions du lot en section 13). Étape 2 de l'ordre de construction de `docs/terrain/DECISIONS-RELEVE-ET-VISION.md`.
Rien n'est poussé, rien n'est déployé.

## 1. Ce qui est fait

| Fonction | Où | Ce qui part au serveur |
|---|---|---|
| Photos automatiques tous les N m (25 à 500, défaut 100) | noyau `frontend/src/capture/declenchement.ts`, lots `frontend/src/lib/captureTerrain.ts`, hook `usePhotosAuto` | un LOT = une observation de la file existante (`type AUTRE`, sans gravité, marqueur `capture: { nature: "PHOTOS_AUTO" }`), ses photos par la route existante `POST /v2/observations/:id/photos` (avec `cap` désormais) |
| Secousses par section de 100 m (`indice-secousses-2`) | `frontend/src/roulage/indices.ts` (version 2 du module existant), hook `useSecousses` | rien |
| Mode route | `.mode-route` dans `frontend/src/index.css`, couleurs `frontend/src/capture/modeRoute.ts`, barre du pouce sur l'écran | rien (réglage par compte) |
| Note vocale (à l'observation rapide, ou à un point) | hook `useNoteVocale`, `ObservationRapideRoulage`, panneau | média `AUDIO` par la nouvelle route `POST /v2/observations/:id/audio` |
| Ouvrage à l'approche | noyau `frontend/src/capture/approcheOuvrage.ts`, index du pack (ouvrages positionnés, en mémoire) | le constat éventuel (observation `OUVRAGE` liée à l'ouvrage) |

Serveur :

- `sync/push` : bloc additif `capture` (absent : charge d'avant à l'octet près). Type AUTRE sans gravité exigé ; rôle hors
  ADMIN/GESTIONNAIRE/INSPECTEUR refusé `CAPTURE_REFUSEE:ROLE_INSUFFISANT` ; un `UPDATE` qui ferait d'un lot un constat refusé
  `CAPTURE_AUTO_NON_CONSTAT`, avant toute branche de conflit.
- Lecteurs des observations (contrat 8.3) : un lot est exclu des relevés (`releves.sql.ts` : dernier relevé, carte, candidats), ne
  fonde aucune proposition (`RELEVE_NON_RETENU`, motif `CAPTURE_AUTOMATIQUE`), ne se valide pas (422
  `CAPTURE_AUTOMATIQUE_NON_VALIDABLE`, le rejet reste possible) ; `nbPhotos`/vignette ne comptent que les médias `PHOTO`.
- Route audio : rôle, module `inspections`, contrôle territorial, plafond de médias et de disque existants, multer réservé à l'audio
  (type nu, extension fixée par le serveur, 415/413 typés), SHA-256 idempotent, écriture auditée ; servie par `GET /api/photos/:fichier`
  avec un `Content-Type` audio.
- Photos d'un lot `PHOTOS_AUTO` : refusées à un rôle hors liste (403).

## 2. Migration et descente

`20261201100000_observations_capture_terrain` : colonne NULLABLE `observations."natureCapture"`, contrainte de valeur
(`PHOTOS_AUTO`), contrainte « un lot est AUTRE sans gravité ». Aucune ligne modifiée. Descente
`backend/prisma/descentes/20261201100000_observations_capture_terrain.sql` avec garde (refus si un lot existe, sauf
`bdri.perte_autorisee = 'OUI'`).

- `verifier.sh --seulement 20261201100000_observations_capture_terrain` (conteneur jetable `g2-postgis`, 109 migrations) :
  **4 vérifications, 0 échec** (schéma identique après descente, aller-retour, garde refuse avec données, garde passe avec
  autorisation).
- `infra/deployer-console.sh` n'est PAS modifié : au prochain déploiement, cette migration s'ajoute à celles en attente
  (`ATTENDUES_EN_ATTENTE` à revoir le jour même, comme le script l'exige).

## 3. Chiffres

| Vérification | Résultat |
|---|---|
| `tsc --noEmit` backend | 0 erreur |
| `tsc --noEmit` frontend | 0 erreur |
| `tsc --noEmit` e2e | 0 erreur |
| Tests backend du lot (`sync.capture`, `observations.capture.routes`, `upload-audio.middleware`) | 18 + 15 + 10 = 43, tous passés |
| Tests backend voisins (`src/terrain`, `src/field`, `src/api-v2/observations*`, `terrain.routes`, `modules/photos`, `terrain-direct`, `middleware`, `securite`) | 40 fichiers, 825 tests, tous passés |
| Banc PostGIS `tests-integration/capture-terrain.integration.mts` | **26/26** |
| Tests frontend du lot (noyaux `capture/` : déclenchement 12, approche 11, plafonds 12, garde et contraste 11 ; `indices.secousses` 11 ; `captureTerrain` 9 ; lot sur le vrai magasin chiffré 1 ; `observationsTerrain.capture` 6 ; `offlineSync.capture` 6 ; panneau 6 ; validation 3 ; note vocale de l'observation rapide 2) | 90, tous passés |
| Tests frontend voisins (file hors ligne, bandeau G1, pack, effacement local, observation rapide, validation des photos) | voir section 3.1 |

### 3.1 Tests frontend voisins

Lancés par fichiers ciblés (une autre barrière tournait sur la machine ; une passe groupée a dépassé 15 min et a été coupée).
Passés : `BandeauTronconEnDirect` (33), `offlineSync` (30), `identification` (37), `offlineSync.observations` (19),
`BlocDernierReleve` (37), `TerrainOuverture` (18), `offlineSync.cinquante` (15), `ProposerMiseAJourDialog` (27), `indexPack` (14),
`offlineSync.roulage` (12), `offlineSync.observations.photos` (5), `offlineSync.roulageFermeture` (1), `PropositionsLocales` (7),
`offlineSync.emprise` (2), `offlineDb` (28), `offlineSync.revocationRecente` (19), `offlineSync.droits` (28), `noyau.garde` G1 (13),
`effacementLocal` (17), `offlineSync.chiffre` (9), `offlineSync.misesAJour` (14), `bandeau.ecrans` (29), `ObservationRapideRoulage`
(16), `observationsTerrain` (14), `observationsTerrain.photos` (4), `DefautsValidationPage.observation-photos` (5), `roulage/indices` (3),
`roulage/noyau.garde` (30).

Page de roulage : `EnregistrementRoulagePage.test` (94, dont les deux tests de l'ancien indice v1 réécrits pour les secousses),
`.refus` (2), `.liensEnvoyes` (4) : 100 passés. `TronconEnDirect.ecrans` (5) : passé seul ; il avait échoué une fois dans la passe
groupée (élément de liste non trouvé à temps, sous la charge de la machine), sans lien établi avec ce lot.
`ObservationRapideRoulage` : 18 passés (16 d'avant et 2 du lot).

**Boucle de rendus corrigée avant la fin du lot.** La première passe de la page de roulage ne finissait pas : le panneau remontait à
l'écran hôte (`surActions`) un objet d'actions recréé à chaque rendu (dépendance sur l'objet entier de la note vocale et sur la
position, reconstruite à chaque rendu par l'écran), et l'écran se redessinait en boucle. Corrigé (dépendances sur des fonctions
stables, props lues par référence) ; la page finit ses 94 tests.

## 4. Mesures

Aucune mesure n'a été faite sur un téléphone. Valeurs CALCULÉES, à mesurer :

| Grandeur | Valeur calculée | Fondement |
|---|---|---|
| Taille d'une photo automatique | 0,1 à 0,3 Mo | JPEG qualité 0,7, 1 280 x 720 au plus ; ordre de grandeur usuel, non mesuré |
| Volume au pas de 100 m | 10 photos/km, 1 à 3 Mo/km | idem |
| Plafond de 400 photos | 40 km au pas de 100 m, 16 km à 25 m | 400 / (photos par km) |
| Note vocale de 120 s | environ 480 Ko | 32 kbit/s demandés au navigateur (le débit réel dépend du codec) |
| Débit de déclenchement | au plus une photo toutes les 2 s | intervalle minimal du noyau ; à 90 km/h et 25 m de pas, une photo tous les 50 m |

## 5. Écarts au contrat

1. **Section 8.4** : la contrainte sur `medias_observation."type"` annoncée sous condition n'est pas posée (schéma qui aurait différé
   selon les bases). Consigné en section 13 du contrat.
2. **D-C1-6** (déjà ouvert) : sur les routes EXISTANTES, un LECTEUR doté du module `inspections` écrit toujours des observations
   ordinaires et leurs photos. Ce lot n'exige le rôle que pour ce qu'il ajoute (lot `PHOTOS_AUTO`, note vocale). Côté écran, un LECTEUR
   ne se voit proposer ni photos automatiques, ni note vocale, ni geste de constat d'ouvrage.
3. **Lecteurs des observations sans verdict propre au lot** : un défaut créé avec un `observationId` qui désigne un lot
   (`backend/src/api-v2/defauts.routes.ts`) est accepté (le défaut est alors le constat d'un agent, qui renvoie aux photos) ; un lot
   peut servir de preuve à une proposition de télédétection (`backend/src/teledetection/api.service.ts`). Ni l'un ni l'autre ne déduit
   un état. Les lecteurs de relevés (F1, G1), les propositions et la validation sont couverts.
4. **Rejeu d'une résolution de conflit** (`sync/resolve`, version locale) sur un lot avec une gravité : seule la contrainte de base le
   refuse (erreur, pas un refus typé). Cas théorique : le refus `CAPTURE_AUTO_NON_CONSTAT` tombe avant toute création de conflit.

5. **Note vocale hors de l'écran de roulage** : l'observation rapide ne la propose que si l'écran hôte la demande (rôle qui saisit,
   écran de roulage). Depuis le bandeau des autres écrans de terrain, elle n'est pas proposée.
6. **Mode route** : il s'applique à l'écran « Enregistrer en roulant » seulement (le bandeau et le panneau de capture y sont compris).

## 6. Points ouverts et décisions à prendre par AGEROUTE

| Sujet | Comportement appliqué en attendant |
|---|---|
| Durée de conservation des photos | rien n'est supprimé automatiquement (serveur et appareil, hors retrait après envoi confirmé) |
| Langues nationales de la note vocale | l'audio est conservé et envoyé ; aucune transcription |
| Plafonds locaux (400 photos, 120 Mo) | bas pour une journée de 200 km avec envoi différé : à relever après mesure de la place réelle des téléphones du pilote |
| Envoi différé par défaut | activé (données mobiles) ; à confirmer selon le coût des forfaits |
| Pas par défaut (100 m), seuils de secousses (1,0 et 2,5 m/s²), rayon d'alerte (300 m) | provisoires, à réviser après un essai sur RN1 |
| Lots dans la file de validation des observations | visibles, marqués, non validables ; à déplacer vers la photothèque (étape 3) |
| Indicateur de secousses envoyé au serveur | non ; à décider avec l'étape 3 (relecture de la route au bureau) |
| D-C1-6 | décision toujours attendue (`docs/securite/CONTROLE-ACCES.md`) |

## 7. Ce qui n'a PAS été essayé sur un vrai téléphone

- la caméra arrière en continu pendant le roulage : ouverture, autorisation, qualité, flou de bougé, tenue thermique ;
- la consommation de batterie (caméra ouverte, capteur de mouvement, écran allumé) ;
- la taille réelle des JPEG et le débit d'envoi sur un réseau mobile guinéen ;
- le capteur de mouvement : autorisation iOS (`requestPermission`), fréquence réelle, valeurs de l'indicateur selon la fixation et le
  véhicule ;
- `MediaRecorder` : formats réellement disponibles (Safari iOS en `audio/mp4`), qualité, arrêt automatique à 120 s ;
- le mode route en plein soleil et à une main, dans un véhicule en mouvement ;
- l'alerte d'ouvrage à vitesse réelle (précision GPS, cap) ;
- la fermeture de page pendant un lot ouvert (le lot est fermé à la réouverture de l'écran : éprouvé par test, pas sur un appareil).

La spec e2e `e2e/specs/32-capture-terrain.spec.ts` est ÉCRITE et non lancée (consigne du lot). Elle utilise la caméra et le micro
SIMULÉS de Chromium (option `media` ajoutée aux profils de `e2e/lib/fixtures.ts`) : elle éprouvera le circuit, pas un téléphone.

## 8. Environnement d'essai

Conteneur jetable `g2-postgis` (`postgis/postgis:17-3.5`, 127.0.0.1:5493), base `replay` fabriquée par `e2e/scripts/fabriquer-replay.sh`
(109 migrations), supprimé avec son volume à la fin du lot. Aucun autre conteneur, aucun autre worktree touché.
