# Tronçon en direct : contrat du lot G1

Lot G1. Contrat commité AVANT le code. Si le code diverge de ce document, c'est le code qui est faux, sauf mention contraire dans
`docs/reports/LOT-G1-RAPPORT.md`. Ce lot s'appuie sur `docs/terrain/CONTRAT-DERNIER-RELEVE.md` (lots F1 et F2) et ne le modifie pas.

**Révision du 30/11/2026, en fin de lot : la section 9 liste ce qui a été précisé depuis la première version.** La règle d'arbitrage
de la section 6.2 n'a pas changé ; le code, qui s'en était écarté, a été ramené à elle.

**Révision du 30/11/2026, après la revue indépendante du lot (`REVUE-LOT-G1`) puis sa contre-revue (`CONTRE-REVUE-LOT-G1`) : la
section 10 liste les règles ajoutées ou précisées**
(région de la saisie d'une observation non rattachée, arbitrage qui ne se défait pas par une modification, désignation franche que le
serveur ne peut pas adopter, rejeu). La migration `20261106100000` porte une troisième colonne.

## 1. Ce que ce lot fait, en une page

Dès qu'un agent ouvre un écran de terrain, l'application dit sur quel tronçon il se trouve, avec ses attributs, et le suit le long
du parcours. Depuis ce bandeau, un passager peut constater un état, prendre une photo, poser un constat ou ouvrir un défaut. Tout
part par la file hors ligne existante et s'affiche dans la base et sur la carte par les mécanismes des lots F1 et F2.

Six choses sont livrées :

1. **Un pack géographique** (serveur) : les tronçons du périmètre avec un tracé simplifié, et les ouvrages.
2. **Un stockage local** du pack, dans une base IndexedDB séparée.
3. **Une identification locale** du tronçon (noyau pur, mêmes seuils que le serveur).
4. **Un bandeau « Vous êtes sur... »** partagé par les écrans de terrain.
5. **Une saisie directe** depuis le bandeau (état, photo, constat, défaut).
6. **Une carte embarquée** sur l'écran de roulage (tronçon en cours, trace parcourue, ouvrages à venir).

### 1.1 Décisions de l'utilisateur (respectées)

- Le pack télécharge **la région du compte plus le corridor de la mission**, jamais tout le pays.
- Les inspections ne passent pas par la validation d'un tiers : comportement inchangé, ce lot n'y touche pas.

### 1.2 Règles qui ne se discutent pas

- **Le résultat local est PROVISOIRE.** En ligne il peut être confronté à `GET /api/v2/field/current-context`. À l'envoi, le serveur
  fait foi : son rattachement remplace le rattachement local, et l'écart est conservé et visible (section 6).
- **Un tronçon n'est JAMAIS inventé.** Sans pack, sans précision suffisante ou hors de portée de tout tracé, le bandeau dit pourquoi
  et ne désigne rien.
- **Le pack ne contient que des valeurs officielles** : colonnes `troncons.etat`, `troncons.revetement`, `ouvrages.etat`. Aucune
  proposition de mise à jour (`mises_a_jour_terrain`), aucune observation, aucun défaut, aucune portion non validée n'y figure.
  Rappel du contrat F1 (1.2 bis) : une inspection écrit l'état officiel sans validation par un tiers ; cet état est donc dans le pack.
- **`etatDeclare`, « constaté non validé » et l'état officiel ne sont jamais confondus** à l'écran.
- Aucune donnée du pack en `localStorage` ni dans une URL.

## 2. Pack géographique : `GET /api/v2/field/pack-troncons`

### 2.1 Accès

