# Capture sur le téléphone : contrat du lot G2

Lot G2. Contrat commité AVANT le code. Si le code diverge de ce document, c'est le code qui est faux, sauf mention contraire dans
`docs/reports/LOT-G2-RAPPORT.md`. C'est l'étape 2 de l'ordre de construction de `docs/terrain/DECISIONS-RELEVE-ET-VISION.md`
(section 4). Ce lot s'appuie sur `CONTRAT-TRONCON-EN-DIRECT.md` (lot G1) et `CONTRAT-DERNIER-RELEVE.md` (lots F1, F2) et n'en
affaiblit aucune règle.

## 1. Ce que ce lot fait, en une page

Sur l'écran **Enregistrer en roulant** (`/inspections/releve/enregistrer`), cinq fonctions de capture :

| Fonction | Ce qu'elle produit | Part au serveur ? |
|---|---|---|
| Photos automatiques | des photos prises tous les N mètres, regroupées en lots | oui, par la file d'envoi existante, comme médias d'observation |
| Secousses | un indicateur de secousses par section de 100 m parcourue | **non** : reste sur l'écran, pendant la session |
| Mode route | une présentation à gros boutons et fort contraste | non (réglage de l'appareil) |
| Note vocale | un enregistrement audio, rattaché à une observation ou à un point | oui, comme média d'observation (nouvelle route `audio`) |
| Ouvrage à l'approche | une alerte avec l'état OFFICIEL de l'ouvrage et un geste de constat | le constat éventuel, par la file existante |

### 1.1 Décisions de l'utilisateur respectées

- Trois étapes pour la caméra (29/11/2026) : ce lot est la **capture** seule. Aucune détection, ni sur le téléphone ni au serveur.
- Fonctions de terrain retenues (29/11/2026) : note vocale, mode route, ouvrage à l'approche avec son dernier état.
- Langues de la note vocale (registre, section 3) : **l'audio est toujours conservé**, aucune transcription dans ce lot.

### 1.2 Règles qui ne se discutent pas

- **Une photo n'est jamais un constat.** Aucune dégradation, aucun état, aucune gravité n'est déduit d'une photo automatique, ni
  sur le téléphone ni sur le serveur. Le serveur le sait par un marqueur qu'il porte lui-même (section 8), pas par un texte.
- **Une secousse n'est jamais un IRI ni un état de route.** L'indicateur est dit « indicatif », versionné, avec ses seuils
  provisoires non calibrés. `roulage/iri.ts` continue de refuser tout calcul d'IRI ; rien de ce lot ne l'alimente.
- **L'ouvrage à l'approche montre l'état OFFICIEL** (`ouvrages.etat`, celui du pack G1), jamais une valeur « constatée, non
  validée ». Le pack G1 ne contient que des valeurs officielles (G1, 1.2).
- **Rien n'est supprimé automatiquement**, ni sur le serveur ni sur l'appareil, hors un seul cas déjà en place : une saisie quitte la
  file locale quand le serveur a confirmé l'avoir enregistrée (et chaque média quand le serveur a confirmé ce média). Une photo,
  une note vocale, un lot non envoyés restent sur le téléphone jusqu'à leur envoi confirmé, quel que soit leur âge.
- **Un seul suivi GPS par écran** (G1, 7.1) : déclenchement par distance, secousses par section et approche d'ouvrage lisent les
  positions RETENUES par l'enregistreur de roulage. Aucune veille GPS supplémentaire.
- **Les noyaux sont purs** (`frontend/src/capture/`) : ni DOM, ni stockage, ni réseau, ni horloge globale. Un test de garde le vérifie.

## 2. Qui peut capturer

- L'écran est sous la clé de module `inspections` (inchangé).
- Les fonctions qui ÉCRIVENT (photos automatiques, note vocale, constat d'ouvrage) ne sont proposées qu'aux rôles `ADMIN`,
  `GESTIONNAIRE`, `INSPECTEUR`. Un `LECTEUR` voit l'écran, le mode route, les secousses et les alertes d'ouvrage (lecture du pack),
  et l'écran lui dit que la capture est réservée aux rôles qui écrivent.
- Le serveur refait le contrôle (section 9) : un lot de photos automatiques ou une note vocale envoyés par un autre rôle sont
  refusés, quel que soit le client.

## 3. Photos automatiques

### 3.1 Ce qui est capturé

Une image de la caméra arrière (flux `getUserMedia`, `facingMode: environment`), prise quand la distance parcourue depuis la photo
précédente atteint le **pas**. Pour chaque photo : position (latitude, longitude), précision annoncée, cap de déplacement (omis
quand le GPS n'en donne pas, jamais inventé), heure de prise. Le lot porte le tronçon désigné par le bandeau G1 (avec l'origine du
rattachement) ou, à défaut, la mission de la session.

### 3.2 Déclenchement (noyau `capture/declenchement.ts`)

| Règle | Valeur |
|---|---|
| Pas | réglable : 25, 50, 100, 200 ou 500 m ; défaut **100 m** ; toute autre valeur est ramenée dans [25, 500] |
| Distance comptée | somme des déplacements entre positions retenues par l'enregistreur |
| Position écartée | précision annoncée au-delà de 50 m (seuil G1) : elle ne compte pas et ne déclenche rien |
| Petits déplacements | un déplacement de moins de 5 m, ou à vitesse annoncée sous 3 km/h, ne compte pas (bruit du GPS à l'arrêt) |
| Trou | après 30 s sans position, ou un saut de plus de 500 m, la distance repart de zéro (le saut ne compte pas) |
| Intervalle minimal | 2 s entre deux photos ; un pas atteint plus tôt attend la position suivante, il ne s'accumule pas |
| Position d'une photo | celle de la position qui a déclenché ; jamais interpolée |

### 3.3 Quand la capture est suspendue (et l'écran dit pourquoi)

Session pas en cours (repos, pause, arrêtée) ; caméra refusée ou absente ; ni tronçon désigné par le bandeau ni mission liée à la
session (le serveur refuserait le lot d'un compte régional : G1, 6.2, `REGION_INCONNUE`) ; page cachée ; plafond local atteint
(3.5). La suspension ne perd rien : les photos déjà prises restent dans leur lot.

### 3.4 Où c'est stocké, et le circuit d'envoi

Aucun second circuit. Chaque **lot** est une observation de la file hors ligne existante (`pending_observations`, chiffrée,
cloisonnée par compte, base de saisie en version 5 inchangée) :

- `type: AUTRE`, sans gravité, description « Photos automatiques en roulant, aucun constat (session XXXXXXXX, pas de N m) », position
  de la première photo, `rattachement` G1 (ou `missionId`), et le marqueur `capture: { nature: "PHOTOS_AUTO" }` (section 8.1) ;
- les photos sont les médias de cette observation (`POST /api/v2/observations/:id/photos`, inchangée, qui accepte déjà `cap`) ;
  le client envoie désormais `cap` quand il est connu (pour toute photo d'observation) ;
- **un lot est ouvert** tant que la capture l'alimente (`captureOuverte: true` dans la saisie) : la synchronisation l'ignore. Il est
  **fermé** à 10 photos, au changement de tronçon désigné (ou à sa perte), à la pause, à l'arrêt, à la désactivation de la capture,
  à la page cachée, et à l'ouverture de l'écran (lot resté ouvert d'une page précédente). Fermé, il part comme toute observation ;
- un lot ne contient qu'un tronçon : une observation ne porte qu'un tronçon (G1).

Format : JPEG, qualité 0,7, plus grand côté au plus 1 280 px, nom `auto-<heure>.jpg`, type `image/jpeg`. Une image uniforme (caméra
pas encore prête, objectif masqué) n'est pas gardée : l'écran compte les images écartées.

**Doublon exact.** L'empreinte SHA-256 d'un média est unique sur le serveur. Une photo automatique que le serveur dit déjà
enregistrée ailleurs (409) est retirée de la file locale (ses octets sont sur le serveur, rien n'est perdu) et l'envoi continue ; la
règle d'avant (arrêt du lot) reste celle des photos prises à la main.

### 3.5 Plafonds

| Plafond | Valeur | Au-delà |
|---|---|---|
| Photos automatiques en file sur l'appareil | **400** photos ou **120 Mo**, le premier atteint | la capture s'arrête et l'écran le dit (`role="alert"`) ; elle ne reprend que sur un geste, une fois la file redescendue |
| Espace libre du navigateur (`navigator.storage.estimate`) | au moins 50 Mo restants | même arrêt, même message |
| Photos par lot | 10 | lot fermé, un autre s'ouvre |
| Photos par observation sur le serveur | 30, tous médias confondus (plafond existant) | inchangé |
| Taille d'une photo | 8 Mo (plafond existant) ; une photo automatique en fait 0,1 à 0,3 attendus (calculé, non mesuré) | photo écartée |

Les saisies faites à la main ne sont jamais bloquées par le plafond des photos automatiques.

### 3.6 Données mobiles et batterie

- Volume calculé (non mesuré sur un téléphone) : au pas de 100 m, 10 photos par km, de l'ordre de 1 à 3 Mo par km.
- **Envoi différé, activé par défaut** : un lot fermé porte `envoiDiffere: true` ; la synchronisation AUTOMATIQUE (retour du réseau,
  onglet visible) le laisse sur l'appareil ; seul le bouton « Synchroniser » (geste de l'agent, typiquement en Wi-Fi au bureau)
  l'envoie. L'agent peut désactiver l'envoi différé avant de partir. Les autres saisies partent comme avant.
- Batterie : la caméra reste ouverte pendant la capture (coût dominant) ; elle est fermée hors capture, à la pause et page cachée.
  Aucun chiffre de consommation n'est affirmé : à mesurer sur un vrai téléphone.

### 3.7 Qui voit

Les mêmes personnes que les photos d'observation (`GET /api/photos/:fichier`) : l'auteur, les agents de la mission, les ADMIN et
GESTIONNAIRE de la région. Le lot est visible dans « Validation des relevés > Observations », marqué « Photos automatiques, aucun
constat ». Il n'apparaît PAS comme relevé (section 8.3).

## 4. Secousses

### 4.1 Ce qui est capturé

L'accélération `accelerationIncludingGravity` (trois axes, repère de l'appareil) de l'évènement `devicemotion`, quand l'agent
active le module. L'axe vertical n'est pas supposé connu (`roulage/iri.ts`) : l'indicateur porte sur la **norme** du vecteur,
indépendante de l'orientation, dont on retire la moyenne glissante sur 1 s (gravité et inclinaison lente).

### 4.2 Indicateur (noyau `roulage/indices.ts`, version `indice-secousses-2`)

- Sections de **100 m** le long des positions retenues (même distance que 3.2).
- Par section : écart quadratique moyen des écarts à la moyenne glissante (m/s²), nombre d'échantillons, vitesse moyenne.
- **Pas d'indicateur** pour une section parcourue sous 15 km/h de moyenne, avec moins de 20 échantillons, ou dont une position a une
  précision au-delà de 50 m : la section est dite « non mesurée » et la raison est donnée.
- Classes PROVISOIRES, non calibrées (provenance `PROVISOIRE_NON_CALIBRE`) : **faibles** sous 1,0 m/s², **modérées** de 1,0 à
  2,5, **fortes** au-delà. Libellé à l'écran : « secousses ressenties par ce téléphone », avec l'avertissement : dépend du
  téléphone, de sa fixation, du véhicule et de la vitesse ; ce n'est ni un IRI ni un état de la route.
- L'indicateur `indice-irregularite-1` (pics par fenêtre de 30 s) reste dans le module pour ses tests ; l'écran affiche le nouveau.
- Mémoire bornée : les 500 dernières sections (50 km) ; échantillons agrégés au fil de l'eau, jamais tous gardés.

### 4.3 Autorisation et absence de capteur

- iOS : `DeviceMotionEvent.requestPermission()` est appelé DANS le geste d'activation ; refus dit tel quel.
- Pas d'API `DeviceMotionEvent` : « capteur de mouvement absent ». API présente mais aucun évènement dans les 3 s : « aucun signal
  du capteur ». Dans ces cas, rien n'est bloqué : la collecte manuelle reste complète.

### 4.4 Ce qui part au serveur

**Rien** dans ce lot. L'indicateur est montré pendant la session d'écran (section courante et liste des dernières sections) et perdu
à la fermeture de l'écran, ce que l'écran dit. La session de roulage envoyée au serveur ne change pas (son schéma refuse tout `iri`).

## 5. Mode route

- Interrupteur « Mode route » sur l'écran. Réglage de l'appareil, gardé par compte (`localStorage` préfixé du compte, effacé par
  l'effacement local) : il reste actif après un rechargement et pendant toute la session de roulage, jusqu'au geste qui l'arrête.
- Effets : toute commande de l'écran (boutons, cases, liens d'action) mesure **au moins 64 px** de haut ; texte d'au moins 18 px ;
  texte noir sur fond blanc ou jaune, bordures noires de 2 px (contraste d'au moins 7:1, vérifié par `lib/contraste.ts`) ; une
  barre d'actions fixée en bas de l'écran (zone du pouce, saisie à une main) : Repère, Photo maintenant, Note vocale, Constat.
- **Aucune information retirée** : le mode change la présentation, pas le contenu. Tout ce que l'écran affiche hors mode route
  reste affiché.
- La mention « Un passager saisit, jamais le conducteur » (G1, 5) reste affichée, en tête de la barre d'actions.

## 6. Note vocale

### 6.1 Ce qui est capturé

Un enregistrement du micro (`MediaRecorder`). Format : le premier accepté par le navigateur parmi `audio/webm;codecs=opus`,
`audio/ogg;codecs=opus`, `audio/mp4`, `audio/aac` ; débit demandé 32 kbit/s. Durée maximale **120 s** (arrêt automatique, dit) ;
taille maximale **5 Mo**. Une note vide (moins de 1 s) n'est pas gardée.

### 6.2 Rattachement

- **À une observation** : dans l'observation rapide (après le type), à côté de la photo. Une saisie porte au plus **cinq médias**,
  photos et note vocale ensemble (plafond existant de cinq par saisie).
- **À un point** : « Note vocale ici » crée une observation `type: AUTRE`, sans gravité, description « Note vocale (à écouter) »,
  position GPS, tronçon du bandeau ou mission. Sans position valide, rien n'est posé (comme l'observation rapide).
- Une note vocale à un point est une observation ordinaire (le constat d'un agent, même non qualifié) : elle n'est PAS marquée
  comme capture automatique et reste un relevé.

### 6.3 Stockage et envoi

- Sur l'appareil : dans la saisie, comme ses photos (même magasin chiffré, même plafond de 8 Mo par bloc), avec `nature: "AUDIO"`,
  sa durée, sa position et son heure.
- Envoi : après la création de l'observation, comme les photos, par la nouvelle route `POST /api/v2/observations/:id/audio`
  (section 8.2) ; retirée de la file à la confirmation du serveur.
- Sur le serveur : une ligne `medias_observation` de `type: "AUDIO"`, fichier dans le répertoire des médias (même plafond de disque),
  servie par `GET /api/photos/:fichier` avec les mêmes contrôles d'accès.
- **Aucune transcription**. L'audio est conservé.

## 7. Ouvrage à l'approche

### 7.1 Source

Le pack G1 contient déjà les ouvrages du périmètre (régions du compte, plus ceux rattachés à un tronçon du corridor : G1, 2.3), avec
leur état officiel et leur position. **Aucun changement du serveur ni du pack** (format version 1, empreinte inchangés). Côté
appareil, l'index du pack garde désormais AUSSI les ouvrages positionnés sans tronçon (en mémoire, sans changer le stockage).
Le périmètre n'est pas élargi.

### 7.2 Règle d'alerte (noyau `capture/approcheOuvrage.ts`)

| Règle | Valeur |
|---|---|
| Rayon d'alerte | 300 m (distance à vol d'oiseau à la position retenue) |
| Approche | la distance a baissé d'au moins 10 m depuis la position précédente, ou l'ouvrage est devant (cap à ±60°) à plus de 10 km/h |
| Précision | aucune alerte avec une précision annoncée au-delà de 50 m |
| Répétition | une seule alerte par ouvrage, réarmée quand l'agent s'en est éloigné de plus de 600 m |
| Plusieurs | l'alerte montre le plus proche ; les autres suivent |

### 7.3 Ce qui est montré

Nom, type, distance, **état officiel** (« non évalué » quand c'est le cas), et la date du pack (« état officiel connu au JJ/MM/AAAA,
date du pack »). Jamais un constat non validé, jamais une proposition. Annonce dans une zone `aria-live`, vibration brève si
l'appareil la propose.

### 7.4 Geste

« Faire un constat sur cet ouvrage » : l'agent choisit la gravité (ou « sans gravité ») ; une observation `type: OUVRAGE` part par la
file existante avec `ouvrageId`, la position et la mission. Aucun état n'est proposé automatiquement : proposer un état d'ouvrage
reste le geste existant (proposition de mise à jour, F1). « Plus tard » ferme l'alerte.

## 8. Extension serveur (additive)

### 8.1 Charge de `POST /api/v2/sync/push`, `Observation`, `CREATE`

Nouveau champ FACULTATIF `capture` (absent : comportement d'avant, à l'octet près) :

```json
{ "type": "AUTRE", "observeA": "...", "lat": 9.6, "lon": -13.6, "capture": { "nature": "PHOTOS_AUTO" } }
```

- `nature` : `PHOTOS_AUTO` seulement. Schéma strict.
- Avec `capture`, `type` doit être `AUTRE` et `gravite` absente ou nulle ; sinon `PAYLOAD_INVALIDE:Observation`.
- Le champ est refusé sur `UPDATE` (schéma strict d'avant).
- Rôle hors `ADMIN`, `GESTIONNAIRE`, `INSPECTEUR` : `REJETE`, motif `CAPTURE_REFUSEE:ROLE_INSUFFISANT`, définitif.
- Enregistré dans la colonne `observations.natureCapture`. Le reste (rattachement G1, mission, contrôle territorial) est inchangé.

### 8.2 `POST /api/v2/observations/:id/audio`

Jeton, module `inspections`, rôles `ADMIN`, `GESTIONNAIRE`, `INSPECTEUR`, contrôle territorial de l'observation, plafond de médias
par objet et de disque (existants), multipart : `audio` (fichier), et facultativement `lat`+`lon` par paire, `precisionM`,
`capturedA`.

| Cas | Réponse |
|---|---|
| Pas de jeton / pas le module | 401 / 403 |
| Rôle hors liste | 403 (garde commune) |
| Observation inexistante, supprimée, ou pas à l'appelant (non responsable) | 404 identique |
| Fichier absent | 400 `AUDIO_MANQUANT` |
| Type hors liste (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/aac`, `audio/mpeg`, paramètres `;codecs=` ignorés) | 415 `FORMAT_AUDIO_REFUSE` |
| Plus de 5 Mo | 413 `AUDIO_TROP_GROS` |
| Métadonnées invalides (latitude sans longitude...) | 400 `METADONNEES_INVALIDES` |
| Même fichier déjà sur cette observation | 200, la ligne existante, rien de créé |
| Même fichier sur une autre observation | 409 `AUDIO_DEJA_RATTACHE` |
| Plafond de médias ou de disque | réponse du plafond existant |
| Créé | 201, la ligne `medias_observation` (`type: "AUDIO"`) ; écriture auditée |

L'extension du fichier est fixée par le serveur d'après le type (`.weba`, `.ogg`, `.m4a`, `.aac`, `.mp3`), jamais d'après le nom
envoyé. Le fichier est servi par `GET /api/photos/:fichier` avec un `Content-Type` audio.

La route des photos d'observation refuse en plus (403) un rôle hors liste quand l'observation est un lot `PHOTOS_AUTO`.

### 8.3 Ce que chaque lecteur des observations fait d'un lot `PHOTOS_AUTO`

| Lecteur | Verdict |
|---|---|
| Relevés de terrain (`terrain/releves.sql.ts` : dernier relevé, actifs, carte, candidats à confirmer) | **exclu** : un lot n'est pas un relevé, il ne devient jamais le « dernier relevé » d'un tronçon |
| Proposition de mise à jour fondée sur un lot (`sync/push` ou route) | refusée `RELEVE_NON_RETENU` (`motif: CAPTURE_AUTOMATIQUE`) |
| Validation d'une observation (`POST /observations/:id/validate`, décision `VALIDEE`) | refusée 422 `CAPTURE_AUTOMATIQUE_NON_VALIDABLE` ; le REJET reste possible (photo inutilisable, déplacée) |
| `sync/push` `UPDATE` qui pose une gravité ou un autre type sur un lot | `REJETE`, motif `CAPTURE_AUTO_NON_CONSTAT`, définitif ; la base le refuse aussi (contrainte) |
| Liste et détail `GET /v2/observations` | rendu, avec `natureCapture` ; l'écran de validation le marque |
| Pull de synchronisation | rendu tel quel (l'auteur retrouve ses lots) |
| Rattachement confirmé par un responsable | inchangé (un lot peut être rattaché à un tronçon) |
| `nbPhotos` et `vignette` d'un relevé | ne comptent que les médias `PHOTO` (une note vocale n'est pas une photo) |
| Vision (`analyseeLe`) | les médias `AUDIO` ne sont pas des images : nul ne les analyse ; rien dans ce lot ne lit `analyseeLe` |

### 8.4 Migration

`20261201100000_observations_capture_terrain` : une colonne NULLABLE `observations."natureCapture"` (texte contraint :
`PHOTOS_AUTO`), et une contrainte : un lot `PHOTOS_AUTO` est de type `AUTRE` sans gravité. Aucune contrainte n'est posée sur
`medias_observation."type"` (texte libre d'avant, `PHOTO` jusqu'ici, `AUDIO` désormais) : le code est la seule garde, éprouvée par les
tests de la route. Descente : `backend/prisma/descentes/20261201100000_observations_capture_terrain.sql`, avec garde (refus si une
observation porte la nature). Aucune ligne existante modifiée. Une application antérieure ignore la colonne ; elle compterait une
note vocale parmi les photos d'un relevé (`nbPhotos`), sans autre effet.

## 9. Sécurité et audit

- Toute écriture passe par des routes existantes auditées (`sync/push`, photos d'observation) ou par la nouvelle route audio,
  auditée (`MediaObservation`, `CREATE`).
- Aucune suppression physique de donnée patrimoniale. Aucun accès direct à la base.
- Le serveur refait tous les contrôles : rôle (8.1, 8.2), schéma strict, territoire, plafonds, empreinte.
- Écart connu, consigné : la décision D-C1-6 (un LECTEUR doté du module `inspections` écrit en collecte V2) n'est PAS changée par
  ce lot sur les routes existantes ; seules les écritures propres à G2 (lot `PHOTOS_AUTO`, note vocale) exigent le rôle.

## 10. Hors ligne

Toutes les captures fonctionnent sans réseau : photos et notes vocales sont écrites dans la file chiffrée avant tout envoi ; le pack
G1 sert l'approche d'ouvrage ; les secousses ne demandent rien au réseau. L'effacement local du compte efface tout ce que ce lot
écrit (files de saisie, réglages préfixés du compte), avec les refus existants tant qu'une saisie n'est pas envoyée.

## 11. Ce qui n'est PAS fait

- pas de transcription de la note vocale ; pas de détection ni d'analyse des photos ; pas de floutage (étape 3) ;
- pas de photothèque, pas de relecture de la route au bureau (étape 3) ;
- pas d'envoi de l'indicateur de secousses au serveur ;
- pas de capture en arrière-plan : page au premier plan, écran allumé (comme l'enregistreur) ;
- pas de changement de D-C1-6 sur les routes existantes ;
- pas de nouveau champ dans le pack G1.

## 12. Questions ouvertes (comportement le plus conservateur appliqué en attendant)

| Question | Comportement appliqué |
|---|---|
| Durée de conservation des photos (registre, section 3) | rien n'est supprimé automatiquement, ni sur le serveur ni sur l'appareil (hors retrait après envoi confirmé) |
| Langues nationales de la note vocale | l'audio est toujours conservé ; aucune transcription |
| Lots de photos automatiques dans la file de validation des observations | visibles et marqués ; non validables ; à déplacer vers la photothèque (étape 3) |
| Pas par défaut, plafonds locaux, seuils de secousses, rayon d'alerte | valeurs de départ provisoires, à réviser après un essai sur RN1 |
| Envoi différé par défaut | activé ; à confirmer par AGEROUTE selon le coût des données mobiles |

## 13. Précisions apportées pendant le lot (01/12/2026)

Le contrat a été commité avant le code (`fd380f4`). Ce qui a été précisé ensuite, sans changer une règle :

| Où | Précision |
|---|---|
| 8.4 | aucune contrainte n'est posée sur `medias_observation."type"` : une contrainte conditionnelle aurait donné un schéma différent selon les bases ; le code est la seule garde, éprouvée par les tests de la route et le banc |
| 3.4 | la photo prise par « Photo maintenant » (barre du pouce, mode route) est une photo du LOT courant, aux mêmes règles (lieu, plafond, aucun constat) ; ce n'est pas la photo d'observation du lot G1 |
| 3.5 | le décompte local des octets d'un lot est celui de ses photos à la prise ; il ne baisse qu'à la fin de l'envoi du lot (le plafond peut donc rester atteint pendant un envoi en cours) |
| 4 | l'ancienne case « Mesurer les irrégularités (accéléromètre) » et l'indice `indice-irregularite-1` affiché en fin de session sont retirés de l'écran : la case « Mesurer les secousses » les remplace. La fonction v1 reste dans `roulage/indices.ts` pour ses tests |
| 7.4 | le constat d'ouvrage porte `ouvrageId` et la position, SANS le rattachement G1 au tronçon du bandeau : il porte sur l'ouvrage. La région vient de l'ouvrage (premier lien jugé par le contrôle territorial) |
| 8.3 | l'écran de validation marque le lot (« Photos automatiques, aucun constat ») et rend « Valider » inactif ; une note vocale s'y écoute (lecteur audio), elle n'est pas affichée comme une photo |
