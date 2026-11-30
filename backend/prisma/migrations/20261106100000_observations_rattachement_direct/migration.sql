-- Lot G1, « troncon en direct » : origine du rattachement d'une observation et arbitrage du serveur.
-- Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 6.
--
-- POURQUOI DEUX COLONNES, ET PAS RIEN
--
-- Une observation posee depuis le bandeau « Vous etes sur... » arrive avec un troncon que le TELEPHONE a identifie (identification
-- locale, provisoire) ou que l'AGENT a choisi parmi des candidats. Le serveur rejoue l'appariement sur sa geometrie et fait foi. Sans
-- ces colonnes, rien ne dirait d'ou vient le lien `tronconId` d'une observation, ni que le serveur l'a remplace : l'ecart serait
-- perdu des la reponse de synchronisation. Le journal d'audit ne suffit pas (il ne se lit pas avec l'observation).
--
-- ADDITIF : trois colonnes NULLABLES, aucune ligne existante modifiee, aucune valeur par defaut. Une observation sans ces colonnes
-- (toutes celles d'avant, et toutes celles saisies par un formulaire) garde le sens d'avant. Une application anterieure les ignore.
--
--   rattachementOrigine   LOCAL_PROVISOIRE (identification locale) ou CHOISI_PAR_L_AGENT (choix parmi des candidats)
--   rattachementDetail    ce que le telephone proposait, ce que le serveur a vu, la decision et l'ecart (JSON)
--   regionSaisieId        region de la saisie d'une observation que le serveur n'a PAS rattachee (voir plus bas)
--
-- POURQUOI `regionSaisieId` (revue du lot G1, constat M1)
--
-- Une observation ne porte pas de region : elle herite de celle de son troncon (sinon ouvrage, chantier, mission). Quand le serveur
-- refuse le troncon propose par le telephone, l'observation n'a plus de troncon : sans cette colonne elle devenait une fiche de region
-- INCONNUE, qu'un compte regional n'a pas le droit d'ecrire (regle A10) et qu'aucun compte regional ne voyait plus, son auteur compris.
-- La colonne garde la region du troncon PROPOSE, celle que le controle territorial de `sync/push` a jugee avant l'ecriture, sans
-- garder le troncon contredit. Elle n'est renseignee que pour une observation arbitree et non rattachee ; elle ne vaut que tant que
-- l'observation n'a pas de troncon (un responsable qui la rattache lui donne la region de ce troncon).

ALTER TABLE "observations" ADD COLUMN "rattachementOrigine" TEXT;
ALTER TABLE "observations" ADD COLUMN "rattachementDetail" JSONB;

ALTER TABLE "observations" ADD CONSTRAINT "observations_rattachementOrigine_check"
  CHECK ("rattachementOrigine" IS NULL OR "rattachementOrigine" IN ('LOCAL_PROVISOIRE', 'CHOISI_PAR_L_AGENT'));

-- Le detail n'existe pas sans origine : une ligne qui porterait l'un sans l'autre ne voudrait rien dire.
ALTER TABLE "observations" ADD CONSTRAINT "observations_rattachementDetail_check"
  CHECK (("rattachementOrigine" IS NULL) = ("rattachementDetail" IS NULL));

ALTER TABLE "observations" ADD COLUMN "regionSaisieId" INTEGER;
ALTER TABLE "observations" ADD CONSTRAINT "observations_regionSaisieId_fkey"
  FOREIGN KEY ("regionSaisieId") REFERENCES "regions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "observations_regionSaisieId_idx" ON "observations"("regionSaisieId");

-- Une region de saisie n'existe que pour une observation ARBITREE : aucune autre ecriture ne peut en poser une.
ALTER TABLE "observations" ADD CONSTRAINT "observations_regionSaisieId_check"
  CHECK ("regionSaisieId" IS NULL OR "rattachementOrigine" IS NOT NULL);
