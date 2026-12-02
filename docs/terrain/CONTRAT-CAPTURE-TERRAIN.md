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

> **Remplacé par la section 14.1 (décision D-C1-6 du 01/12/2026)** : un LECTEUR doté du module `inspections` capture aussi. Le texte
> ci-dessous est l'état d'origine du lot, conservé pour l'historique.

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

> **Révisé par la section 14.3 (D-C1-2 collecte)** : 400 photos et 120 Mo ne sont plus que le repli quand l'appareil ne dit pas son
> stockage ; sinon la capacité suit le stockage réel, avec les seuils administrés (14.2).

| Plafond | Valeur | Au-delà |
|---|---|---|
| Photos automatiques en file sur l'appareil | **400** photos ou **120 Mo**, le premier atteint | la capture s'arrête et l'écran le dit (`role="alert"`) ; elle ne reprend que sur un geste, une fois la file redescendue |
| Espace libre du navigateur (`navigator.storage.estimate`) | au moins 50 Mo restants | même arrêt, même message |
| Photos par lot | 10 | lot fermé, un autre s'ouvre |
| Photos par observation sur le serveur | 30, tous médias confondus (plafond existant) | inchangé |
| Taille d'une photo | 8 Mo (plafond existant) ; une photo automatique en fait 0,1 à 0,3 attendus (calculé, non mesuré) | photo écartée |

Les saisies faites à la main ne sont jamais bloquées par le plafond des photos automatiques.

### 3.6 Données mobiles et batterie

> **Remplacé par la section 14.4 (D-C1-3 collecte)** pour l'envoi : photos en Wi-Fi seulement par défaut, plus d'« envoi différé »
> jusqu'au bouton.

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

> **Complété par la section 14.6** (historique de section, classement « à contrôler », télédétection, revue du 01/12/2026).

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

## 14. Décisions de l'utilisateur du 01/12/2026 et revue indépendante du lot (lot « décisions de collecte »)

Registre : `docs/terrain/DECISIONS-RELEVE-ET-VISION.md` (lignes du 01/12/2026). Revue : `REVUE-LOT-G2.md` (hors dépôt, 01/12/2026).
Rapport : `docs/reports/LOT-DECISIONS-COLLECTE-RAPPORT.md`. Ce qui suit REMPLACE les règles d'origine qu'il nomme ; le reste du
contrat est inchangé. Rappel : les identifiants D-C1-1 à D-C1-4 « (collecte) » ne sont pas ceux de `CONTROLE-ACCES.md`.

### 14.1 D-C1-6 : le LECTEUR en collecte (remplace la section 2 et les refus de rôle des sections 8.1 et 8.2)

Toute écriture de collecte exige le jeton, la clé de module `inspections` et le contrôle territorial existant. Les rôles qui
écrivent en collecte sont désormais ADMIN, GESTIONNAIRE, INSPECTEUR **et LECTEUR** (`ROLES_COLLECTE`, liste fermée : un rôle
inconnu reste refusé).

