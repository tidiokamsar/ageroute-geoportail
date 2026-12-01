# Rapport : simplification de la navigation, des modules et de l'agencement

Branche `ux/simplification-navigation` (worktree `C:\ageroute-secours\w-ux`), rebasée le 01/12/2026 sur `release/vague3-terrain`. Cahier :
`docs/ux/PROMPT_MAITRE_SIMPLIFICATION_NAVIGATION.md`. Rien n'est déployé, rien n'est poussé (règle 5 d'`AGENTS.md`).
Aucun changement de backend, de schéma Prisma ni de migration (contrainte 3.3). Aucune dépendance ajoutée.

Livrables : ce rapport ; `NAVIGATION.md` (carte de navigation et correspondance ancien → nouveau) ;
`CE_QUI_CHANGE_POUR_VOUS.md` (note d'une demi-page) ; `captures/LISEZMOI.md` (captures à produire).

## 1. Ce qui a été fait, étape par étape

Les identifiants de commits ne sont pas cités : la branche a été rebasée sur `release/vague3-terrain` le 01/12/2026 et ils
ont changé. Les commits se retrouvent par leur message (`git log --oneline release/vague3-terrain..ux/simplification-navigation`).

| Étape | Message du commit | Contenu |
|---|---|---|
| 1. Menu | « feat(navigation): etape 1, menu en 7 espaces declares dans navigation.ts… » | `lib/navigation.ts` (configuration unique), `lib/glossaire.ts` (libellés et phrases), Sidebar réécrite (7 espaces, icônes, mode terrain, administration en bas, repli 64 px mémorisé, « Autres espaces »), cloche des alertes, route ajoutée `/terrain`, renommages (libellés, `handle.title`, titres de pages, libellés de modules) |
| 2. Espaces à onglets | « feat(navigation): etape 2, espaces a onglets, fil d'Ariane, menu du compte, gabarit de page » | `EspaceOnglets`, `FilAriane`, `MenuUtilisateur`, `MenuDeroulant`, gabarit `PageEspace` ; e2e adaptés au menu du compte et aux onglets |
| 3. Mode terrain et « À valider » | « feat(navigation): etape 3, mode terrain hors ligne, arrivee des agents sur /terrain… » | `/terrain` utilisable hors ligne sans PIN, arrivée des agents sur `/terrain`, compteur « À valider », parcours e2e |
| 4. Allègement | « feat(navigation): etape 4, allegement des ecrans… » | `InfoMethodologie` (« À propos de ces chiffres ») ; avertissements déplacés sur 5 écrans |
| Correctif et documents | « docs(ux): carte de navigation, rapport du chantier… » | Règle d'accessibilité du lint sur `MenuDeroulant` (`tabIndex={-1}` sur le menu) et documents |

### Architecture

- **Une seule source** : `frontend/src/lib/navigation.ts`. Le menu, la barre d'onglets, le fil d'Ariane, l'accueil
  du mode terrain, la cloche et le test d'exhaustivité la lisent. Fonctions pures : `espacesVisibles`,
  `ongletsVisibles`, `espacePourChemin` (plus long préfixe, frontière de segment, insensible à la casse),
  `ongletPourChemin`, `espacesDuMenu`, `tuilesTerrainVisibles`.
- **Droits** : chaque onglet porte exactement les rôles de la garde de sa route dans `App.tsx` ; le module est
  déduit de l'adresse par `moduleForPath`, comme dans `ProtectedRoute`. Un test lit `App.tsx` et compare.
- **Libellés** : `frontend/src/lib/glossaire.ts`, libellé et phrase par écran ; `handle.title` des routes en dérive.
- **Agencement** : `AppLayout` rend le fil d'Ariane et la barre d'onglets au-dessus de la page, en frères de
  `<Outlet />`, dont la position ne change jamais : changer d'onglet ou replier le menu ne démonte pas une page
  (un relevé de roulage en cours continue ; le test e2e 40 le vérifie par un témoin posé sur la page).

## 2. Preuves demandées

### Aucune URL changée

Liste des `path` de `App.tsx`, avant (`release/vague3-terrain`, base de la branche) et après (tête de branche), triées :

```
git show release/vague3-terrain:frontend/src/App.tsx | grep -o 'path="[^"]*"' | sort > avant
grep -o 'path="[^"]*"' frontend/src/App.tsx | sort > apres
diff avant apres
52a53
> path="terrain"
```

Seule différence : l'ajout de `terrain`. Le test `navigation.test.ts` (« aucune URL ne change ») fige les 56
chemins d'avant et vérifie que la liste actuelle est exactement celle-ci plus `terrain`.

### Exhaustivité de l'ancien menu

L'ancien `Sidebar.tsx` comptait **48 entrées**, pas 41 : 45 liens en 6 sections (Pilotage 9, Patrimoine 5,
Travaux 16, Relevé terrain 8, Exploitation 6, Documentation 1) et 3 liens d'administration. Le test
`navigation.test.ts` fige ces 48 entrées et vérifie, pour chacune, qu'elle est une route de `App.tsx` et qu'elle
est atteignable depuis la nouvelle configuration (menu, onglets, mode terrain, administration, cloche), puis
qu'un ADMIN les voit toutes. Toutes sont à 2 clics au plus (espace, puis onglet ; mode terrain, puis tuile).

### Aucune phrase méthodologique supprimée (étape 4)

Le diff du commit de l'étape 4 retire 26 lignes des cinq écrans. Chaque phrase retirée se retrouve, mot pour mot,
dans le texte ajouté (tiroir « À propos de ces chiffres », ou sous-titre) :

| Écran | Phrase retirée de l'affichage permanent | Où elle est maintenant |
|---|---|---|
| Synthèse d'exploitation | « Ce que cette synthèse ne couvre pas » et sa liste (données du serveur) | tiroir |
| Tronçons à vérifier | « Poids PROVISOIRES, non calibrés : grave récent (…) » (détail des poids) | tiroir ; badge compact « Poids provisoires, non calibrés » visible |
| Scénarios budgétaires | « Calcul d'un scénario annuel ou d'un plan pluriannuel sous enveloppe, ligne par ligne, avec sa justification. Aucun marché, ordre de travaux ni engagement n'est créé d'ici. » | tiroir ; badge « Simulation : aucun engagement n'est créé ici » visible |
| Scénarios budgétaires | Bandeau de praticabilité (libellé, motif, effet) | tiroir ; badge « Praticabilité : … » visible |
| Qualité des données | « Un champ rempli n'est pas un champ renseigné : une valeur posée par un import et jamais vérifiée compte ici comme non fiable. » | tiroir (la première phrase reste en sous-titre) |
| Qualité des données | « Sans date, deux valeurs ne sont pas comparables : un « bon état » de cette année et un « bon état » d'il y a dix ans occupent la même case. » | tiroir |
| Cellule de veille | « Aucune notification n'est envoyée par cet écran : les escalades sont inscrites et affichées. » | tiroir |

Vérification faite par script (fragments de texte retirés cherchés dans les ajouts) puis par recherche de chaque
phrase dans les fichiers de la tête de branche (une occurrence chacune). Le texte déplacé reste **imprimé** :
tant que le tiroir est fermé, `InfoMethodologie` en rend une copie `hidden print:block` (l'impression des
« Tronçons à vérifier » promettait l'étiquette provisoire sur papier). Les mentions qui conditionnent une décision
restent visibles : bandeau « PROVISOIRE, non approuvé » des scénarios (inchangé), sous-titre « C'est une aide au
contrôle, pas une décision » des tronçons à vérifier, alertes de la cellule de veille (aucune règle d'escalade,
trou de permanence), « Aucune donnée » et périmètres de la synthèse.

Seul texte ajouté qui n'existait pas à l'écran : sur la cellule de veille, « L'écran évalue les escalades à chaque
rafraîchissement, toutes les 30 secondes : le serveur n'a pas d'ordonnanceur. », tiré du commentaire de tête du
fichier et conforme au code (`refetchInterval: 30_000`).

## 3. Entrées de menu visibles par rôle

Comptage : destinations visibles d'emblée (mode terrain + espaces + administration). Le bouton « Autres espaces »
n'est pas une destination. Hypothèse : le compte a tous les modules, sauf mention. Avant : liens de l'ancien menu.

| Rôle | Avant | Après | Détail après |
|---|---|---|---|
| LECTEUR (tous modules) | 36 | 6 | mode terrain, Accueil, Carte, Patrimoine, Travaux et budget, Rapports ; « Autres espaces » : Surveillance, À valider |
| LECTEUR sans module Inspections | 26 | **5** | Accueil, Carte, Patrimoine, Travaux et budget, Rapports |
| INSPECTEUR (tous modules) | 36 | 4 | mode terrain, Carte, Patrimoine, Surveillance ; « Autres espaces » : Accueil, Travaux et budget, À valider, Rapports |
| GESTIONNAIRE (tous modules) | 45 (46 s'il peut désigner) | **9** | mode terrain, 7 espaces, Administration |
| ADMIN | 48 | **9** | mode terrain, 7 espaces, Administration |

Critères de l'étape 1 : ≤ 9 pour GESTIONNAIRE (9) ; ≤ 5 pour LECTEUR atteint pour un profil de décideur sans le
module Inspections, pas pour un lecteur qui a tous les modules (6) : voir point 2 ci-dessous.

## 4. Tests et contrôles

Consigne de charge du poste : la suite frontend complète n'a **pas** été lancée ; elle reste à passer
(l'architecte la lance). Ont été lancés les tests des fichiers touchés et ceux qui ciblent la navigation, les
libellés, `ProtectedRoute`, `App.tsx` (lecture du fichier par `navigation.test.ts`) et le hors-ligne.

Résultats finaux (tête de branche, 30/11/2026) :

| Contrôle | Résultat |
|---|---|
| `tsc --noEmit -p .` (frontend) | 0 erreur |
| `tsc --noEmit -p e2e/tsconfig.json` (e2e) | 0 erreur |
| `eslint src` | 0 erreur, 6 avertissements (`react-hooks/exhaustive-deps`, déjà présents avant le chantier) |
| `vite build` | réussi (2 min 44 s) ; précache : 206 fichiers, 7 579 Ko ; le morceau `TerrainAccueilPage` est dans `precache-manifest.json` (`/terrain` s'ouvre sans réseau) |
| Tests ciblés (31 fichiers : navigation, menu, onglets, en-tête, gabarit, tiroir, compteurs, `ProtectedRoute`, session et hors-ligne, bandeau des écrans de relevé, accueil terrain, pages renommées ou allégées) | **31 fichiers, 628 tests, tous verts** |
| `navigation.test.ts` seul | 148 tests verts |
| Suite frontend complète | **non lancée** (consigne de charge du poste) : reste à passer |
| e2e | écrits, non exécutés |

Nouveaux tests : `lib/navigation.test.ts` (exhaustivité des 48 entrées, URL inchangées, garde de chaque onglet
comparée à `App.tsx`, filtrage par rôle et module, comptes par rôle, `espacePourChemin`), `EspaceOnglets.test.tsx`
(sélection, droits, clavier, fil d'Ariane, axe), `PageEspace.test.tsx`, `InfoMethodologie.test.tsx`,
`useCompteursAValider.test.tsx`, `TerrainAccueilPage.test.tsx` (tuiles de 96 px, aucune requête serveur, axe),
cas `/terrain` dans `useSessionLocale.test.ts`. Tests réécrits sans affaiblir leurs assertions : les cinq tests
`Sidebar*.test.tsx` (une seule entrée active, modules, désignation des validateurs, portions à valider pour les
quatre rôles, conflits, relevés envoyés : portés sur les espaces) et `Header.test.tsx` (cibles de 44 px et axe
portés sur le menu du compte ; ajout de la fermeture par Échap). Tests de pages adaptés aux nouveaux libellés
(`ControlTowerPage`, `TeledetectionPage`) et au tiroir (`AControlerPage`, `ControlTowerPage`,
`MoteurProgrammationPage` : le texte déplacé est vérifié DANS le tiroir ouvert).

Accessibilité (axe, WCAG 2.1 A et AA, contraste exclu sous jsdom) : 0 violation sur le menu (déplié et replié),
les onglets et le fil d'Ariane, l'en-tête (menu du compte fermé et ouvert), le gabarit de page, le tiroir et
l'accueil du mode terrain.

e2e (Playwright) : **écrits, non exécutés** (lancés par l'architecte).
- Nouveau `e2e/specs/40-navigation-parcours.spec.ts` : LECTEUR (Accueil → Carte → Rapports, clavier dans les
  onglets), GESTIONNAIRE (À valider → Relevés terrain à valider → Portions), INSPECTEUR (connexion → `/terrain`,
  tuiles ≥ 96 px, `/` ouvrable volontairement, Enregistrer en roulant, repli du menu sans démontage de la page).
- Compte de test `lecteur` (LECTEUR, sans module Inspections) ajouté à `e2e/lib/donnees.ts`.
- Adaptés : `lib/fixtures.ts` et `lib/session.ts` (connexion, déconnexion, session locale par le menu du compte),
  `01-connexion` (agent arrivé sur `/terrain`), `02` (même arrivée, toujours sans PIN), `05`, `08-imports`
  (onglet « Imports de données », vérifié sur l'espace où il apparaîtrait), `30-dernier-releve-terrain`
  (onglet « Mises à jour à valider », idem).

Captures : non produites (application connectée exigée, conteneurs interdits) ; liste dans `captures/LISEZMOI.md`.

## 5. Écarts au cahier, et pourquoi

1. **48 entrées, pas 41.** Sept entrées de l'ancien menu n'avaient pas de place dans le tableau de la section 4 ;
   placées (avec leur garde) : Audit du référentiel et Gestion des portions → Patrimoine ; Projets de voirie →
   Travaux et budget ; Missions terrain, Registre des défauts, Main courante → Surveillance ; Mises à jour à
   valider → À valider. Questions inscrites au point 1 ci-dessous.
2. **Route `/terrain` dès l'étape 1** (le cahier la place à l'étape 3) : le bouton « Passer en mode terrain » de
   l'étape 1 y mène et les sept liens « Relevé terrain » quittent le menu dès l'étape 1 ; l'étape 3 a ajouté le
   hors-ligne, l'arrivée des agents et le compteur.
3. **Lecteur et « ≤ 5 entrées »** : aucun espace autorisé n'est retiré (contrainte 3.2 et section 13 : ne pas
   cacher derrière un rôle ce que la route ouvre). Les espaces non principaux d'un rôle sont regroupés sous
   « Autres espaces », à un clic. 5 entrées pour un décideur sans module Inspections ; 6 s'il l'a.
4. **Titre de l'en-tête** : il reste le titre de la PAGE, pas celui de l'espace (section 7.1). 28 pages n'ont pas
   de titre propre ; afficher l'espace seul aurait fait disparaître le nom de l'écran. L'espace est montré par
   l'entrée active du menu et le premier niveau du fil d'Ariane.
5. **Ordre du gabarit** : la barre d'onglets est rendue par `AppLayout` AU-DESSUS du titre de la page (le cahier
   la met sous le titre et l'action) : c'est ce qui permet de l'afficher sans toucher aux ~50 pages.
6. **Gabarit `PageEspace` appliqué à 6 écrans** (synthèse d'exploitation, tronçons à vérifier, scénarios
   budgétaires, qualité, cellule de veille, accueil terrain), pas à tous : les autres pages gardent leur en-tête.
   Reste à faire, page par page, sans urgence (les onglets et le fil d'Ariane s'affichent déjà partout).
7. **Menu déroulant maison** (`MenuDeroulant`) au lieu du `DropdownMenu` Radix : celui-ci, jamais utilisé dans
   l'application jusque-là, bloquait le processus de test sous jsdom après le choix d'un élément (travailleur tué
   au délai, reproduit isolément). Composant de 120 lignes, pattern « menu button » de l'APG, sans dépendance.
8. **Soulignement de l'onglet actif en navy**, pas en or : sur fond blanc l'or mesure 2,03:1, sous les 3:1 exigés
   pour un indicateur d'état (WCAG 1.4.11). L'or reste l'état actif du menu (sur navy).
9. **Compteur « À valider »** : pas de compteur pour « Imports de données » (liste paginée sans total « à
   traiter » ; reprendre sa clé avec une autre forme de requête corromprait le cache) ni pour « Tronçons à
   vérifier » (un classement d'aide au contrôle, pas une file de décisions). Listes limitées à 100 (25 pour les
   mises à jour) : au-delà, « 100+ ». Le total de l'espace n'apparaît que si toutes ses sources ont répondu.
10. **Aucune route serveur créée** : aucun compteur n'en exigeait une nouvelle.

## 6. « Importer une trace GPS » : choix et justification

Rangé en **action secondaire de « Mes envois »** sur l'accueil du mode terrain, pas en onglet de « À valider ».
- « À valider » répond à « qu'est-ce qui attend ma décision ? » et porte le compteur : importer un fichier n'est
  pas une décision, et ses onglets sont presque tous réservés aux responsables, alors que cette route est ouverte
  à tout compte du module Inspections.
- L'écran analyse une trace enregistrée par un téléphone pendant un trajet (texte de la page) : c'est le
  prolongement de « Enregistrer en roulant » et de la liste des envois, utilisé par les mêmes personnes.

## 7. Points à valider par la Direction

1. **Sept écrans sans place dans le tableau du cahier** (placements provisoires, réversibles dans
   `navigation.ts`) : Audit du référentiel et Gestion des portions (Patrimoine), Projets de voirie (Travaux et
   budget), Missions terrain, Registre des défauts, Main courante (Surveillance), Mises à jour à valider (À valider).
2. **Lecteur à 5 entrées** : faut-il retirer du menu d'un lecteur les espaces Surveillance et À valider (« Portions
   à valider » lui est ouverte par la route) ? Le faire proprement demande de restreindre la ROUTE, donc les droits :
   hors de ce chantier. En attendant : regroupement sous « Autres espaces ».
3. **Mode terrain ouvert à tout compte du module Inspections**, lecteurs compris (les routes de terrain n'ont pas
   de garde de rôle). Est-ce voulu ?
4. **« Barèmes de coût » devient « Prix unitaires »** : « prix unitaires » est aussi le terme dont l'ONR est
   dépositaire (en-tête de `BaremesPage.tsx`) et celui des bordereaux des marchés. Libellé du menu changé comme le
   demande le cahier ; le titre de la page garde les deux : « Prix unitaires (barèmes de coût d'intervention) ».
   À confirmer pour éviter une confusion avec le bordereau contractuel.
5. **Hors-ligne** : `/terrain` est déclaré disponible hors ligne par une liste séparée (`ROUTES_HORS_LIGNE_SANS_FILE`),
   sans entrer dans `ROUTES_FILE_LOCALE` : l'ouvrir n'exige ni PIN ni déverrouillage (sinon un agent verrait l'écran
   de création du PIN dès sa connexion). `routeUtiliseLaFile` est inchangée. Seule modification du code
   hors-ligne ; à valider.
6. **Arrivée des agents sur `/terrain`** : deux assertions e2e existantes passent de `/` à `/terrain`
   (`01-connexion`, connexion et rechargement), ce qui est le comportement demandé, pas un affaiblissement.
7. **Libellés de modules de l'écran Utilisateurs** changés : Aide à la décision → Priorités d'entretien,
   Observation de la Terre → Images satellite, Péages / Pesages → Péages et pesages. Les clés ne changent pas
   (le serveur ne connaît que les clés). « Tronçons routiers » et « Tableau de bord » gardés.
8. **« Missions terrain » et « Registre des défauts »** : l'ancien menu les montrait à tous, mais la route les
   réserve à ADMIN et GESTIONNAIRE (renvoi vers l'accueil). Le nouveau menu suit la route. Si ces écrans doivent
   s'ouvrir aux agents, c'est la garde de route qu'il faut changer.
9. **Liste des relevés envoyés** : appelée « Mes envois » pour un INSPECTEUR et « Relevés reçus » pour les autres
   rôles (titre de la page compris). Le lien « Relevés envoyés » de l'écran de fin d'enregistrement est gardé.

## 8. Ce qui reste

- Passer la suite frontend complète et les e2e (dont `40-navigation-parcours`) ; produire les captures.
- Étendre `PageEspace` (titre, phrase, action principale) aux autres pages, et « À propos de ces chiffres » aux
  autres écrans qui affichent des réserves permanentes (programmation, aide à la décision, rapports).
- Vérifier le rendu réel à 360, 768, 1280 et 1920 px (jsdom ne calcule pas la mise en page) et le contraste en
  navigateur des nouveaux éléments (badges, compteurs, tuiles).
- Mettre à jour `README.md` / guides utilisateurs qui citent les anciens libellés.

## 9. Corrections après la revue indépendante (01/12/2026)

Revue : `C:\ageroute-secours\REVUE-UX-NAVIGATION.md` (verdict « À corriger », rien de bloquant). Branche rebasée au
préalable sur `release/vague3-terrain`. Chaque correction testable a un test vu échouer avant la correction, puis passer.

| Constat | Correction | Test (échec avant, succès après) |
|---|---|---|
| **M1** Le compteur « À valider » appelait `GET /v2/portions` pour des comptes sans le module `geoportail` (403 du serveur à chaque page, total de l'espace jamais affiché) | Chaque source du compteur suit la garde de la route frontend **et** la garde de la route serveur qu'elle appelle (`GARDES_SERVEUR` dans `useCompteursAValider.ts`, relevées dans `defauts.routes.ts`, `observations.routes.ts`, `portions.routes.ts`, `sync.routes.ts`, `terrain.routes.ts`). Le lien de menu vers `/portions/validation` reste tel quel (route frontend inchangée). | `useCompteursAValider.test.tsx` : l'hypothèse fausse (comptes sans `geoportail` qui obtenaient un chiffre) est corrigée ; ajout « GESTIONNAIRE sans geoportail : pas de requête, total affiché » et « INSPECTEUR sans geoportail : aucune requête » (échouaient), cas LECTEUR |
| **M2** e2e 40 : localisateurs ambigus (menu et fil d'Ariane portent « À valider », « Mode terrain ») | Tous les localisateurs de la spec 40 sont limités à leur zone (menu principal, pages de l'espace, fil d'Ariane, contenu `main`) et utilisent `exact: true` pour un nom entier. Specs 08 et 30 relues et adaptées de même. | Non exécutable ici (e2e lancés par l'architecte) ; `tsc` e2e : 0 erreur |
| **M3** Cellule de veille : « aucune notification » invisible en mode mural | Badge compact « Aucune notification envoyée : les escalades sont seulement affichées » DANS le bloc de la cellule (donc visible en mode mural) ; la phrase complète reste dans le tiroir. | `CelluleVeillePage.test.tsx` : « reste visible dans le bloc de la cellule, y compris en mode mural » (échouait) |
| **m1** `DashboardPage` monté un instant avant la redirection INSPECTEUR | Pendant la redirection d'arrivée, `AppLayout` ne rend pas la page « / » : le tableau de bord n'est pas monté et ne lance aucune requête. `ProtectedRoute` non modifié. | Nouveau `AppLayout.test.tsx` : « conduit à /terrain sans monter le tableau de bord » (échouait : 1 montage) ; « / » ouvert volontairement ; GESTIONNAIRE reste sur « / » |
| **m1** (suite) INSPECTEUR sans module `dashboard` : « Accès non autorisé » sur « / » avant toute redirection | **Non corrigé, consigné** : c'est `ProtectedRoute` qui refuse « / » avant le montage d'`AppLayout`, et il ne devait pas être touché. Comportement antérieur au chantier (arrivée sur « / »). Correction possible plus tard : que `LoginPage` choisisse la cible selon le profil renvoyé par la connexion. | — |
| **m2** `/terrain` se disait « utilisable sans réseau » | Phrase exacte dans le glossaire (ce qui marche sans réseau, ce qui l'exige) ; les liens « Mes envois » et « Importer une trace GPS » portent « En ligne seulement », calculé par `routeDisponibleHorsLigne` (pas de liste à tenir à la main). | `TerrainAccueilPage.test.tsx` : « dit exactement ce qui marche sans réseau et ce qui exige le réseau » (échouait) |
| **m3** Tests affaiblis | `Sidebar.conflits.test.tsx` : cas ADMIN rétabli (et GESTIONNAIRE) ; l'assertion INSPECTEUR porte sur l'espace « À valider » où le lien apparaîtrait. Contre-épreuve : en retirant la garde de rôle de l'onglet des conflits dans `navigation.ts`, ce test échoue (vérifié, puis rétabli). e2e 40 : le témoin de non-démontage est maintenant éprouvé par une coupure du réseau (bandeaux, cloche et compteurs changent, toute la coquille est rendue à nouveau) en plus du repli du menu, puis par le retour du réseau. | Voir colonne précédente |
| **m4** `role="tab"` sur des liens sans `tabpanel`, Espace, focus rogné | **Choix : navigation, plus d'onglets ARIA.** Chaque élément change de page et d'adresse ; le motif « tabs » suppose des panneaux dans la même page et annonce « onglet 2 sur 7 ». Le cahier (3.7) exige `aria-current="page"`, attribut du motif navigation. La barre est donc un `<nav aria-label="Pages de l'espace …">` avec une liste de liens et `aria-current="page"` ; chaque lien est atteignable par Tab ; les flèches, Début et Fin déplacent en plus le focus (critère de l'étape 2). Espace : comportement natif d'un lien (n'ouvre pas), non attendu hors du motif « tabs ». Focus : marge intérieure de 4 px autour des liens dans le conteneur défilant, l'anneau (2 px + décalage 2 px) n'est plus rogné. Effet de bord corrigé : la spec e2e 21 prenait `getByRole("tablist").first()` ; l'ancienne barre d'espace aurait été la première. | `EspaceOnglets.test.tsx` adapté (aucun rôle `tab`/`tablist`, navigation nommée, `aria-current`, tous les liens à Tab, marge anti-rognage) ; axe 0 violation |
| **m5** Identifiants de commits périmés dans ce rapport | Le rapport cite les messages de commit, plus aucun identifiant (ils changent au rebase). | — |

Ce qui reste ouvert après revue :
- INSPECTEUR sans module `dashboard` : pas d'arrivée sur `/terrain` (voir m1, consigné).
- `MenuDeroulant` : les éléments désactivés reçoivent `disabled` (l'APG recommande `aria-disabled`) ; pas de recherche par première
  lettre (facultative). Aucun élément désactivé dans le menu du compte ; un seul cas possible (« Imprimer » des tronçons à
  vérifier, sans données).
- Badge de praticabilité toujours en ton « info », que la praticabilité soit branchée ou non (information de la revue).
- e2e, captures et suite frontend complète : toujours à passer par l'architecte.

Contrôles après corrections (01/12/2026, tête de branche) :

| Contrôle | Résultat |
|---|---|
| `tsc --noEmit -p .` (frontend) | 0 erreur |
| `tsc --noEmit -p e2e/tsconfig.json` | 0 erreur |
| `eslint src` | 0 erreur, 6 avertissements, tous dans des fichiers ou lignes antérieurs au chantier |
| `vite build` | réussi (1 min 48 s) ; précache : 206 fichiers, 7 581 Ko ; `TerrainAccueilPage` présent dans `precache-manifest.json` |
| Tests ciblés (32 fichiers, dont le nouveau `AppLayout.test.tsx`) | **32 fichiers, 639 tests, tous verts** |
| Suite frontend complète, e2e, captures | non lancés (consigne de charge du poste) : restent à passer |
| Preuve des URL contre `release/vague3-terrain` | `diff` des `path` : seule différence `> path="terrain"` ; l'ancien `Sidebar.tsx` de cette base compte bien 48 entrées |

## 10. Barrière du 01/12/2026 (branche rebasée sur `main`)

| Échec | Cause | Correction |
|---|---|---|
| Suite frontend : `Accessibilite.test.tsx` « Menu lateral : aucune violation » | **Test** : il attendait le libellé « Cellule de veille », qui n'est plus une entrée du menu (c'est une page de l'espace Surveillance) ; il rendait en outre le menu d'un GESTIONNAIRE sans module. | L'audit axe porte sur le menu **complet** d'un ADMIN (mode terrain, 7 espaces, administration, liste vérifiée), déplié puis replié. |
| e2e 30 « 1a » : `users_email_key` dans `semer` | **Test (ajout du chantier)** : le compte de test `lecteur` ajouté à `e2e/lib/donnees.ts` avait l'adresse `e2e-lecteur@…`, que la spec 30 sème elle-même ; la base e2e est partagée. | Préfixe distinct : `e2e-lecteur-navigation`. La spec 30 (de `main`) n'est pas modifiée. |
| e2e 40:84 (INSPECTEUR) : tuile « Enregistrer en roulant » introuvable après rechargement de `/terrain` | **Non établie** sans exécution (Docker arrêté). Le nom accessible de la tuile commence bien par « Enregistrer en roulant » (pas de badge pour cette tuile, l'écran fonctionne hors ligne) et la tuile est dans `main` : la même requête réussit juste avant, après la connexion. | La spec attend maintenant, après `goto("/terrain")`, l'URL, le titre « Mode terrain » puis la tuile et son `href` avant de cliquer : l'échec, s'il se reproduit, dira ce qui manque. |
| e2e 31:36 : aucune observation rattachée en 60 s | **Non établie** sans exécution. Aucun fichier du chemin G1 (bandeau, saisie directe, pack, file locale, synchronisation, session) ne diffère de `main` (`git diff 9536b40..HEAD`). Ce que la coquille change sur l'écran de roulage : fil d'Ariane, menu, cloche (sans requête pour un agent sans module alertes), compteur (une requête `GET /v2/portions`), menu du compte (mêmes dialogues de session, montés de la même façon) ; aucun démontage de l'écran. Hypothèse principale : effet de bord de l'échec de la spec 30, arrêtée dès son premier test en mode série sur la base partagée (12 tests non lancés) juste avant la 31. | Aucune correction de code faite à l'aveugle. À relancer : specs 30 puis 31 avec la correction du compte. |

### 10.1 Cause établie des échecs 30 « 1b » et 31:36 (01/12/2026, e2e lancés sur `ux-postgis`)

**Environnement, pas le code de la branche.** La trace Playwright de la spec 31 montre l'observation envoyée par la file avec
sa position et son rattachement (`lat` 9.53, `lon` -13.68, `precisionM` 5, bloc `rattachement` complet) : `POST /api/v2/sync/push`
répond **400 « Paramètre de requête invalide »**, c'est-à-dire une `PrismaClientValidationError` (`error.middleware.ts`).
Le client Prisma généré dans `w-ux/backend/node_modules/.prisma/client` date du 30/11 à 21:42 ; le champ
`Observation.regionSaisieId` a été ajouté au schéma à 21:49 (commit « fix(terrain-direct): revue du lot G1, le serveur fait foi
aussi apres la creation »). Le serveur écrit ce champ à la création d'une observation rattachée (`field/sync.service.ts`) et le
lit pour la suggestion d'appariement (`observations.routes.ts`, `observationAApparier`) : d'où le 400 de la spec 31 et l'absence
de suggestion de la spec 30 « 1b ». Le témoin `w-ctrl` a un client généré le 01/12 à 06:49, qui contient ce champ.
`w-ux/backend/node_modules` est un répertoire propre au worktree (pas une jonction). Correction : `npx prisma generate` dans
`w-ux/backend`, non faite ici (consigne : ne rien modifier dans `node_modules`).

Spec 40 lancée seule sur `ux-postgis` : **3 tests passés** (LECTEUR, GESTIONNAIRE, INSPECTEUR).
