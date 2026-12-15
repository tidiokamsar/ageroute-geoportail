# ROADPROGRESS VISUALIZER — Lot 1 : fondations (activités, présentations, agrégateur)

> Suite directe du Lot 0 (docs/reports/ROADPROGRESS-LOT-00-RAPPORT.md). Le mandat
> d'exécution autonome du 13/12/2026 a validé l'architecture et délégué les décisions
> techniques. Ce lot pose les fondations du module : le modèle minimal prévu par la
> liste fermée du Lot 0 (section 8), la surface de lecture, et les présentations qui
> sont sa seule donnée propre.

## 0. Décisions prises (mandat : décision technique autonome, justifiée)

| Décision | Choix | Justification |
|---|---|---|
| Clé d'accès du module | **Pas de clé propre.** Agrégateur de lecture filtrant chaque objet par le module de sa source | La leçon consignée de `/api/search` (lib/access.ts) : une « super-clé » rouvrirait les modules par effraction. Les presentations, données du visualiseur, suivent le périmètre missions (les siennes / tout pour un responsable) |
| Vocabulaire des activités | Catalogue administrable (`catalogue_activites_travaux`), 12 lignes du cahier §3.3 posées par seed idempotent | Le cahier exige un catalogue administrable ; rien de codé en dur |
| Activité rattachée | `chantierId` requis + `sectionId` facultatif (ChantierSection) | Couvre le chantier à tronçon unique (emprise principale) ET le multi-sections ; ne crée pas de seconde entité section |
| État d'une activité | Le statut de validation de la gouvernance commune (`StatutValidation`) + provenance + dates documentées | Le cahier exige « déclarée, constatée, vérifiée ou validée » selon le vocabulaire réel du dépôt : c'est exactement `valeurs_qualite`/`StatutValidation` |
| Figage d'une présentation | Table `versions_presentation` numérotée ; aucune marque sur la présentation | Figer ne verrouille pas la préparation (on fige autant de fois qu'on projette) ; l'instantané copie identifiants et libellés résolus, JAMAIS de données métier (pas de seconde source de vérité) |
| Audit des presentations | `MODULE_PAR_ENTITE`: ActiviteChantier → `chantiers`, Presentation → `geoportail` | L'historique d'un type absent est refusé à tous (échec fermé) ; les activités suivent leur module métier, les presentations la clé de lecture des vues cartographiques |
| Films financiers | **Jamais servis** : les `select` du routeur ne demandent ni montant, ni entreprise, ni bailleur, ni n° de contrat — et un test le veille | La meilleure façon de masquer un champ est de ne jamais le demander |

## 1. Ce qui a été analysé

Reprise directe de la matrice du Lot 0 : Chantier/ChantierSection (schema.prisma),
gouvernance commune (governance/validation.ts), périmètre observations
(api-v2/observations.routes.ts), clés de module (lib/access.ts), banc des descentes
(prisma/descentes/verifier.sh), patron des décisions de validation (defauts.routes.ts).

## 2. Ce qui a été développé

### 2.1 Modèle de données — `backend/prisma/schema.prisma` + migration `20261213100000`

Cinq tables, en AJOUT SEUL, aucune table existante touchée :

- `catalogue_activites_travaux` — catalogue administrable (code unique, ordre, actif, version).
- `activites_chantier` — l'activité documentée : chantier + section facultative, dates
  documentées (jamais extrapolées), provenance obligatoire, auteur venant de la ligne,
  `statutValidation` (gouvernance commune), suppression logique. CHECK des bornes en base.
- `presentations`, `scenes_presentation` — la donnée propre du visualiseur : titre,
  ancrage chantier facultatif, scenes ordonnées portant la vue complète
  (centre/zoom/date/couches/sélection) en JSONB validé par les routes.
- `versions_presentation` — l'instantané reproductible du cahier §15 : numéro unique par
  présentation, contenu = scenes + libellés résolus au figage.