Jeton valide, clé de module **`inspections`** (pas `geoportail` : un inspecteur doit pouvoir l'utiliser), rôles `ADMIN`,
`GESTIONNAIRE`, `INSPECTEUR`. Lecture seule, `Cache-Control: no-store`, réponse compressée par l'intergiciel existant (gzip).

| Cas | Réponse |
|---|---|
| Pas de jeton | 401 |
| Pas le module `inspections` | 403 |
| Rôle hors liste (`LECTEUR`...) | 403 (garde de rôle commune, sans `code`) |
| `regionId` hors du périmètre du compte | 403 `HORS_PERIMETRE` |
| Compte national sans `regionId` ni `missionId` | 400 `PERIMETRE_REQUIS` |
| Mission inconnue, supprimée, hors périmètre, ou ni assignée ni créée par un `INSPECTEUR` | 404 `INTROUVABLE` (même réponse dans tous les cas) |
| Mission sans itinéraire, sans emprise et sans région | 422 `CORRIDOR_INDEFINI` |
| Paramètre invalide (curseur compris) | 400 `PARAMETRES_INVALIDES` |
| Périmètre de plus de 80 000 tronçons | 422 `PACK_TROP_GRAND` (avec `troncons`, `plafond`) |
| Délai de base dépassé | 504 `PACK_TROP_LONG` |

### 2.2 Paramètres

| Paramètre | Valeurs | Défaut |
|---|---|---|
| `regionId` | entier | toutes les régions du compte (compte régional) |
| `missionId` | uuid | aucune |
| `corridorKm` | 0,5 à 20 | 5 |
| `reseau` | `reference` (réseau classé) ou `tout` (avec la voirie promue) | `reference` |
| `toleranceM` | 0 à 20 (0 : aucune simplification) | 5 |
| `limite` | 50 à 1000 tronçons par page | 500 |
| `curseur` | opaque, rendu par la page précédente | absent |
| `resume` | `1` : l'en-tête seul (empreinte et totaux), sans tronçon ni ouvrage | absent |

### 2.3 Périmètre

- **Compte régional** (rattaché à une ou plusieurs régions) : ses régions, ou la seule `regionId` demandée si elle en fait partie.
  Avec `missionId`, le corridor est AJOUTÉ mais **restreint aux régions du compte** : rien hors périmètre n'est jamais rendu. L'en-tête
  dit combien de tronçons du corridor ont été écartés (`corridor.horsPerimetre`), sans les décrire.
- **Compte national** (`ADMIN`, ou aucun rattachement) : il DOIT choisir `regionId`, `missionId`, ou les deux (union). Jamais le pays.
- **Corridor d'une mission** : les tronçons de son programme de patrouille (`programme_troncons`), le tronçon de son chantier, et
  tout tronçon à moins de `corridorKm` de son emprise (`missions.emprise`), de son itinéraire (`missions.itineraire`) ou de ces
  tronçons. Une mission sans rien de tout cela n'a pas de corridor : le pack se replie sur la région de la mission
  (`corridor.repli = "REGION_DE_LA_MISSION"`), ou répond 422 si elle n'en a pas.
- Sont exclus : tronçons supprimés (`deletedAt`), sans géométrie, ou dont la géométrie n'est pas une ligne simple.
- **Ouvrages** : ceux des régions du périmètre, plus ceux rattachés à un tronçon du corridor, dans le périmètre du compte. Non
  supprimés, positionnés. Au plus 5 000 (`ouvragesTronques` le dit).

### 2.4 Réponse

```json
{
  "version": 1,
  "genereLe": "2026-11-29T10:00:00.000Z",
  "empreinte": "9f2c0a...",
  "perimetre": {
    "regions": [{ "id": 3, "nom": "Kindia" }],
    "mission": { "id": "uuid", "code": "M-2026-014", "corridorKm": 5 },
    "corridor": { "defini": true, "repli": null, "troncons": 41, "horsPerimetre": 0 },
    "reseau": "reference"
  },
  "simplification": { "toleranceM": 5, "methode": "ST_SimplifyPreserveTopology", "encodage": "polyline5" },
  "totaux": { "troncons": 212, "ouvrages": 148 },
  "page": { "limite": 500, "suivant": null },
  "troncons": [
    {
      "id": "uuid", "code": "GN N0001", "nom": "Conakry - Coyah", "classe": "RN", "revetement": "BITUME",
      "etat": "BON", "etatDeclare": false, "longueurM": 48211.4, "longueurKm": 48.2, "regionId": 3,
      "pkDebut": 0, "pkFin": 48.2, "evalueLe": "2026-10-02T00:00:00.000Z", "trace": "_p~iF~ps|U_ulLnnqC..."
    }
  ],
  "ouvrages": [
    { "id": "uuid", "nom": "Pont de la Sonfonia", "type": "PONT", "etat": "MOYEN", "tronconId": "uuid", "regionId": 3,
      "lat": 9.61, "lon": -13.62, "abscisseM": 12040.5, "pk": 12.0 }
  ],
  "ouvragesTronques": false
}
```

- `trace` : le tracé simplifié, encodé en polyligne (algorithme « encoded polyline », 5 décimales, ordre latitude puis longitude).
  Les extrémités du tracé d'origine sont conservées. `toleranceM = 5` par défaut : écart maximal du tracé simplifié au tracé
  d'origine, à comparer aux 50 m du seuil de rattachement. Valeur proposée après mesure : voir le rapport.
- `longueurM` : longueur géodésique du tracé D'ORIGINE (`ST_Length(geom::geography)`), pas celle du tracé simplifié. L'abscisse
  locale vaut « fraction le long du tracé simplifié » multipliée par `longueurM`, pour rester comparable à l'abscisse du serveur.
- `longueurKm` : la longueur déclarée (donnée métier), jamais écrasée par la longueur géométrique.
- `etat`, `revetement` : valeurs OFFICIELLES. `etatDeclare` : vrai si l'état vient d'une déclaration importée non vérifiée (même
  définition que `GET /api/troncons/geo`).
- `pkDebut`, `pkFin` : rendus tels quels ; ils ne sont exploitables que si `pkFin > pkDebut` (règle `pkDeFraction`).
- `evalueLe` : `dateDerniereEvaluation`, ou `null`.
- `ouvrages[].abscisseM` : position de l'ouvrage le long de son tronçon (géométrie d'origine), `null` s'il n'a pas de tronçon.
- Les ouvrages sont rendus avec la PREMIÈRE page seulement (pas de `curseur`). Les pages suivantes rendent `ouvrages: []`.
- `page.suivant` : curseur de la page suivante, `null` à la fin. Ordre : identifiant croissant (curseur stable).
- `empreinte` : calculée sur le périmètre, les paramètres et le contenu (attributs rendus et géométries). Deux réponses de même
  empreinte portent le même pack. Elle est identique sur toutes les pages d'un même téléchargement ; si elle change en cours de
  route, le client recommence.
