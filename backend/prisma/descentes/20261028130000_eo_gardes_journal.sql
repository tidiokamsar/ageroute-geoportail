-- RETOUR ARRIERE de `20261028130000_eo_gardes_journal`.
--
-- CE QUI EST PERDU : des GARDES, aucune donnee. Apres la descente, le declencheur differe du journal des propositions redevient celui de
-- 20261028110000 (il apparie un changement de statut a une ligne de meme couple, sans compter, et ne voit pas un changement de motif
-- d'attente ni l'auteur du verdict) et la garde des produits redevient celle de 20261025120000 (suppression physique refusee, provenance d'un
-- produit cite figee). Les lignes `audit_logs` des corrections de produits deja faites restent (le journal d'audit est conserve).
--
-- AUCUNE GARDE DE DONNEES : la descente ne supprime ni colonne, ni table, ni ligne ; elle n'a donc rien a refuser. Elle est idempotente
-- (IF EXISTS, CREATE OR REPLACE).
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261028130000_eo_gardes_journal.sql

-- La garde des produits revient a sa version d'avant : celle de 20261025120000_teledetection_coherence_complements (elle
-- existait avant cette migration ; la supprimer retirerait aussi le refus de la suppression physique).
-- ===== Le registre : ce qu'une proposition cite ne change plus, et rien ne se supprime =====
CREATE OR REPLACE FUNCTION earth_observation_products_garde() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'earth_observation_products : suppression physique refusee, retirer par deletedAt'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "propositions_teledetection" p WHERE p."produitId" = OLD."id" OR p."produitReferenceId" = OLD."id")
     AND (NEW."code" IS DISTINCT FROM OLD."code" OR NEW."palier" IS DISTINCT FROM OLD."palier"
       OR NEW."source" IS DISTINCT FROM OLD."source" OR NEW."nature" IS DISTINCT FROM OLD."nature"
       OR NEW."dateAcquisition" IS DISTINCT FROM OLD."dateAcquisition" OR NEW."dateFin" IS DISTINCT FROM OLD."dateFin"
       OR NEW."resolutionM" IS DISTINCT FROM OLD."resolutionM" OR NEW."couvertureNuagesPct" IS DISTINCT FROM OLD."couvertureNuagesPct"
       OR NEW."incertitude" IS DISTINCT FROM OLD."incertitude" OR NEW."provenance" IS DISTINCT FROM OLD."provenance"
       OR NEW."licence" IS DISTINCT FROM OLD."licence" OR NEW."versionTraitement" IS DISTINCT FROM OLD."versionTraitement"
       OR NEW."autorisationDepenseRef" IS DISTINCT FROM OLD."autorisationDepenseRef"
       OR NOT ST_Equals(NEW."emprise", OLD."emprise")) THEN
    RAISE EXCEPTION 'earth_observation_products : le produit % est cite par des propositions, sa provenance est figee', OLD."code"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS earth_observation_products_garde ON "earth_observation_products";
CREATE TRIGGER earth_observation_products_garde
  BEFORE UPDATE OR DELETE ON "earth_observation_products"
  FOR EACH ROW EXECUTE FUNCTION earth_observation_products_garde();
COMMENT ON FUNCTION earth_observation_products_garde() IS NULL;

DROP TRIGGER IF EXISTS propositions_teledetection_journal_exige ON "propositions_teledetection";
DROP TRIGGER IF EXISTS propositions_teledetection_a_note_changement ON "propositions_teledetection";
DROP FUNCTION IF EXISTS propositions_teledetection_note_changement();

-- La version d'avant de la fonction et du declencheur (migration 20261028110000, section 5).
CREATE OR REPLACE FUNCTION propositions_teledetection_exige_journal() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "propositions_teledetection_transitions" t
     WHERE t."propositionId" = NEW."id" AND t."de" = OLD."statut" AND t."vers" = NEW."statut"
       AND t."transactionId" = txid_current()) THEN
    RAISE EXCEPTION 'propositions_teledetection : le changement de statut % -> % de la proposition % n''a pas de ligne de journal dans la meme transaction',
      OLD."statut", NEW."statut", NEW."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END;
$fn$;

COMMENT ON FUNCTION propositions_teledetection_exige_journal() IS NULL;

CREATE CONSTRAINT TRIGGER propositions_teledetection_journal_exige
  AFTER UPDATE ON "propositions_teledetection"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (OLD."statut" IS DISTINCT FROM NEW."statut")
  EXECUTE FUNCTION propositions_teledetection_exige_journal();

-- Et la ligne de `_prisma_migrations` :
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261028130000_eo_gardes_journal';
