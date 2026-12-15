-- RETOUR ARRIERE de `20261215110000_chantiers_reference_reseau_national`.
--
-- CE QUI EST PERDU : le lien entre un chantier et la section du referentiel du reseau national dont il est issu. Les chantiers
-- restent (aucune ligne supprimee) ; les imports suivants ne sauraient plus les retrouver et en creeraient de nouveaux.
--
-- GARDE : la descente REFUSE de s'executer si un chantier porte une reference. Pour passer outre, apres sauvegarde verifiee et
-- autorisation explicite (paragraphe A.5.2) :
--
--     SET LOCAL bdri.perte_autorisee = 'OUI';   -- dans la meme transaction, avant ce script
--
-- GARDE-TEST: INSERT INTO "regions" ("nom") VALUES ('garde-test-region'); INSERT INTO "chantiers" ("id","intitule","entreprise","regionId","updatedAt","referenceReseauNational") VALUES ('gc','t','e',(SELECT id FROM "regions" WHERE "nom"='garde-test-region'),now(),'RN0#1');
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261215110000_chantiers_reference_reseau_national.sql

DO $garde$
DECLARE n bigint;
BEGIN
  SELECT count(*) FROM "chantiers" WHERE "referenceReseauNational" IS NOT NULL INTO n;
  IF n > 0 AND coalesce(current_setting('bdri.perte_autorisee', true), '') <> 'OUI' THEN
    RAISE EXCEPTION 'DESCENTE REFUSEE : % chantier(s) issus du reseau national ; SET LOCAL bdri.perte_autorisee = ''OUI'' apres sauvegarde', n;
  END IF;
END
$garde$;

DROP INDEX IF EXISTS "chantiers_reference_reseau_national_key";
ALTER TABLE "chantiers" DROP COLUMN IF EXISTS "referenceReseauNational";

-- Et la ligne de `_prisma_migrations` :
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261215110000_chantiers_reference_reseau_national';