- `version` : version du format du pack (1). Un client qui lit une version inconnue traite le pack comme absent.

### 2.5 Bornes

Page de 1 000 tronçons au plus, pack de 80 000 tronçons au plus, 5 000 ouvrages au plus, `statement_timeout` de 15 s par requête,
compression gzip. Aucune requête ne lit la table entière sans filtre de région ou d'emprise.

## 3. Stockage local

- Base IndexedDB **séparée**, `bdri-pack-<empreinte du compte>`, version 1. La base de saisie reste en version 5 et la base des
  propositions en version 1 (revue F2, M4 : monter la version de la base de saisie casserait un retour arrière).
- Trois magasins : `meta` (un enregistrement : en-tête, date, état, taille), `troncons`, `ouvrages`.
- En clair (données de référence officielles, sans saisie d'agent), cloisonnée par compte par son nom.
- **Effacée à la déconnexion** demandée par l'agent, à l'effacement local et à la réinitialisation du PIN. Pas à un simple verrou
  d'inactivité ni à l'expiration de la session : un agent hors réseau qui déverrouille retrouve son pack.
- États affichés : `ABSENT`, `INCOMPLET` (téléchargement interrompu, ou plafond atteint), `COMPLET`, `PERIME` (plus de 7 jours, ou
  empreinte différente de celle du serveur quand il est joignable). Avec le nombre de tronçons, la taille et la date.
- Le stockage persistant du navigateur est demandé au téléchargement (`navigator.storage.persist`).

## 4. Identification locale

Noyau pur, sans DOM ni réseau : `frontend/src/terrainDirect/`. Il réutilise le noyau d'appariement du serveur
(`backend/src/geo/appariement.noyau.ts`), recopié à l'identique ; un test compare les deux fichiers.

### 4.1 Seuils (ceux du serveur)

| Seuil | Valeur |
|---|---|
| Distance maximale au tracé | 50 m |
| Précision GPS maximale | 50 m |
| Confiance minimale | 0,35 |
| Présélection : confiance et écart avec le second | 0,85 et 0,2 |
| Vitesse sous laquelle le cap est ignoré | 3 km/h |
| Pénalité de discontinuité | 0,75 |
| Précision retenue quand l'appareil n'en annonce pas | 15 m |

### 4.2 Entrée et sortie

Entrée : `{ lat, lon, precisionM, capDeg, vitesseKmH, tMs }` et le pack indexé (grille).

Sortie, toujours l'une de ces issues :

| Issue | Sens |
|---|---|
| `TROUVE` | un tronçon : `tronconId`, `abscisseM`, `distanceM`, `confiance`, `pk`, et `motif` : `FRANC` (le noyau conclut seul), `CONTINUITE` (le tronçon courant est maintenu) ou `CHOISI_PAR_L_AGENT` |
| `AMBIGU` | plusieurs tronçons plausibles : la liste des candidats, du plus plausible au moins plausible |
| `PRECISION_INSUFFISANTE` | précision annoncée au-delà de 50 m |
| `HORS_RESEAU` | aucun tronçon du pack à 50 m : « route non référencée » |
| `PACK_ABSENT` | pas de pack, ou pack d'une version inconnue |

### 4.3 Continuité (ne pas osciller)

- Le tronçon courant est MAINTENU tant qu'il reste à portée (50 m) et plausible, même si le noyau ne conclut pas seul (carrefour,
  routes parallèles). Le résultat porte alors `motif: "CONTINUITE"`.
