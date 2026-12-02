-- RETOUR ARRIERE de `20261201110000_configuration_collecte`.
--
-- CE QUI EST PERDU : le jeu de parametres de collecte pose par un ADMIN et SON HISTORIQUE (qui, quand, pourquoi). Apres la descente,
-- une application anterieure ne lit pas ces tables ; les telephones gardent la derniere version lue.
--
-- GARDE : la descente REFUSE de s'executer si une version a ete posee. Pour passer outre, apres sauvegarde verifiee et autorisation
-- explicite (paragraphe A.5.2) :
--
--     SET LOCAL bdri.perte_autorisee = 'OUI';   -- dans la meme transaction, avant ce script
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261201110000_configuration_collecte.sql
--
-- GARDE-TEST: INSERT INTO "configuration_collecte" ("cle","valeur","profil") VALUES ('PARAMETRES_COLLECTE','{"espacementPhotoM":100}'::jsonb,'DEFAUT');

DO $garde$
DECLARE n bigint;
BEGIN
  SELECT count(*) FROM "configuration_collecte" INTO n;
  IF n > 0 AND coalesce(current_setting('bdri.perte_autorisee', true), '') <> 'OUI' THEN
    RAISE EXCEPTION 'DESCENTE REFUSEE : % jeu(x) de parametres de collecte poses par un ADMIN, avec leur historique. Sauvegarde verifiee et autorisation explicite requises (A.5.2) ; apres quoi : SET LOCAL bdri.perte_autorisee = ''OUI'';', n;
  END IF;
END
$garde$;

DROP TRIGGER IF EXISTS configuration_collecte_historique_ajout_seul ON "configuration_collecte_historique";
DROP TRIGGER IF EXISTS configuration_collecte_historique_troncature ON "configuration_collecte_historique";
DROP TRIGGER IF EXISTS configuration_collecte_suppression ON "configuration_collecte";
DROP TRIGGER IF EXISTS configuration_collecte_troncature ON "configuration_collecte";
DROP TABLE IF EXISTS "configuration_collecte_historique";
DROP TABLE IF EXISTS "configuration_collecte";
DROP FUNCTION IF EXISTS configuration_collecte_refuse_effacement();

-- Apres une descente reussie, retirer la ligne de l'historique des migrations :
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261201110000_configuration_collecte';
