-- RETOUR ARRIERE de `20261201100000_observations_capture_terrain`.
--
-- CE QUI EST PERDU : le marqueur qui dit qu'une observation est un LOT DE PHOTOS AUTOMATIQUES et non un constat. Apres la descente,
-- ces observations (type AUTRE, sans gravite) redeviennent des observations ordinaires : elles reapparaissent comme releves de terrain
-- (dernier releve d'un troncon, epingles de la carte) et pourraient fonder une proposition d'etat. Leurs photos, elles, restent.
-- Les medias `AUDIO` (notes vocales) ne dependent pas de cette migration et restent ; une application anterieure les compterait
-- parmi les photos d'un releve.
--
-- GARDE : la descente REFUSE de s'executer si au moins une observation porte une nature de capture. Pour passer outre, apres
-- sauvegarde verifiee et autorisation explicite (paragraphe A.5.2) :
--
--     SET LOCAL bdri.perte_autorisee = 'OUI';   -- dans la meme transaction, avant ce script
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261201100000_observations_capture_terrain.sql
--
-- GARDE-TEST: INSERT INTO "users" ("id","email","nomComplet","passwordHash","role","updatedAt") VALUES ('g-g2-u','g-g2@local.invalid','x','x','INSPECTEUR',now()); INSERT INTO "observations" ("id","clientOperationId","agentId","type","observeA","updatedAt","natureCapture") VALUES ('g-g2-o','g-g2-op','g-g2-u','AUTRE',now(),now(),'PHOTOS_AUTO');

DO $garde$
DECLARE n bigint;
BEGIN
  SELECT count(*) FROM "observations" WHERE "natureCapture" IS NOT NULL INTO n;
  IF n > 0 AND coalesce(current_setting('bdri.perte_autorisee', true), '') <> 'OUI' THEN
    RAISE EXCEPTION 'DESCENTE REFUSEE : % observation(s) sont des lots de photos automatiques (aucun constat) ; sans leur marqueur elles redeviendraient des releves. Sauvegarde verifiee et autorisation explicite requises (A.5.2) ; apres quoi : SET LOCAL bdri.perte_autorisee = ''OUI'';', n;
  END IF;
END
$garde$;

ALTER TABLE "observations" DROP CONSTRAINT IF EXISTS "observations_natureCapture_constat_check";
ALTER TABLE "observations" DROP CONSTRAINT IF EXISTS "observations_natureCapture_check";
ALTER TABLE "observations" DROP COLUMN IF EXISTS "natureCapture";

-- Apres une descente reussie, retirer la ligne de l'historique des migrations :
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261201100000_observations_capture_terrain';
