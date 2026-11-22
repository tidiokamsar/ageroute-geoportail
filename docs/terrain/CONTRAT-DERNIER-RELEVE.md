# Dernier relevé de terrain et mise à jour d'un tronçon depuis un relevé : contrat de l'API

Lot F1 (backend). Contrat commité AVANT le code : le lot d'interface (carte, fiche tronçon, file de validation) en dépend.
Si le code diverge de ce document, c'est le code qui est faux, sauf mention contraire dans `docs/reports/LOT-F1-RAPPORT.md`.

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
`Troncon.etat`, `Troncon.revetement` et `Ouvrage.etat` ne changent QU'À LA VALIDATION.

Raison : l'API publique (`/api/public/carte/geo`, carte.ageroute.gov.gn/carte), le RCI, le moteur de programmation, les KPI,
les exports et les rapports bailleur lisent les colonnes officielles. Y écrire un constat non validé les contaminerait.
Conséquences :

- le « constaté » est visible immédiatement pour les comptes internes autorisés (module `inspections`, périmètre régional) ;
- il n'est JAMAIS dans l'API publique, ni dans un calcul (RCI, programmation, KPI, export, rapport bailleur) ;
- une valeur n'est JAMAIS déduite : aucune gravité d'observation n'est convertie en état de patrimoine. L'état proposé est
  CHOISI par la personne qui relève, parmi l'énumération existante (`BON`, `MOYEN`, `MAUVAIS`, `CRITIQUE` ; `NON_EVALUE` n'est
  pas une valeur de constat et est refusé) ;
- l'écran carte principal NE DOIT PAS lire `listGeo` (`GET /api/troncons/geo`) pour afficher le constaté : ce contrat reste
  celui de l'API publique et ne change pas. La superposition vient de la route `GET /api/v2/terrain/superposition`.

### 1.2 bis Ce que ce lot NE change PAS

Les inspections (`POST /api/inspections`) gardent leur comportement existant : elles écrivent immédiatement l'état du tronçon ou
de l'ouvrage, avec une provenance `OBSERVED` (`source INSPECTION_TERRAIN`). Ce lot ne le modifie pas. C'est une incohérence
assumée avec la règle ci-dessus, à trancher par la DSI (voir le rapport, section « Décisions pour le DSI »). Une inspection peut
être l'ORIGINE d'une proposition (type de relevé `INSPECTION`).

## 2. Accès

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
- La superposition ne porte ni photo, ni description libre, ni identifiant de mission : seulement la valeur constatée, sa date,
  le nom de l'auteur et la nature du relevé. Elle est donc ouverte à tout compte ayant le module.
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
  (`ecritLe`). Le « dernier » relevé est le plus récent par `constateLe`. Une date postérieure à maintenant + 1 jour est
  signalée (`dateFuture: true`) et classée comme « maintenant » : un téléphone dont l'horloge est fausse ne devient pas
  éternellement le dernier relevé.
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
  `GET /api/photos/:fichier`, qui applique ses propres contrôles d'accès. `null` s'il n'y en a pas.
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
`valeurOfficielle` est la valeur officielle COURANTE (celle des colonnes), pas celle du moment de la proposition.

### 3.3 `MiseAJour`

```json
{
  "id": "uuid",
  "clientOperationId": "uuid",
  "cible": { "type": "TRONCON", "id": "uuid", "code": "GN N0001" },
  "champ": "etat",
  "valeurProposee": "MAUVAIS",
  "valeurOfficielleAvant": "BON",
  "releve": { "type": "OBSERVATION", "id": "uuid" },
  "auteur": { "id": "uuid", "nom": "Agent Exemple" },
  "constateLe": "2026-11-03T08:12:00.000Z",
  "commentaire": "Affaissement sur 40 m",
  "statut": "A_VALIDER",
  "perimee": false,
  "decision": null,
  "creeLe": "2026-11-03T14:41:00.000Z"
}
```

`decision` vaut `null` tant que la proposition est `A_VALIDER`, puis :
`{ "par": { "id", "nom" }, "le": "...", "motif": "...", "valeurOfficielleALaDecision": "BON" }`.
`valeurOfficielleAvant` est la valeur officielle au moment de la PROPOSITION (pour mémoire) ;
`valeurOfficielleALaDecision` est celle que la validation a remplacée.
Le détail (`GET /mises-a-jour/:id`) ajoute `historique` : les événements en ajout seul
(`PROPOSEE`, `VALIDEE`, `REJETEE`) avec acteur, date, statuts avant et après, valeurs, motif.

## 4. Lectures

### 4.1 `GET /api/v2/terrain/troncons/:id/dernier-releve`

Réponse 200 :

