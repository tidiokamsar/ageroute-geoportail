# Dernier relevé de terrain et mise à jour d'un tronçon depuis un relevé : contrat de l'API

Lot F1 (backend). Contrat commité AVANT le code : le lot d'interface (carte, fiche tronçon, file de validation) en dépend.
Si le code diverge de ce document, c'est le code qui est faux, sauf mention contraire dans `docs/reports/LOT-F1-RAPPORT.md`.

**Révision du 29/11/2026 (revue indépendante, avant tout code d'interface) : la section 10 liste tout ce qui change pour l'interface.**

## 1. Ce que ce lot fait, en une page

Un relevé de terrain (inspection, observation rapide, défaut, portion issue du roulage) doit se voir tout de suite sur la
carte, repérer le tronçon concerné, et pouvoir changer l'état de ce tronçon et de ses actifs. Quatre choses sont livrées :

1. **Une lecture** du dernier relevé de terrain d'un tronçon et de chacun de ses actifs (requête, aucune donnée copiée).
2. **Une lecture carte** des épingles et des traces récentes, bornée, sans binaire.
3. **Une mise à jour depuis un relevé** : la personne qui relève PROPOSE une valeur (état, revêtement) ; un AUTRE responsable
   la valide ou la rejette.
4. **Une superposition d'affichage** : tant que la proposition n'est pas validée, la valeur « constatée » s'affiche, marquée
   non validée, pour les comptes internes autorisés.

### 1.1 Décision de l'utilisateur (respectée)

Un relevé s'applique IMMÉDIATEMENT à l'écran, marqué « constaté » et non validé. La validation par une AUTRE personne le rend
officiel. Un rejet le retire et rétablit l'état précédent. Rien n'est jamais effacé.

### 1.2 Décision de l'architecte (respectée, à lire avant d'écrire une ligne d'interface)

**L'application immédiate est une SUPERPOSITION D'AFFICHAGE, pas une écriture de la colonne officielle.**
`Troncon.etat`, `Troncon.revetement` et `Ouvrage.etat` ne changent QU'À LA VALIDATION (par le chemin de ce lot ; voir 1.2 bis).

Raison : l'API publique (`/api/public/carte/geo`, carte.ageroute.gov.gn/carte), le RCI, le moteur de programmation, les KPI,
les exports et les rapports bailleur lisent les colonnes officielles. Y écrire un constat non validé les contaminerait.
Conséquences :

- le « constaté » est visible immédiatement pour les comptes internes autorisés (module `inspections`, périmètre régional) ;
- une PROPOSITION de ce lot n'est JAMAIS dans l'API publique, ni dans un calcul (RCI, programmation, KPI, export, rapport bailleur). Ce n'est pas vrai des INSPECTIONS, qui écrivent l'état officiel immédiatement (1.2 bis) : ne pas écrire dans l'interface « le public ne voit jamais un constat non validé » ;
- une valeur n'est JAMAIS déduite : aucune gravité d'observation n'est convertie en état de patrimoine. L'état proposé est
  CHOISI par la personne qui relève, parmi l'énumération existante (`BON`, `MOYEN`, `MAUVAIS`, `CRITIQUE` ; `NON_EVALUE` n'est
  pas une valeur de constat et est refusé) ;
- l'écran carte principal NE DOIT PAS lire `listGeo` (`GET /api/troncons/geo`) pour afficher le constaté : ce contrat reste
  celui de l'API publique et ne change pas. La superposition vient de la route `GET /api/v2/terrain/superposition`.

### 1.2 bis Les inspections : ce qui ne change pas, et ce qui est borné

Les inspections (`POST /api/inspections`) gardent leur comportement : elles écrivent immédiatement l'état du tronçon ou de l'ouvrage
(`valeurs_qualite` `OBSERVED`, source `INSPECTION_TERRAIN`), sans validation par un tiers. La décision de les faire passer par la
superposition n'est pas prise (voir le rapport). Option minimale appliquée :

- une inspection plus ANCIENNE que le constat déjà officiel n'écrit plus rien (ni état, ni date, ni provenance) et la date de dernière
  évaluation ne recule jamais ;
- `dateInspection` postérieure à maintenant + 1 jour : 400 ;
- la provenance de l'état officiel est rendue (`etatProvenance`, `etatOfficielProvenance`, 3.4) avec la mention « Écrit directement
  par une inspection, non validé par un tiers » ;
- si TOUS les avis d'une inspection sont `REJETE`, sa date ne refuse plus les propositions plus anciennes (la valeur écrite reste) ;
- une inspection peut fonder une proposition (relevé `INSPECTION`), état compris.

