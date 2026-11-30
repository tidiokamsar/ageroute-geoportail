-- MISES A JOUR DEPUIS UN RELEVE DE TERRAIN (lot F1)
--
-- Contrat : docs/terrain/CONTRAT-DERNIER-RELEVE.md.
--
-- CE QUE CETTE MIGRATION FAIT
--
--   1. `mises_a_jour_terrain` : une valeur (etat d'un troncon ou d'un ouvrage, revetement d'un troncon) PROPOSEE a partir d'un releve de
--      terrain (observation, defaut, inspection, portion), en attente de la decision d'une AUTRE personne. Statuts A_VALIDER, VALIDE,
--      REJETE (type `StatutValidation` existant ; A_CORRIGER est refuse par une contrainte).
--   2. `mises_a_jour_terrain_historique` : les evenements (PROPOSEE, VALIDEE, REJETEE), en AJOUT SEUL.
--
-- LA DECISION D'ARCHITECTURE QUI COMMANDE TOUT
--
--   L'application immediate d'un releve est une SUPERPOSITION D'AFFICHAGE : cette table n'ecrit RIEN dans `troncons` ni `ouvrages`.
--   La colonne officielle n'est ecrite qu'a la validation, par le service, dans la meme transaction que le statut. L'API publique, le
--   RCI, la programmation, les KPI, les exports et les rapports bailleur lisent les colonnes officielles : ils ne voient jamais un
--   constat non valide. Aucune vue, aucun declencheur de cette migration ne touche `troncons` ou `ouvrages`.
--
-- CE QUE LA BASE REFUSE (et non le seul service)
--
--   - un champ hors liste blanche (`mut_champ_liste_blanche`) : etat (troncon, ouvrage), revetement (troncon). Pas de geometrie,
--     d'identifiant, de code ;
--   - une valeur hors enumeration, et `NON_EVALUE` / `NON_RENSEIGNE` (ce ne sont pas des constats) (`mut_valeur`) ;
--   - une cible qui n'est pas exactement un troncon ou un ouvrage (`mut_cible`) ;
--   - une decision incoherente : A_VALIDER avec une decision, VALIDE ou REJETE sans decideur ni date, REJETE sans motif (`mut_decision`) ;
--   - L'AUTO-VALIDATION : un decideur identique a l'auteur de la proposition OU a l'auteur du releve d'origine (`mut_separation`) ;
--   - une modification de l'identite d'une proposition (cible, champ, valeur, releve, auteur, date de constat) et toute modification
--     d'une proposition deja tranchee (declencheur `mises_a_jour_terrain_garde`) ;
--   - une proposition creee autrement que A_VALIDER ;
--   - toute suppression et TRUNCATE sur les deux tables (suppression logique seule : AGENTS.md regle 2) ;
--   - toute modification ou suppression de l'historique (declencheur d'ajout seul).
--
-- CLES ETRANGERES EN RESTRICT, MISE A JOUR COMPRISE (revue F1, m10) : le declencheur d'identite interdit de changer tronconId, ouvrageId, auteurId...
-- Un ON UPDATE CASCADE aurait promis un changement d'identifiant que le declencheur refuse ensuite : autant que la base le dise d'emblee.
--
-- NATURE : additive. Deux tables, des index, des declencheurs. Aucune table existante n'est modifiee, aucune ligne n'est inseree.
-- Idempotente (IF NOT EXISTS).

-- ===== 1. La proposition =====