- On change de tronçon quand un autre est désigné franchement par le noyau sur 2 positions consécutives, ou tout de suite si le
  tronçon courant n'est plus à portée.
- La continuité ne traverse pas un trou : après 30 s sans position, ou un saut de plus de 500 m, le tronçon précédent n'est plus
  pris en compte.
- Un choix de l'agent parmi des candidats (`AMBIGU`) est mémorisé comme tel (`CHOISI_PAR_L_AGENT`) et vaut tant que le tronçon
  choisi reste à portée.
- Sobriété : pas de recalcul sous 1 s, ni pour un déplacement de moins de 5 m (sauf changement de précision, ou 10 s écoulées).

### 4.4 Limites à dire à l'écran

La précision du GPS d'un téléphone est de 5 à 15 m à découvert, bien pire en ville ou sous couvert. Deux routes à moins de la
précision annoncée ne se départagent pas par la position seule. Le tracé du pack est simplifié (5 m) et peut dater. L'abscisse
locale est indicative.

## 5. Saisie directe

Depuis le bandeau, à gros boutons (44 px au moins), avec la mention « Un passager saisit, jamais le conducteur ».

| Bouton | Ce qui est créé | Mécanisme |
|---|---|---|
| État (Bon, Moyen, Mauvais, Critique) | une observation de constat (type `CHAUSSEE`), puis une proposition de mise à jour `etat` du tronçon fondée sur elle | file des observations, puis file des propositions (lots F1 et F2). Aucune valeur présélectionnée. Rien n'écrit la colonne officielle. |
| Photo | une observation (type `AUTRE`) avec la photo | file des observations, photo envoyée après |
| Constat | l'observation rapide existante (type, gravité) | inchangé |
| Défaut | l'écran « Défauts terrain », tronçon et position pré-remplis | inchangé (état de navigation, pas d'URL) |

- Chaque saisie porte **le tronçon identifié ET la position**, jamais l'un sans l'autre quand ils sont connus.
- Chaque saisie rattachée porte **l'origine du rattachement** : `LOCAL_PROVISOIRE` (identification locale) ou
  `CHOISI_PAR_L_AGENT` (choix parmi des candidats).
- Idempotence : `clientOperationId` généré une fois à la saisie, comme pour toute la file hors ligne.
- « État » exige un tronçon désigné (`TROUVE`). Sans tronçon, les autres boutons enregistrent la position seule.

## 6. Extension ADDITIVE du contrat des observations

Le schéma strict des observations ne portait ni le tronçon proposé ni l'origine du rattachement. Il est étendu, en ajout seul.

### 6.1 Charge de `POST /api/v2/sync/push`, `entityType: "Observation"`, `operation: "CREATE"`

Nouveau champ FACULTATIF `rattachement` (absent : comportement d'avant, à l'octet près) :

```json
{
  "type": "CHAUSSEE", "observeA": "2026-11-29T10:00:00.000Z", "lat": 9.61, "lon": -13.62, "precisionM": 8,
  "tronconId": "uuid",
  "rattachement": {
    "origine": "LOCAL_PROVISOIRE",
    "tronconId": "uuid",
    "abscisseM": 1240.5, "distanceM": 4.2, "confiance": 0.93,
    "capDeg": 87, "vitesseKmH": 42, "tronconPrecedentId": "uuid",
    "pack": { "version": 1, "empreinte": "9f2c0a..." }
  }
}
```

- `origine` : `LOCAL_PROVISOIRE` ou `CHOISI_PAR_L_AGENT`. `rattachement.tronconId` doit être égal à `tronconId` (sinon
  `PAYLOAD_INVALIDE:Observation`). `lat` et `lon` sont alors obligatoires.
- Le champ est refusé sur `UPDATE`.
- `origine` est DÉCLARÉE par l'appareil : le serveur ne s'y fie pas. Elle ne change l'issue que dans un cas : le noyau rend lui-même
  une liste de candidats à trancher et le tronçon choisi en fait partie, crédible (6.2). Jamais contre une désignation franche, jamais
  pour un tronçon que le serveur ne tient pas pour possible.

### 6.2 Ce que le serveur en fait (il fait foi)