`POST /api/v2/troncons-corridor/bulk-etat` écrit désormais une ligne `valeurs_qualite` datée (source `BULK_ETAT_CORRIDOR`) ; sa
réponse ne change pas. Effet visible à connaître : les lectures qui comptent la provenance de l'état (KPI du réseau, moteur de
programmation) voient désormais une décision de corridor comme une valeur observée et datée, comme une saisie dans la fiche.

## 2. Accès

> **Révisé le 01/12/2026 (décision D-C1-6 de l'utilisateur, `CONTRAT-CAPTURE-TERRAIN.md` 14.1)** : le LECTEUR doté du module
> `inspections` a désormais les droits de l'INSPECTEUR sur les six routes de lecture et de proposition ci-dessous (portée « ses relevés et
> ceux de ses missions », ses propositions seulement) ; valider et rejeter restent ADMIN et GESTIONNAIRE.

Toutes les routes : jeton valide ET clé de module `inspections` (la même que la collecte), périmètre régional du compte.

| Route | Rôles | Périmètre |
|---|---|---|
| `GET /api/v2/terrain/troncons/:id/dernier-releve` | ADMIN, GESTIONNAIRE, INSPECTEUR | 404 masqué hors périmètre |
| `GET /api/v2/terrain/troncons/:id/dernier-releve/actifs` | ADMIN, GESTIONNAIRE, INSPECTEUR | 404 masqué hors périmètre |
| `GET /api/v2/terrain/carte` | ADMIN, GESTIONNAIRE, INSPECTEUR | filtre dans la requête, jamais après coup |
| `GET /api/v2/terrain/superposition` | tout compte ayant le module | filtre dans la requête |
| `POST /api/v2/terrain/mises-a-jour` | ADMIN, GESTIONNAIRE, INSPECTEUR | cible hors périmètre : 404 masqué |
| `GET /api/v2/terrain/mises-a-jour` | ADMIN, GESTIONNAIRE, INSPECTEUR | filtre dans la requête |
| `GET /api/v2/terrain/mises-a-jour/:id` | ADMIN, GESTIONNAIRE, INSPECTEUR | 404 masqué hors périmètre |
| `POST /api/v2/terrain/mises-a-jour/:id/valider` | ADMIN, GESTIONNAIRE | 404 masqué hors périmètre |
| `POST /api/v2/terrain/mises-a-jour/:id/rejeter` | ADMIN, GESTIONNAIRE | 404 masqué hors périmètre |

### 2.1 Qui voit quoi

- ADMIN et GESTIONNAIRE voient tous les relevés de leur périmètre régional. Un ADMIN est national.
- INSPECTEUR voit les relevés qu'il a produits et ceux des missions dont il est assigné ou créateur (même règle que
  `/api/v2/observations` et `/api/v2/defauts`), dans son périmètre régional. Ses propositions de mise à jour : les siennes.
- La superposition ne porte ni photo, ni description libre, ni identifiant de mission : la valeur constatée, sa date et la nature du
  relevé sont ouvertes à tout compte ayant le module. Le NOM de l'auteur (`constatePar`) et l'IDENTIFIANT du relevé (`source.id`)
  ne sont rendus qu'à l'auteur de la proposition et aux ADMIN et GESTIONNAIRE ; sinon `null`.
- VALIDER exige en plus la clé de module de la cible (`troncons` ou `ouvrages`) : 403 `MODULE_NON_AUTORISE`.
- La région d'un relevé est celle de son premier lien renseigné (tronçon, ouvrage, chantier, mission), comme pour les écritures.
  Une région inconnue est invisible d'un compte régional.
- Un 404 est rendu, identique, pour « n'existe pas », « hors périmètre » et « n'est pas à vous » : on ne révèle pas l'existence.

### 2.2 Règle de validation (la même que partout)

