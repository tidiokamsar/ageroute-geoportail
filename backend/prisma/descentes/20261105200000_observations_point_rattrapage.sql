-- DESCENTE de 20261105200000_observations_point_rattrapage
--
-- La migration ne cree aucune structure : il n'y a rien a defaire dans le schema. Elle a pose un point DERIVE de `lat` et `lon` sur des
-- observations qui n'en avaient pas ; ce point ne porte aucune information qui ne soit deja dans ces deux colonnes, et le retirer ferait
-- disparaitre ces observations de la carte sans rien restaurer. Cette descente ne modifie donc AUCUNE donnee (choix delibere, documente).
-- Apres execution, retirer la ligne de suivi :
--   DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261105200000_observations_point_rattrapage';
SELECT 1;
