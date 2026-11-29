# Lot F2 : « dernier relevé de terrain » sur la carte (interface)

Branche `feat/dernier-releve-terrain-ui`, partie de `feat/dernier-releve-terrain` (e3835b3), puis fusionnée avec sa version corrigée (640f4be). Rien n'est poussé. Ce lot ne modifie aucun fichier du backend (les changements backend de la branche viennent de la fusion).

## 1. En une page

- Le relevé de terrain apparaît sur la carte principale (épingles, traces, marquage « constaté, non validé »), dans la fiche du tronçon et dans un écran de validation.
- La validation par une autre personne rend la proposition officielle ; le rejet retire le constat. Une PROPOSITION n'écrit une colonne officielle qu'à la validation. Les INSPECTIONS, elles, écrivent toujours directement l'état officiel (décision du DSI en attente) : l'interface ne laisse pas croire le contraire.
- Tout est prouvé sous jsdom avec une API simulée. **Rien n'a été essayé dans un navigateur réel ni contre le backend réel** (voir section 7).

## 2. Écrans livrés

| Écran | Fichiers |
|---|---|
| Rubrique « Relevés terrain » du panneau des couches : interrupteur, période 7 / 30 / 90 jours, substitution, états zoom / chargement / erreur / vide / hors ligne, liste clavier des relevés | `pages/geoportail/PanneauReleves.tsx` |
| Couche des épingles et des traces : emprise, zoom 8 au moins, curseur (3 pages de 200), annulation au déplacement, un trou de trace jamais relié | `pages/geoportail/ReleveTerrainLayer.tsx`, `symbolesReleves.ts` |
| Superposition « constaté » : liseré violet large, pastille texte, anneau piqué pour un ouvrage, trait de l'état constaté quand la substitution est active | `pages/geoportail/SuperpositionConstateLayer.tsx` |
| Légende étendue | `pages/geoportail/LegendeEtat.tsx` |
| Volet d'un relevé (panneau à droite, feuille en bas sur téléphone) : auteur, date de constat, source, statut, photos, rattachement, « Voir le tronçon » | `pages/geoportail/VoletReleveTerrain.tsx` |
| Bloc « Dernier relevé » (fiche 360 et panneau de la carte) : relevé du tronçon, relevé de chaque actif, officiel et constaté côte à côte, historique | `components/terrain/BlocDernierReleve.tsx` |
| Proposition de mise à jour (rien de présélectionné, justification, idempotence, hors ligne) | `components/terrain/ProposerMiseAJourDialog.tsx`, `lib/propositionTerrain.ts` |
| Propositions restées sur l'appareil (attente, refus) et quarantaine pour droits | `components/terrain/PropositionsLocales.tsx`, `components/session/PanneauRefusDroits.tsx` |
| Écran « Mises à jour à valider » (`/inspections/mises-a-jour`, menu Inspections, ADMIN et GESTIONNAIRE) | `pages/MisesAJourTerrainPage.tsx` |
| File d'envoi : cinquième file `MiseAJourTerrain` | `lib/offlineDb.ts`, `lib/offlineSync.ts` |

## 3. Règles respectées, et comment

- Le constaté vient de `/v2/terrain/superposition` ; `/troncons/geo` est lue sans paramètre de terrain (test statique et test de page).
- `etatDeclare` et `constateNonValide` ne sont mêlés dans aucune ligne (test statique sur 11 fichiers).
- Aucune gravité convertie en état ; aucun état présélectionné ; `NON_EVALUE` non proposable.
- L'écran public (`/carte`, `/embed/carte`) n'importe aucun fichier de terrain : test qui parcourt toute la fermeture d'imports, avec contre-épreuve sur la carte interne.
- Aucune donnée de terrain en localStorage, sessionStorage ou dans l'adresse. La file hors ligne est la base IndexedDB chiffrée existante.
- Photos lues avec le jeton, en URL `blob:` libérée au démontage.

## 4. Arbitrages pris par ce lot, à confirmer

1. La substitution « état constaté à la place de l'état officiel » est **active par défaut** (consigne).
2. La **couche elle-même est aussi active par défaut** pour les comptes qui ont le module `inspections` : chaque ouverture de la carte appelle `/v2/terrain/superposition`, et `/v2/terrain/carte` dès le zoom 8. La consigne ne tranchait pas ce point.
3. La couche est masquée en mode « un seul élément » (lien « Carte » ou résultat de recherche), comme les autres couches annexes.
4. Une proposition exige une justification à l'écran (le serveur la tient pour facultative).
5. Un relevé « à corriger » n'ouvre pas de proposition à l'écran.
6. Un relevé qui porte un ouvrage ne propose que la mise à jour de **l'ouvrage** : le serveur refuse (422) le tronçon pour ce relevé.
7. Curseur temporel actif : la superposition d'aujourd'hui n'est pas dessinée (ni substitution), et le panneau le dit.
8. Les dialogues ouverts depuis la fiche ou le volet passent au-dessus d'eux : `Modal` et `DialogContent` gagnent une option `surPanneau` (les autres dialogues sont inchangés).

