# RoadProgress Intelligence : contrat du Lot 3 IQ (preuves)

Écrit APRÈS le code du lot, AVANT toute fusion ou déploiement. Il liste TOUTE route nouvelle
et tout changement de contrat portés par la branche `feat/roadprogress-iq-lot3-preuves`, avec
leurs droits. Base de départ : `origin/main` `d1ee483` (contrats des Lots 1 et 2 IQ inchangés).
Zéro migration, aucune écriture métier (les seules écritures admises sont les dérivations
techniques des vignettes). Aucun champ financier servi. Cahier v1.1 §2.3, §5.5 (associer une
preuve), §5.6 (photos / vidéos / documents ; lien entre preuve et objet), §5.7 (association
d'une preuve), §8, §11.1 (services médias), §12 (RP-NF-011), §13, §15.2.

## 1. Route nouvelle (GET uniquement, sous `/api/v2/roadprogress`)

### 1.1 GET `/api/v2/roadprogress/projets/:id/medias` (nouvelle)

Index des preuves d'un projet (§8) : UNE seule lecture qui recompose les médias depuis leurs
modules sources -- photos et notes vocales d'observations (module `inspections`), photos de
défauts issus d'observations du chantier (module `inspections`), photos AVANT/PENDANT/APRES
d'ordres de travaux (module `ordres-travaux`), pièces des tronçons liés (modules `documents`
ET `troncons`), photos des ouvrages du projet par la règle métier du tronçon (module
`ouvrages`). MÉTADONNÉES SEULEMENT : le fichier ne passe JAMAIS par ici.

| Paramètre | Type | Effet |
|---|---|---|
| `type` | CSV parmi `PHOTO, AUDIO, PHOTO_OT, DEFAUT, PIECE, OUVRAGE` (défaut : tous) | Seules les sources demandées sont lues. Valeur hors liste : 422. |
| `captureDu`, `captureAu` | dates `YYYY-MM-DD` | Fenêtre sur la date de CAPTURE de chaque source (`capturedA`, `priseLe`). Borne appliquée seule. Un média sans capture n'entre jamais. |
| `deposeDu`, `deposeAu` | dates `YYYY-MM-DD` | Fenêtre sur la date de DÉPÔT (`createdAt`). Les sources sans colonne de dépôt (photos d'OT, photos d'ouvrages) ne sont pas lues du tout sous ce filtre. |
| `statut` | CSV parmi `BROUILLON, PROPOSEE, VALIDEE, REJETEE, CONVERTIE` (observations) et `A_VALIDER, VALIDE, A_CORRIGER, REJETE` (défauts) | État du CONSTAT PORTEUR, dans le vocabulaire de chaque source (§5.7 : jamais réinterprété). Chaque valeur s'applique à la source qui la porte. Valeur hors des deux listes : 422. |
| `ouvrage` | identifiant | Clé métier `ouvrageId` dans le `where` de chaque source porteur (`observations`, `defauts`, `ordres_travaux`) + `id` pour les photos d'ouvrages. Les pièces (aucun lien pièce-ouvrage en base) ne sont pas lues sous ce filtre. |

Réponse : `medias[]` (triés par date d'ancre = capture sinon dépôt, décroissante, sans date en
dernier groupe), chaque item porte :

- `id`, `source` (`OBSERVATION | DEFAUT | ORDRE_TRAVAUX | DOCUMENT | OUVRAGE`), `type`
  (`PHOTO | AUDIO | PHOTO_OT | DEFAUT | PIECE | OUVRAGE`), `fichier`, `moduleSource`,
  `vignette` (colonne `cheminVignette` de la source, toujours null à ce jour : voir §3) ;
- `identite` : `mimeType`, `tailleOctets`, `sha256`, `format` (extension POSÉE par le serveur
  au téléversement) -- `null` quand la source ne porte pas la valeur, jamais devinée ;
- `temps` : `captureLe`, `deposeLe`, `valideLe` -- TROIS dates distinctes ; la validation est
  celle du constat porteur (`observations.valideeA` + `validateur.nomComplet` ; dernière ligne
  de la table commune `validations` (`entityType: "Defaut"`) avec `decideA` + `decidePar`) ;