À la création, le serveur rejoue le noyau d'appariement sur SA géométrie (non simplifiée), avec le cap, la vitesse et le tronçon
précédent transmis :

| Décision du serveur | `tronconId` enregistré | `ecart` |
|---|---|---|
| Il désigne franchement un tronçon qu'il peut adopter : le tronçon local, ou un autre de la MÊME région (`decision: "SERVEUR"`) | celui du serveur | vrai s'il diffère du tronçon local |
| Il désigne franchement un tronçon qu'il ne peut PAS adopter : autre région (`decision: "NON_RATTACHE"`, `motif: "TRONCON_SERVEUR_AUTRE_REGION"`), quelle que soit l'origine déclarée | `null` | vrai |
| Il ne présélectionne pas ; origine `CHOISI_PAR_L_AGENT` ; le tronçon choisi est à portée, de qualité au moins 0,35, ET il est son PREMIER candidat ou le noyau rend lui-même une liste de candidats à trancher (issue `CHOIX_AGENT`) (`decision: "CHOIX_AGENT_RETENU"`) | celui de l'agent | faux |
| Il ne présélectionne pas, origine `LOCAL_PROVISOIRE`, et le tronçon local est son PREMIER candidat, à portée, de qualité au moins 0,35 (`decision: "LOCAL_RETENU"`) | le tronçon local | faux |
| Tout autre cas : précision au-delà de 50 m, rien à 50 m, tronçon local absent ou devancé (`decision: "NON_RATTACHE"`, avec `motif`) | `null` (observation à rattacher par un responsable) | vrai |

`ecart` est faux dans un seul cas : le tronçon enregistré est celui que le téléphone proposait. Une observation non rattachée porte
toujours `ecart: true`. `CHOIX_AGENT_RETENU` et `LOCAL_RETENU` n'existent que si le noyau n'a RIEN présélectionné.

**Ce que vaut un choix déclaré (contre-revue, C3).** Rien ne prouve que l'agent a eu ce choix : l'origine est déclarée par l'appareil.
Un choix n'est donc gardé que pour un tronçon que le serveur tient lui-même pour possible : son premier candidat, ou un candidat de la
liste à trancher que le noyau rend (issue `CHOIX_AGENT`), à portée et de qualité au moins 0,35. Quand le noyau rend `NON_RATTACHE`
pour confiance insuffisante, il ne voit pas d'ambiguïté entre candidats (aucun n'est crédible) : seul son premier candidat, crédible,
peut être gardé. Hors de là, l'issue est exactement celle d'un `LOCAL_PROVISOIRE` : non rattachée, écart enregistré.

« Ne présélectionne pas » : le noyau rend `CHOIX_AGENT`, ou `NON_RATTACHE` pour confiance insuffisante alors que des candidats sont à
portée (cas du carrefour : le tracé suivi est le meilleur, mais un tracé qui le croise est aussi proche). C'est le pendant, côté
serveur, de la continuité locale (4.3) : le serveur vérifie sur sa géométrie que le tronçon local est bien son meilleur candidat,
il ne le croit pas sur parole.

Sont enregistrés sur l'observation : `rattachementOrigine`, et `rattachementDetail` (JSON : `local`, `serveur`, `decision`,
`tronconId`, `ecart`, `motif`, `arbitreLe`). `confianceAppariement` et `pk` sont ceux du serveur. Le résultat de l'opération de
synchronisation porte `rattachement: { decision, tronconId, ecart, motif }` pour que l'appareil l'affiche.

