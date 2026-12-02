# Captures avant / après (à faire par l'architecte)

L'agent du chantier n'a pas produit les captures : elles exigent l'application connectée à une API avec des comptes de
test, et ce chantier interdisait d'utiliser les conteneurs Docker existants et de lancer les tests de bout en bout.

À produire, à 1280 px et 360 px de large, avant (`release/vague3-terrain`) et après (tête de `ux/simplification-navigation`) :

| Écran | Compte | Adresse |
|---|---|---|
| Menu et accueil | GESTIONNAIRE | `/` |
| Menu d'un lecteur | LECTEUR (compte `lecteur` du jeu e2e) | `/` |
| Accueil du mode terrain | INSPECTEUR | `/terrain` |
| Espace à onglets | GESTIONNAIRE | `/inspections/defauts/validation` |
| Synthèse d'exploitation (Control Tower) | GESTIONNAIRE | `/control-tower` |
| Scénarios budgétaires (moteur) | GESTIONNAIRE | `/programmation/moteur` |
| Tronçons à vérifier | GESTIONNAIRE | `/inspections/a-controler` |
| Qualité des données | GESTIONNAIRE | `/qualite` |
| Cellule de veille | GESTIONNAIRE | `/veille` |
| Menu replié (64 px) | ADMIN | `/` (1280 px seulement) |
| Tiroir « À propos de ces chiffres » ouvert | GESTIONNAIRE | `/control-tower` |

Nommage proposé : `<ecran>-<avant|apres>-<largeur>px.png`. La spec `e2e/specs/08-imports.spec.ts` montre comment
enregistrer une capture pleine page depuis Playwright.
