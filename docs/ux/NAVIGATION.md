# Carte de navigation de la Console BDRI

Chantier « Simplification de la navigation, des modules et de l'agencement » (branche `ux/simplification-navigation`,
cahier : `PROMPT_MAITRE_SIMPLIFICATION_NAVIGATION.md`). Document de référence pour la formation des utilisateurs.

La configuration réelle est dans `frontend/src/lib/navigation.ts` (espaces, onglets, droits) et
`frontend/src/lib/glossaire.ts` (libellés et phrases). En cas d'écart, le code fait foi ; le test
`frontend/src/lib/navigation.test.ts` vérifie que ce tableau ne dérive pas des gardes de `App.tsx`.

**Aucune adresse n'a changé.** Les favoris, liens partagés et permaliens continuent de fonctionner. Une seule adresse est
ajoutée : `/terrain` (accueil du mode terrain).
Ajout ultérieur (RoadProgress Lot 2, 16/12/2026) : `/chantiers/evolution`, onglet « Évolution des travaux » de l'espace
« Travaux et budget », gardé par le module `chantiers` (préfixe de l'adresse) ; il ne rend l'espace visible à aucun compte
qui ne le voyait pas déjà.

## 1. Le menu

De haut en bas :

1. **Passer en mode terrain** (bouton or) : tout compte qui a le module Inspections.
2. **Les 7 espaces** (icône + libellé), chacun répondant à une question.
3. **Autres espaces (n)** : pour un lecteur ou un agent, les espaces autorisés qui ne sont pas les siens au quotidien
   sont regroupés ici, à un clic. Rien n'est retiré.
4. **Administration**, épinglée en bas.
5. **Réduire le menu** : barre d'icônes de 64 px (grand écran). Le choix est mémorisé sur le poste.

Dans l'en-tête : la **cloche des alertes** (avec le nombre d'alertes), l'état de la synchronisation, et le **menu du compte**
(nom, rôle, Sécurité du compte, Session locale, Déconnexion, Déconnecter tous les appareils).

Sous l'en-tête de chaque page : le **fil d'Ariane** (Espace › Page › Fiche) et la **barre des pages** de l'espace (présentée
comme des onglets ; techniquement une navigation : chaque élément ouvre une autre page).

## 2. Les espaces et leurs onglets

Colonne « Accès » : la garde de la route dans `App.tsx`. « Tous » = tout compte connecté. Le module indiqué
s'ajoute au rôle (un compte non administrateur doit l'avoir dans ses modules autorisés).

| Espace (icône) | Question | Onglet | Adresse | Accès | Module |
|---|---|---|---|---|---|
| **Accueil** (`Home`) | Où en est le réseau ? | Vue d'ensemble | `/` | Tous | dashboard |
| | | Synthèse d'exploitation | `/control-tower` | Tous | aucun |
| **Carte** (`Map`) | Où est-ce ? | Géoportail (plein écran, sans onglets) | `/geoportail` | Tous | geoportail |
| **Patrimoine** (`Landmark`) | Qu'est-ce qu'on possède ? | Routes | `/troncons` | Tous | troncons |
| | | Ouvrages d'art | `/ouvrages` | Tous | ouvrages |
| | | Points noirs | `/points-noirs` | Tous | points-noirs |
| | | Péages et pesages | `/postes` | Tous | postes |
| | | Gestion des portions | `/portions/gestion` | Tous | aucun |
| | | Audit du référentiel | `/troncons/audit` | Tous | troncons |
| **Travaux et budget** (`HardHat`) | Que faut-il faire, avec quel argent ? | Chantiers | `/chantiers` | Tous | chantiers |
| | | Évolution des travaux (RoadProgress, Explorer) | `/chantiers/evolution` | Tous | chantiers |
| | | Ordres de travaux | `/ordres-travaux` | Tous | ordres-travaux |
| | | Marchés | `/marches` | Tous | marches |
| | | Programmation | `/programmation` | Tous | programmation |
| | | Priorités d'entretien | `/decision` | Tous | decision |
| | | Scénarios budgétaires | `/programmation/moteur` | ADMIN, GESTIONNAIRE | programmation |
| | | Projets de voirie | `/projets-voirie` | Tous | projets-voirie |
| **Surveillance** (`Radar`) | Que se passe-t-il sur la route ? | Inspections | `/inspections` | Tous | inspections |
| | | Relevés reçus (« Mes envois » pour un agent) | `/inspections/releve/envoyes` | Tous | inspections |
| | | Main courante | `/exploitation/main-courante` | Tous | aucun |
| | | Cellule de veille | `/veille` | Tous | aucun |
| | | Patrouilles | `/exploitation/patrouilles` | Tous | aucun |
| | | Info Route | `/exploitation/info-route` | Tous | aucun |
| | | Images satellite | `/teledetection` | Tous | teledetection |
| | | Missions terrain | `/inspections/missions` | ADMIN, GESTIONNAIRE | inspections |
| | | Registre des défauts | `/inspections/defauts/registre` | ADMIN, GESTIONNAIRE | inspections |
| **À valider** (`Inbox`, compteur) | Qu'est-ce qui attend ma décision ? | Relevés terrain à valider | `/inspections/defauts/validation` | ADMIN, GESTIONNAIRE | inspections |
| | | Mises à jour à valider | `/inspections/mises-a-jour` | ADMIN, GESTIONNAIRE | inspections |
| | | Portions à valider | `/portions/validation` | Tous | aucun |
| | | Tronçons à vérifier | `/inspections/a-controler` | ADMIN, GESTIONNAIRE | inspections |
| | | Envois à réconcilier | `/inspections/conflits` | ADMIN, GESTIONNAIRE | inspections |
| | | Imports de données | `/imports` | ADMIN, GESTIONNAIRE | aucun |
| **Rapports** (`FileBarChart`) | Que dois-je présenter ? | Rapports | `/rapports` | Tous | rapports |
| | | Rapport bailleur | `/rapports/bailleur` | Tous | rapports |
| | | Qualité des données | `/qualite` | Tous | aucun |
| | | Base documentaire | `/documents` | Tous | documents |

