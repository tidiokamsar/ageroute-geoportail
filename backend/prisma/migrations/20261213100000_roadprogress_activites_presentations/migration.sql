-- ROADPROGRESS VISUALIZER, LOT 1 : activites de travaux documentees et presentations.
--
-- LE TROU QUE CETTE MIGRATION COMBLE
--
-- L'audit du Lot 0 (docs/reports/ROADPROGRESS-LOT-00-RAPPORT.md, section 4) avait une
-- reponse negatif a la question 3 du cahier : « quelles activites sont documentees sur
-- chaque section ? » AUCUNE. Le schema portait le decoupage spatial (chantier_sections)
-- mais aucune activite : sept types d'ordres de travaux grossiers, du texte libre
-- d'inspection, et rien qui puisse etre date, filtre ou symbolise par type. Le cahier
-- (section 3.3) exige plusieurs activites simultanees ou successives par section, avec
-- leur etat documentaire -- c'est la matiere premiere de la carte et de la chronologie.
--
-- Le second manque : rien pour memoriser une vue ni figer une presentation (section 15).
-- Trois tables ferment ce besoin, et ce sont des donnees DU VISUALISEUR -- elles ne
-- copient aucune donnee metier, seulement des identifiants stables et des libelles
-- resolus au figage.
--
-- CE QUE CETTE MIGRATION NE FAIT PAS, ET C'EST VOLONTAIRE
--
--   * Aucune colonne d'avancement, aucun montant, aucune quantite : le chantier garde
--     son avancementPct declare, ses marches gardent les series financieres. Confondre
--     couverture documentaire et avancement physique est l'erreur que le module existe
--     pour ne pas commettre.
--   * Aucune ligne semee : le catalogue des activites est pose par le script
--     peupler-catalogue-activites (idempotent, respecte les reglages de l'administration).
--   * Aucune table existante touchee : cinq tables nouvelles, en AJOUT SEUL.
--
-- LA COHERENCE SECTION-CHANTIER N'EST PAS DECLARATIVE
--
-- activites_chantier.sectionId reference chantier_sections, et chantierId reference
-- chantiers : la base ne peut pas garantir que la section appartient AU Meme chantier
-- que la colonne chantierId (aucune cle etrangere composite ne l'exprime avec Prisma).
-- Elle est verifiee a la porte d'entree des routes, avec un test qui l'exige ; le
-- commentaire du champ le rappelle.
--
-- REVERSIBILITE : voir backend/prisma/descentes/20261213100000_roadprogress_activites_presentations.sql.

-- ===================== DOMAINE DE VALIDATION =====================

-- La gouvernance exige que chaque entite validable ait son domaine de designation
-- (governance/delegation.ts : DOMAINES_VALIDATION couvre exactement ENTITES_VALIDABLES,
-- eprouve par delegation.test.ts). `ALTER TYPE ADD VALUE` est definitif en soi, mais la
-- descente reconstruit le type pour retirer la valeur, comme le precedent PORTION.
ALTER TYPE "DomaineValidation" ADD VALUE IF NOT EXISTS 'ACTIVITE_CHANTIER';

-- ===================== CATALOGUE ADMINISTRABLE =====================

CREATE TABLE IF NOT EXISTS "catalogue_activites_travaux" (
  "id"          SERIAL NOT NULL,
  "code"        TEXT NOT NULL,
  "libelle"     TEXT NOT NULL,
  "description" TEXT,
  "ordre"       INTEGER NOT NULL DEFAULT 0,
  "actif"       BOOLEAN NOT NULL DEFAULT true,
  "version"     INTEGER NOT NULL DEFAULT 1,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL,
  CONSTRAINT "catalogue_activites_travaux_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "catalogue_activites_travaux_code_key" ON "catalogue_activites_travaux" ("code");

-- ===================== ACTIVITES DOCUMENTEES =====================

CREATE TABLE IF NOT EXISTS "activites_chantier" (
  "id"               TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "chantierId"       TEXT NOT NULL REFERENCES "chantiers"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "sectionId"        TEXT REFERENCES "chantier_sections"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "catalogueId"      INTEGER NOT NULL REFERENCES "catalogue_activites_travaux"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "debutLe"          TIMESTAMP(3),
  "finLe"            TIMESTAMP(3),
  "source"           TEXT NOT NULL,
  "constateParId"    TEXT NOT NULL REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "notes"            TEXT,
  "statutValidation" "StatutValidation" NOT NULL DEFAULT 'A_VALIDER',
  "version"          INTEGER NOT NULL DEFAULT 1,
  "deletedAt"        TIMESTAMP(3),
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL,
  CONSTRAINT "activites_chantier_pkey" PRIMARY KEY ("id"),
  -- Les bornes sont CE QUI A ETE DOCUMENTE : l'une sans l'autre est un relevé en cours,
  -- jamais une erreur ; mais un terme anterieur au debut est une faute de saisie.
  CONSTRAINT "activite_chantier_bornes" CHECK ("finLe" IS NULL OR "debutLe" IS NULL OR "finLe" >= "debutLe")
);

COMMENT ON COLUMN "activites_chantier"."sectionId" IS 'NULL = documentee sur l''emprise principale du chantier (troncon + PK). L''appartenance de la section au chantier est verifiee par les routes : la base ne peut pas l''exprimer declarativement.';
COMMENT ON COLUMN "activites_chantier"."source" IS 'D''ou vient l''information (saisie console, observation terrain...). Jamais une preuve d''execution.';

CREATE INDEX IF NOT EXISTS "activites_chantier_chantierId_idx" ON "activites_chantier" ("chantierId");
CREATE INDEX IF NOT EXISTS "activites_chantier_sectionId_idx" ON "activites_chantier" ("sectionId");
CREATE INDEX IF NOT EXISTS "activites_chantier_catalogueId_idx" ON "activites_chantier" ("catalogueId");
CREATE INDEX IF NOT EXISTS "activites_chantier_statutValidation_idx" ON "activites_chantier" ("statutValidation");
CREATE INDEX IF NOT EXISTS "activites_chantier_deletedAt_idx" ON "activites_chantier" ("deletedAt");

-- ===================== PRESENTATIONS ET SCENES =====================

CREATE TABLE IF NOT EXISTS "presentations" (
  "id"          TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "titre"       TEXT NOT NULL,
  "description" TEXT,
  "createurId"  TEXT NOT NULL REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "chantierId"  TEXT REFERENCES "chantiers"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "version"     INTEGER NOT NULL DEFAULT 1,
  "deletedAt"   TIMESTAMP(3),
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL,
  CONSTRAINT "presentations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "presentations_createurId_idx" ON "presentations" ("createurId");
CREATE INDEX IF NOT EXISTS "presentations_chantierId_idx" ON "presentations" ("chantierId");
CREATE INDEX IF NOT EXISTS "presentations_deletedAt_idx" ON "presentations" ("deletedAt");

CREATE TABLE IF NOT EXISTS "scenes_presentation" (
  "id"             TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "presentationId" TEXT NOT NULL REFERENCES "presentations"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "ordre"          INTEGER NOT NULL DEFAULT 1,
  "titre"          TEXT NOT NULL,
  "commentaire"    TEXT,
  "vue"            JSONB NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL,
  CONSTRAINT "scenes_presentation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "scene_ordre_positif" CHECK ("ordre" >= 1)
);

CREATE INDEX IF NOT EXISTS "scenes_presentation_presentationId_idx" ON "scenes_presentation" ("presentationId");

COMMENT ON COLUMN "scenes_presentation"."vue" IS 'Contexte complet : { centre, zoom, dateReference, couches, selection, mediaId }. Valide par les routes, garde tel quel par la base.';

-- ===================== VERSIONS FIGEEES =====================

CREATE TABLE IF NOT EXISTS "versions_presentation" (
  "id"             TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "presentationId" TEXT NOT NULL REFERENCES "presentations"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "numero"         INTEGER NOT NULL,
  "contenu"        JSONB NOT NULL,
  "figeeParId"     TEXT NOT NULL REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "figeeA"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "versions_presentation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "version_numero_positif" CHECK ("numero" >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "versions_presentation_presentation_numero_key" ON "versions_presentation" ("presentationId", "numero");
CREATE INDEX IF NOT EXISTS "versions_presentation_presentationId_idx" ON "versions_presentation" ("presentationId");

COMMENT ON COLUMN "versions_presentation"."contenu" IS 'Instantane reproductible : scenes avec identifiants et libelles resolus au figage. Aucune donnee metier copiee -- jamais de geometrie, jamais de montant.';
