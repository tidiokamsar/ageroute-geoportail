-- Referentiel du reseau routier national et situation des travaux par section (mandat du 14/12/2026).
-- Source : fichier « RESEAU ROUTIER NATIONAL.xls » (une ligne par section : route, origine, extremite, revetement, distance,
-- mention de travaux). Contrat : docs/reseau-national/CONTRAT-RESEAU-NATIONAL.md.
--
-- ADDITIVE : trois tables neuves, aucune table existante modifiee, aucune ligne existante touchee. Les troncons ne sont ni crees
-- ni modifies : une section du fichier est RAPPROCHEE de troncons existants (table de liaison), avec un statut de correspondance.
-- REMPLACEMENT SANS PERTE : un nouvel import devient l'import actif et l'ancien passe inactif ; rien n'est supprime (historique).

CREATE TABLE IF NOT EXISTS "reseau_national_imports" (
  "id"               TEXT PRIMARY KEY,
  "source"           TEXT NOT NULL,
  "feuille"          TEXT,
  "dateReference"    DATE NOT NULL,
  "empreinte"        TEXT NOT NULL,
  "nbSections"       INTEGER NOT NULL,
  "actif"            BOOLEAN NOT NULL DEFAULT TRUE,
  "remplaceImportId" TEXT REFERENCES "reseau_national_imports"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "importeParId"     TEXT REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Un seul import actif a la fois : la carte, les filtres et les exports lisent celui-la.
CREATE UNIQUE INDEX IF NOT EXISTS "reseau_national_imports_un_actif" ON "reseau_national_imports" ("actif") WHERE "actif";

CREATE TABLE IF NOT EXISTS "reseau_national_sections" (
  "id"                 TEXT PRIMARY KEY,
  "importId"           TEXT NOT NULL REFERENCES "reseau_national_imports"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "ligneSource"        INTEGER NOT NULL,
  "route"              TEXT NOT NULL,
  "rang"               INTEGER NOT NULL,
  "origine"            TEXT,
  "extremite"          TEXT,
  "revetementSource"   TEXT,
  "distanceKm"         DOUBLE PRECISION,
  "mention"            TEXT,
  "situation"          TEXT NOT NULL,
  "situationMotif"     TEXT,
  "correspondance"     TEXT NOT NULL,
  "confiance"          DOUBLE PRECISION,
  "criteres"           JSONB NOT NULL DEFAULT '{}',
  "longueurTronconsKm" DOUBLE PRECISION,
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rns_situation" CHECK ("situation" IN ('CONSTRUCTION_EN_COURS', 'RECONSTRUCTION_EN_COURS', 'MARCHE_ATTRIBUE', 'EN_PROJET',
    'ACHEVE_CONFIRME', 'SITUATION_PARTICULIERE', 'A_VERIFIER', 'SANS_INFORMATION')),
  CONSTRAINT "rns_correspondance" CHECK ("correspondance" IN ('EXACTE', 'FORTE', 'PARTIELLE', 'A_VERIFIER', 'SANS_CORRESPONDANCE')),
  CONSTRAINT "rns_confiance" CHECK ("confiance" IS NULL OR ("confiance" >= 0 AND "confiance" <= 1)),
  CONSTRAINT "rns_rang" CHECK ("rang" >= 1),
  CONSTRAINT "rns_distance" CHECK ("distanceKm" IS NULL OR "distanceKm" >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "reseau_national_sections_import_route_rang" ON "reseau_national_sections" ("importId", "route", "rang");
CREATE INDEX IF NOT EXISTS "reseau_national_sections_situation" ON "reseau_national_sections" ("importId", "situation");

CREATE TABLE IF NOT EXISTS "reseau_national_sections_troncons" (
  "sectionId" TEXT NOT NULL REFERENCES "reseau_national_sections"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "tronconId" TEXT NOT NULL REFERENCES "troncons"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY ("sectionId", "tronconId")
);
CREATE INDEX IF NOT EXISTS "reseau_national_sections_troncons_troncon" ON "reseau_national_sections_troncons" ("tronconId");
