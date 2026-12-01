-- Parametres de collecte de terrain administres (decision D-C1-4 « collecte » de l'utilisateur, 01/12/2026).
-- Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 14.2. Modele : configuration nationale des projets de voirie
-- (20261103100000), dans des tables PROPRES : celle de la voirie est gardee par le module `projets-voirie`.
--
-- ADDITIVE : deux tables neuves et une fonction, aucune table existante modifiee, aucune ligne existante touchee. Sans ligne,
-- l'application sert les valeurs par defaut du code (profil DEFAUT). Une application anterieure ignore ces tables.

CREATE TABLE IF NOT EXISTS "configuration_collecte" (
  "cle"           TEXT PRIMARY KEY,
  "valeur"        JSONB NOT NULL,
  "profil"        TEXT NOT NULL,
  "version"       INTEGER NOT NULL DEFAULT 1,
  "approuveParId" TEXT REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "approuveLe"    TIMESTAMP(3),
  "justification" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cc_cle" CHECK ("cle" ~ '^[A-Z][A-Z0-9_]{1,63}$'),
  CONSTRAINT "cc_valeur_objet" CHECK (jsonb_typeof("valeur") = 'object'),
  CONSTRAINT "cc_profil" CHECK ("profil" IN ('DEFAUT', 'EXPERIMENTATION_RN1', 'PERSONNALISE')),
  CONSTRAINT "cc_version" CHECK ("version" >= 1)
);

CREATE TABLE IF NOT EXISTS "configuration_collecte_historique" (
  "id"            BIGSERIAL PRIMARY KEY,
  "cle"           TEXT NOT NULL REFERENCES "configuration_collecte"("cle") ON UPDATE CASCADE ON DELETE RESTRICT,
  "version"       INTEGER NOT NULL,
  "profil"        TEXT NOT NULL,
  "avant"         JSONB,
  "apres"         JSONB NOT NULL,
  "acteurId"      TEXT REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
  "justification" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cch_json" CHECK (("avant" IS NULL OR jsonb_typeof("avant") = 'object') AND jsonb_typeof("apres") = 'object')
);
CREATE INDEX IF NOT EXISTS "configuration_collecte_historique_cle_createdAt_idx" ON "configuration_collecte_historique" ("cle", "createdAt");

-- Historique en AJOUT SEUL ; parametres jamais supprimes (une valeur se remplace par une nouvelle version, justifiee).
CREATE OR REPLACE FUNCTION configuration_collecte_refuse_effacement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'configuration de collecte : % refuse sur % (historique en ajout seul, aucune suppression)', TG_OP, TG_TABLE_NAME;
END;
$$;
DROP TRIGGER IF EXISTS configuration_collecte_historique_ajout_seul ON "configuration_collecte_historique";
CREATE TRIGGER configuration_collecte_historique_ajout_seul BEFORE UPDATE OR DELETE ON "configuration_collecte_historique" FOR EACH ROW EXECUTE FUNCTION configuration_collecte_refuse_effacement();
DROP TRIGGER IF EXISTS configuration_collecte_historique_troncature ON "configuration_collecte_historique";
CREATE TRIGGER configuration_collecte_historique_troncature BEFORE TRUNCATE ON "configuration_collecte_historique" FOR EACH STATEMENT EXECUTE FUNCTION configuration_collecte_refuse_effacement();
DROP TRIGGER IF EXISTS configuration_collecte_suppression ON "configuration_collecte";
CREATE TRIGGER configuration_collecte_suppression BEFORE DELETE ON "configuration_collecte" FOR EACH ROW EXECUTE FUNCTION configuration_collecte_refuse_effacement();
DROP TRIGGER IF EXISTS configuration_collecte_troncature ON "configuration_collecte";
CREATE TRIGGER configuration_collecte_troncature BEFORE TRUNCATE ON "configuration_collecte" FOR EACH STATEMENT EXECUTE FUNCTION configuration_collecte_refuse_effacement();