`motif` d'un `NON_RATTACHE` : `PRECISION_INSUFFISANTE`, `TRONCON_LOCAL_HORS_PORTEE` (à plus de 50 m sur la géométrie du serveur, ou
tronçon inconnu du serveur, y compris quand le serveur désigne franchement un autre tronçon), `TRONCON_LOCAL_DEVANCE` (à portée, mais
un autre tronçon est mieux classé), `QUALITE_INSUFFISANTE` (premier candidat, mais sa qualité est sous 0,35 : position ou cap ne
concordent pas), `TRONCON_SERVEUR_AUTRE_REGION` (le serveur désigne franchement un tronçon d'une autre région que le tronçon proposé).

**Région, et limite de région.** Le serveur n'adopte un tronçon différent de celui du téléphone que dans la MÊME région : le contrôle
territorial de `sync/push` a jugé la région du tronçon proposé, et un compte régional ne doit pas écrire hors de son périmètre par ce
détour. À une limite de région, quand le serveur désigne franchement le tronçon de l'autre côté, il ne l'adopte pas ET il ne garde pas
le tronçon du téléphone, qu'il vient de contredire : l'observation n'est pas rattachée. La règle est la même pour un compte national
(point ouvert : rien n'oblige à la lui appliquer).

**Le serveur désigne aussi contre un choix de l'agent.** `CHOISI_PAR_L_AGENT` ne protège que d'une hésitation du serveur. S'il désigne
franchement un autre tronçon : dans la même région, c'est le sien qui est enregistré, avec l'écart ; dans une autre région, rien n'est
rattaché, avec l'écart. Jamais `CHOIX_AGENT_RETENU`, jamais `ecart: false`.

**Région de la saisie d'une observation non rattachée (règle A10).** Une observation hérite sa région de son tronçon. Non rattachée,
elle n'en aurait plus : un compte régional aurait écrit une fiche de région inconnue, ce que la règle A10 lui interdit, et ni lui ni
les responsables de sa région ne la reverraient. Le serveur conserve donc, sur l'observation, la région du tronçon PROPOSÉ
(`regionSaisieId`), celle que le contrôle territorial a jugée avant l'écriture, sans conserver le tronçon contredit :

- elle n'est écrite que par l'arbitrage, pour une décision `NON_RATTACHE` ; une observation rattachée n'en porte pas (son tronçon donne
  la région) ; un tronçon proposé inconnu du serveur donne une région nulle (seul un compte national arrive là). Aucune région n'est
  déduite de la position, et jamais celle du tronçon que le serveur voit mais que le contrôle territorial n'a pas jugée ;
- elle vaut tant que l'observation n'a pas de tronçon, et passe AVANT l'ouvrage, le chantier et la mission (le contrôle territorial ne
  juge que le premier lien : ces autres liens n'ont pas été jugés). Ordre de la région d'une observation, partout (écritures, liste,
  détail, pull, carte, dernier relevé, observation de la Terre) : tronçon, région de la saisie, ouvrage, chantier, mission ;
- conséquence : l'auteur la retrouve (pull, liste, carte) et peut encore la modifier ; un responsable de CETTE région la voit et peut
  la rattacher (`/observations/:id/appariement/...`) à un tronçon de SES régions ; un compte d'une autre région ne la voit pas ;
- une seule dérivation en code : `territoire.v2.regionObservation` (et `regionDefaut` pour un défaut, qui en hérite par son
  observation). La décision de validation (délégations) l'appelle aussi (contre-revue, C1) ; les filtres de lecture en sont la
  traduction, éprouvée par un test d'équivalence ;
- ce qui ne change pas : une observation envoyée SANS tronçon ni mission par un compte régional (position seule) reste refusée
  `DROITS_MODIFIES` / `REGION_INCONNUE`. Aucun contrôle territorial n'a jugé de région pour elle.

**L'arbitrage ne se défait pas par une modification.** Sur une observation arbitrée (`rattachementOrigine` non nul), une opération
`UPDATE` de `sync/push` qui CHANGE `tronconId`, `lat`, `lon`, `precisionM` ou `pk` est refusée : `REJETE`, motif
`RATTACHEMENT_ARBITRE`, définitif, sans contenu conservé, et AVANT tout enregistrement de conflit (une version périmée ne crée pas de
conflit qui porterait le tronçon refusé). Renvoyer ces champs à l'identique n'est pas un changement ; description, type et gravité
restent modifiables. À l'arbitrage d'un conflit (`sync/resolve`, version locale), ces cinq champs ne sont pas appliqués sur une
observation arbitrée. Le tronçon d'une telle observation se change par une seule voie : le rattachement confirmé par un responsable,
qui rejoue l'appariement du serveur. `MISE_A_JOUR_REFUSEE:RELEVE_NON_RATTACHE` ne se contourne donc pas depuis l'appareil.

**Rattachement confirmé par un responsable (contre-revue, C2 et C5).** `POST /observations/:id/appariement/confirmation` juge la région
ACTUELLE de l'observation ET celle du tronçon posé, comme le rattachement confirmé d'un défaut : un compte national pose un tronçon de
toute région ; un compte régional seulement un tronçon de ses régions, sinon 403 `HORS_PERIMETRE` (tronçon sans région connue :
403 `REGION_INCONNUE`), et rien n'est écrit. La suggestion, elle, peut proposer un tronçon d'une autre région : elle le montre, le
responsable régional ne peut pas le poser. Sur une observation arbitrée, la confirmation conserve le détail de l'envoi et y ajoute
`confirmation: { tronconId, tronconAvant, pk, confiance, parId, le }` ; la région de la saisie s'efface (le tronçon donne la région).
Le validateur lit « rattachée ensuite par un responsable », puis ce que le serveur avait décidé à l'envoi. Une observation saisie par
formulaire ne reçoit pas de détail.

**Rejeu.** Une création rejouée (réponse perdue, puis renvoi de la même opération) rend `REJOUEE` AVEC le bloc
`rattachement: { decision, tronconId, ecart, motif }` relu dans ce qui a été enregistré à la création (rien n'est rejoué), pour le
seul compte auteur. Une création sans bloc n'en rend pas.

Conséquence voulue : une proposition de mise à jour fondée sur une observation que le serveur a rattachée AILLEURS est refusée par
la règle existante (`MISE_A_JOUR_REFUSEE:RELEVE_NON_RATTACHE`, retentable) ; elle reste visible sur l'appareil.

### 6.3 Migration

`20261106100000_observations_rattachement_direct` : trois colonnes NULLABLES sur `observations` (`rattachementOrigine` texte
contraint, `rattachementDetail` jsonb, `regionSaisieId` entier, clé étrangère vers `regions`, indexé, contraint : pas de région de
saisie sans origine de rattachement). Descente : `backend/prisma/descentes/20261106100000_observations_rattachement_direct.sql`,
avec garde. Aucune ligne existante n'est modifiée. Une application antérieure ignore ces colonnes.

La troisième colonne a été ajoutée au MÊME fichier de migration après la revue du lot : la migration n'était appliquée nulle part
hors des bases d'essai jetables. Une base d'essai qui portait la première version doit être refabriquée.

## 7. Bandeau

Composant partagé `BandeauTronconEnDirect`, posé sur : enregistrement en roulant, observations terrain (observation rapide),
défauts terrain, inspection terrain, portions terrain.

Contenu quand un tronçon est désigné : code et nom, classe, revêtement, **état officiel** (avec « déclaré » si `etatDeclare`, et
« constaté non validé : X » à part si une proposition locale en attente ou un constat connu du serveur existe), abscisse (et PK
s'il est exploitable), distance au tracé, précision GPS, prochains ouvrages du tronçon avec leur distance, dernier relevé connu si
le serveur est joignable (`GET /api/v2/terrain/troncons/:id/dernier-releve`, facultatif).

États : recherche du GPS, autorisation refusée, appareil sans géolocalisation, pack absent (bouton de téléchargement), pack
incomplet ou périmé (dit), hors réseau routier, précision insuffisante, ambigu (choix parmi les candidats).

Changement de tronçon : annoncé dans une zone `aria-live`, vibration brève si l'appareil la propose. Liste des tronçons parcourus
pendant la session d'écran, avec l'heure d'entrée (en mémoire, non envoyée).

### 7.1 Ouverture des écrans : le GPS est demandé sans geste

Demande de l'utilisateur (« dès qu'un agent ouvre l'application, que le système identifie immédiatement le tronçon ») : sur les cinq
écrans, la position est demandée à l'ouverture. Avant ce lot, « Portions terrain » ne demandait rien tant que l'agent n'avait pas
appuyé sur « Me localiser » (critère A1). Le navigateur affiche sa fenêtre d'autorisation à la première ouverture.

**Une seule veille GPS par écran.** Quand l'écran suit déjà la position (enregistreur de roulage en cours, relevé d'un contour de
défaut, suivi de « Portions terrain »), le bandeau s'en sert et n'ouvre pas la sienne. La veille propre au bandeau est suspendue quand
la page est cachée et fermée au démontage.

### 7.2 Par écran

| Écran | Saisie directe | Particularité |
|---|---|---|
| Enregistrement en roulant | État, Photo, Défaut (le « Constat » est l'observation rapide déjà à l'écran, qui porte le rattachement) | carte embarquée : tronçon surligné, trace, ouvrages à venir ; positions retenues par l'enregistreur |
| Observations terrain | État, Photo, Constat, Défaut | |
| Défauts terrain | État, Photo, Constat | reçoit le pré-remplissage ; bouton « Utiliser ma position et ce tronçon » |
| Portions terrain | État, Photo, Constat, Défaut | l'identification locale est confrontée à `current-context` ; l'écart est dit, le serveur fait foi |
| Inspection terrain | AUCUNE | l'état s'y saisit dans l'inspection (état officiel, sans tiers) ; « Inspecter ce tronçon » reprend le tronçon et la position, sur un geste |

### 7.3 Défauts : ce que porte le pré-remplissage

Le défaut pré-rempli part avec la position ET `tronconId`, sans abscisse ni confiance (elles ne sont pas fabriquées pour une
identification GPS). **Le serveur n'arbitre pas le rattachement d'un défaut** et le contrat des défauts ne porte pas l'origine : le
tronçon vaut comme un tronçon choisi dans la liste, et l'écran le dit (« en enregistrant, vous le confirmez »). L'agent peut le retirer ;
capturer une autre position le fait tomber.

## 8. Ce qui n'est PAS fait

- pas de guidage, pas d'itinéraire, pas de tuiles hors ligne (la carte embarquée dessine sur fond vide sans réseau) ;
- pas de rattachement automatique d'une inspection (elle garde son formulaire et son comportement) ;
- pas d'extension du contrat des défauts (l'écran est pré-rempli, le rattachement y reste celui de l'écran existant) ;
- pas de chiffrement du pack (données de référence) ;
- pas d'identification en arrière-plan : page au premier plan, écran allumé, comme l'enregistreur de roulage ;
- pas d'arbitrage du rattachement d'un défaut ni d'une portion par le serveur (7.3) ;
- pas de conservation des écarts de rattachement sur l'appareil : ils sont montrés pendant la session d'écran, la trace durable est
  sur le serveur (`rattachementDetail`), où le validateur la lit.

## 9. Précisions apportées en fin de lot (30/11/2026)

| Où | Précision |
|---|---|
| 2.1 | le refus de rôle est le 403 de la garde commune, sans `code` |
| 6.2 | motifs d'un `NON_RATTACHE`, règle de région, désignation franche contre un choix de l'agent ; le résultat de synchronisation porte aussi `motif` |
| 7.1 | le GPS est demandé à l'ouverture des cinq écrans (changement du critère A1 pour « Portions terrain ») ; une seule veille par écran |
| 7.2 | pas de saisie directe sur « Inspection terrain » ; pas de bouton « Constat » répété sur l'enregistreur |
| 7.3 | le rattachement d'un défaut pré-rempli n'est pas arbitré par le serveur |
| 3 | lire l'état du pack ne crée pas la base ; tant que le stockage n'a pas répondu, le bandeau dit « lecture du pack », pas « pack absent » |
| 4.3 | suivi arrêté par l'agent (« Portions terrain ») : le bandeau ne désigne plus rien et n'offre plus de saisie |

## 10. Règles ajoutées ou précisées après la revue indépendante (30/11/2026)

| Constat | Où | Règle |
|---|---|---|
| M1 | 6.2, 6.3 | une observation non rattachée garde la région de sa saisie (`regionSaisieId`), qui passe avant l'ouvrage, le chantier et la mission |
| M2 | 6.2 | sur une observation arbitrée, l'appareil ne change ni le tronçon, ni la position, ni la précision, ni le PK (`RATTACHEMENT_ARBITRE`), y compris par un conflit |
| M3 | 6.1, 6.2 | une désignation franche que le serveur ne peut pas adopter donne `NON_RATTACHE` avec l'écart, quelle que soit l'origine déclarée |
| m2 | 6.2 | un rejeu rend l'arbitrage enregistré |
| m3 | 6.2 | tronçon proposé inconnu du serveur : motif `TRONCON_LOCAL_HORS_PORTEE`, même si le serveur désigne franchement un autre tronçon |

Après la contre-revue (`CONTRE-REVUE-LOT-G1`, 30/11/2026) :

| Constat | Où | Règle |
|---|---|---|
| C1 | 6.2 | une seule dérivation de la région d'une observation (et d'un défaut) en code, appelée aussi par les délégations de validation |
| C2 | 6.2 | le rattachement confirmé juge aussi la région du tronçon posé : un compte régional ne pose qu'un tronçon de ses régions |
| C3 | 6.1, 6.2 | un choix déclaré n'est gardé que pour le premier candidat du serveur ou un candidat de la liste à trancher que le noyau rend, crédible |
| C5 | 6.2 | la confirmation écrit `rattachementDetail.confirmation` et efface la région de la saisie |

Points laissés ouverts, consignés dans `docs/reports/LOT-G1-RAPPORT.md` (sections 12.3 et 12.5) : la saisie « position seule » d'un
compte régional sans mission (m1), l'écriture d'observations par un compte LECTEUR doté du module `inspections` (P1, décision
D-C1-6), le coût de l'empreinte du pack à chaque page (m4), la règle de région appliquée aussi au compte national, et `sync/resolve`
qui peut marquer appliquée une version locale dont rien n'est écrit sur une observation arbitrée (C4).