## 5. Tests et chiffres

Sur le code final (commit 3e99057, après la fusion du contrat corrigé), le 29/11/2026. Seule retouche ensuite : la ponctuation de deux commentaires, après laquelle `tsc` et les 205 tests des fichiers concernés sont repassés.

| Contrôle | Résultat |
|---|---|
| `npx tsc --noEmit -p .` (frontend) | 0 erreur |
| Suite frontend complète (`vitest run --maxWorkers=4`) | **261 fichiers, 5641 tests passés, 1 ignoré, 0 échec** (1081 s), aucune erreur non capturée |
| Test ignoré | dans `lib/roulageHote.debit.test.ts`, fichier non modifié par ce lot |
| Tests du lot | 17 fichiers nouveaux, 329 tests, plus des cas ajoutés ou adaptés dans les tests de la file hors ligne |
| `npm run build` | réussi (49,8 s). Avertissement « paquet de plus de 500 ko » sur `GeoportailPage` (712 ko, 211 ko compressé) : la part de ce lot n'a pas été mesurée |
| Paquets publics produits (`PublicCartePage`, `EmbedCartePage`) | aucune occurrence de `v2/terrain` |
| axe | sans violation sur le panneau, la légende, le volet, la photo en grand, le bloc de la fiche, le dialogue de proposition, la liste des propositions locales, l'écran de validation (zones de décision et d'écart comprises) et le formulaire d'inspection ; contraste exclu (voir section 7) |