- `position` : `lat`, `lon`, `precisionM`, `cap`, `source` (texte : « déclarées à la capture
  par l'appareil, aucune vérification du serveur ») ;
- `auteur` : nom exposé PAR LE MODULE SOURCE (agent de l'observation, constatant du défaut) ;
  `null` pour les photos d'OT et d'ouvrages (le module source ne l'expose pas, l'index non plus) ;
- `rattachement` : `typeLien: "CONFIRME"` TOUJOURS (chaque média servi est relié par une clé
  étrangère réelle), `detail` (la chaîne de liens en français), et les identifiants cibles
  (`observationId`, `defautId`, `otId`, `documentId`, `ouvrageId`, `tronconId`) ;
- `etatConstat` : `{ statut, date, decidePar }` ou `null`.

Plus : `comptes` (par source + `total`, dérivés des lectures FILTRÉES : un compte régional ne
compte rien hors de son périmètre), `tronque` (plafonds par source : 300 observations, 300
défauts, 300 photos d'OT, 200 pièces, 200 photos d'ouvrages), `modules` (booléens : `false`
dit « hors de vos modules », jamais compté à zéro), `capacites` (`vignettes`, `video`,
`liensProposes`, chacun avec `disponible` et sa `raison`), `note`.

Droits : `requireAuth` SEULEMENT au niveau de la route (règle du préfixe, Lot 1) ; chaque
source porte le recalcul de SON module dans le handler/service : `perimetreObservations` et
`perimetreDefauts` (affectation + territorial), `filtreRegion` dans le `where` des OT (un OT
sans région reste invisible d'un compte régional), région du tronçon pour les pièces, région
de l'ouvrage pour ses photos. Projet retrouvé avec `filtreRegion`, 404 uniforme. Photos
d'INSPECTIONS HORS INDEX : leur règle d'accès est par inspecteur (`photos.routes.ts`), un
index agrégé révélerait leur existence ; consultables dans leur module. Inscrite dans
`SANS_GARDE_TERRITORIALE` avec cette raison. Test : `roadprogress-preuves.routes.test.ts`.

## 2. Route nouvelle (GET, module Photos)

### 2.1 GET `/api/photos/vignettes/:fichier` (nouvelle)

Dérivation de vignette de l'original `uploads/photos/<fichier>`, écrite dans le dossier
DISTINCT `uploads/photos/vignettes/` avec LE MÊME NOM (recalculable du nom seul, sans base
ni état). LA MÊME CHAÎNE DE DROITS QUE L'ORIGINAL, littéralement : `moduleProprietaire`
rappelée sur le nom de l'original, puis `modulesAutorisesDe` + `moduleAutorise`, 404 uniforme
(inconnu, retiré, hors périmètre, module interdit, note vocale, dérivation impossible).
`Cache-Control: private, no-store`, jamais de dossier statique ni d'URL publique. La première
demande d'une vignette manquante la génère une fois (sharp 0.35.6, version exacte du registre
npm) ; l'original n'est JAMAIS modifié (lecture seule) ; une vignette existante n'est jamais
recalculée ; la dérivation garde LE FORMAT de l'original (jpeg, png ou webp : le type MIME
annoncé par l'extension reste le bon). Reconstitution idempotente :
`npx tsx scripts/regenerer-vignettes.ts`. La colonne
`cheminVignette` reste inutilisée : l'écrire depuis une consultation serait une mutation des
tables métier (règle 3 du dépôt : toute écriture est auditée) sans rien apporter que la
convention de nommage ne dit déjà. Génération en arrière-plan : l'index des preuves (§1.1)
confie les originaux listés à une file séquentielle silencieuse (`planifierVignettes`).
Test : `vignettes.test.ts` (12 tests, sharp réel sur images synthétiques, dossier temporaire).

Dépendance nouvelle : `sharp` `0.35.6` (version exacte, registre npm) dans
`backend/package.json` ; build Docker du backend prouvé localement (rapport du lot, §5).

## 3. Ce que ce lot ne branche pas (décisions documentées)

- **Galerie par section et par activité** : aucun lien média-section ni média-activité en
  base ; aucune règle d'association par intervalle approuvée. Non servi, dit à l'écran.
- **Liens « proposés »** : la table n'existe pas. Tout média servi porte `CONFIRME` ; aucune
  association par proximité n'est calculée (§8.3).
- **Vidéo** : aucune source (téléversements images + notes vocales seulement). L'écran dit
  « non disponible » avec la raison servie par l'API.
- **Filtres auteur et PK du §8.1** : l'auteur n'est pas un filtre (les sources ne portent pas
  une colonne d'auteur unique sur les médias) ; le PK est porté par l'observation, pas par le
  média -- filtrer là-dessus créerait une règle de rattachement non approuvée.
- **Photos d'inspections** : hors index (accès par inspecteur), dit à l'écran.

## 4. Contrat d'adresse de l'Explorer (`/chantiers/evolution`)

AUCUN paramètre nouveau : l'index des preuves vit dans l'onglet `medias` existant
(`?onglet=medias`), ses filtres sont des états de requête locaux (non persistés dans
l'adresse, écart assumé P1 identique aux filtres de la galerie existante).

## 5. SQL brut nouveau (à passer au banc PostGIS)

**Aucun.** Toutes les lectures nouvelles sont des `findMany` Prisma à SELECT nommés.
