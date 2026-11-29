# Lot F2 : « dernier relevé de terrain » sur la carte (interface)

Branche `feat/dernier-releve-terrain-ui`, partie de `feat/dernier-releve-terrain` (e3835b3), puis fusionnée avec sa version corrigée (640f4be). Rien n'est poussé. Ce lot ne modifie aucun fichier du backend (les changements backend de la branche viennent des fusions). Mis à jour après la revue indépendante (`REVUE-LOT-F2.md`, tête 2e723fe, « fusionnable après corrections ») : voir la section 13.

## 1. En une page

- Le relevé de terrain apparaît sur la carte principale (épingles, traces, marquage « constaté, non validé »), dans la fiche du tronçon et dans un écran de validation.
- La validation par une autre personne rend la proposition officielle ; le rejet retire le constat. Une PROPOSITION n'écrit une colonne officielle qu'à la validation. Les INSPECTIONS, elles, écrivent toujours directement l'état officiel (décision du DSI en attente) : l'interface ne laisse pas croire le contraire.
- Les sept constats majeurs de la revue et les mineurs corrigeables sont traités (section 13).
- Tout est prouvé sous jsdom avec une API simulée. **Rien n'a été essayé dans un navigateur réel ni contre le backend réel** (voir section 7).

## 2. Écrans livrés

| Écran | Fichiers |
|---|---|
| Rubrique « Relevés terrain » du panneau des couches : interrupteur, période 7 / 30 / 90 jours, substitution, états zoom / chargement / erreur / vide / hors ligne, listes clavier paginées des relevés et des constats | `pages/geoportail/PanneauReleves.tsx` |
| Couche des épingles et des traces : emprise, zoom 8 au moins, curseur (3 pages de 200), annulation au déplacement, un trou de trace jamais relié | `pages/geoportail/ReleveTerrainLayer.tsx`, `symbolesReleves.ts` |
| Superposition « constaté » : liseré violet large, pastille texte, anneau piqué pour un ouvrage, trait de l'état constaté quand la substitution est active | `pages/geoportail/SuperpositionConstateLayer.tsx` |
| Légende étendue | `pages/geoportail/LegendeEtat.tsx` |
| Volet d'un relevé (panneau à droite, feuille en bas sur téléphone) : auteur, date de constat, source, statut, photos, rattachement, « Voir le tronçon » | `pages/geoportail/VoletReleveTerrain.tsx` |
| Bloc « Dernier relevé » (fiche 360 et panneau de la carte) : relevé du tronçon, relevé de chaque actif, officiel et constaté côte à côte, historique | `components/terrain/BlocDernierReleve.tsx` |
| Proposition de mise à jour (rien de présélectionné, justification, idempotence, hors ligne) | `components/terrain/ProposerMiseAJourDialog.tsx`, `lib/propositionTerrain.ts` |
| Propositions restées sur l'appareil (attente, refus) et quarantaine pour droits | `components/terrain/PropositionsLocales.tsx`, `components/session/PanneauRefusDroits.tsx` |
| Écran « Mises à jour à valider » (`/inspections/mises-a-jour`, menu Inspections, ADMIN et GESTIONNAIRE) | `pages/MisesAJourTerrainPage.tsx` |
| File d'envoi : cinquième file `MiseAJourTerrain`, dans une base IndexedDB séparée | `lib/offlineDb.ts`, `lib/offlineSync.ts`, `session/compteLocal.ts`, `lib/effacementLocal.ts` |
| Activation clavier des épingles et pastilles | `pages/geoportail/activationMarqueur.ts` |

## 3. Règles respectées, et comment