| Un LECTEUR doté du module `inspections`... | Verdict | Où |
|---|---|---|
| crée une observation ordinaire, signale une anomalie, ajoute une photo | **oui** | `sync/push`, `POST /v2/observations/:id/photos` (inchangés) |
| capture un lot de photos automatiques, une note vocale, un constat d'ouvrage à l'approche | **oui** | `sync/push` (`capture`), `POST /v2/observations/:id/audio`, photos d'un lot |
| propose une correction depuis SON relevé (proposition F1, « constaté, non validé ») ; pas depuis celui d'un collègue de sa mission (14.7) | **oui** | `POST /v2/terrain/mises-a-jour`, `sync/push` `MiseAJourTerrain` |
| consulte le statut de ses observations et de ses propositions | **oui** | `GET /v2/terrain/carte`, `.../dernier-releve`, `.../actifs`, `GET /v2/terrain/mises-a-jour(/:id)`, `GET /v2/observations` |
| voit les relevés d'autrui (photos, texte libre, auteur) | **non** : portée « les siens et ceux de ses missions », comme un INSPECTEUR ; la superposition reste ouverte (sans photo ni texte) | `terrain/lecture.ts` (`porteeDeReleves`) |
| valide ou rejette une observation, une proposition, un défaut | **non** (403 `ROLE_INSUFFISANT`) | `governance/validation.ts`, gardes ADMIN/GESTIONNAIRE |
| crée, modifie ou valide une inspection (elle écrit l'état officiel) | **non** (403) | `modules/inspections/inspections.routes.ts`, `/v2/inspections/:id/validation` |
| modifie ou supprime l'observation d'autrui | **non** (`OPERATION_NON_AUTORISEE`) | `sync.service.ts` (auteur seul, `BROUILLON` ou `PROPOSEE`, suppression logique) |
| confirme un rattachement, change l'état d'un défaut, arbitre un conflit (même sur sa saisie, 14.7) | **non** | gardes existantes ; `sync/resolve` refuse le LECTEUR |

Côté écran : la capture (photos automatiques, note vocale, constat d'ouvrage) est proposée au LECTEUR ; « Proposer une mise à
jour » lui est proposé sur ses relevés ; les boutons de décision (« Trancher », « Valider », « Rejeter ») ne le sont jamais. La page
« Mises à jour à valider » reste réservée aux responsables ; le LECTEUR suit ses propositions sur la carte et la fiche du tronçon
(volet du relevé, statut de la proposition).

### 14.2 D-C1-4 : paramètres de collecte administrés

Un jeu UNIQUE de paramètres, servi par le serveur, sur le modèle de la configuration nationale des projets de voirie
(`CONTRAT-TERRITOIRES.md`, 3.3), dans des tables propres (`configuration_collecte`, `configuration_collecte_historique`, ajout seul) :
la configuration de la voirie est gardée par le module `projets-voirie`, que les agents n'ont pas.

| Paramètre | Défaut (provisoire) | Bornes et invariants |
|---|---|---|
| `espacementPhotoM` | 100 | entier, 25 à 500 |
| `precisionGps.souhaiteeM` / `acceptableM` / `degradeeMaxM` | 10 / 20 / 50 (au-delà : non fiable) | 1 à 200 ; souhaitée ≤ acceptable ≤ dégradée max |
| `stockage.alertePct` / `critiquePct` | 70 / 85 | 1 à 99 ; alerte < critique |
| `capaciteIndicative.photos` / `.mo` | 400 / 120 | repli quand l'appareil ne dit pas son stockage (14.3) ; 10 à 10 000 photos, 10 à 10 000 Mo |
| `capaciteMaxMo` | 2 048 | borne absolue de la capture locale même quand le quota est connu (14.7) ; 50 à 100 000 Mo |

Profils : `DEFAUT` et `EXPERIMENTATION_RN1` (mêmes valeurs aujourd'hui : l'essai sur RN1 sert précisément à les réviser ; le profil
nomme l'essai dans les données de l'appareil et dans l'historique), et `PERSONNALISE` pour un jeu saisi à la main.

| Route | Accès | Effet |
|---|---|---|
| `GET /api/v2/parametres-collecte` | jeton et module `inspections`, tout rôle | `{ parametres: { profil, valeurs, version, approuvePar, approuveLe, justification }, profils: [{ code, libelle, valeurs }] }` ; sans ligne en base : le profil `DEFAUT`, version 0 |
| `PUT /api/v2/parametres-collecte` | ADMIN (et module `inspections`) | `{ profil: "DEFAUT" ou "EXPERIMENTATION_RN1", justification }` applique un profil ; `{ valeurs, justification }` pose un jeu `PERSONNALISE` ; exactement l'un des deux (400 `PARAMETRES_INVALIDES`) ; justification de 10 caractères au moins (422 `JUSTIFICATION_REQUISE`) ; valeurs hors bornes ou invariants violés : 400 `VALEUR_INVALIDE` ; version +1, ligne d'historique et audit `UPDATE` `ConfigurationCollecte` dans la même transaction |
| `GET /api/v2/parametres-collecte/historique` | ADMIN (et module `inspections`) | les versions, plus récente d'abord (avant, après, acteur, justification, date) |

Écran ADMIN : « Paramètres de collecte » (`/administration/parametres-collecte`) : valeurs en vigueur, profil, application d'un
profil ou saisie d'un jeu personnalisé avec justification, historique.

Appareil : le jeu est lu à l'ouverture des écrans de collecte quand le réseau le permet et GARDÉ par compte (réglage préfixé du
compte, effacé avec lui) : hors ligne, la dernière version lue s'applique ; jamais lue, les défauts du code (identiques à `DEFAUT`).
Utilisation : `espacementPhotoM` est le pas proposé à l'ouverture de la capture (l'agent peut le changer pour la session ; son choix
n'est plus gardé d'une session à l'autre) ; `degradeeMaxM` est la précision au-delà de laquelle une position ne compte pas pour le
déclenchement des photos (remplace le seuil fixe de 50 m pour cette seule fonction ; l'approche d'ouvrage et les secousses gardent
le seuil G1) ; la classe de précision (souhaitée, acceptable, dégradée, non fiable) est affichée sur l'écran de capture ; les seuils
de stockage et la capacité indicative servent 14.3. La précision est stockée brute ; seul l'affichage la classe.

### 14.3 D-C1-2 : capacité locale (remplace la section 3.5 pour les photos automatiques)

- Le navigateur dit son stockage (`navigator.storage.estimate()`, quota et usage du site) : la part occupée est `usage / quota`. À
  partir de `alertePct`, une alerte (`role="status"`) le dit et la capture continue ; à partir de `critiquePct`, la capture
  automatique s'arrête (`role="alert"`) jusqu'à un geste de l'agent une fois la place revenue. **Aucun plafond de 400 photos** dans ce
  cas ; l'écran donne une estimation des photos encore possibles avant le seuil critique (taille moyenne des photos en file, sinon
  250 Ko). Le quota est celui que le navigateur accorde au site, pas l'espace libre du téléphone : l'erreur d'écriture reste le filet.
- Le navigateur ne dit rien : repli prudent sur la capacité indicative (400 photos ou 120 Mo en file, le premier atteint).
- Toujours : il faut au moins 50 Mo libres (quota moins usage) ; une écriture refusée par le stockage est dite, la photo n'est pas
  gardée, rien d'autre n'est touché.
- Le stockage persistant (`navigator.storage.persist()`) est demandé au démarrage de la capture et la réponse est dite : un stockage
  non persistant peut être purgé par le navigateur quand l'appareil manque de place, seul chemin de suppression hors du code.
- **Jamais** une photo non synchronisée n'est supprimée pour faire de la place. Une photo ne quitte l'appareil que sur la
  confirmation du serveur : 201, 200 (déjà enregistrée sur CETTE observation), ou 409 au code typé `PHOTO_DEJA_RATTACHEE` pour une
  photo automatique (14.6). Les saisies faites à la main ne sont jamais bloquées par ces seuils.

### 14.4 D-C1-3 : envoi des photos (remplace la section 3.6 pour l'envoi)

- Le réseau se lit dans `navigator.connection.type` : `wifi` et `ethernet` permettent l'envoi des photos. Tout autre type
  (`cellular`, `bluetooth`, `wimax`, `other`, `mixed`, `unknown`), ou l'absence de l'API (iPhone, Firefox, la plupart des postes de
  bureau), vaut « pas Wi-Fi » : prudence. `effectiveType` mesure un débit, pas un transport : il n'est pas lu.
- Réglage par compte « Envoyer aussi les photos en données mobiles » (désactivé par défaut, préfixé du compte comme le mode route,
  effacé avec lui) : activé, les photos partent sur tout réseau.
- Les observations, défauts, inspections, propositions et sessions de roulage partent sur tout réseau, comme avant. Quand les photos
  ne peuvent pas partir, l'entité part et ses photos restent sur le téléphone dans l'état « en attente du Wi-Fi » : ni erreur, ni
  tentative comptée, ni abandon. Un lot de photos automatiques (qui n'est que des photos) attend en entier.
- La note vocale est une donnée légère (5 Mo au plus, environ 0,5 Mo pour 120 s) : elle part sur tout réseau. Choix à confirmer.
- Le bouton « Synchroniser » est conservé ; il suit la même règle (le réglage est la seule issue).
- La synchronisation se relance quand le réseau change de type (évènement `change` de `navigator.connection`), pas seulement au
  retour du réseau.
- L'écran de capture et celui des observations disent pourquoi des photos attendent (« données mobiles » ou « type de réseau
  inconnu ») et proposent le réglage.
- L'ancien drapeau `envoiDiffere` d'un lot (G2) n'a plus d'effet : un lot déjà en file suit la règle ci-dessus.
- Reprise sans doublon : l'opération d'une saisie garde sa clé (`REJOUEE` au renvoi) ; une photo ou une note renvoyée sur la même
  observation rend la ligne existante (200, empreinte SHA-256) ; une proposition renvoyée rend la proposition existante.

### 14.5 D-C1-1 : conservation (registre de ce qui supprime ou réduit, vérifié le 01/12/2026)

| Chemin | Verdict |
|---|---|
| Serveur : fichiers temporaires d'un téléversement refusé (`supprimerTemporaire`, `supprimerTeleversementNonEnregistre`) | conforme : la photo n'a jamais été enregistrée |
| Serveur : retrait d'une photo d'inspection ou d'ouvrage (`DELETE .../photos/:filename`, `lib/photos.ts`) | geste manuel d'un rôle d'écriture, audité ; le fichier reste sur le disque ; aucune suppression automatique |
| Serveur : tâches planifiées (`jobs/`) | aucune ne touche aux médias |
| Serveur : redimensionnement | aucun (rien ne réécrit un fichier reçu) |
| Appareil : retrait d'un média de la file | seulement après la confirmation du serveur (14.3) |
| Appareil : photo automatique | prise directement à 1 280 px, JPEG 0,7 : c'est son original (aucune version plus grande n'existe) |
| Appareil : effacement local, « Supprimer » une saisie | gestes de l'agent, avec les refus existants tant qu'une saisie attend |
| Appareil : purge du navigateur faute de place | hors du code ; stockage persistant demandé (14.3) |

