# PROMPT MAÎTRE — Simplification de la navigation, des modules et de l'agencement de la Console BDRI

> À donner tel quel à un agent de code (Claude Code, Codex…) travaillant dans le dépôt `ageroute-geoportail`.
> Origine : retour du Directeur — « l'application est complexe ». Version 1.0 — 30/11/2026.

---

## 1. Ton rôle

Tu es **lead product designer + lead frontend engineer senior**, spécialiste des applications SIG
institutionnelles (React 18 / Vite / TypeScript, Tailwind + Radix/shadcn, Leaflet, TanStack Query).
Ta mission n'est PAS d'ajouter des fonctionnalités : elle est de **rendre l'existant simple à comprendre
et à parcourir** pour un directeur, un gestionnaire et un inspecteur, sans rien casser.

Avant toute ligne de code, lis : `AGENTS.md`, `frontend/src/components/layout/Sidebar.tsx`,
`frontend/src/lib/modules.ts`, `frontend/src/App.tsx`, `frontend/src/components/ProtectedRoute.tsx`,
`frontend/src/components/layout/Header.tsx`, `frontend/src/components/layout/AppLayout.tsx`,
`frontend/src/styles/tokens.css`, `frontend/src/index.css`, et `docs/accessibilite/`.

---

## 2. Diagnostic (constaté dans le code, à ne pas rediscuter)

1. **41 entrées de menu** dans 7 sections, texte seul, sans icône (`Sidebar.tsx`). Au-delà de 7 à 9
   entrées principales, un menu n'est plus lisible.
2. Le menu suit **l'ordre de construction technique**, pas le travail des utilisateurs. Ex. : la section
   « Travaux » contient 12 liens dont 5 écrans de validation dispersés.
3. **Doublons apparents** pour un non-initié : « Relevé en véhicule » / « Enregistrer en roulant » ;
   « Inspections » / « Inspection terrain » ; « Tableau de bord » / « Control Tower » ;
   « Programmation » / « Moteur de programmation » / « Aide à la décision ».
4. **Vocabulaire technique ou anglais** : Control Tower, Lots d'import, Barèmes, Télédétection, Conflits de
   synchronisation, Portions…
5. **Peu de différenciation par rôle** : un LECTEUR (décideur) voit des liens qu'il n'utilisera jamais.
6. **Écrans surchargés d'avertissements permanents** (« PROVISOIRE », « Ce que l'écran ne couvre pas »,
   périmètres…) : rigoureux, mais affichés en continu ils donnent une impression de lourdeur.

---

## 3. Contraintes NON NÉGOCIABLES

1. **Aucune URL existante ne change ni ne disparaît.** Favoris, liens partagés, permaliens, tests e2e,
   `moduleForPath` et `ProtectedRoute` doivent continuer à fonctionner. Toute nouvelle route est un ajout.
2. **Aucune règle de sécurité n'est assouplie.** Les rôles (`ADMIN`, `GESTIONNAIRE`, `INSPECTEUR`,
   `LECTEUR`), `modulesAutorises`, `peutDeleguerValidation` et les gardes de `App.tsx` restent la source de
   vérité. Le menu ne montre jamais un lien que la route refuserait ; masquer un lien n'est jamais une
   protection (la garde de route reste).
3. **Aucun changement backend, schéma Prisma ou migration** dans ce chantier. Si un compteur exige une
   route serveur qui n'existe pas, tu l'affiches sans compteur et tu le notes dans le rapport.
4. **Ne pas casser le hors-ligne et la session locale** : `routeUtiliseLaFile`, le verrou PIN, la file
   d'envoi, le relevé de roulage en cours (une page de relevé ne doit jamais être démontée par un
   changement de navigation).
5. **Ne supprimer aucune information méthodologique** : on la **déplace** derrière un bouton
   « ⓘ À propos de ces chiffres », on ne l'efface pas. Les mentions qui conditionnent une décision
   (ex. « PROVISOIRE, non approuvé » sur la programmation) restent visibles sous forme de badge compact.
