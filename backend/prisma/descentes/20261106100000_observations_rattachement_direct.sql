-- RETOUR ARRIERE de `20261106100000_observations_rattachement_direct`.
--
-- CE QUI EST PERDU : pour chaque observation posee depuis le bandeau « troncon en direct », l'origine du rattachement
-- (identification locale ou choix de l'agent) et le detail de l'arbitrage du serveur (troncon propose par le telephone, ce que le
-- serveur a vu, ecart). Le lien `tronconId` de l'observation, lui, RESTE : seule la trace de sa provenance disparait.
--
-- GARDE : la descente REFUSE de s'executer si au moins une observation porte une origine de rattachement. Pour passer outre, apres
-- sauvegarde verifiee et autorisation explicite (paragraphe A.5.2) :
--
--     SET LOCAL bdri.perte_autorisee = 'OUI';   -- dans la meme transaction, avant ce script
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261106100000_observations_rattachement_direct.sql
--
-- GARDE-TEST: INSERT INTO "users" ("id","email","nomComplet","passwordHash","role","updatedAt") VALUES ('g-g1-u','g-g1@local.invalid','x','x','INSPECTEUR',now()); INSERT INTO "observations" ("id","clientOperationId","agentId","type","observeA","updatedAt","rattachementOrigine","rattachementDetail") VALUES ('g-g1-o','g-g1-op','g-g1-u','CHAUSSEE',now(),now(),'LOCAL_PROVISOIRE','{"decision":"LOCAL_RETENU"}'::jsonb);

DO $garde$
DECLARE n bigint;
BEGIN
  SELECT count(*) FROM "observations" WHERE "rattachementOrigine" IS NOT NULL INTO n;
  IF n > 0 AND coalesce(current_setting('bdri.perte_autorisee', true), '') <> 'OUI' THEN
    RAISE EXCEPTION 'DESCENTE REFUSEE : % observation(s) portent l''origine de leur rattachement (identification locale ou choix de l''agent) et l''arbitrage du serveur. Sauvegarde verifiee et autorisation explicite requises (A.5.2) ; apres quoi : SET LOCAL bdri.perte_autorisee = ''OUI'';', n;
  END IF;
END
$garde$;

ALTER TABLE "observations" DROP CONSTRAINT IF EXISTS "observations_rattachementDetail_check";
ALTER TABLE "observations" DROP CONSTRAINT IF EXISTS "observations_rattachementOrigine_check";
ALTER TABLE "observations" DROP COLUMN IF EXISTS "rattachementDetail";
ALTER TABLE "observations" DROP COLUMN IF EXISTS "rattachementOrigine";

-- Apres une descente reussie, retirer la ligne de l'historique des migrations :
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261106100000_observations_rattachement_direct';
