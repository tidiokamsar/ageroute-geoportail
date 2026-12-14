-- RETOUR ARRIERE de `20261213100000_roadprogress_activites_presentations`.
--
-- CE QUI EST PERDU : toutes les activites documentees sur les chantiers (avec leurs
-- dates, sources, auteurs et statuts de validation), le catalogue des activites et ses
-- reglages d'administration, et toutes les presentations avec leurs scenes et leurs
-- versions figees. Les chantiers, leurs sections, leurs marches et leurs observations
-- ne sont PAS touches : aucune colonne existante n'a ete modifiee.
--
-- La valeur ACTIVITE_CHANTIER est RETIREE du type DomaineValidation par reconstruction
-- (PostgreSQL ne sait pas retirer une valeur d'enum), comme le precedent PORTION
-- (20261013220000). La fonction est temporaire (pg_temp) et disparait avec la session.
--
-- GARDE : la descente REFUSE de s'executer si une activite ou une presentation existe.
-- Pour passer outre, apres sauvegarde verifiee et autorisation explicite :
--
--     SET LOCAL bdri.perte_autorisee = 'OUI';   -- dans la meme transaction, avant ce script
--
-- EXECUTION : dans UNE transaction, jamais en autocommit :
--
--     psql -v ON_ERROR_STOP=1 -1 -f descentes/20261213100000_roadprogress_activites_presentations.sql
--
-- GARDE-TEST: INSERT INTO "users" ("id","email","nomComplet","passwordHash","role","updatedAt") VALUES ('g-u','g@local.invalid','x','x','GESTIONNAIRE',now()); INSERT INTO "chantiers" ("id","intitule","entreprise","regionId","updatedAt") VALUES ('gc','x','x',1,now()); INSERT INTO "catalogue_activites_travaux" ("code","libelle","updatedAt") VALUES ('GARDE','Garde',now()); INSERT INTO "activites_chantier" ("chantierId","catalogueId","source","constateParId","updatedAt") SELECT 'gc', id, 'garde', 'g-u', now() FROM "catalogue_activites_travaux" WHERE code = 'GARDE';
-- GARDE-TEST: INSERT INTO "users" ("id","email","nomComplet","passwordHash","role","updatedAt") VALUES ('g-u2','g2@local.invalid','x','x','GESTIONNAIRE',now()); INSERT INTO "presentations" ("titre","createurId","updatedAt") VALUES ('Garde','g-u2',now());
-- GARDE-TEST-SANS-DEROGATION: INSERT INTO "users" ("id","email","nomComplet","passwordHash","role","updatedAt") VALUES ('g-u3','g3@local.invalid','x','x','GESTIONNAIRE',now()); INSERT INTO "delegations_validation" ("id","domaine","validateurId","delegueParId","updatedAt") VALUES ('g3','ACTIVITE_CHANTIER','g-u3','g-u3',now());

-- PostgreSQL ne sait pas retirer une valeur d'une enumeration : il faut reconstruire le type.
-- Reproduit du precedent PORTION (20261013220000). Cette fonction est temporaire (schema pg_temp) et disparait avec la session.
CREATE FUNCTION pg_temp.retirer_valeurs_enum(p_type text, p_valeurs text[]) RETURNS void
LANGUAGE plpgsql AS $f$
DECLARE
  c record;
  v_n bigint;
  v_labels text;
  v_defaut text;
  v_ancien text := p_type || '_avant_descente';
BEGIN
  -- Refuser si une valeur a retirer est portee par une ligne : aucune valeur de remplacement n'est
  -- inventee ici, le choix appartient a AGEROUTE.
  FOR c IN
    SELECT n.nspname AS s, cl.relname AS t, a.attname AS col
      FROM pg_attribute a
      JOIN pg_class cl ON cl.oid = a.attrelid AND cl.relkind IN ('r', 'p')
      JOIN pg_namespace n ON n.oid = cl.relnamespace
      JOIN pg_type ty ON ty.oid = a.atttypid
     WHERE ty.typname = p_type AND a.attnum > 0 AND NOT a.attisdropped AND n.nspname = 'public'
  LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I WHERE %I::text = ANY (%L::text[])', c.s, c.t, c.col, p_valeurs) INTO v_n;
    IF v_n > 0 THEN
      RAISE EXCEPTION 'DESCENTE REFUSEE : % ligne(s) de %.% portent une valeur a retirer du type % (%). Aucune valeur de remplacement n''est inventee : decision metier.', v_n, c.t, c.col, p_type, p_valeurs;
    END IF;
  END LOOP;

  SELECT string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder) INTO v_labels
    FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
   WHERE t.typname = p_type AND e.enumlabel <> ALL (p_valeurs);

  EXECUTE format('ALTER TYPE %I RENAME TO %I', p_type, v_ancien);
  EXECUTE format('CREATE TYPE %I AS ENUM (%s)', p_type, v_labels);

  FOR c IN
    SELECT n.nspname AS s, cl.relname AS t, a.attname AS col, a.attrelid AS rel, a.attnum AS num
      FROM pg_attribute a
      JOIN pg_class cl ON cl.oid = a.attrelid AND cl.relkind IN ('r', 'p')
      JOIN pg_namespace n ON n.oid = cl.relnamespace
      JOIN pg_type ty ON ty.oid = a.atttypid
     WHERE ty.typname = v_ancien AND a.attnum > 0 AND NOT a.attisdropped AND n.nspname = 'public'
  LOOP
    SELECT replace(pg_get_expr(d.adbin, d.adrelid), quote_ident(v_ancien), quote_ident(p_type)) INTO v_defaut
      FROM pg_attrdef d WHERE d.adrelid = c.rel AND d.adnum = c.num;
    IF v_defaut IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I DROP DEFAULT', c.s, c.t, c.col);
    END IF;
    EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I TYPE %I USING %I::text::%I', c.s, c.t, c.col, p_type, c.col, p_type);
    IF v_defaut IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I SET DEFAULT %s', c.s, c.t, c.col, v_defaut);
    END IF;
  END LOOP;

  EXECUTE format('DROP TYPE %I', v_ancien);
END
$f$;

DO $garde$
DECLARE n_activites bigint;
DECLARE n_presentations bigint;
BEGIN
  SELECT count(*) FROM "activites_chantier" INTO n_activites;
  SELECT count(*) FROM "presentations" INTO n_presentations;
  IF (n_activites + n_presentations) > 0 AND coalesce(current_setting('bdri.perte_autorisee', true), '') <> 'OUI' THEN
    RAISE EXCEPTION 'DESCENTE REFUSEE : % activite(s) et % presentation(s) enregistrees. Sauvegarde verifiee et autorisation explicite requises ; apres quoi : SET LOCAL bdri.perte_autorisee = ''OUI'';', n_activites, n_presentations;
  END IF;
END
$garde$;

DROP TABLE IF EXISTS "versions_presentation";
DROP TABLE IF EXISTS "scenes_presentation";
DROP TABLE IF EXISTS "presentations";
DROP TABLE IF EXISTS "activites_chantier";
DROP TABLE IF EXISTS "catalogue_activites_travaux";
SELECT pg_temp.retirer_valeurs_enum('DomaineValidation', ARRAY['ACTIVITE_CHANTIER']);

-- Et retirer la ligne de `_prisma_migrations` :
--
--   DELETE FROM _prisma_migrations WHERE migration_name = '20261213100000_roadprogress_activites_presentations';