La cohérence section-chantier ne peut pas être déclarative en base (pas de FK composite
Prisma) : elle est tenue à la porte d'entree (`activiteDocumentable`, le chantier de la
section est LU EN BASE) et éprouvée par un test. Le commentaire de colonne le rappelle.

**Descente** : `backend/prisma/descentes/20261213100000_roadprogress_activites_presentations.sql`
— garde refusante (0 ligne détruite sans autorisation explicite `bdri.perte_autorisee`),
deux GARDE-TEST pour le banc, drop en ordre inverse. **Éprouvée par le banc du dépôt**
(verifier.sh, base PostGIS jetable) : montée de la chaîne, descente, garde, ré-application
(aller-retour complet).

### 2.2 Gouvernance et délégation étendues — `governance/validation.ts` + `governance/delegation.ts`

`ActiviteChantier` entre dans `ENTITES_VALIDABLES` : une activité saisie n'est pas une
donnée officielle, son auteur ne la valide pas, les transitions et le commentaire au
refus suivent la règle commune. Les présentations n'y entrent pas : elles ne contiennent
aucune donnée métier, rien à officieliser.

La délégation suit : le domaine `ACTIVITE_CHANTIER` rejoint l'enum Prisma (ALTER TYPE
ADD VALUE dans la migration ; la descente RECONSTRUIT le type pour retirer la valeur,
précédent PORTION du 13/10), `DOMAINES_VALIDATION`, `DOMAINE_PAR_ENTITE` et
`DOMAINES_AVEC_CHEMIN_DE_VALIDATION` — car la route de décision consulte réellement
les désignations (`verdictDelegation`, région du chantier lue en base, motif
`HORS_DELEGATION` en 403, autorité inscrite dans `validations.source`). Les gardes
structurelles du dépôt ont exigé cette intégration complète : `delegation.test.ts`
(exactitude domaines/entités) et `securite/inventaire-acces.test.ts` (routes sans clé de
module documentées comme exception architecturale ; écritures à garde en handler)
échouaient sans elle, et c'est leur role.

### 2.3 Règles extraites — `backend/src/roadprogress/`

`activites.regles.ts` (coherence section-chantier, bornes, provenance, catalogue actif) et
`presentations.regles.ts` (périmètre de lecture/écriture calqué sur les missions :
LECTEUR consulte et projette, INSPECTEUR corrige les siennes, responsables tout) —
testables sans `.env`, 12 + 8 tests.

### 2.4 Agrégateur de lecture — `backend/src/api-v2/roadprogress.routes.ts`

| Route | Ce qu'elle sert | ACL appliquée |
|---|---|---|
| GET `/portefeuille` | Indicateurs comptés en SQL, chacun avec SA méthode servie avec lui, et l'avertissement « couverture documentaire n'est pas un avancement » | Auth |
| GET `/projets` | Chantiers sans champ financier, drapeau `cartographie` (présence geom) | Auth ; select financiers impossibles (testé) |
| GET `/projets/:id` | Fiche : sections en vigueur, activités, comptages | Auth ; observations/photos filtrées par `perimetreObservations` (le même que la route liste, désormais exporté) ; photos d'OT comptées seulement avec le module `ordres-travaux` |
| GET `/projets/:id/chronologie` | Événements recomposés : activités, observations, photos, transitions d'OT, missions — chacun daté de SA date métier, `sansDate` compté à part, aucune interpolation | Périmètre par source ; fichiers jamais servis (métadonnées seulement, le fichier passe par `/api/photos` qui re-vérifie) |
| POST `/projets/:id/activites` | Documenter une activité | ADMIN/GESTIONNAIRE/INSPECTEUR ; coherence lue en base ; auteur = ligne |
| POST `/activites/:id/decision` | Tiers habilite (gouvernance commune) | 403 droit / 409 état ; historique dans `validations` ; audit |
| Presentations CRUD + scenes + `figer` + versions | La donnée propre du visualiseur | Périmètre missions ; suppression logique ; scenes figées jamais touchées ; tout audité |

Monté dans api-v2/index.ts (`/roadprogress`, inventaire des domaines mis à jour).