La politique d'archivage (durée, déplacement, purge) est À VENIR : rien ne la construit dans ce lot.

### 14.6 Corrections de la revue indépendante (01/12/2026)

| Constat | Règle désormais |
|---|---|
| MAJEUR 1 | Un lot `PHOTOS_AUTO` n'est pas un constat pour l'historique de section (`GET /v2/fiche-360/troncons/:id/constats`) ni pour le classement « à contrôler » et son export : `natureCapture` nul exigé partout où une observation est comptée comme constat. Lignes ajoutées au tableau 8.3 ci-dessous |
| MOYEN 1 | Le doublon d'une photo d'observation sur une autre observation répond 409 avec le code `PHOTO_DEJA_RATTACHEE` ; le client ne retire une photo automatique que sur ce code ; tout autre 409 (plafond de médias par objet, `PLAFOND_PAR_OBJET`) la laisse sur l'appareil, saisie en erreur |
| MOYEN 2 | Un verdict définitif de télédétection (CONFIRMEE, INFIRMEE) sans référence de constat dont TOUTES les observations citées sont des lots `PHOTOS_AUTO` est refusé (400 `CONSTAT_CAPTURE_AUTOMATIQUE`) ; un lot reste citable comme pièce jointe |
| MOYEN 3 | `frontend/nginx.conf` : `Permissions-Policy` autorise `camera=(self)` et `microphone=(self)` ; la CSP porte `media-src 'self' blob:` ; enveloppe Android : permissions `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` (demandées par Capacitor à l'exécution) et `ACCESS_NETWORK_STATE` |
| MOYEN 4 | L'écran des observations lit la file sans déchiffrer les photos |
| Mineurs | un verrou par compte (Web Locks) : une seule capture à la fois (un second onglet est refusé et le dit) ; un lot resté ouvert sans capture active est fermé par la synchronisation ; micro libéré si l'enregistreur échoue ; `releveDeTerrain` exclut les lots ; signature du contenu audio vérifiée par le serveur (415 `FORMAT_AUDIO_REFUSE`) ; la durée de 120 s reste contrôlée sur l'appareil seulement |

Ajout au tableau 8.3 :

| Lecteur | Verdict |
|---|---|
| Historique d'une section et classement « à contrôler » (`tableau-de-bord/historique.service.ts`), export CSV compris | **exclu** |
| Verdict de télédétection (`teledetection.service.ts`) | ne fonde jamais seul un verdict ; pièce jointe possible |
| Missions d'un tronçon (`troncons.service.ts`) | inchangé (aucun état ni comptage de constat) |

### 14.7 Corrections de la revue du lot « décisions de collecte » (02/12/2026)

Revue : `REVUE-LOT-DECISIONS-COLLECTE.md` (hors dépôt). Ce qui suit précise ou remplace 14.1 à 14.5.

| Constat | Règle désormais |
|---|---|
| MAJEUR 1 | Enveloppe Android : `ACCESS_COARSE_LOCATION` et `ACCESS_FINE_LOCATION` déclarées (Capacitor 8.5.3 les demande pour la page) ; caméra, micro et GPS déclarés `required="false"` |
| MOYEN 1 | Le verrou de capture n'est rendu qu'après la fin de la chaîne d'écritures (fermeture du lot comprise) ; la synchronisation ne ferme un lot orphelin que s'il n'a pas changé depuis sa lecture (nombre de photos et octets, relus juste avant l'écriture) |
| MOYEN 2 | Les écrans d'inspection et de défaut disent si les photos partiront ou attendront le Wi-Fi, avec le réglage, renommé « Envoyer les photos sur tout réseau, y compris en données mobiles » |
| MOYEN 3 | Nouveau paramètre administré `capaciteMaxMo` (défaut 2 048 Mo, 50 à 100 000) : même quand le navigateur dit son quota, la capacité est le MINIMUM du quota et de cette borne ; alerte et arrêt (70/85 %) sont calculés sur elle. Une version posée avant ce paramètre se lit avec la valeur par défaut |
| Mineur 1 | Une note vocale part même si une photo de la même saisie attend le Wi-Fi |
| Mineur 3 | `POST /v2/sync/resolve` : un LECTEUR ne tranche aucun conflit, même sur sa saisie (403 `ROLE_INSUFFISANT`, avant toute lecture) ; un responsable le fera |
| Mineur 4 | Un LECTEUR ne propose que depuis SON relevé (pas celui d'un collègue de sa mission, qu'il peut lire) |
| Mineur 5 | Première version posée simultanément par deux ADMIN : 409 `MODIFICATION_CONCURRENTE` ; l'approbateur et la justification ne sont rendus qu'à un ADMIN |
| Mineur 6 | L'évènement `change` du réseau ne relance la synchronisation que lorsque les photos DEVIENNENT permises ; une demande pendant un cycle en cours relance un cycle après lui |

Consigné, non changé : le doublon exact (409 `PHOTO_DEJA_RATTACHEE`) libère la photo locale sans rattacher le fichier existant à la
seconde observation ni garder ses métadonnées (l'empreinte est unique dans `medias_observation` : il faudrait une table de liens, donc
une migration) ; le seuil de 50 m reste figé pour l'approche d'ouvrage, les secousses et le rattachement G1 ; historique des paramètres
limité à 50 versions ; `SansPhotos<T>` reste assignable à la saisie entière (défense de type à faire) ; `ROLES_COLLECTE` couvre les
quatre rôles réels ; e2e (specs 04, 30, 32) adaptées par un autre agent ; `ATTENDUES_EN_ATTENTE` du script de déploiement à revoir le
jour même ; la rotation des sauvegardes (`infra/backup/sauvegarde-bdri.sh`) supprime des ARCHIVES au-delà de la rétention, jamais un original.