`backend/src/governance/validation.ts` fait foi : seuls ADMIN et GESTIONNAIRE tranchent ; **nul ne valide ce qu'il a produit**
(ici : ni l'auteur de la proposition, ni l'auteur du relevé d'origine, ADMIN compris) ; une valeur VALIDE ne revient jamais en
arrière ; REJETE est terminal ; un rejet sans motif est refusé ; la délégation de validation (domaines `TRONCON` et `OUVRAGE`)
est consultée. La base refuse aussi l'auto-validation (contrainte CHECK).

## 3. Objets rendus

### 3.1 `ReleveResume`

```json
{
  "nature": "OBSERVATION",
  "id": "uuid",
  "constateLe": "2026-11-03T08:12:00.000Z",
  "ecritLe": "2026-11-03T14:40:12.000Z",
  "auteur": { "id": "uuid", "nom": "Agent Exemple" },
  "source": "OBSERVATION_TERRAIN",
  "libelle": "DEGRADATION",
  "gravite": { "echelle": "FAIBLE_MOYENNE_FORTE", "valeur": "FORTE" },
  "validation": "A_VALIDER",
  "nbPhotos": 2,
  "vignette": { "mediaId": "uuid", "fichier": "a1b2c3.jpg" },
  "rattachement": "CONFIRME",
  "dateFuture": false,
  "misesAJour": [ { "id": "uuid", "champ": "etat", "valeur": "MAUVAIS", "statut": "A_VALIDER" } ]
}
```

- `nature` : `INSPECTION`, `OBSERVATION`, `DEFAUT`, `PORTION`.
- `constateLe` : date du CONSTAT (`observeA`, `constateA`, `dateInspection`, `observeeLe`), jamais la date d'écriture
  (`ecritLe`). Le « dernier » relevé est le plus récent par `constateLe` PARMI les dates plausibles. Une date postérieure à
  maintenant + 1 jour est signalée (`dateFuture: true`) et passe APRÈS tous les relevés plausibles : elle n'est le dernier relevé
  que s'il n'y a rien d'autre.
- `source` : `INSPECTION`, `OBSERVATION_TERRAIN`, `DEFAUT_TERRAIN`, `ROULAGE` (portion dont la source est `roulage:<session>`),
  `SAISIE_PORTION` (autre portion de terrain).
- `gravite` : rendue TELLE QU'ÉCRITE, avec son échelle (`FAIBLE_MOYENNE_FORTE` pour une observation, `UN_A_CINQ` pour un défaut).
  Nulle pour une inspection et une portion. Jamais convertie.
- `validation` : `A_VALIDER`, `VALIDE`, `REJETE`, `A_CORRIGER`, ou `null` (une inspection n'est pas obligatoirement passée par
  le circuit). Correspondance des observations : `PROPOSEE` donne `A_VALIDER`, `VALIDEE` et `CONVERTIE` donnent `VALIDE`.
  Les relevés rejetés, les brouillons et les relevés supprimés logiquement ne sont jamais rendus comme « dernier relevé ».
- `nbPhotos` : photos de l'observation (`MediaObservation`), du défaut (`MediaDefaut`) ou de l'inspection (`photos`). Une
  portion compte celles de l'observation dont elle est issue.
- `vignette` : la première photo, par IDENTIFIANT uniquement. Aucun binaire n'est rendu ; le fichier se lit par
  `GET /api/photos/:fichier`, qui applique ses propres contrôles d'accès. `null` s'il n'y en a pas, et `null` aussi (avec
  `nbPhotos` > 0) quand la route des photos la refuserait : inspection d'un autre pour un non-responsable, portion pour un
  non-responsable.
- `rattachement` : `CONFIRME` quand le relevé porte lui-même le lien au tronçon ou à l'actif ; `A_CONFIRMER` quand il n'est
  qu'à proximité (voir `aConfirmer`) ou, sur la carte, quand il n'est rattaché à aucun tronçon ni ouvrage. Le modèle ne
  distingue pas un lien posé par l'agent d'un lien confirmé par un responsable (`/v2/observations/:id/appariement/confirmation`) :
  `CONFIRME` veut dire « le lien existe dans la donnée », pas « un responsable l'a contrôlé ».
- `misesAJour` : les propositions de mise à jour non rejetées issues de ce relevé (une par champ au plus : `etat`, `revetement`), tableau vide s'il n'y en a pas.

### 3.2 `ConstatAffiche` (la superposition d'un champ)

```json
{
  "miseAJourId": "uuid",
  "champ": "etat",
  "valeurOfficielle": "BON",
  "valeurConstatee": "MAUVAIS",
  "constateLe": "2026-11-03T08:12:00.000Z",
  "constatePar": { "id": "uuid", "nom": "Agent Exemple" },
  "source": { "type": "OBSERVATION", "id": "uuid" },
  "validation": "A_VALIDER",
  "autresPropositions": 1
}
```

Règle de choix : parmi les propositions `A_VALIDER` d'un même champ d'une même cible, la plus récente par date de constat
s'affiche (égalité : la plus récemment créée) ; les autres restent listées (`autresPropositions`, et la liste des
propositions). Une proposition devenue **périmée** (une valeur validée ou une valeur officielle constatée à la même date ou
plus tard existe pour ce champ) ne s'affiche jamais comme constat : elle ne peut plus être validée (409), seulement rejetée.
Comme à la proposition, la trace laissée par l'inspection d'origine elle-même ne compte pas, ni à l'affichage ni pour `perimee`.
`valeurOfficielle` est la valeur officielle COURANTE (celle des colonnes), pas celle du moment de la proposition.
`constatePar` vaut `null` et `source.id` vaut `null` pour un compte qui n'est ni l'auteur ni un responsable (2.1).
Une proposition dont le relevé n'est plus retenu (rejeté, brouillon, à corriger, supprimé, remplacé, rattaché ailleurs) ne
s'affiche plus.

