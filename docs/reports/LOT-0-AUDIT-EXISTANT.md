# Lot 0 : audit de l'existant (14/12/2026)

Relevés faits sur la production, en lecture seule, et dans le code de `main` (8460874).

## Réseau routier

| Élément | Constat |
|---|---|
| Table | `troncons` (Prisma `Troncon`) : `code`, `nom`, `classe` (RN, RR, RU, PISTE, NON_CLASSEE), `regionId`, `longueurKm`, `revetement`, `etat`, `pkDebut`, `pkFin`, `geom` (PostGIS, `LineString` 4326), `sourceReference`, `deletedAt` |
| Réseau classé | 1 691 tronçons actifs : 621 RN (7 840 km déclarés, 551 avec PK), 1 029 RR, 41 RU ; la voirie locale (environ 260 000 voies OSM) est séparée par `sourceReference` (`voirie_locale:`, `hors_territoire:`), voir `backend/src/lib/reseau.ts` |
| Identifiant de route | `nom` = numéro (« RN1 ») ; `code` = « GN N0001 k-xxxx », où k est le rang de la section dans l'inventaire national (RN1 de 0 à 10 ; les autres à partir de 1) ; RN1 à RN42 présentes |
| Géométries | toutes de type `ST_LineString` ; longueurs calculées en `geography` |

## Module Travaux

| Élément | Constat |
|---|---|
| `chantiers` | 496 lignes importées du 23 au 29/06/2026 (314 terminés, 90 en cours, 71 planifiés, 21 suspendus) ; 8 seulement rattachées à un tronçon ; pas de géométrie propre |
| `marches`, `marches_chantiers`, `chantier_sections`, `avancement_marche`, `ordres_travaux` | vides |
| Couche de carte | « Tous les chantiers » (marqueurs par région ou tronçon) dans `GeoportailPage.tsx` |

## Interface et exports

- Géoportail : `frontend/src/pages/GeoportailPage.tsx` (rubriques « RÉSEAU ROUTIER », « PATRIMOINE », « TRAVAUX », « ALERTES ») ; export par capture d'écran (`pages/geoportail/ExportControl.tsx`, html2canvas et jsPDF).
- Exports Excel existants : `backend/src/lib/excel.ts` (exceljs).

## Droits

- Lecture des tronçons : module « troncons » (`requireModuleAccess`) ; écritures auditées (`utils/audit.ts`, `logAuditTransactionnelle`) ; types d'entité d'audit déclarés dans `lib/access.ts` (`MODULE_PAR_ENTITE`).

## Conséquences pour le mandat

1. Le rapprochement peut s'appuyer sur le rang de section porté par le code des tronçons, plus fiable qu'une comparaison de noms de localités, que le référentiel ne porte pas.
2. Les anciennes données de travaux ne sont pas reliées au réseau (8 chantiers rattachés sur 496) : les remplacer comme couche de référence ne fait perdre aucun rattachement. Elles sont conservées, désactivées par défaut (décision 3 du fichier d'exécution).