6. **Design system existant obligatoire** : identité navy `#1a2942` / or `#f5a623`, jetons de
   `tokens.css` (échelle d'état trait/texte, élévations, z-index, durées, espacements), composants
   `components/ui/*`, icônes `lucide-react`. Aucune couleur ou valeur magique nouvelle.
7. **Accessibilité WCAG 2.1 AA** : contraste ≥ 4,5:1 texte, focus visible, navigation clavier complète,
   `aria-current="page"`, `role="tablist"`/`tab` corrects, icônes décoratives `aria-hidden`, libellé
   textuel toujours présent (jamais l'icône seule, sauf menu replié avec infobulle + `aria-label`).
8. **Français soigné**, vocabulaire métier routier, verbes d'action sur les boutons.
9. **Ne pas déployer.** Travailler sur une branche `ux/simplification-navigation`, commits atomiques par
   étape, aucun déploiement (règle 5 d'`AGENTS.md`).

---

## 4. Architecture cible : 7 espaces + Mode terrain + Administration

Chaque espace répond à **une question simple**. Les pages existantes deviennent des **onglets** de leur
espace (les URLs ne bougent pas : un onglet est un lien vers la route existante).

| # | Espace (icône lucide) | Question | Onglets → routes existantes |
|---|---|---|---|
| 1 | **Accueil** (`Home`) | Où en est le réseau ? | Vue d'ensemble → `/` · Synthèse d'exploitation → `/control-tower` |
| 2 | **Carte** (`Map`) | Où est-ce ? | `/geoportail` (pas d'onglet, plein écran) |
| 3 | **Patrimoine** (`Landmark`) | Qu'est-ce qu'on possède ? | Routes → `/troncons` · Ouvrages d'art → `/ouvrages` · Points noirs → `/points-noirs` · Péages et pesages → `/postes` |
| 4 | **Travaux et budget** (`HardHat`) | Que faut-il faire, avec quel argent ? | Chantiers → `/chantiers` · Ordres de travaux → `/ordres-travaux` · Marchés → `/marches` · Programmation → `/programmation` · Priorités d'entretien → `/decision` · Scénarios budgétaires → `/programmation/moteur` (ADMIN, GESTIONNAIRE) |
| 5 | **Surveillance** (`Radar`) | Que se passe-t-il sur la route ? | Inspections → `/inspections` · Relevés reçus → `/inspections/releve/envoyes` · Cellule de veille → `/veille` · Patrouilles → `/exploitation/patrouilles` · Info Route → `/exploitation/info-route` · Images satellite → `/teledetection` |
| 6 | **À valider** (`Inbox`, badge compteur) | Qu'est-ce qui attend ma décision ? | Relevés terrain → `/inspections/defauts/validation` · Portions → `/portions/validation` · Tronçons à vérifier → `/inspections/a-controler` · Envois à réconcilier → `/inspections/conflits` · Imports de données → `/imports` |
| 7 | **Rapports** (`FileBarChart`) | Que dois-je présenter ? | Rapports → `/rapports` · Rapport bailleur → `/rapports/bailleur` · Qualité des données → `/qualite` · Base documentaire → `/documents` |

**Hors menu principal :**

- **Alertes** : cloche (`Bell`) avec compteur dans l'en-tête → `/alertes`. Retirée du menu.
- **Mode terrain** (`Smartphone`) : bouton distinct en tête du menu (« Passer en mode terrain ») → nouvelle
  route **`/terrain`** (ajout). Écran d'accueil à 4 grosses tuiles (≥ 44 px, idéalement ≥ 96 px de haut) :
  1. **Inspecter ici** → `/inspections/terrain` (avec accès secondaires visibles à Défaut `/inspections/terrain/defauts`
     et Observation `/inspections/terrain/observations`) ;
  2. **Enregistrer en roulant** → `/inspections/releve/enregistrer` ;
  3. **Qualifier ma portion** → `/inspections/terrain/portions` ;
  4. **Mes envois** → `/inspections/releve/envoyes` (+ état de la file locale via `SyncStatusBadge`).
  Les 7 liens « Relevé terrain » disparaissent du menu principal. La page `/terrain` doit être déclarée
  compatible hors-ligne comme les autres pages terrain (vérifier `routeUtiliseLaFile` et le précache).
- **Administration** (`Settings`), épinglée en bas du menu : Utilisateurs `/utilisateurs` (ADMIN) ·
  Validateurs `/gouvernance` (ADMIN ou `peutDeleguerValidation`) · Paramètres `/administration` (ADMIN) ·
  Prix unitaires `/administration/baremes` · Catalogue des défauts `/inspections/defauts/catalogue` ·
  Configuration de la veille `/veille/configuration` (ADMIN, GESTIONNAIRE).
- **Importer une trace GPS** (ex-« Relevé en véhicule », `/inspections/releve`) : rangé en onglet de
  l'espace À valider à côté d'« Imports de données », ou en action secondaire de « Mes envois ».
  Justifie ton choix dans le rapport.

**Contrôle d'exhaustivité obligatoire** : chacune des 41 entrées actuelles de `Sidebar.tsx` doit avoir
une destination dans ce tableau. Écris un test unitaire qui échoue si une route de `App.tsx` présente
dans l'ancien menu n'est plus atteignable depuis la nouvelle configuration (menu, onglets, terrain,
administration ou cloche).

---

## 5. Renommages (libellés uniquement, jamais les URLs)

| Actuel | Nouveau libellé |
|---|---|
| Control Tower | Synthèse d'exploitation |
| Tronçons routiers | Routes (onglet) — garder « tronçon » dans les écrans |
| Moteur de programmation | Scénarios budgétaires |
| Aide à la décision | Priorités d'entretien |
| Points à contrôler | Tronçons à vérifier |
| Validation des relevés (terrain) | Relevés terrain à valider |
| Validation des portions | Portions à valider |
| Conflits de synchronisation | Envois à réconcilier |
| Lots d'import | Imports de données |
| Relevé en véhicule | Importer une trace GPS |
| Relevés envoyés | Mes envois / Relevés reçus (selon le rôle) |
| Observation de la Terre | Images satellite |
| Info Route et bulletin | Info Route |
| Barèmes de coût | Prix unitaires |
| Péages / Pesages | Péages et pesages |

Mets à jour en cohérence : libellés du menu, `handle.title` des routes (titre d'en-tête), titres `<h1>`
des pages, `MODULES[].label` (écran Utilisateurs), recherche globale si elle affiche des noms de module.
Crée `frontend/src/lib/glossaire.ts` comme **source unique** des libellés + une phrase d'explication par
écran (utilisée en sous-titre de page et en infobulle).

---

## 6. Menu adapté au rôle (filtrage par rôle ET `modulesAutorises`, comme aujourd'hui)

| Rôle | Ce qu'il voit | Page d'arrivée |
|---|---|---|
| LECTEUR (direction, décideurs) | Accueil, Carte, Patrimoine, Rapports (+ Travaux et budget en lecture si autorisé) | `/` |
| INSPECTEUR | Mode terrain en premier, Carte, Patrimoine, Surveillance | `/terrain` |
| GESTIONNAIRE | 7 espaces + À valider (avec compteur) + Administration partielle | `/` |
| ADMIN | Tout + Administration complète | `/` |

- Un espace dont tous les onglets sont refusés n'apparaît pas. Un onglet refusé n'apparaît pas.
- La redirection d'arrivée INSPECTEUR → `/terrain` ne s'applique qu'à l'arrivée sur `/` après connexion
  (ne jamais empêcher un inspecteur d'ouvrir `/` volontairement).
- **Ne pas inventer de droits** : reprends exactement les rôles des gardes de `App.tsx` pour chaque route.

---

## 7. Agencement : un gabarit unique pour tous les écrans

### 7.1 Coquille applicative
- **Menu latéral** : icône + libellé, 7 entrées max visibles, état actif or (`border-gold`), repliable en
  barre d'icônes (64 px) avec infobulles ; préférence mémorisée (localStorage, try/catch). Mobile : tiroir
  actuel conservé (Échap, fond cliquable). L'entrée active est l'**espace**, pas la sous-page.
- **En-tête** : titre de l'espace, recherche globale, cloche Alertes (compteur), statut de synchro, menu
  utilisateur regroupant (dans un `DropdownMenu`) : nom, rôle, Sécurité du compte, Session locale,
  Déconnexion, Déconnecter tous les appareils. Objectif : libérer l'en-tête des 5 boutons actuels.
- **Fil d'Ariane** : Espace › Onglet › Fiche.

### 7.2 Gabarit de page (`PageEspace`)
Ordre fixe, de haut en bas :
1. Titre (h1) + **une phrase** « à quoi sert cet écran » (depuis `glossaire.ts`) ;
2. **Une seule action principale** (bouton or, à droite) ; actions secondaires dans un menu « ⋯ » ;
3. Barre d'onglets de l'espace (`EspaceOnglets`, `role="tablist"`, liens `NavLink`, défilement horizontal
   sur mobile, compteurs optionnels) ;
4. Badges d'état compacts (ex. « Provisoire ») ;
5. Contenu ;
6. Bouton **« ⓘ À propos de ces chiffres »** ouvrant un tiroir latéral (`dialog` Radix) qui contient les
   avertissements méthodologiques déplacés (périmètre, sources, ce que l'écran ne couvre pas).

### 7.3 États obligatoires sur chaque écran touché
Chargement (squelettes), vide (message utile + action), erreur (message + « Réessayer »), hors-ligne
(composant `IndisponibleHorsLigne` existant), succès (toast).

---

## 8. Composants à créer (TypeScript strict, typés, testés)

- `frontend/src/lib/navigation.ts` — **configuration déclarative unique** : espaces, onglets, icônes,
  rôles, clés de module, ordre. `Sidebar`, `EspaceOnglets`, fil d'Ariane, accueil terrain et test
  d'exhaustivité la consomment. Fonctions pures : `espacesVisibles(user)`, `ongletsVisibles(espace, user)`,
  `espacePourChemin(pathname)`.
- `frontend/src/lib/glossaire.ts` — libellés + phrase d'explication par route.
- `components/layout/Sidebar.tsx` — réécrit à partir de `navigation.ts` (garder Échap, tiroir mobile,
  recherche mobile, `end` correct pour éviter deux entrées actives).
- `components/layout/EspaceOnglets.tsx` — barre d'onglets accessible, rendue par `AppLayout` selon
  `espacePourChemin` (aucune modification à faire page par page pour l'afficher).
- `components/layout/FilAriane.tsx`.
- `components/layout/MenuUtilisateur.tsx` — regroupe les actions de compte de l'en-tête.
- `components/layout/ClocheAlertes.tsx`.
- `components/InfoMethodologie.tsx` — tiroir « ⓘ À propos de ces chiffres ».
- `pages/TerrainAccueilPage.tsx` — accueil du mode terrain (nouvelle route `/terrain`, gros contrôles,
  contraste renforcé, fonctionne hors-ligne).
- Compteur « À valider » : réutiliser les requêtes existantes des 5 écrans (TanStack Query, même
  `queryKey` pour profiter du cache) ; si une source n'expose pas de total, ne pas l'inventer.

---

## 9. Plan d'exécution (une étape = un commit, rapport à chaque étape)

### Étape 1 — Menu (gain immédiat, risque faible)
`navigation.ts`, `glossaire.ts`, nouvelle `Sidebar` (7 espaces, icônes, rôles, repli), cloche Alertes,
Administration en bas, bouton Mode terrain, renommages des libellés et `handle.title`.
**Critères** : ≤ 9 entrées visibles pour GESTIONNAIRE, ≤ 5 pour LECTEUR ; test d'exhaustivité vert ;
aucune URL modifiée ; `npm run build`, `npm run lint`, `npm test` verts.

### Étape 2 — Espaces à onglets
`EspaceOnglets` intégré à `AppLayout`, `FilAriane`, `MenuUtilisateur`, gabarit `PageEspace` appliqué aux
en-têtes des pages (titre + phrase + action principale).
**Critères** : chaque route de l'ancien menu est atteignable en ≤ 2 clics ; navigation clavier complète
dans les onglets (flèches gauche/droite, Début/Fin) ; rendu vérifié à 360, 768, 1280 et 1920 px.

### Étape 3 — Mode terrain et « À valider »
`/terrain` + tuiles, redirection d'arrivée INSPECTEUR, compteur À valider.
**Critères** : un relevé de roulage en cours n'est jamais interrompu par la navigation ; `/terrain`
utilisable hors-ligne ; tests e2e terrain existants verts.

### Étape 4 — Allègement des écrans
Déplacer les blocs d'avertissement permanents vers `InfoMethodologie` (en commençant par Control Tower,
Moteur de programmation, Points à contrôler, Qualité, Cellule de veille). Badge compact conservé pour
tout statut qui conditionne une décision.
**Critères** : aucune phrase méthodologique supprimée (diff à l'appui) ; la zone visible au-dessus de la
ligne de flottaison montre d'abord les chiffres utiles.

---

## 10. Tests et preuves attendus

- Tests unitaires (Vitest) : `navigation.ts` (filtrage par rôle et par module, exhaustivité des 41
  entrées, `espacePourChemin`), `EspaceOnglets` (aria, clavier), `Sidebar` (une seule entrée active).
- Mettre à jour les tests existants qui ciblent les anciens libellés **sans affaiblir leurs assertions**.
- e2e Playwright (`e2e/`) : parcours LECTEUR (Accueil → Carte → Rapports), GESTIONNAIRE (À valider →
  Relevés terrain), INSPECTEUR (connexion → `/terrain` → Enregistrer en roulant).
- Contrôle accessibilité (axe ou équivalent) sur menu, onglets, accueil terrain : 0 violation sérieuse.
- Captures avant/après des écrans clés à 1280 px et 360 px, déposées dans `docs/ux/captures/`.

---

## 11. Livrables

1. Code sur la branche `ux/simplification-navigation`, commits atomiques par étape.
2. `docs/ux/NAVIGATION.md` : carte de navigation finale (espaces, onglets, rôles), tableau de
   correspondance ancien libellé → nouvel emplacement (pour la formation des utilisateurs).
3. `docs/ux/RAPPORT_SIMPLIFICATION.md` : ce qui a été fait, compromis, ce qui reste, résultats des tests,
   points à valider par la Direction.
4. Une note courte « Ce qui change pour vous » (une demi-page, langage non technique) destinée au
   Directeur et aux agents.

---

## 12. Quand t'arrêter et demander

Arrête-toi et pose la question (sans deviner) si :
- une route n'a pas de place évidente dans les 7 espaces ;
- un renommage touche un terme réglementaire ou contractuel (bailleur, marché, ONR/BDR) ;
- une simplification imposerait de modifier le backend, les droits ou le hors-ligne ;
- un test existant ne peut passer qu'en affaiblissant son assertion.

## 13. Ce qu'il ne faut PAS faire

- Fusionner physiquement des pages ou réécrire leur logique métier : on réorganise l'accès, pas le métier.
- Ajouter une dépendance lourde (bibliothèque de navigation, nouveau kit UI).
- Cacher une fonctionnalité derrière un rôle sans que la route le fasse déjà.
- Supprimer un texte d'avertissement au lieu de le déplacer.
- Introduire des libellés anglais.