Hors menu principal :

| Emplacement | Libellé | Adresse | Accès | Module |
|---|---|---|---|---|
| Cloche de l'en-tête (`Bell`) | Alertes | `/alertes` | Tous | alertes |
| Bouton « Passer en mode terrain » (`Smartphone`) | Mode terrain (accueil) | `/terrain` (**nouvelle**) | Tous | aucun (les tuiles suivent inspections) |
| Tuile « Inspecter ici » | Inspection terrain | `/inspections/terrain` | Tous | inspections |
| accès secondaire | Relever un défaut | `/inspections/terrain/defauts` | Tous | inspections |
| accès secondaire | Noter une observation | `/inspections/terrain/observations` | Tous | inspections |
| Tuile « Enregistrer en roulant » | Enregistrer en roulant | `/inspections/releve/enregistrer` | Tous | inspections |
| Tuile « Qualifier ma portion » | Portions terrain | `/inspections/terrain/portions` | Tous | inspections |
| Tuile « Mes envois » | Relevés reçus / Mes envois | `/inspections/releve/envoyes` | Tous | inspections |
| action secondaire de « Mes envois » | Importer une trace GPS | `/inspections/releve` | Tous | inspections |
| **Administration** (`Settings`, bas du menu) | Utilisateurs | `/utilisateurs` | ADMIN | — |
| | Validateurs | `/gouvernance` | ADMIN ou compte « peut désigner » | — |
| | Paramètres | `/administration` | ADMIN | — |
| | Prix unitaires | `/administration/baremes` | ADMIN, GESTIONNAIRE | aucun |
| | Catalogue des défauts | `/inspections/defauts/catalogue` | ADMIN, GESTIONNAIRE | inspections |
| | Configuration de la veille | `/veille/configuration` | ADMIN, GESTIONNAIRE | aucun |
| Menu du compte | Sécurité du compte | `/securite` | Tous | — |

Règles d'affichage : un onglet refusé n'apparaît pas ; un espace dont tous les onglets sont refusés n'apparaît pas ; un
lien masqué n'est jamais une protection (la garde de la route reste).

## 3. Menu selon le rôle

Hypothèse de comptage : le compte a tous les modules (sauf mention). « Entrées » = destinations visibles d'emblée
(mode terrain + espaces + administration) ; le bouton « Autres espaces » n'est pas compté.