- Le constaté vient de `/v2/terrain/superposition` ; `/troncons/geo` est lue sans paramètre de terrain (test statique et test de page).
- `etatDeclare` et `constateNonValide` ne sont mêlés dans aucune ligne (test statique sur 11 fichiers).
- Aucune gravité convertie en état ; aucun état présélectionné ; `NON_EVALUE` non proposable.
- L'écran public (`/carte`, `/embed/carte`) n'importe aucun fichier de terrain : test qui parcourt toute la fermeture d'imports, avec contre-épreuve sur la carte interne.
- Aucune donnée de terrain en localStorage, sessionStorage ou dans l'adresse. La file hors ligne des propositions est une base IndexedDB chiffrée propre au compte (`bdri-maj-<empreinte>`), effacée avec lui.
- Un export PNG ou PDF de la carte, comme l'impression d'une fiche, ne contient ni proposition en attente de validation ni relevé de terrain. L'état officiel y figure tel quel, y compris quand une inspection l'a écrit sans validation d'un tiers.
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

Sur le code final (commit 826e13d, après les corrections de la revue), le 29/11/2026.

| Contrôle | Résultat |
|---|---|
| `npx tsc --noEmit -p .` (frontend) | 0 erreur |
| Suite frontend complète (`vitest run --minWorkers=1 --maxWorkers=3`) | **265 fichiers, 5697 tests passés, 1 ignoré, 0 échec** (1109 s), aucune erreur non capturée |
| Test ignoré | dans `lib/roulageHote.debit.test.ts`, fichier non modifié par ce lot |
| Tests du lot | 21 fichiers nouveaux, 375 tests, plus des cas ajoutés ou adaptés dans des tests existants |
| `npm run build` | réussi (41,7 s). Avertissement « paquet de plus de 500 ko » sur `GeoportailPage` (718 ko, 213 ko compressé) : la part de ce lot n'a pas été mesurée |
| Paquets publics produits (`PublicCartePage`, `EmbedCartePage`) | aucune occurrence de `v2/terrain` |
| axe | sans violation sur le panneau (listes des relevés et des constats comprises), la légende, le volet, la photo en grand, le bloc et la fiche, le dialogue de proposition, la liste des propositions locales (boutons compris), l'écran de validation (zones de décision et d'écart comprises) et le formulaire d'inspection ; contraste exclu (voir section 7) |

**Tests sensibles au temps sous charge.** Rien n'a échoué dans ce dernier passage. Pendant des passages antérieurs sur un poste saturé, 7 tests de 5 fichiers que ce lot ne modifie pas avaient échoué (`lib/roulageHote.journal.test.ts`, `pages/ImportsPage.test.tsx`, `pages/ProjetVoirieConflits.test.tsx`, `pages/TeledetectionPage.test.tsx`, `components/decision/onglets/OngletCarte.test.tsx`) ; relancés seuls, 216 sur 216 passaient.

## 6. Preuves par mutation

Chaque mutation retire une garde ou casse une règle, lance le test qui la défend, puis le script restaure le fichier par git (restauration dans un `trap`, refus de démarrer sur un arbre sale, `git status` vérifié après chacune : 20 fois propre). Aucune n'a été commitée. Passage rejoué sur le code final (commit 826e13d), après les corrections de la revue. En cours de lot, une mutation a été vue appliquée dans l'arbre alors qu'un script tournait encore ; le script l'a restaurée, l'arbre et les gardes de `HEAD` ont été vérifiés, et les passages suivants refusent de démarrer sur un arbre sale.