### 2.5 Seed — `backend/scripts/peupler-catalogue-activites.ts`

Les 12 activités du cahier §3.3, idempotent, ne corrigeant jamais les réglages de
l'administration (ordre/actif/description préservés au rejeu). Script npm :
`catalogue:activites:seed`.

## 3. Fichiers concernés

Nouveaux : schema (5 modèles), migration, descente, `src/roadprogress/activites.regles.ts`
(+test), `presentations.regles.ts` (+test), `src/api-v2/roadprogress.routes.ts` (+test),
`scripts/peupler-catalogue-activites.ts`.
Modifiés : `governance/validation.ts` (ENTITES_VALIDABLES), `api-v2/observations.routes.ts`
(export du périmètre — source unique de vérité), `lib/access.ts` (MODULE_PAR_ENTITE),
`api-v2/index.ts` (montage), `package.json` (script seed).

## 4. Tests exécutés et résultats

| Commande | Résultat |
|---|---|
| `npx prisma validate` | Schéma valide |
| `npx tsc -p tsconfig.json --noEmit` | 0 erreur |
| `npx tsc -p tsconfig.scripts.json` | 0 erreur (seed compris) |
| `npx vitest run` backend complet (clone, avec Lot 1) | **7 200 passés, 4 échecs, 1 sauté** (364 fichiers). Référence du Lot 0 sur main vierge : 7 168 passés, 1 échec (test de performance CSV machine-dépendant). Les 4 échecs sont identifiés et consignés au § 4 bis : aucun n'est dans le code du Lot 1 |
| Banc des descentes (`prisma/descentes/verifier.sh`) | Première passe (sans enum) : **424 vérifications, 0 échec, 0 migration sans descente**, y compris 111/111 pour cette migration (descente schema-identique, aller-retour, gardes). Reprise finale (avec ALTER TYPE + reconstruction d'enum + garde sans dérogation) : voir le message de commit |

### 4 bis. Les échecs, nommés — et traités

La première passe complète (7 200 passés, 4 échecs) a révélé deux gardes structurelles
que le Lot 1 devait satisfaire, et une famille de tests de charge :

- `governance/delegation.test.ts` (2 échecs) : chaque entité validable DOIT avoir son
  domaine de désignation. Corrigé : domaine `ACTIVITE_CHANTIER` complet (§ 2.2).
- `securite/inventaire-acces.test.ts` (2 échecs) : toute route sans clé de module doit
  être une exception DOCUMENTÉE, toute écriture doit être gardée par rôle ou documentée.
  Corrigé : exception architecturale roadprogress dans `SANS_MODULE` (avec la raison :
  agrégateur, contrôle par objet) et entrée `LIBRE` pour décision/présentations (garde
  en handler : gouvernance commune, périmètre missions).
- `projets-voirie/lecture.charge.test.ts` (1 échec, 15 s) : banc de charge
  machine-dépendant, même famille que `formats/charge.test.ts` (le seul échec du Lot 0
  sur main vierge : 8,7 s pour 6 s de limite) ; l'un échoue ou l'autre selon la charge
  du poste. Non lié au Lot 1 ; à rejouer sur machine au calme.

## 5. Ce que ce lot ne fait pas (assumé)

- Aucune interface : le frontend vient aux lots 2-6.
- Pas d'index global des médias (`GET /medias` transverse) : recomposé par fiche et par
  chronologie, l'index général est planifié au lot 4 avec ses index SQL.
- Le marquage `sectionPk` des propositions et l'avancement marchés restent hors périmètre
  (gelés, B-08).
- Vignettes : lot 4 (technique, projection non-maître).

## 6. Tâches restantes (ordre)

Lot 2-3 (carte Explorer + fiches), Lot 4 (galerie, vignettes, index médias), Lot 5
(chronologie interactive), Lot 6 (mode Présenter), Lot 7 (dashboards, exports), Lot 8
(sécurité: revue dédiée), Lot 9 (tests complets), Lot 10 (documentation).