### 3.3 `MiseAJour`

```json
{
  "id": "uuid",
  "clientOperationId": "uuid",
  "cible": { "type": "TRONCON", "id": "uuid", "code": "GN N0001" },
  "champ": "etat",
  "valeurProposee": "MAUVAIS",
  "valeurOfficielleAvant": "BON",
  "valeurOfficielleCourante": "BON",
  "releve": { "type": "OBSERVATION", "id": "uuid", "etat": { "validation": "A_VALIDER", "retenu": true, "motif": null, "explication": null } },
  "auteur": { "id": "uuid", "nom": "Agent Exemple" },
  "constateLe": "2026-11-03T08:12:00.000Z",
  "commentaire": "Affaissement sur 40 m",
  "statut": "A_VALIDER",
  "perimee": false,
  "decision": null,
  "creeLe": "2026-11-03T14:41:00.000Z"
}
```

`valeurOfficielleCourante` est la valeur des colonnes au moment de la LECTURE : elle peut différer de `valeurOfficielleAvant` sans que la
validation soit refusée (écart expliqué par une trace). L'écran de validation la montre.

`releve.etat` est relu à chaque lecture : `retenu: false` avec un `motif` (`RELEVE_REJETE`, `RELEVE_SUPPRIME`,
`PORTION_REMPLACEE`, `RELEVE_BROUILLON`, `RELEVE_A_CORRIGER`, `RELEVE_RATTACHE_AILLEURS`, `NON_ISSU_DU_TERRAIN`,
`RELEVE_INTROUVABLE`) et une `explication` à montrer au validateur ; il ne peut alors que rejeter. `perimee` vaut `true` quand la
proposition n'est plus validable (valeur officielle plus récente OU relevé plus retenu).

`decision` vaut `null` tant que la proposition est `A_VALIDER`, puis :
`{ "par": { "id", "nom" }, "le": "...", "motif": "...", "valeurOfficielleALaDecision": "BON" }`.
`valeurOfficielleAvant` est la valeur officielle au moment de la PROPOSITION (pour mémoire) ;
`valeurOfficielleALaDecision` est celle que la validation a remplacée.
Le détail (`GET /mises-a-jour/:id`) ajoute `historique` : les événements en ajout seul
(`PROPOSEE`, `VALIDEE`, `REJETEE`) avec acteur, date, statuts avant et après, valeurs, motif.

### 3.4 `ProvenanceOfficielle` (d'où vient l'état officiel)

```json
{
  "source": "INSPECTION_TERRAIN", "methode": "RELEVE_TERRAIN", "observeLe": "2026-11-03T00:00:00.000Z", "observePar": "uuid",
  "inspectionId": "uuid", "validationInspection": null, "valideParUnTiers": false,
  "mention": "Écrit directement par une inspection, non validé par un tiers"
}
```

`source` : `INSPECTION_TERRAIN`, `RELEVE_TERRAIN_VALIDE`, `BULK_ETAT_CORRIDOR`, `SAISIE_APPLICATIVE`... ;
`valideParUnTiers` : `true`, `false`, ou `null` quand rien ne permet de le dire ; `mention` non nulle seulement pour une
inspection non validée. L'objet entier vaut `null` quand aucune trace n'existe pour l'état ; une trace sans date rend `observeLe: null`. Il apparaît dans
`dernier-releve.troncon.etatProvenance`, dans les items `OUVRAGE` (`etatProvenance`) et dans la superposition
(`etatOfficielProvenance`). Il ne couvre que les cibles qui portent déjà un constat pour la superposition.

## 4. Lectures

### 4.1 `GET /api/v2/terrain/troncons/:id/dernier-releve`

Réponse 200 :

```json
{
  "genereLe": "2026-11-05T09:00:00.000Z",
  "troncon": { "id": "uuid", "code": "GN N0001", "nom": "RN1", "regionId": 3, "etatOfficiel": "BON", "revetementOfficiel": "BITUME", "dateDerniereEvaluation": null, "etatProvenance": null },
  "dernierReleve": { "...": "ReleveResume ou null" },
  "constats": { "etat": { "...": "ConstatAffiche ou null" }, "revetement": null },
  "propositionsEnAttente": 2,
  "aConfirmer": [ { "...": "ReleveResume, rattachement A_CONFIRMER, distanceM" } ],
  "limites": { "rayonAConfirmerM": 60, "aConfirmerMax": 20, "tronque": false }
}
```

- `dernierReleve` : le plus récent par `constateLe` parmi les inspections, observations, défauts et portions de terrain
  courantes rattachés au tronçon et à AUCUN actif (un relevé d'ouvrage appartient à l'ouvrage). Les observations « conteneurs »
  d'un défaut ne sont pas comptées deux fois (le défaut les représente). `null` si aucun.
