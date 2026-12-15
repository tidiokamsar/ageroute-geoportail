-- RETOUR ARRIERE de `20261216100000_admin_super_utilisateur` (ADMIN super-utilisateur, decision du 15/12/2026).
--
-- CE QUI EST PERDU : le marqueur `autoValidationAdmin` des cinq tables, et avec lui la possibilite, pour un ADMIN, de trancher sa
-- propre production en base. Les six contraintes de separation reprennent leur condition d'origine.
--
-- GARDE SANS DEROGATION : la descente REFUSE TOUJOURS, meme avec `bdri.perte_autorisee = 'OUI'`, tant qu'une ligne porte le marqueur.
-- Une telle ligne viole la contrainte d'origine (un ADMIN y a tranche sa propre production) : la restaurer obligerait a INVENTER un autre
-- decideur ou a effacer une decision auditee. C'est une decision metier, pas une autorisation (README, « La garde »).
--
-- GARDE-TEST-SANS-DEROGATION: INSERT INTO "derogations_export_projet_voirie" ("id","projetId","jeuxIds","beneficiaireId","accordeeParId","justification","createdAt","expireLe","autoValidationAdmin") VALUES ('g-d','g-p',ARRAY['g-j'],'g-a','g-a','Derogation de garde du banc des descentes','2026-12-16 00:00:00','2026-12-17 00:00:00',true);
-- GARDE-TEST-SANS-DEROGATION: INSERT INTO "regles_rapprochement_sources" ("id","famille","code","version","statut","justification","creeParId","approuveParId","approuveLe","autoValidationAdmin") VALUES ('g-rr',NULL,'GARDE-ADMIN',1,'APPROUVEE','regle de garde pour la descente','g-a','g-a',now(),true);
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261216100000_admin_super_utilisateur.sql

DO $garde$
DECLARE n bigint;
BEGIN
  SELECT (SELECT count(*) FROM "mises_a_jour_terrain" WHERE "autoValidationAdmin")
       + (SELECT count(*) FROM "documents_projet_voirie" WHERE "autoValidationAdmin")
       + (SELECT count(*) FROM "derogations_export_projet_voirie" WHERE "autoValidationAdmin")
       + (SELECT count(*) FROM "regles_rapprochement_sources" WHERE "autoValidationAdmin")
       + (SELECT count(*) FROM "correspondances_identifiants" WHERE "autoValidationAdmin")
    INTO n;
  IF n > 0 THEN
    RAISE EXCEPTION 'DESCENTE REFUSEE : % ligne(s) tranchee(s) par un ADMIN sur sa propre production (autoValidationAdmin) ; les contraintes d''origine ne peuvent pas etre restaurees sans inventer un autre decideur. Aucune autorisation ne leve ce refus.', n;
  END IF;
END
$garde$;

DROP TRIGGER IF EXISTS "mises_a_jour_terrain_auto_validation_admin" ON "mises_a_jour_terrain";
DROP TRIGGER IF EXISTS "documents_projet_voirie_auto_validation_admin" ON "documents_projet_voirie";
DROP TRIGGER IF EXISTS "derogations_export_projet_voirie_auto_validation_admin" ON "derogations_export_projet_voirie";
DROP TRIGGER IF EXISTS "regles_rapprochement_sources_auto_validation_admin" ON "regles_rapprochement_sources";
DROP TRIGGER IF EXISTS "correspondances_identifiants_auto_validation_admin" ON "correspondances_identifiants";
DROP FUNCTION IF EXISTS "auto_validation_admin_controle"();

ALTER TABLE "mises_a_jour_terrain" DROP CONSTRAINT IF EXISTS "mut_separation";
ALTER TABLE "mises_a_jour_terrain" ADD CONSTRAINT "mut_separation"
  CHECK ("decideParId" IS NULL OR ("decideParId" <> "auteurId" AND "decideParId" <> "releveAuteurId"));

ALTER TABLE "documents_projet_voirie" DROP CONSTRAINT IF EXISTS "dpv_separation_validation";
ALTER TABLE "documents_projet_voirie" ADD CONSTRAINT "dpv_separation_validation"
  CHECK ("statut" <> 'VALIDE' OR ("valideParId" IS NOT NULL AND "valideLe" IS NOT NULL AND "deposeParId" IS NOT NULL AND "valideParId" <> "deposeParId"));

ALTER TABLE "derogations_export_projet_voirie" DROP CONSTRAINT IF EXISTS "dxpv_separation";
ALTER TABLE "derogations_export_projet_voirie" ADD CONSTRAINT "dxpv_separation" CHECK ("beneficiaireId" <> "accordeeParId");

ALTER TABLE "regles_rapprochement_sources" DROP CONSTRAINT IF EXISTS "rrs_bareme_separation";
ALTER TABLE "regles_rapprochement_sources" ADD CONSTRAINT "rrs_bareme_separation" CHECK ("statut" <> 'APPROUVEE' OR "precisionParClasseM" = '{}'::jsonb OR "creeParId" IS NULL
  OR ("approuveParId" IS NOT NULL AND "approuveParId" <> "creeParId")) NOT VALID;
ALTER TABLE "regles_rapprochement_sources" DROP CONSTRAINT IF EXISTS "rrs_auteur_approbateur";
ALTER TABLE "regles_rapprochement_sources" ADD CONSTRAINT "rrs_auteur_approbateur"
  CHECK ("statut" <> 'APPROUVEE' OR "creeParId" IS NULL OR "approuveParId" IS DISTINCT FROM "creeParId") NOT VALID;

ALTER TABLE "correspondances_identifiants" DROP CONSTRAINT IF EXISTS "correspondance_pas_d_auto_confirmation";
ALTER TABLE "correspondances_identifiants" ADD CONSTRAINT "correspondance_pas_d_auto_confirmation"
  CHECK ("statut" = 'A_CONFIRMER' OR "methode" = 'REVUE_HUMAINE' OR "decisionReviseurId" <> "proposeParId");

ALTER TABLE "mises_a_jour_terrain"             DROP COLUMN "autoValidationAdmin";
ALTER TABLE "documents_projet_voirie"          DROP COLUMN "autoValidationAdmin";
ALTER TABLE "derogations_export_projet_voirie" DROP COLUMN "autoValidationAdmin";
ALTER TABLE "regles_rapprochement_sources"     DROP COLUMN "autoValidationAdmin";
ALTER TABLE "correspondances_identifiants"     DROP COLUMN "autoValidationAdmin";

-- Et la ligne de `_prisma_migrations` :
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261216100000_admin_super_utilisateur';
