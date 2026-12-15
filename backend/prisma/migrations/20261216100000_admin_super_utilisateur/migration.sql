-- ADMIN SUPER-UTILISATEUR (decision de l'utilisateur du 15/12/2026)
--
-- « En tant qu'ADMIN on doit avoir tous les droits et valider tout. La regle s'applique aux autres comptes, pas a ADMIN. »
-- (docs/terrain/DECISIONS-RELEVE-ET-VISION.md, docs/projets-voirie/DECISIONS-DSI.md section 9, docs/securite/CONTROLE-ACCES.md section 4.3)
--
-- Six contraintes CHECK imposent la separation des taches EN BASE, sans connaitre le role (un CHECK ne lit pas `users`) :
--   mises_a_jour_terrain              mut_separation                          (decideParId <> auteurId et releveAuteurId)
--   documents_projet_voirie           dpv_separation_validation               (valideParId <> deposeParId)
--   derogations_export_projet_voirie  dxpv_separation                         (beneficiaireId <> accordeeParId)
--   regles_rapprochement_sources      rrs_bareme_separation, rrs_auteur_approbateur (approuveParId <> creeParId ; NOT VALID, garde)
--   correspondances_identifiants      correspondance_pas_d_auto_confirmation  (decisionReviseurId <> proposeParId)
--
-- CE QUE FAIT LA MIGRATION, ADDITIVE
--   1. une colonne `autoValidationAdmin` (BOOLEAN NOT NULL DEFAULT false) sur ces cinq tables : vraie quand un ADMIN tranche sa propre
--      production. Toutes les lignes existantes valent false : AUCUNE donnee existante n'est modifiee ;
--   2. chaque contrainte est recreee SOUS LE MEME NOM, avec la meme condition elargie de `OR "autoValidationAdmin"`. Une ligne existante
--      satisfaisait l'ancienne condition, donc la nouvelle (plus large) : la validation ne peut pas echouer. Les deux contraintes NOT VALID
--      le restent (les lignes anterieures n'etaient pas controlees, elles ne le sont pas davantage). Les correspondances d'erreur des services
--      (nom de contrainte dans le message, 409) restent valables ;
--   3. un declencheur refuse le marqueur si le decideur n'est pas un compte ADMIN au moment ou il est pose (le role est relu dans `users`) :
--      pour GESTIONNAIRE, INSPECTEUR et LECTEUR, la base refuse exactement comme avant. Le marqueur n'est controle qu'a sa pose (INSERT, ou
--      UPDATE qui le fait passer a vrai) : un ADMIN retrograde plus tard ne rend pas illisibles ou immuables les lignes qu'il a tranchees.
--
-- `cpd_separation` et `rpv_separation` NE CHANGENT PAS : elles admettent deja une derogation motivee, que le service ecrit pour un ADMIN
-- (texte fixe `DEROGATION_AUTO_ADMIN`, governance/super-admin.ts).
--
-- Retour arriere : descentes/20261216100000_admin_super_utilisateur.sql (refuse tant qu'une ligne porte le marqueur).

ALTER TABLE "mises_a_jour_terrain"             ADD COLUMN "autoValidationAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "documents_projet_voirie"          ADD COLUMN "autoValidationAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "derogations_export_projet_voirie" ADD COLUMN "autoValidationAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "regles_rapprochement_sources"     ADD COLUMN "autoValidationAdmin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "correspondances_identifiants"     ADD COLUMN "autoValidationAdmin" BOOLEAN NOT NULL DEFAULT false;

-- Contraintes : meme nom, condition d'origine OR marqueur.
ALTER TABLE "mises_a_jour_terrain" DROP CONSTRAINT IF EXISTS "mut_separation";
ALTER TABLE "mises_a_jour_terrain" ADD CONSTRAINT "mut_separation"
  CHECK ("decideParId" IS NULL OR ("decideParId" <> "auteurId" AND "decideParId" <> "releveAuteurId") OR "autoValidationAdmin");

ALTER TABLE "documents_projet_voirie" DROP CONSTRAINT IF EXISTS "dpv_separation_validation";
ALTER TABLE "documents_projet_voirie" ADD CONSTRAINT "dpv_separation_validation"
  CHECK ("statut" <> 'VALIDE' OR ("valideParId" IS NOT NULL AND "valideLe" IS NOT NULL AND "deposeParId" IS NOT NULL
    AND ("valideParId" <> "deposeParId" OR "autoValidationAdmin")));

ALTER TABLE "derogations_export_projet_voirie" DROP CONSTRAINT IF EXISTS "dxpv_separation";
ALTER TABLE "derogations_export_projet_voirie" ADD CONSTRAINT "dxpv_separation"
  CHECK ("beneficiaireId" <> "accordeeParId" OR "autoValidationAdmin");

ALTER TABLE "regles_rapprochement_sources" DROP CONSTRAINT IF EXISTS "rrs_bareme_separation";
ALTER TABLE "regles_rapprochement_sources" ADD CONSTRAINT "rrs_bareme_separation"
  CHECK ("statut" <> 'APPROUVEE' OR "precisionParClasseM" = '{}'::jsonb OR "creeParId" IS NULL
    OR ("approuveParId" IS NOT NULL AND ("approuveParId" <> "creeParId" OR "autoValidationAdmin"))) NOT VALID;
ALTER TABLE "regles_rapprochement_sources" DROP CONSTRAINT IF EXISTS "rrs_auteur_approbateur";
ALTER TABLE "regles_rapprochement_sources" ADD CONSTRAINT "rrs_auteur_approbateur"
  CHECK ("statut" <> 'APPROUVEE' OR "creeParId" IS NULL OR "approuveParId" IS DISTINCT FROM "creeParId" OR "autoValidationAdmin") NOT VALID;

ALTER TABLE "correspondances_identifiants" DROP CONSTRAINT IF EXISTS "correspondance_pas_d_auto_confirmation";
ALTER TABLE "correspondances_identifiants" ADD CONSTRAINT "correspondance_pas_d_auto_confirmation"
  CHECK ("statut" = 'A_CONFIRMER' OR "methode" = 'REVUE_HUMAINE' OR "decisionReviseurId" <> "proposeParId" OR "autoValidationAdmin");

-- Declencheur commun. TG_ARGV[0] : colonne du decideur ; TG_ARGV[1] : contrainte de separation concernee (citee dans le refus, pour que
-- les services qui reconnaissent la contrainte par son nom rendent le meme 409 qu'avant).
CREATE FUNCTION "auto_validation_admin_controle"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_decideur text;
  v_role text;
BEGIN
  IF NEW."autoValidationAdmin" IS NOT TRUE THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."autoValidationAdmin" IS TRUE THEN
    RETURN NEW;
  END IF;
  v_decideur := to_jsonb(NEW) ->> TG_ARGV[0];
  SELECT u."role"::text INTO v_role FROM "users" u WHERE u."id" = v_decideur;
  IF v_role IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION '% : % refusee, le marqueur autoValidationAdmin exige un decideur ADMIN (% = %)', TG_TABLE_NAME, TG_ARGV[1], TG_ARGV[0], coalesce(v_decideur, 'NULL')
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_ARGV[1];
  END IF;
  RETURN NEW;
END
$$;

COMMENT ON FUNCTION "auto_validation_admin_controle"() IS
  'ADMIN super-utilisateur (decision du 15/12/2026) : le marqueur autoValidationAdmin, seule exception aux contraintes de separation des taches, n''est admis que si le decideur est un compte ADMIN au moment ou il est pose.';

CREATE TRIGGER "mises_a_jour_terrain_auto_validation_admin" BEFORE INSERT OR UPDATE OF "autoValidationAdmin" ON "mises_a_jour_terrain"
  FOR EACH ROW EXECUTE FUNCTION "auto_validation_admin_controle"('decideParId', 'mut_separation');
CREATE TRIGGER "documents_projet_voirie_auto_validation_admin" BEFORE INSERT OR UPDATE OF "autoValidationAdmin" ON "documents_projet_voirie"
  FOR EACH ROW EXECUTE FUNCTION "auto_validation_admin_controle"('valideParId', 'dpv_separation_validation');
CREATE TRIGGER "derogations_export_projet_voirie_auto_validation_admin" BEFORE INSERT OR UPDATE OF "autoValidationAdmin" ON "derogations_export_projet_voirie"
  FOR EACH ROW EXECUTE FUNCTION "auto_validation_admin_controle"('accordeeParId', 'dxpv_separation');
CREATE TRIGGER "regles_rapprochement_sources_auto_validation_admin" BEFORE INSERT OR UPDATE OF "autoValidationAdmin" ON "regles_rapprochement_sources"
  FOR EACH ROW EXECUTE FUNCTION "auto_validation_admin_controle"('approuveParId', 'rrs_auteur_approbateur');
CREATE TRIGGER "correspondances_identifiants_auto_validation_admin" BEFORE INSERT OR UPDATE OF "autoValidationAdmin" ON "correspondances_identifiants"
  FOR EACH ROW EXECUTE FUNCTION "auto_validation_admin_controle"('decisionReviseurId', 'correspondance_pas_d_auto_confirmation');