- `aConfirmer` : observations et défauts sans tronçon dont la position GPS est à moins de 60 m du tracé : candidats au
  rattachement, JAMAIS comptés dans `dernierReleve`. Au plus 20.
- 404 `INTROUVABLE` : tronçon inconnu, supprimé, hors périmètre.

### 4.2 `GET /api/v2/terrain/troncons/:id/dernier-releve/actifs`

Paramètres : `type` (obligatoire : `OUVRAGE`, `POINT_NOIR`, `POSTE`, `CHANTIER`, `PORTION`), `limite` (1 à 100, défaut 50),
`curseur` (opaque, rendu par la réponse précédente).

```json
{
  "tronconId": "uuid",
  "type": "OUVRAGE",
  "genereLe": "...",
  "items": [
    {
      "id": "uuid", "code": null, "libelle": "Pont de la Sonfonia", "etatOfficiel": "MOYEN",
      "dernierReleve": { "...": "ReleveResume ou null" },
      "motifAbsence": null,
      "constat": { "...": "ConstatAffiche (état, ouvrage seulement) ou null" },
      "etatProvenance": { "...": "ProvenanceOfficielle ou null (OUVRAGE seulement)" },
      "aConfirmer": []
    }
  ],
  "suivant": null
}
```

- `OUVRAGE` : relevés portant `ouvrageId` (inspection, observation, défaut). `CHANTIER` : observations portant `chantierId`.
- `POINT_NOIR` et `POSTE` : le modèle n'a AUCUN lien de relevé vers ces actifs. `dernierReleve` est `null` avec
  `motifAbsence: "AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE"` ; les observations et défauts du même tronçon à moins de 50 m de
  l'actif sont proposés dans `aConfirmer` (3 au plus), jamais comptés comme dernier relevé.