**Tests sensibles au temps sous charge.** Pendant des passages antérieurs, avec 7 processus et moins de 500 Mo de mémoire libre (d'autres sessions sur le poste), 7 tests de 5 fichiers que ce lot ne modifie pas ont échoué : `lib/roulageHote.journal.test.ts` (2), `pages/ImportsPage.test.tsx` (1), `pages/ProjetVoirieConflits.test.tsx` (1), `pages/TeledetectionPage.test.tsx` (1), `components/decision/onglets/OngletCarte.test.tsx` (2). Relancés seuls : 216 tests sur 216 passés. Ils passent aussi dans la suite complète finale. Ces passages antérieurs ont été interrompus avant la fin et ne sont pas des résultats complets.

## 6. Preuves par mutation

Chaque mutation retire une garde ou casse une règle, lance le test qui la défend, puis le script restaure le fichier par git (restauration dans un `trap`, refus de démarrer sur un arbre sale, `git status` vérifié après chacune : 20 fois propre). Aucune n'a été commitée. Passage sur le code final (commit 3e99057). En cours de lot, une mutation a été vue appliquée dans l'arbre alors qu'un script tournait encore ; le script l'a restaurée, l'arbre et les gardes de `HEAD` ont été vérifiés, et les passages suivants refusent de démarrer sur un arbre sale.

| Mutation | Résultat |
|---|---|
| M1 l'auteur d'une proposition peut la trancher | 1 échec sur 41 |
| M2 rejet possible sans motif | 1 sur 41 |
| M3 « Proposer » offert sans droit (volet) | 2 sur 24 |
| M4 « Proposer » offert sans droit (fiche) | **0 échec : mutant équivalent** (voir ci-dessous) |
| M5 bloc « Dernier relevé » affiché à tout rôle | 2 sur 35 |
| M6 état présélectionné | 3 sur 25 |
| M7 validation sans rafraîchir l'état officiel de la carte | 1 sur 41 |
| M8 l'écran public importe du terrain | 1 sur 55 |
| M9 la carte passe le constaté à `/troncons/geo` | 1 sur 9 |
| M10 `etatDeclare` et `constateNonValide` fusionnés | 2 sur 55 |
| M11 superposition sans contrôle du module | 1 sur 9 |
| M12 `NON_EVALUE` proposable | 1 sur 62 |
| M13 relevé écarté encore validable | 1 sur 41 |
| M14 requête non annulable au déplacement de la carte | 1 sur 13 |
| M15 trace reliée à travers un trou | 2 sur 10 |
| M16 « Valider » sans le module de la cible | 2 sur 41 |
| M17 écart renvoyable sans cocher la confirmation | 1 sur 41 |
| M18 `confirmerEcart` envoyé de lui-même | 1 sur 9 |
| M19 mention de provenance perdue sans phrase du serveur | 1 sur 62 |
| M20 case de confirmation reprise d'un refus précédent | 1 sur 41 |

M4 ne peut pas échouer : le bloc rend `null` pour un compte qui ne lit pas les relevés, et lire et proposer sont aujourd'hui le même ensemble de rôles. La garde effective de la fiche est celle de M5.

## 7. Ce qui manque et ce qui n'est pas prouvé

- Aucun essai dans un navigateur : rendu Leaflet, ordre des volets (le liseré passe-t-il bien sous le trait), recouvrement des pastilles, tactile sur téléphone, lecteur d'écran. Les tests de carte simulent `react-leaflet`.
- Aucun essai contre le backend réel : les réponses sont celles du contrat, simulées.
- Contraste : axe ne le calcule pas sous jsdom. Le test statique du dépôt (classes Tailwind) passe. Les couleurs de carte posées en dur ont été calculées à part : violet 7,10:1, observation 5,47:1, défaut 7,90:1, trace 4,95:1, liseré à 70 % d'opacité 3,41 à 3,82:1 selon le fond. Les tuiles (satellite surtout) ne sont pas mesurées.
- Épingles non regroupées (600 au plus par vue).
- L'épingle ne dit pas si un relevé porte un **chantier** : le serveur refuse alors la mise à jour du tronçon (422), avec une phrase qui parle de rattachement.
- La superposition suit la couche « tronçons » et ses filtres : un tronçon filtré n'est pas marqué.
- **À vérifier sur un vrai écran** : l'ordre des volets de carte et l'empilement des dialogues sont corrigés d'après la lecture du code (fiche en `z-[900]`, dialogues en `z-50`), pas d'après un rendu. La confirmation de fermeture de la fiche existante garde `z-50` : sans doute masquée par la fiche sur téléphone, non modifiée ici.
- Une PROPOSITION en attente d'envoi, refusée ou en quarantaine ne se voit que dans la rubrique « Relevés terrain » de la carte (et dans le compteur de synchronisation).
- Les listes d'actifs, d'historique et de validation se paginent à la demande (« Voir la suite »).
- La superposition est chargée sans emprise (nationale, ou région filtrée), jusqu'à 10 pages de 500.
- Pas de test de bout en bout (Docker et base partagés).

## 8. Déploiement : point à lire avant de livrer

La base locale du téléphone passe de la **version 5 à la version 6** (nouveau magasin `pending_mises_a_jour`). La migration est additive et testée depuis les versions 1 à 5. En revanche, **un retour arrière du frontend vers une version antérieure ne pourra plus ouvrir la base** d'un appareil déjà passé en 6 (IndexedDB refuse une version inférieure) : les saisies en attente seraient inaccessibles jusqu'au redéploiement. Faire remonter les files avant tout retour arrière, ou ne revenir qu'à une version qui déclare la version 6.

## 9. Écarts de contrat constatés

1. `ReleveResume` et les épingles ne rendent que la **première photo**. Les autres sont lues par les routes existantes (`/v2/observations/:id`, `/v2/defauts/:id`, `/inspections/:id`), hors contrat F1.
2. Les épingles n'ont ni `source` ni `misesAJour` : la source est déduite de la nature.
3. `MiseAJour` ne porte pas **l'auteur du relevé d'origine**. L'écran ne peut masquer « Valider » que pour l'auteur de la proposition ; pour l'auteur du relevé il avertit (observation, inspection, pas défaut) et le serveur refuse (403 expliqué).
4. `MiseAJour` ne porte pas la **valeur officielle courante** : l'écran de validation montre la valeur lors de la proposition.
5. Aucune route ne rend un relevé par identifiant (voir 1 et 3) ; une portion n'a ni photo ni texte à montrer.
6. La superposition n'a pas de géométrie : un tronçon absent de `/troncons/geo` (voirie promue) ne se dessine pas ; il est compté « ne peut pas être dessiné ».
7. L'INSPECTEUR ne reçoit que ses propres propositions : son historique de fiche est partiel, sans que la réponse le dise.

## 10. Contrat corrigé après la revue du backend (fusionné : fc44415, backend 640f4be)

La branche `feat/dernier-releve-terrain` est fusionnée dans celle-ci. Les onze points, tels que l'interface les traite (un test au moins par changement visible) :

| Point | À l'écran |
|---|---|
| 1. `releve.etat` | explication du serveur (sinon phrase du motif) dans la validation et l'historique |
| 2. `perimee` si relevé non retenu | « Valider » retiré ; pas le message « valeur plus récente » ; « Non affichée sur la carte » |
| 3. `constatePar`, `source.id` nuls | aucun nom, aucun identifiant inventé |
| 4. provenance de l'état officiel | note « Écrit directement par une inspection, non validé par un tiers » dès que `valideParUnTiers` est faux |
| 5. `confirmerEcart` | envoyé seulement après la case cochée |
| 6. 409 et 403 nouveaux | phrases en français ; pour l'écart, les deux valeurs, une case à cocher et un bouton distinct ; sans le module `troncons` ou `ouvrages`, « Valider » n'est pas proposé, « Rejeter » reste |
| 7. vignette nulle avec photos | « n photos, non consultables avec votre compte » ; aucune photo demandée |
| 8. date future | note corrigée : les relevés aux dates plausibles passent avant |
| 9. relevé non retenu | la proposition n'est plus dite « constatée » dans le volet, l'historique ni la validation |
| 10. sync | plus de conflit pour ce type ; `DEJA_EXISTANTE` : message clair, aucune relance |
| 11. curseur invalide, caractère nul | phrase générique du 400, valable en lecture comme en saisie |

Inspections : les deux saisies annoncent que la date ne peut pas dépasser demain (champ borné et consigne reliée). Aucune phrase de l'interface ne dit que le public ne voit pas d'état non validé (test statique) ; la rubrique des couches dit qu'une inspection écrit directement l'état officiel.

Limites propres à ces points :
- La confirmation d'écart porte sur les valeurs AFFICHÉES au moment du refus. Si la valeur officielle change encore entre la case cochée et l'envoi, le serveur écrase : le client ne peut pas s'en protéger (il faudrait que `confirmerEcart` porte la valeur confirmée).
- Le droit « module de la cible » est lu sur la session ; s'il a changé depuis la connexion, le serveur refuse et la phrase l'explique.
- La provenance n'est rendue par la superposition que pour les cibles qui portent déjà un constat (contrat) : un état écrit par une inspection sans constat en attente n'est pas signalé sur la carte, seulement dans la fiche du tronçon.
- Une inspection datée au-delà de demain saisie hors ligne n'est pas bloquée à la saisie (borne du sélecteur et consigne seulement) : le serveur la refuse à la synchronisation.

## 11. Fichiers existants modifiés en dehors de l'interface neuve

- Tests de la file hors ligne : la fabrique qui simule `offlineDb` déclare la cinquième file (7 fichiers) ; les attentes de schéma passent à la version 6 (2 fichiers).
- `PanneauRefusDroits` sait lire la cinquième file, seulement quand la page le demande.

## 12. Scénarios de bout en bout proposés (Playwright, non écrits)

**Scénario A : relevé, constat, validation par une autre personne.**
Comptes d'amorçage : un INSPECTEUR et un GESTIONNAIRE de la même région (le gestionnaire avec les modules `inspections` ET `troncons`, plus un second sans `troncons`), une observation rattachée à un tronçon « BON ».
1. L'inspecteur ouvre `/geoportail`, zoome sur le tronçon ; l'épingle « O » est atteignable au clavier ; Entrée ouvre le volet avec auteur, date de constat, photo.
2. « Proposer une mise à jour du tronçon » : aucun état coché ; il choisit « Mauvais », justifie, envoie. La pastille « Constaté, non validé » apparaît ; le survol dit « État officiel : Bon ; ... Mauvais (non validé) » ; `/api/troncons/geo` rend toujours « BON ».
3. L'inspecteur n'a pas d'entrée « Mises à jour à valider ». Le gestionnaire ouvre `/inspections/mises-a-jour`, voit la photo, « Trancher », « Valider ».
4. De retour sur la carte, la pastille a disparu et le tronçon est « Mauvais » dans l'officiel. `/carte` (public) ne fait aucune requête `/v2/terrain`.

**Scénario B : hors ligne, envoi différé, rejet.**
1. L'inspecteur ouvre le volet d'un relevé, passe hors ligne (`context.setOffline(true)`), propose « Critique » : « enregistrée sur cet appareil » ; la liste « Propositions sur cet appareil » la montre.
2. Retour du réseau : la liste se vide, la proposition apparaît chez le gestionnaire, une seule fois (rejouer la synchronisation n'en crée pas deux).
3. Le gestionnaire tente « Rejeter » sans motif (refusé), puis avec motif. La carte revient à l'état précédent ; l'historique de la fiche montre « Rejetée par ... : motif ».
4. Variante : le gestionnaire auteur d'une proposition ne voit pas « Trancher » sur la sienne ; le gestionnaire sans module `troncons` ne voit pas « Valider » mais peut rejeter.
5. Variante : modifier l'état officiel en base entre la proposition et la validation ; « Valider » montre les deux valeurs et n'écrit qu'après la case cochée.

## 13. Commits

`bd5e070`, `b7c11a9`, `70fc68b`, `200ba88`, `5fbf5f4`, `cbf2f73`, `11b6818`, `f722474`, `f11c645`, `fc44415` (fusion), `3e99057`, puis le commit de ce rapport (avec la retouche de deux commentaires).