| Rôle | Visibles d'emblée | Sous « Autres espaces » | Entrées avant | Entrées après | Arrivée après connexion |
|---|---|---|---|---|---|
| LECTEUR (tous modules) | Mode terrain, Accueil, Carte, Patrimoine, Travaux et budget, Rapports | Surveillance, À valider | 36 | 6 | `/` |
| LECTEUR sans module Inspections (décideur) | Accueil, Carte, Patrimoine, Travaux et budget, Rapports | Surveillance, À valider | 26 | 5 | `/` |
| INSPECTEUR (tous modules) | Mode terrain, Carte, Patrimoine, Surveillance | Accueil, Travaux et budget, À valider, Rapports | 36 | 4 | `/terrain` |
| GESTIONNAIRE (tous modules) | Mode terrain, les 7 espaces, Administration (partielle) | — | 45 (46 s'il peut désigner) | 9 | `/` |
| ADMIN | Mode terrain, les 7 espaces, Administration (complète) | — | 48 | 9 | `/` |

« Entrées avant » : liens de l'ancien menu visibles pour ce rôle (ancien `Sidebar.tsx`, 48 liens au total). L'ancien menu
montrait aussi à un lecteur ou un agent « Missions terrain » et « Registre des défauts », que leur route refuse (renvoi vers
l'accueil) : le nouveau menu ne les propose plus qu'à ADMIN et GESTIONNAIRE, comme la route.

## 4. Correspondance ancien libellé → nouvel emplacement

Les 48 entrées de l'ancien menu (le cahier en annonçait 41 ; le menu en comptait 48 au départ du chantier).

| Ancienne section | Ancien libellé | Nouvel emplacement | Nouveau libellé |
|---|---|---|---|
| PILOTAGE | Tableau de bord | Accueil | Vue d'ensemble |
| PILOTAGE | Control Tower | Accueil | Synthèse d'exploitation |
| PILOTAGE | Géoportail | Carte | Géoportail |
| PILOTAGE | Alertes | Cloche de l'en-tête | Alertes |
| PILOTAGE | Rapports | Rapports | Rapports |
| PILOTAGE | Rapport bailleur | Rapports | Rapport bailleur |
| PILOTAGE | Aide à la décision | Travaux et budget | Priorités d'entretien |
| PILOTAGE | Barèmes de coût | Administration | Prix unitaires |
| PILOTAGE | Qualité des données | Rapports | Qualité des données |
| PATRIMOINE | Tronçons routiers | Patrimoine | Routes |
| PATRIMOINE | Audit du référentiel | Patrimoine | Audit du référentiel |
| PATRIMOINE | Ouvrages d'art | Patrimoine | Ouvrages d'art |
| PATRIMOINE | Points noirs | Patrimoine | Points noirs |
| PATRIMOINE | Péages / Pesages | Patrimoine | Péages et pesages |
| TRAVAUX | Chantiers | Travaux et budget | Chantiers |
| TRAVAUX | Projets de voirie | Travaux et budget | Projets de voirie |
| TRAVAUX | Ordres de travaux | Travaux et budget | Ordres de travaux |
| TRAVAUX | Marchés | Travaux et budget | Marchés |
| TRAVAUX | Programmation | Travaux et budget | Programmation |
| TRAVAUX | Moteur de programmation | Travaux et budget | Scénarios budgétaires |
| TRAVAUX | Inspections | Surveillance | Inspections |
| TRAVAUX | Missions terrain | Surveillance | Missions terrain |
| TRAVAUX | Registre des défauts | Surveillance | Registre des défauts |
| TRAVAUX | Validation des relevés | À valider | Relevés terrain à valider |
| TRAVAUX | Mises à jour à valider | À valider | Mises à jour à valider |
| TRAVAUX | Points à contrôler | À valider | Tronçons à vérifier |
| TRAVAUX | Validation des portions | À valider | Portions à valider |
| TRAVAUX | Conflits de synchronisation | À valider | Envois à réconcilier |
| TRAVAUX | Catalogue des défauts | Administration | Catalogue des défauts |
| TRAVAUX | Lots d'import | À valider | Imports de données |
| RELEVÉ TERRAIN | Enregistrer en roulant | Mode terrain (tuile) | Enregistrer en roulant |
| RELEVÉ TERRAIN | Relevés envoyés | Mode terrain (tuile) et Surveillance (onglet) | Mes envois / Relevés reçus |
| RELEVÉ TERRAIN | Relevé en véhicule | Mode terrain (action de « Mes envois ») | Importer une trace GPS |
| RELEVÉ TERRAIN | Inspection terrain | Mode terrain (tuile) | Inspecter ici |
| RELEVÉ TERRAIN | Défauts terrain | Mode terrain (sous « Inspecter ici ») | Relever un défaut |
| RELEVÉ TERRAIN | Portions terrain | Mode terrain (tuile) | Qualifier ma portion |
| RELEVÉ TERRAIN | Gestion des portions | Patrimoine | Gestion des portions |
| RELEVÉ TERRAIN | Observations terrain | Mode terrain (sous « Inspecter ici ») | Noter une observation |
| EXPLOITATION | Main courante | Surveillance | Main courante |
| EXPLOITATION | Cellule de veille | Surveillance | Cellule de veille |
| EXPLOITATION | Patrouilles | Surveillance | Patrouilles |
| EXPLOITATION | Info Route et bulletin | Surveillance | Info Route |
| EXPLOITATION | Observation de la Terre | Surveillance | Images satellite |
| EXPLOITATION | Configuration de la veille | Administration | Configuration de la veille |
| DOCUMENTATION | Base documentaire | Rapports | Base documentaire |
| ADMINISTRATION | Utilisateurs | Administration | Utilisateurs |
| ADMINISTRATION | Paramètres | Administration | Paramètres |
| ADMINISTRATION | Validateurs | Administration | Validateurs |

## 5. Clavier

- Menu : Tab parcourt les espaces ; Échap ferme le tiroir sur téléphone.
- Barre des pages (onglets) : chaque lien est atteignable par Tab ; flèches gauche et droite, Début et Fin déplacent aussi le
  focus ; Entrée ouvre la page. Une flèche ne change jamais de page.
- Menu du compte : Entrée ou Espace l'ouvre, flèches haut et bas, Échap le ferme.
- « À propos de ces chiffres » : tiroir latéral, Échap le ferme, le focus revient au bouton.