CREATE TABLE IF NOT EXISTS "mises_a_jour_terrain" (
  "id"                          TEXT PRIMARY KEY,
  "clientOperationId"           TEXT NOT NULL,
  "entityType"                  TEXT NOT NULL,
  "tronconId"                   TEXT REFERENCES "troncons"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "ouvrageId"                   TEXT REFERENCES "ouvrages"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "champ"                       TEXT NOT NULL,
  "valeurProposee"              TEXT NOT NULL,
  "valeurOfficielleAvant"       TEXT,
  "releveType"                  TEXT NOT NULL,
  "releveId"                    TEXT NOT NULL,
  "releveAuteurId"              TEXT NOT NULL REFERENCES "users"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "auteurId"                    TEXT NOT NULL REFERENCES "users"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "constateLe"                  TIMESTAMP(3) NOT NULL,
  "commentaire"                 TEXT,
  "statut"                      "StatutValidation" NOT NULL DEFAULT 'A_VALIDER',
  "decideParId"                 TEXT REFERENCES "users"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "decideLe"                    TIMESTAMP(3),
  "motifDecision"               TEXT,
  "valeurOfficielleALaDecision" TEXT,
  "createdAt"                   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "mut_cible" CHECK (
    ("entityType" = 'Troncon' AND "tronconId" IS NOT NULL AND "ouvrageId" IS NULL)
    OR ("entityType" = 'Ouvrage' AND "ouvrageId" IS NOT NULL AND "tronconId" IS NULL)
  ),
  CONSTRAINT "mut_champ_liste_blanche" CHECK (
    ("entityType" = 'Troncon' AND "champ" IN ('etat', 'revetement'))
    OR ("entityType" = 'Ouvrage' AND "champ" = 'etat')
  ),
  -- Une valeur n'est jamais deduite, et NON_EVALUE / NON_RENSEIGNE ne sont pas des constats.
  CONSTRAINT "mut_valeur" CHECK (
    ("champ" = 'etat' AND "valeurProposee" IN ('BON', 'MOYEN', 'MAUVAIS', 'CRITIQUE'))
    OR ("champ" = 'revetement' AND "valeurProposee" IN ('BITUME', 'TERRE', 'LATERITE', 'PAVE'))
  ),
  CONSTRAINT "mut_releve_type" CHECK ("releveType" IN ('Observation', 'Defaut', 'Inspection', 'Portion')),
  -- Une portion ne decrit qu'un troncon.
  CONSTRAINT "mut_portion_troncon" CHECK ("releveType" <> 'Portion' OR "entityType" = 'Troncon'),
  CONSTRAINT "mut_statut" CHECK ("statut" IN ('A_VALIDER', 'VALIDE', 'REJETE')),
  CONSTRAINT "mut_decision" CHECK (
    ("statut" = 'A_VALIDER' AND "decideParId" IS NULL AND "decideLe" IS NULL AND "motifDecision" IS NULL AND "valeurOfficielleALaDecision" IS NULL)
    OR ("statut" = 'VALIDE' AND "decideParId" IS NOT NULL AND "decideLe" IS NOT NULL AND "valeurOfficielleALaDecision" IS NOT NULL)
    OR ("statut" = 'REJETE' AND "decideParId" IS NOT NULL AND "decideLe" IS NOT NULL AND "motifDecision" IS NOT NULL
        AND length(btrim("motifDecision")) > 0 AND "valeurOfficielleALaDecision" IS NULL)
  ),
  -- Nul ne decide ce qu'il a produit : ni l'auteur de la proposition, ni l'auteur du releve d'origine (ADMIN compris).
  CONSTRAINT "mut_separation" CHECK ("decideParId" IS NULL OR ("decideParId" <> "auteurId" AND "decideParId" <> "releveAuteurId")),
  CONSTRAINT "mut_commentaire" CHECK ("commentaire" IS NULL OR length("commentaire") <= 1000),
  CONSTRAINT "mut_motif" CHECK ("motifDecision" IS NULL OR length("motifDecision") <= 2000)
);

CREATE UNIQUE INDEX IF NOT EXISTS "mises_a_jour_terrain_clientOperationId_key" ON "mises_a_jour_terrain" ("clientOperationId");
-- Un releve ne porte qu'UNE proposition non rejetee par champ et par cible (le renvoi d'une autre cle d'operation ne la double pas).
CREATE UNIQUE INDEX IF NOT EXISTS "mises_a_jour_terrain_un_releve_un_champ"
  ON "mises_a_jour_terrain" ("entityType", (COALESCE("tronconId", "ouvrageId")), "champ", "releveType", "releveId")
  WHERE "statut" <> 'REJETE';
CREATE INDEX IF NOT EXISTS "mises_a_jour_terrain_tronconId_champ_statut_idx" ON "mises_a_jour_terrain" ("tronconId", "champ", "statut");
CREATE INDEX IF NOT EXISTS "mises_a_jour_terrain_ouvrageId_champ_statut_idx" ON "mises_a_jour_terrain" ("ouvrageId", "champ", "statut");
CREATE INDEX IF NOT EXISTS "mises_a_jour_terrain_statut_createdAt_idx" ON "mises_a_jour_terrain" ("statut", "createdAt");
CREATE INDEX IF NOT EXISTS "mises_a_jour_terrain_auteurId_idx" ON "mises_a_jour_terrain" ("auteurId");
CREATE INDEX IF NOT EXISTS "mises_a_jour_terrain_releveType_releveId_idx" ON "mises_a_jour_terrain" ("releveType", "releveId");

-- ===== 2. L'historique, en ajout seul =====

CREATE TABLE IF NOT EXISTS "mises_a_jour_terrain_historique" (
  "id"                    TEXT PRIMARY KEY,
  "miseAJourId"           TEXT NOT NULL REFERENCES "mises_a_jour_terrain"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "evenement"             TEXT NOT NULL,
  "statutAvant"           "StatutValidation",
  "statutApres"           "StatutValidation" NOT NULL,
  "acteurId"              TEXT NOT NULL REFERENCES "users"("id") ON UPDATE RESTRICT ON DELETE RESTRICT,
  "valeurProposee"        TEXT NOT NULL,
  "valeurOfficielle"      TEXT,
  "valeurOfficielleApres" TEXT,
  "motif"                 TEXT,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "muth_evenement" CHECK (
    ("evenement" = 'PROPOSEE' AND "statutAvant" IS NULL AND "statutApres" = 'A_VALIDER')
    OR ("evenement" = 'VALIDEE' AND "statutAvant" = 'A_VALIDER' AND "statutApres" = 'VALIDE' AND "valeurOfficielleApres" IS NOT NULL)
    OR ("evenement" = 'REJETEE' AND "statutAvant" = 'A_VALIDER' AND "statutApres" = 'REJETE' AND "motif" IS NOT NULL AND length(btrim("motif")) > 0)
  )
);

