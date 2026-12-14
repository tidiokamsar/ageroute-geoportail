-- RETOUR ARRIERE de `20261215100000_reseau_national_sections`.
--
-- CE QUI EST PERDU : le referentiel importe du fichier « RESEAU ROUTIER NATIONAL.xls » (sections, situation des travaux, liens
-- avec les troncons) et l'historique de ses imports. Les troncons eux-memes ne sont pas touches.
--
-- GARDE : la descente REFUSE de s'executer si un import existe. Pour passer outre, apres sauvegarde verifiee et autorisation
-- explicite (paragraphe A.5.2) :
--
--     SET LOCAL bdri.perte_autorisee = 'OUI';   -- dans la meme transaction, avant ce script
--
-- GARDE-TEST: INSERT INTO "reseau_national_imports" ("id","source","dateReference","empreinte","nbSections") VALUES ('gi','f','2026-12-14','e',0);
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261215100000_reseau_national_sections.sql

DO $garde$
DECLARE n bigint;
BEGIN
  SELECT count(*) FROM "reseau_national_imports" INTO n;
  IF n > 0 AND coalesce(current_setting('bdri.perte_autorisee', true), '') <> 'OUI' THEN
    RAISE EXCEPTION 'descente refusee : % import(s) du reseau national existent ; SET LOCAL bdri.perte_autorisee = ''OUI'' apres sauvegarde', n;
  END IF;
END
$garde$;

DROP TABLE IF EXISTS "reseau_national_sections_troncons";
DROP TABLE IF EXISTS "reseau_national_sections";
DROP TABLE IF EXISTS "reseau_national_imports";

-- Et la ligne de `_prisma_migrations` :
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261215100000_reseau_national_sections';