| Mutation | Résultat |
|---|---|
| M1 l'auteur d'une proposition peut la trancher | 1 échec sur 50 |
| M2 rejet possible sans motif | 1 échec sur 50 |
| M3 « Proposer » offert sans droit (volet) | 2 échecs sur 24 |
| M4 « Proposer » offert sans droit (fiche) | **0 échec : mutant équivalent** (voir ci-dessous) |
| M5 bloc « Dernier relevé » affiché à tout rôle | 2 échecs sur 37 |
| M6 état présélectionné | 3 échecs sur 27 |
| M7 validation sans rafraîchir l'état officiel de la carte | 1 échec sur 50 |
| M8 l'écran public importe du terrain | 1 échec sur 55 |
| M9 la carte passe le constaté à `/troncons/geo` | 1 échec sur 9 |
| M10 `etatDeclare` et `constateNonValide` fusionnés | 2 échecs sur 55 |
| M11 superposition sans contrôle du module | 1 échec sur 9 |
| M12 `NON_EVALUE` proposable | 1 échec sur 62 |
| M13 relevé écarté encore validable | 1 échec sur 50 |
| M14 requête non annulable au déplacement de la carte | 1 échec sur 13 |
| M15 trace reliée à travers un trou | 2 échecs sur 10 |
| M16 « Valider » sans le module de la cible | 2 échecs sur 50 |
| M17 écart renvoyable sans cocher la confirmation | 1 échec sur 50 |
| M18 `confirmerEcart` envoyé de lui-même | 1 échec sur 9 |
| M19 mention de provenance perdue sans phrase du serveur | 1 échec sur 62 |
| M20 case de confirmation reprise d'un refus précédent | 1 échec sur 50 |

(Les numéros M1 à M20 de ce tableau sont ceux des mutations, pas ceux de la revue.) M4 ne peut pas échouer : le bloc rend `null` pour un compte qui ne lit pas les relevés, et lire et proposer sont aujourd'hui le même ensemble de rôles. La garde effective de la fiche est celle de M5.