- `PORTION` : portions COURANTES du tronçon (non remplacées, non supprimées, non rejetées ; l'item porte aussi `portion` : abscisses, état, revêtement, praticabilité, origine). Une portion de terrain est son propre relevé
  (`dernierReleve` la décrit) ; une portion d'une autre origine rend `dernierReleve: null` et
  `motifAbsence: "PORTION_NON_ISSUE_DU_TERRAIN"`.
- `motifAbsence` vaut `AUCUN_RELEVE` quand l'actif est lié mais qu'aucun relevé n'existe.
- `suivant` : curseur de la page suivante, `null` à la fin. Ordre : identifiant croissant (curseur stable).

### 4.3 `GET /api/v2/terrain/carte`

Paramètres : `bbox` (obligatoire, `ouest,sud,est,nord` en degrés décimaux, étendue au plus 12 degrés de côté), `depuis`
(instant ISO 8601, défaut : 30 jours avant maintenant, au plus 366 jours), `limite` (1 à 500, défaut 200), `curseur`.

```json
{
  "genereLe": "...",
  "bbox": [-13.8, 9.4, -13.5, 9.8],
  "depuis": "2026-10-06T00:00:00.000Z",
  "epingles": [
    { "nature": "OBSERVATION", "id": "uuid", "lat": 9.61, "lon": -13.62, "constateLe": "...", "auteur": { "id": "uuid", "nom": "..." },
      "libelle": "DEGRADATION", "gravite": { "echelle": "FAIBLE_MOYENNE_FORTE", "valeur": "FORTE" }, "validation": "A_VALIDER",
      "nbPhotos": 1, "vignette": { "mediaId": "uuid", "fichier": "x.jpg" }, "tronconId": "uuid", "ouvrageId": null, "rattachement": "CONFIRME" }
  ],
  "suivant": "opaque-ou-null",
  "traces": [
    { "sessionId": "uuid", "debutA": "...", "finA": "...", "agent": { "id": "uuid", "nom": "..." }, "nbPoints": 812,
      "geometrie": { "type": "MultiLineString", "coordinates": [] }, "simplifiee": true }
  ],
  "tracesTronquees": false
}
```

- `epingles` : relevés positionnés (observations, défauts, inspections avec coordonnées) dans la fenêtre, du plus récent au
  plus ancien, bornés par `limite` ; `suivant` est le curseur (clé `constateLe`, `id`) de la page suivante. Observations
  « conteneurs », brouillons, rejetés et supprimés exclus.
- `traces` : sessions de roulage terminées dans la fenêtre, géométrie SIMPLIFIÉE (au plus 50 sessions, 2 000 sommets chacune),
  avec la visibilité de `GET /api/v2/roulage/sessions` (mêmes règles de portée). Pas de page suivante : `tracesTronquees`
  dit s'il en manque.
- Aucune photo binaire.

### 4.4 `GET /api/v2/terrain/superposition`

Paramètres : `bbox` (facultatif, même forme), `regionId` (facultatif, dans le périmètre du compte sinon 403
`HORS_PERIMETRE`), `limite` (1 à 500, défaut 200), `curseur`.

```json
{
  "genereLe": "...",
  "elements": [
    {
      "entite": "TRONCON", "id": "uuid", "code": "GN N0001", "nom": "RN1", "regionId": 3,
      "etatOfficiel": "BON", "etatConstate": "MAUVAIS", "constateNonValide": true,
      "etatOfficielProvenance": { "...": "ProvenanceOfficielle ou null" },
      "champs": { "etat": { "...": "ConstatAffiche" }, "revetement": null }
    }
  ],
  "suivant": null
}
```

- Une entrée n'existe que s'il y a au moins un constat affichable (voir 3.2). `constateNonValide` est toujours `true` ici.
- `etatConstate` est `null` si seul le revêtement est proposé.
- **Le drapeau est `constateNonValide`, distinct de `etatDeclare`** (qui dit qu'un état vient d'une déclaration importée, non
  vérifiée). Ne jamais les fusionner dans l'interface.
- Les ouvrages ont `entite: "OUVRAGE"`, pas de `revetement`, et `code` est leur code éventuel.

## 5. Écritures

### 5.1 `POST /api/v2/terrain/mises-a-jour`

```json
{
  "clientOperationId": "uuid généré par le client avant l'envoi",
  "cible": { "type": "TRONCON", "id": "uuid" },
  "champ": "etat",
  "valeur": "MAUVAIS",
  "releve": { "type": "OBSERVATION", "id": "uuid" },
  "commentaire": "facultatif, 1000 caractères au plus"
}
```

Liste blanche des champs (le schéma refuse tout autre : pas de géométrie, pas d'identifiant, pas de code) :

| Cible | Champ | Valeurs |
|---|---|---|
| `TRONCON` | `etat` | `BON`, `MOYEN`, `MAUVAIS`, `CRITIQUE` |
| `TRONCON` | `revetement` | `BITUME`, `TERRE`, `LATERITE`, `PAVE` |
| `OUVRAGE` | `etat` | `BON`, `MOYEN`, `MAUVAIS`, `CRITIQUE` |

`NON_EVALUE` et `NON_RENSEIGNE` ne sont pas des constats : 422 `VALEUR_NON_AUTORISEE`.

Règles, dans cet ordre :

1. corps invalide : 400 `PARAMETRES_INVALIDES` (champ hors liste blanche compris) ;
2. cible inconnue, supprimée, hors périmètre : 404 `INTROUVABLE` (corps avec `reference: "cible"` quand c'est le service qui répond ; le masque territorial répond sans `reference`) ;
3. relevé inconnu, ou invisible du compte (INSPECTEUR : ni le sien ni celui d'une de ses missions) : 404 `INTROUVABLE` avec `reference: "releve"` ;
4. relevé rattaché à une autre cible (ou à aucune) : 422 `RELEVE_NON_RATTACHE` (un responsable doit d'abord confirmer le
   rattachement, `/v2/observations/:id/appariement/confirmation`). Un relevé de portion ne vise qu'un tronçon ;
5. relevé rejeté, brouillon, remplacé : 422 `RELEVE_NON_RETENU` ;
6. date de constat dans le futur (plus d'un jour) : 422 `DATE_DE_CONSTAT_FUTURE` ;
7. une valeur officielle constatée à la même date ou plus tard existe : 409 `OFFICIEL_PLUS_RECENT` (la trace laissée par
   l'inspection d'origine elle-même ne compte pas ; une date officielle postérieure à demain non plus) ;
8. ce relevé a déjà une proposition non rejetée sur ce champ : 409 `DEJA_PROPOSEE` (avec `miseAJourId`).

**Idempotence.** `clientOperationId` est unique. Le renvoi (réponse perdue en zone blanche) rend la proposition déjà créée,
statut 200 (201 à la création), sans doublon. Même clé avec un contenu différent : 409 `CLE_REUTILISEE`. Clé d'un autre
compte : 409 `OPERATION_NON_AUTORISEE`.

Effets : une ligne `mises_a_jour_terrain` (`A_VALIDER`), une ligne d'historique `PROPOSEE`, une ligne d'audit (`CREATE`,
`MiseAJourTerrain`), dans UNE transaction. **Aucune colonne officielle n'est écrite.**

### 5.2 `POST /api/v2/terrain/mises-a-jour/:id/valider`

Corps : `{ "commentaire": "facultatif", "confirmerEcart": false, "valeurCouranteConfirmee": null }`. Réservé ADMIN et GESTIONNAIRE du périmètre, avec la clé de
module de la cible.

Refus (`code` et `motif` identiques à ceux de `/v2/observations/:id/validate`) :

| Statut | `code` | Cas |
|---|---|---|
| 403 | `ROLE_INSUFFISANT` | ni ADMIN ni GESTIONNAIRE (garde de route) |
| 403 | `AUTO_VALIDATION` | le compte est l'auteur de la proposition OU l'auteur du relevé d'origine |
| 403 | `HORS_DELEGATION` | un validateur est désigné pour ce domaine et ce n'est pas le compte |
| 403 | `MODULE_NON_AUTORISE` | le compte n'a pas la clé de module `troncons` ou `ouvrages` de la cible |
| 404 | `INTROUVABLE` | inconnue ou hors périmètre |
| 409 | `TRANSITION_INTERDITE` | la proposition n'est plus `A_VALIDER` |
| 409 | `MISE_A_JOUR_PLUS_RECENTE_VALIDEE` | une mise à jour validée du même champ a un constat de même date ou plus récent |
| 409 | `OFFICIEL_PLUS_RECENT` | la valeur officielle porte un constat de même date ou plus récent (une inspection par exemple) |
| 409 | `DECISION_CONCURRENTE` | un autre responsable a tranché pendant la décision |
| 409 | `RELEVE_PLUS_RETENU` | relu sous verrou : le relevé a été rejeté, supprimé, remplacé ou rattaché ailleurs (`motif`, `explication`, `releve`) |
| 409 | `CIBLE_SUPPRIMEE` | le tronçon ou l'ouvrage a été supprimé depuis la proposition |
| 409 | `OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION` | la valeur officielle a changé sans trace datée qui l'explique (`valeurAuMomentDeLaProposition`, `valeurCourante`) ; renvoyer avec `confirmerEcart: true` pour écraser en connaissance de cause (audité) |

Le rejet reste permis dans les cas `RELEVE_PLUS_RETENU` et `CIBLE_SUPPRIMEE`. Les deux 409 « plus récent » portent une explication (`explication`) et la mise à jour ou la date en cause : la plus ancienne
ne se valide JAMAIS silencieusement, et elle n'écrase jamais une valeur plus récente. Elle peut être rejetée avec un motif.

**À la validation SEULEMENT**, dans la MÊME transaction que le changement de statut :

1. écriture de la colonne officielle (`troncons.etat`, `troncons.revetement` ou `ouvrages.etat`) ; pour l'état d'un tronçon,
   `dateDerniereEvaluation` prend le maximum entre sa valeur et la date du constat (comme une inspection), SAUF si la valeur
   validée est égale à la valeur officielle (une confirmation ne la rafraîchit pas ; la ligne de qualité est tout de même écrite) ;
2. une ligne `valeurs_qualite` `OBSERVED` : source `RELEVE_TERRAIN_VALIDE`, méthode `RELEVE_TERRAIN`, `observedAt` = date du
   constat, `observedById` = auteur du relevé, confiance `HIGH`, note citant le relevé d'origine et l'identifiant du validateur ;
3. le statut `VALIDE`, la décision (qui, quand, motif) et la valeur officielle remplacée ;
4. une ligne d'historique `VALIDEE` ;
5. l'audit : `VALIDATE` sur `MiseAJourTerrain`, et `UPDATE` sur la cible avec `before` et `after` de la colonne.

Réponse 200 : la `MiseAJour` avec `officiel: { "champ", "avant", "apres" }`.

### 5.3 `POST /api/v2/terrain/mises-a-jour/:id/rejeter`

Corps : `{ "motif": "obligatoire" }`. Mêmes refus que la validation (sans les deux 409 « plus récent »), plus 422
`COMMENTAIRE_REQUIS` si le motif est vide (400 `PARAMETRES_INVALIDES` si le texte contient un caractère nul, comme à la
proposition et à la validation). Effets : statut `REJETE`, décision, historique `REJETEE`, audit `REJECT`.
**Aucune colonne officielle n'est touchée ni rétablie : elle n'avait pas changé.** L'affichage retombe sur la proposition
suivante (si elle existe) ou sur la valeur officielle. Rien n'est effacé : la ligne reste, avec son motif.

### 5.4 `GET /api/v2/terrain/mises-a-jour`

Paramètres : `statut` (`A_VALIDER`, `VALIDE`, `REJETE`), `cibleType`, `cibleId` (avec `cibleType`), `regionId`, `limite`
(1 à 100, défaut 25), `curseur`. Ordre : plus récente d'abord. Réponse : `{ "items": [MiseAJour], "suivant": "..." | null }`.
`perimee` et `releve.etat` sont calculés à la lecture. Un curseur inconnu (ou hors du filtre du compte) : 400.

### 5.5 `GET /api/v2/terrain/mises-a-jour/:id`

La `MiseAJour` complète avec `historique`. 404 `INTROUVABLE` hors périmètre.

## 6. Synchronisation hors ligne

Type d'entité accepté par `POST /api/v2/sync/push` : `MiseAJourTerrain`, opération `CREATE` seule (valider et rejeter sont des
décisions en ligne d'un responsable). `entityId` est l'identifiant de la proposition, généré par l'appareil ; `operationId`
devient `clientOperationId`.

```json
{
  "operationId": "uuid", "entityType": "MiseAJourTerrain", "entityId": "uuid", "operation": "CREATE",
  "payload": { "cible": { "type": "TRONCON", "id": "uuid" }, "champ": "etat", "valeur": "MAUVAIS",
               "releve": { "type": "OBSERVATION", "id": "uuid" }, "commentaire": "facultatif" }
}
```

- le contrôle territorial du lot s'applique (région de la cible) : `DROITS_MODIFIES:HORS_PERIMETRE` comme pour les autres types ;
- rejeu de la même opération : `REJOUEE`, aucun doublon ; même `entityId` sous une opération neuve : `REJETE`, motif
  `MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE`, DÉFINITIF (pas de `reessayerDansMs`), AUCUN conflit créé (rien à arbitrer, rien
  conservé de l'autre proposition) ;
- l'ordre du lot est respecté : un relevé créé plus haut dans le même lot est visible de la proposition qui le suit ;
- refus rendus avec `motif` : `PAYLOAD_INVALIDE:MiseAJourTerrain`, `REFERENCE_INCONNUE:<champ>` (retentable : le relevé peut
  arriver plus tard) et `MISE_A_JOUR_REFUSEE:<code>` avec le code de la section 5.1. Sont retentables (`reessayerDansMs`) :
  `RELEVE_NON_RATTACHE` (un responsable peut confirmer le rattachement) et `INTROUVABLE` pour un relevé encore absent ; les
  autres sont définitifs ;
- un seul 409 (`DEJA_PROPOSEE`) rendu en sync est un SUCCÈS déguisé : la proposition existe déjà, le refus est définitif et sans
  danger.

## 7. Erreurs, forme

Corps d'erreur : `{ "error": "texte pour un agent", "code": "CODE_STABLE", ... }`. Les refus de gouvernance ajoutent `motif`
(valeur de `RefusValidation`) et `explication`. Les codes sont stables ; le texte peut changer.

## 8. Délais et volumes

Tout est borné côté base : `limite` plafonnée, curseurs par clé (`constateLe`, `id`) ou par identifiant, fenêtre `depuis`
plafonnée à 366 jours, étendue de `bbox` plafonnée, 50 traces, 2 000 sommets par trace, 20 candidats « à confirmer ». Les
requêtes de dernier relevé s'appuient sur les index existants (`tronconId`, `ouvrageId`, GIST des positions). Aucune route ne
lit une table entière.

## 9. Ce qui n'est PAS fait

- pas de modification de géométrie, d'identifiant ni de code par un relevé ;
- pas de mise à jour d'un point noir, d'un poste ou d'un chantier (aucun n'a d'état patrimonial dans le modèle) ;
- pas de conversion d'une gravité en état ;
- pas de retrait d'une proposition par son auteur (un responsable la rejette avec un motif) ;
- pas de validation hors ligne ;
- aucun changement de `GET /api/troncons/geo`, de `/api/public/*`, du RCI, de la programmation, des KPI, des exports.

## 10. Révision après la revue indépendante : ce qui change pour l'interface

| Où | Changement |
|---|---|
| `MiseAJour.releve` | nouveau `etat: { validation, retenu, motif, explication }` |
| `MiseAJour.perimee` | vrai aussi quand le relevé n'est plus retenu |
| `ConstatAffiche.constatePar` et `.source.id` | peuvent être `null` (compte ni auteur ni responsable) |
| superposition, `elements[].etatOfficielProvenance` | nouveau (`ProvenanceOfficielle` ou `null`) |
| dernier-releve `troncon.etatProvenance`, actifs `OUVRAGE` `etatProvenance` | nouveaux |
| `valider`, corps | nouveau `confirmerEcart?: boolean` et `valeurCouranteConfirmee?: string \| null` : la confirmation ne vaut que pour la valeur officielle vue (renvoyer `valeurCourante` du 409) ; absente ou différente : nouveau 409 avec la valeur courante |
| `valider`, refus | nouveaux 409 `RELEVE_PLUS_RETENU`, `CIBLE_SUPPRIMEE`, `OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION` ; 403 `MODULE_NON_AUTORISE` |
| `vignette` | `null` quand la route des photos la refuserait |
| ordre du dernier relevé | une date future passe après les dates plausibles |
| sync `MiseAJourTerrain` | plus de `CONFLIT` : `REJETE` `MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE` |
| liste | curseur invalide : 400 |
| `POST /api/inspections` | `dateInspection` au-delà de demain : 400 |
