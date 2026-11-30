-- RETOUR ARRIERE de `20261105100000_mises_a_jour_terrain`.
--
-- CE QUI EST PERDU : toutes les propositions de mise a jour depuis un releve de terrain et leur historique : qui a propose quoi,
-- a partir de quel releve, qui a valide ou rejete, quand, avec quel motif. Ce sont des DECISIONS HUMAINES. Les colonnes officielles
-- (`troncons.etat`, `troncons.revetement`, `ouvrages.etat`) ne sont PAS touchees : une proposition validee a deja ecrit sa valeur
-- dans la colonne, et cette valeur reste (avec sa ligne `valeurs_qualite`). Seule la trace de la proposition disparait.
--
-- GARDE : la descente REFUSE de s'executer si l'une des deux tables porte au moins une ligne. Pour passer outre, apres sauvegarde
-- verifiee et autorisation explicite (paragraphe A.5.2) :
--
--     SET LOCAL bdri.perte_autorisee = 'OUI';   -- dans la meme transaction, avant ce script
--
-- Les lignes de `audit_logs` (entite MiseAJourTerrain) ne sont PAS supprimees : le journal est une trace d'archive.
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261105100000_mises_a_jour_terrain.sql
--
-- GARDE-TEST: INSERT INTO "users" ("id","email","nomComplet","passwordHash","role","updatedAt") VALUES ('g-f1-u','g-f1@local.invalid','x','x','GESTIONNAIRE',now()); INSERT INTO "regions" ("id","nom","code") VALUES (990001,'Garde F1','GF1') ON CONFLICT DO NOTHING; INSERT INTO "troncons" ("id","code","nom","classe","regionId","longueurKm","revetement","pkDebut","pkFin","updatedAt") VALUES ('g-f1-t','GARDE-F1','garde','RN',990001,1,'BITUME',0,1,now()); INSERT INTO "mises_a_jour_terrain" ("id","clientOperationId","entityType","tronconId","champ","valeurProposee","releveType","releveId","releveAuteurId","auteurId","constateLe") VALUES ('g-f1-m','g-f1-op','Troncon','g-f1-t','etat','MAUVAIS','Observation','g-f1-o','g-f1-u','g-f1-u',now());

DO $garde$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM "mises_a_jour_terrain") + (SELECT count(*) FROM "mises_a_jour_terrain_historique") INTO n;
  IF n > 0 AND coalesce(current_setting('bdri.perte_autorisee', true), '') <> 'OUI' THEN
    RAISE EXCEPTION 'DESCENTE REFUSEE : % ligne(s) dans les tables des mises a jour depuis un releve de terrain (propositions et historique : decisions humaines). Sauvegarde verifiee et autorisation explicite requises (A.5.2) ; apres quoi : SET LOCAL bdri.perte_autorisee = ''OUI'';', n;
  END IF;
END
$garde$;

-- Les declencheurs d'abord (le declencheur d'ajout seul de l'historique et la garde de la proposition refuseraient le vidage).
DROP TRIGGER IF EXISTS mises_a_jour_terrain_historique_troncature ON "mises_a_jour_terrain_historique";
DROP TRIGGER IF EXISTS mises_a_jour_terrain_troncature ON "mises_a_jour_terrain";
DROP TRIGGER IF EXISTS mises_a_jour_terrain_historique_ajout_seul ON "mises_a_jour_terrain_historique";
DROP TRIGGER IF EXISTS mises_a_jour_terrain_garde ON "mises_a_jour_terrain";

DROP FUNCTION IF EXISTS mises_a_jour_terrain_refuse_troncature();
DROP FUNCTION IF EXISTS mises_a_jour_terrain_historique_ajout_seul();
DROP FUNCTION IF EXISTS mises_a_jour_terrain_garde();

-- La table qui en reference une autre d'abord.
DROP TABLE IF EXISTS "mises_a_jour_terrain_historique";
DROP TABLE IF EXISTS "mises_a_jour_terrain";

-- Apres une descente reussie, retirer la ligne de _prisma_migrations si elle existe :
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261105100000_mises_a_jour_terrain';