Mutations ajoutées pour les corrections de la revue (même discipline, 12 fois l'arbre propre ensuite) :

| Mutation | Résultat |
|---|---|
| C1 (M1) changement de la valeur officielle non signalé | 1 échec sur 50 |
| C2 (M2) export sans masquer la superposition | 2 échecs sur 7 |
| C3 (M3) Espace n'active plus | 2 échecs sur 2 |
| C4 (M3) liste de nouveau limitée à une page | 2 échecs sur 24 |
| C5 (M4) propositions remises dans la base principale | 2 échecs sur 2 |
| C6 (M5) refus retentable de nouveau compté | 1 échec sur 14 |
| C7 (M5) retrait sans garde de situation | 1 échec sur 14 |
| C8 (M6) auteur du relevé ignoré | 4 échecs sur 50 |
| C9 (M6) décision proposée pendant la vérification | 1 échec sur 50 |
| C10 (M7) une décision de corridor prouverait un constat | 1 échec sur 18 |
| C11 (M7) constat du tronçon non passé à la fiche | 2 échecs sur 7 |
| C12 (m1) relevé à corriger proposable | 1 échec sur 37 |

## 7. Ce qui manque et ce qui n'est pas prouvé

- Aucun essai dans un navigateur : rendu Leaflet, ordre des volets (le liseré passe-t-il bien sous le trait), recouvrement des pastilles, tactile sur téléphone, lecteur d'écran. Les tests de carte simulent `react-leaflet`, sauf deux : celui du clavier (`clavierMarqueurs.test.tsx`), où tout est réel (seule la détection du SVG et la taille du conteneur sont fournies à jsdom), et celui de la page d'export, qui garde la vraie carte et les vrais marqueurs mais simule les tracés.
- Aucun essai contre le backend réel : les réponses sont celles du contrat, simulées.
- Contraste : axe ne le calcule pas sous jsdom. Le test statique du dépôt (classes Tailwind) passe. Les couleurs de carte posées en dur ont été calculées à part : violet 7,10:1, observation 5,47:1, défaut 7,90:1, trace 4,95:1, liseré à 70 % d'opacité 3,41 à 3,82:1 selon le fond. Les tuiles (satellite surtout) ne sont pas mesurées.
- Épingles non regroupées (600 au plus par vue).
- L'épingle ne dit pas si un relevé porte un **chantier** : le serveur refuse alors la mise à jour du tronçon (422), avec une phrase qui parle de rattachement.
- La superposition suit la couche « tronçons » et ses filtres : un tronçon filtré n'est pas marqué.
- **À vérifier sur un vrai écran** : l'ordre des volets de carte et l'empilement des dialogues sont corrigés d'après la lecture du code (fiche en `z-[900]`, dialogues en `z-50`), pas d'après un rendu. La confirmation de fermeture de la fiche existante garde `z-50` : sans doute masquée par la fiche sur téléphone, non modifiée ici.
- Une PROPOSITION en attente d'envoi, refusée ou en quarantaine ne se voit que dans le panneau des couches de la carte (et dans le compteur de synchronisation), y compris pour un compte qui a perdu le droit de lire les relevés.
- Les listes d'actifs, d'historique et de validation se paginent à la demande (« Voir la suite »).
- La superposition est chargée sans emprise (nationale, ou région filtrée), jusqu'à 10 pages de 500.
- Pas de test de bout en bout (Docker et base partagés).

## 8. Déploiement et retour arrière

La base locale du compte **reste en version 5**, inchangée. Les propositions de mise à jour vivent dans une base séparée (`bdri-maj-<empreinte>`, version 1), créée au premier usage et effacée avec le compte (déconnexion avec effacement). Un test (`lib/offlineDb.misesAJour.retour.test.ts`, vu en échec avec `VersionError` avant correction) rouvre la base principale en version 5 après usage du nouveau code et vérifie que les autres saisies sont intactes.

Après un retour arrière du frontend, l'ancienne version ignore la base `bdri-maj-*` : elle n'envoie pas les propositions en attente et ne les efface pas ; elles repartent au redéploiement. Si l'ancienne version efface entre temps le coffre du compte, ces propositions deviennent illisibles (chiffrées avec ses clés) et la base reste orpheline sur l'appareil.

## 9. Écarts de contrat constatés

1. `ReleveResume` et les épingles ne rendent que la **première photo**. Les autres sont lues par les routes existantes (`/v2/observations/:id`, `/v2/defauts/:id`, `/inspections/:id`), hors contrat F1.
2. Les épingles n'ont ni `source` ni `misesAJour` : la source est déduite de la nature.
3. `MiseAJour` ne porte pas l'auteur du relevé d'origine. L'écran le lit avec le relevé (`agentId`, `inspecteurId`, `constateParId` pour un défaut), à l'ouverture de la décision ou du relevé : avant cette lecture, « Trancher » reste affiché même à l'auteur du relevé. Pour une portion de roulage, il n'est pas connu de l'écran : le serveur refuse (403 expliqué). Un champ `releve.auteurId` permettrait de masquer dès la liste.
4. Corrigé (la première version de ce rapport était fausse) : le serveur rend `MiseAJour.valeurOfficielleCourante`. L'écran la montre à côté de la valeur du moment de la proposition et de la valeur proposée ; le contrat 3.3 est complété.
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
- La confirmation d'écart porte sur les valeurs affichées au moment du refus ; la valeur vue est envoyée (`valeurCouranteConfirmee`) et le serveur refuse de nouveau si elle a encore changé (commit 342c135).
- Le droit « module de la cible » est lu sur la session ; s'il a changé depuis la connexion, le serveur refuse et la phrase l'explique.
- La provenance n'est rendue par la superposition que pour les cibles qui portent déjà un constat (contrat) : un état écrit par une inspection sans constat en attente n'est pas signalé sur la carte, seulement dans la fiche du tronçon.
- Une inspection datée au-delà de demain saisie hors ligne n'est pas bloquée à la saisie (borne du sélecteur et consigne seulement) : le serveur la refuse à la synchronisation.

## 11. Fichiers existants modifiés en dehors de l'interface neuve

- Tests de la file hors ligne : la fabrique qui simule `offlineDb` déclare la cinquième file (7 fichiers). Les tests de schéma de version sont revenus à leur état d'avant le lot ; `offlineDb.test.ts` et `effacementLocal.test.ts` sont adaptés à la base séparée.
- `lib/effacementLocal.ts` et `session/compteLocal.ts` : la base séparée est nommée et effacée avec le compte.
- `PanneauRefusDroits` sait lire la cinquième file, seulement quand la page le demande.
- `useConfirm` accepte `surPanneau`, comme `Modal`.

## 12. Scénarios de bout en bout proposés (Playwright, non écrits)

**Scénario A : relevé, constat, validation par une autre personne.**
Comptes d'amorçage : un INSPECTEUR et un GESTIONNAIRE de la même région (le gestionnaire avec les modules `inspections` ET `troncons`, plus un second sans `troncons`), une observation rattachée à un tronçon « BON ».
1. L'inspecteur ouvre `/geoportail`, zoome sur le tronçon ; l'épingle « O » est atteignable au clavier ; Entrée (puis, à part, Espace) ouvre le volet avec auteur, date de constat, photo.
2. « Proposer une mise à jour du tronçon » : aucun état coché ; il choisit « Mauvais », justifie, envoie. La pastille « Constaté, non validé » apparaît ; le survol dit « État officiel : Bon ; ... Mauvais (non validé) » ; `/api/troncons/geo` rend toujours « BON ».
3. L'inspecteur n'a pas d'entrée « Mises à jour à valider ». Le gestionnaire ouvre `/inspections/mises-a-jour`, voit la photo, « Trancher », « Valider ».
4. De retour sur la carte, la pastille a disparu et le tronçon est « Mauvais » dans l'officiel. `/carte` (public) ne fait aucune requête `/v2/terrain`.

**Scénario B : hors ligne, envoi différé, rejet.**
1. L'inspecteur ouvre le volet d'un relevé, passe hors ligne (`context.setOffline(true)`), propose « Critique » : « enregistrée sur cet appareil » ; la liste « Propositions sur cet appareil » la montre.
2. Retour du réseau : la liste se vide, la proposition apparaît chez le gestionnaire, une seule fois (rejouer la synchronisation n'en crée pas deux).
3. Le gestionnaire tente « Rejeter » sans motif (refusé), puis avec motif. La carte revient à l'état précédent ; l'historique de la fiche montre « Rejetée par ... : motif ».
4. Variante : le gestionnaire auteur d'une proposition ne voit pas « Trancher » sur la sienne ; le gestionnaire sans module `troncons` ne voit pas « Valider » mais peut rejeter.
5. Variante : modifier l'état officiel en base entre la proposition et la validation ; « Valider » montre les deux valeurs et n'écrit qu'après la case cochée.

## 13. Corrections après revue

Revue : `REVUE-LOT-F2.md` (tête 2e723fe), « fusionnable après corrections », aucun bloquant, 7 majeurs. Un commit par constat majeur. « Vu en échec » : le test a été lancé avant la correction et a échoué pour la raison attendue.

| Constat | Correction | Test, vu en échec | Commit |
|---|---|---|---|
| M1 valeur officielle courante absente | Trois valeurs (lors de la proposition, « aujourd'hui », proposée), avertissement quand elle a changé, « Valider remplacera X par Y » | `MisesAJourTerrainPage.test.tsx`, 4 cas | `4e8343a` |
| M2 export avec le constaté | Superposition, épingles, rubrique, légende, bloc et encart de fiche masqués pendant la capture, restaurés même en cas d'échec ; exclus de l'impression | `GeoportailPage.export.test.tsx` (`html2canvas` et `jspdf` simulés), revérifié en échec en retirant le masquage | `f1a16de` |
| M3 clavier | Entrée et Espace sur épingles et pastilles ; listes des relevés et des constats paginées, sans limite | `clavierMarqueurs.test.tsx` (vrai Leaflet), `PanneauReleves.test.tsx` | `454d304` |
| M4 base en version 6 | Version 5 inchangée, base séparée | `offlineDb.misesAJour.retour.test.ts` | `edbc384` |
| M5 abandon sans issue | Un refus retentable ne consomme plus le quota ; « Renvoyer » (abandon non définitif) et « Retirer de cet appareil » avec confirmation | `offlineSync.misesAJour.test.ts`, `PropositionsLocales.test.tsx`, 9 cas | `ecb25f3` |
| M6 « Valider » à l'auteur du relevé | Ni « Valider » ni « Rejeter » quand l'écran sait que l'utilisateur a fait le relevé (défauts compris) ; aucune décision proposée pendant la lecture | `MisesAJourTerrainPage.test.tsx`, 5 cas | `97e5c4c` |
| M7 « État officiel, constaté » | « État officiel » ; « constaté le ... par ... » et la mention « non validé par un tiers » seulement avec une provenance ; constat non validé au-dessus des onglets du tronçon, aussi pour un LECTEUR | `DetailPanel.test.tsx`, `DetailPanel.terrain.test.tsx`, `GeoportailPage.export.test.tsx`, 9 cas | `01227fc`, `b2f1daa` |

Au passage : la garde statique du curseur temporel échouait depuis la correction M2 (ligne modifiée, fichier non relancé à ce moment) ; corrigée (`c8813f6`).

Mineurs (constats de la revue) :

| Mineur | Suite donnée |
|---|---|
| m1 « Proposer » sur un relevé à corriger | corrigé, test vu en échec (`14f1159`) |
| m2 « elle s'affiche sur la carte » alors qu'elle est en file | corrigé, 2 tests vus en échec (`9a995d7`) |
| m3 saisies locales cachées sans le droit de lire les relevés | corrigé, aussi quand le module `inspections` est retiré, 2 tests vus en échec (`792be2c`) |
| m4 légende muette sur la substitution | corrigé, test vu en échec (`792be2c`) |
| m5 épingles anciennes après un échec | corrigé, test vu en échec (`792be2c`) |
| m6 volume (5 000 éléments, 600 épingles) | **non corrigé** : non mesuré ; un regroupement changerait la lecture et le parcours clavier et se décide sur des volumes réels. Les listes paginées donnent un accès sans passer par les marqueurs. À mesurer sur un vrai téléphone |
| m7 cache HTTP des photos | commentaire corrigé (`826e13d`). Le correctif réel (`Cache-Control: no-store`) est dans le backend, hors de ce lot |
| m8 tests manquants et garde statique fragile | tests ajoutés pour M1, M2, M4, M6. La garde statique est **conservée telle quelle** : la règle est défendue par le test de page qui lit les paramètres réellement envoyés (`GeoportailPage.terrain.test.tsx`, mutation M9) ; la garde n'est qu'un second filet |

Limites qui restent après ces corrections :

- M5 : une erreur 500 compte toujours (règle commune aux autres files) ; elle mène à un abandon que « Renvoyer » répare. Le délai `reessayerDansMs` n'est pas respecté comme délai : la saisie repart au prochain cycle.
- M5 : une proposition dont la dernière réponse s'est perdue n'est pas retirable (on ignore ce que le serveur a reçu).
- M6 : « Trancher » reste affiché à l'auteur du relevé tant que le relevé n'a pas été lu (voir section 9, point 3).
- M7 : la provenance n'est connue que par la superposition (cibles avec un constat) ou le dernier relevé (comptes qui le lisent). Le nom n'est donné que si l'inspection de la fiche le porte ; jamais pour un ouvrage.
- M2 : le rendu réel de `html2canvas` n'a pas été vérifié en navigateur ; le test prouve ce que le document contient au moment de la capture.
- M3 : aucun essai avec un lecteur d'écran ; les listes restent bornées par ce que la carte charge (3 pages d'épingles, 10 de superposition), et la rubrique le dit.

## 14. Commits

`bd5e070`, `b7c11a9`, `70fc68b`, `200ba88`, `5fbf5f4`, `cbf2f73`, `11b6818`, `f722474`, `f11c645`, `fc44415` (fusion), `3e99057`, puis le commit de ce rapport (avec la retouche de deux commentaires).
Après la revue : `342c135`, `a833e54`, `2e723fe` (architecte), `edbc384`, `4e8343a`, `f1a16de`, `454d304`, `c8813f6`, `ecb25f3`, `97e5c4c`, `01227fc`, `b2f1daa`, `14f1159`, `9a995d7`, `792be2c`, `826e13d`, puis le commit de cette mise à jour du rapport.