```json
{
  "genereLe": "2026-11-05T09:00:00.000Z",
  "troncon": { "id": "uuid", "code": "GN N0001", "nom": "RN1", "regionId": 3, "etatOfficiel": "BON", "revetementOfficiel": "BITUME", "dateDerniereEvaluation": null },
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
7. une valeur officielle constatée à la même date ou plus tard existe : 409 `OFFICIEL_PLUS_RECENT` ;
8. ce relevé a déjà une proposition non rejetée sur ce champ : 409 `DEJA_PROPOSEE` (avec `miseAJourId`).

**Idempotence.** `clientOperationId` est unique. Le renvoi (réponse perdue en zone blanche) rend la proposition déjà créée,
statut 200 (201 à la création), sans doublon. Même clé avec un contenu différent : 409 `CLE_REUTILISEE`. Clé d'un autre
compte : 409 `OPERATION_NON_AUTORISEE`.

Effets : une ligne `mises_a_jour_terrain` (`A_VALIDER`), une ligne d'historique `PROPOSEE`, une ligne d'audit (`CREATE`,
`MiseAJourTerrain`), dans UNE transaction. **Aucune colonne officielle n'est écrite.**

### 5.2 `POST /api/v2/terrain/mises-a-jour/:id/valider`

Corps : `{ "commentaire": "facultatif" }`. Réservé ADMIN et GESTIONNAIRE du périmètre.

Refus (`code` et `motif` identiques à ceux de `/v2/observations/:id/validate`) :

| Statut | `code` | Cas |
|---|---|---|
| 403 | `ROLE_INSUFFISANT` | ni ADMIN ni GESTIONNAIRE (garde de route) |
| 403 | `AUTO_VALIDATION` | le compte est l'auteur de la proposition OU l'auteur du relevé d'origine |
| 403 | `HORS_DELEGATION` | un validateur est désigné pour ce domaine et ce n'est pas le compte |
| 404 | `INTROUVABLE` | inconnue ou hors périmètre |
| 409 | `TRANSITION_INTERDITE` | la proposition n'est plus `A_VALIDER` |
| 409 | `MISE_A_JOUR_PLUS_RECENTE_VALIDEE` | une mise à jour validée du même champ a un constat de même date ou plus récent |
| 409 | `OFFICIEL_PLUS_RECENT` | la valeur officielle porte un constat de même date ou plus récent (une inspection par exemple) |
| 409 | `DECISION_CONCURRENTE` | un autre responsable a tranché pendant la décision |

Les deux 409 « plus récent » portent une explication (`explication`) et la mise à jour ou la date en cause : la plus ancienne
ne se valide JAMAIS silencieusement, et elle n'écrase jamais une valeur plus récente. Elle peut être rejetée avec un motif.

**À la validation SEULEMENT**, dans la MÊME transaction que le changement de statut :

1. écriture de la colonne officielle (`troncons.etat`, `troncons.revetement` ou `ouvrages.etat`) ; pour l'état d'un tronçon,
   `dateDerniereEvaluation` prend le maximum entre sa valeur et la date du constat (comme une inspection) ;
2. une ligne `valeurs_qualite` `OBSERVED` : source `RELEVE_TERRAIN_VALIDE`, méthode `RELEVE_TERRAIN`, `observedAt` = date du
   constat, `observedById` = auteur du relevé, confiance `HIGH`, note citant le relevé d'origine et l'identifiant du validateur ;
3. le statut `VALIDE`, la décision (qui, quand, motif) et la valeur officielle remplacée ;
4. une ligne d'historique `VALIDEE` ;
5. l'audit : `VALIDATE` sur `MiseAJourTerrain`, et `UPDATE` sur la cible avec `before` et `after` de la colonne.

Réponse 200 : la `MiseAJour` avec `officiel: { "champ", "avant", "apres" }`.

### 5.3 `POST /api/v2/terrain/mises-a-jour/:id/rejeter`

Corps : `{ "motif": "obligatoire" }`. Mêmes refus que la validation (sans les deux 409 « plus récent »), plus 422
`COMMENTAIRE_REQUIS` si le motif est vide. Effets : statut `REJETE`, décision, historique `REJETEE`, audit `REJECT`.
**Aucune colonne officielle n'est touchée ni rétablie : elle n'avait pas changé.** L'affichage retombe sur la proposition
suivante (si elle existe) ou sur la valeur officielle. Rien n'est effacé : la ligne reste, avec son motif.

### 5.4 `GET /api/v2/terrain/mises-a-jour`

Paramètres : `statut` (`A_VALIDER`, `VALIDE`, `REJETE`), `cibleType`, `cibleId` (avec `cibleType`), `regionId`, `limite`
(1 à 100, défaut 25), `curseur`. Ordre : plus récente d'abord. Réponse : `{ "items": [MiseAJour], "suivant": "..." | null }`.
`perimee` est calculé à la lecture.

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
- rejeu de la même opération : `REJOUEE`, aucun doublon ; même `entityId` sous une opération neuve : `CONFLIT`
  (`DEJA_EXISTANTE`), les deux versions conservées comme pour les observations ;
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