CREATE INDEX IF NOT EXISTS "mises_a_jour_terrain_historique_miseAJourId_createdAt_idx" ON "mises_a_jour_terrain_historique" ("miseAJourId", "createdAt");

-- ===== 3. Declencheurs =====

CREATE OR REPLACE FUNCTION mises_a_jour_terrain_garde() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'mises_a_jour_terrain : DELETE interdit (suppression logique seule : une proposition se rejette, elle ne s''efface pas)'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Une proposition NAIT A_VALIDER. Une ligne deja tranchee a l'insertion contournerait la decision d'une autre personne.
    IF NEW."statut" <> 'A_VALIDER' THEN
      RAISE EXCEPTION 'mises_a_jour_terrain : une proposition est creee A_VALIDER (recu %)', NEW."statut"
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE : une decision est DEFINITIVE (VALIDE ne revient pas en arriere, REJETE est terminal : governance/validation.ts).
  IF OLD."statut" <> 'A_VALIDER' THEN
    RAISE EXCEPTION 'mises_a_jour_terrain : une proposition % est definitive (modification refusee)', OLD."statut"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  -- L'identite ne change jamais ; seuls statut, decideur, date, motif et valeur remplacee sont ecrits, par la decision.
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."clientOperationId" IS DISTINCT FROM OLD."clientOperationId"
     OR NEW."entityType" IS DISTINCT FROM OLD."entityType"
     OR NEW."tronconId" IS DISTINCT FROM OLD."tronconId"
     OR NEW."ouvrageId" IS DISTINCT FROM OLD."ouvrageId"
     OR NEW."champ" IS DISTINCT FROM OLD."champ"
     OR NEW."valeurProposee" IS DISTINCT FROM OLD."valeurProposee"
     OR NEW."valeurOfficielleAvant" IS DISTINCT FROM OLD."valeurOfficielleAvant"
     OR NEW."releveType" IS DISTINCT FROM OLD."releveType"
     OR NEW."releveId" IS DISTINCT FROM OLD."releveId"
     OR NEW."releveAuteurId" IS DISTINCT FROM OLD."releveAuteurId"
     OR NEW."auteurId" IS DISTINCT FROM OLD."auteurId"
     OR NEW."constateLe" IS DISTINCT FROM OLD."constateLe"
     OR NEW."commentaire" IS DISTINCT FROM OLD."commentaire"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'mises_a_jour_terrain : l''identite d''une proposition ne se modifie pas'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE OR REPLACE FUNCTION mises_a_jour_terrain_historique_ajout_seul() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION '% est en ajout seul : % refuse', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$fn$;

CREATE OR REPLACE FUNCTION mises_a_jour_terrain_refuse_troncature() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION '% : TRUNCATE interdit (les mises a jour depuis un releve ne se vident pas)', TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END;
$fn$;

DROP TRIGGER IF EXISTS mises_a_jour_terrain_garde ON "mises_a_jour_terrain";
CREATE TRIGGER mises_a_jour_terrain_garde
  BEFORE INSERT OR UPDATE OR DELETE ON "mises_a_jour_terrain"
  FOR EACH ROW EXECUTE FUNCTION mises_a_jour_terrain_garde();

DROP TRIGGER IF EXISTS mises_a_jour_terrain_historique_ajout_seul ON "mises_a_jour_terrain_historique";
CREATE TRIGGER mises_a_jour_terrain_historique_ajout_seul
  BEFORE UPDATE OR DELETE ON "mises_a_jour_terrain_historique"
  FOR EACH ROW EXECUTE FUNCTION mises_a_jour_terrain_historique_ajout_seul();

DROP TRIGGER IF EXISTS mises_a_jour_terrain_troncature ON "mises_a_jour_terrain";
CREATE TRIGGER mises_a_jour_terrain_troncature
  BEFORE TRUNCATE ON "mises_a_jour_terrain"
  FOR EACH STATEMENT EXECUTE FUNCTION mises_a_jour_terrain_refuse_troncature();

DROP TRIGGER IF EXISTS mises_a_jour_terrain_historique_troncature ON "mises_a_jour_terrain_historique";
CREATE TRIGGER mises_a_jour_terrain_historique_troncature
  BEFORE TRUNCATE ON "mises_a_jour_terrain_historique"
  FOR EACH STATEMENT EXECUTE FUNCTION mises_a_jour_terrain_refuse_troncature();

COMMENT ON TABLE "mises_a_jour_terrain" IS 'Valeur proposee a partir d''un releve de terrain (etat, revetement), en attente de la decision d''une AUTRE personne. SUPERPOSITION D''AFFICHAGE : n''ecrit jamais troncons ni ouvrages ; la colonne officielle n''est ecrite qu''a la validation (service, meme transaction).';
COMMENT ON TABLE "mises_a_jour_terrain_historique" IS 'Evenements des mises a jour depuis un releve (PROPOSEE, VALIDEE, REJETEE) : ajout seul (declencheur).';
