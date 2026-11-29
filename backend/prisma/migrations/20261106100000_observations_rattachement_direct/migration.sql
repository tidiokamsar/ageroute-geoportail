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
-- ADDITIF : deux colonnes NULLABLES, aucune ligne existante modifiee, aucune valeur par defaut. Une observation sans ces colonnes
-- (toutes celles d'avant, et toutes celles saisies par un formulaire) garde le sens d'avant. Une application anterieure les ignore.
--
--   rattachementOrigine   LOCAL_PROVISOIRE (identification locale) ou CHOISI_PAR_L_AGENT (choix parmi des candidats)
--   rattachementDetail    ce que le telephone proposait, ce que le serveur a vu, la decision et l'ecart (JSON)

ALTER TABLE "observations" ADD COLUMN "rattachementOrigine" TEXT;
ALTER TABLE "observations" ADD COLUMN "rattachementDetail" JSONB;

ALTER TABLE "observations" ADD CONSTRAINT "observations_rattachementOrigine_check"
  CHECK ("rattachementOrigine" IS NULL OR "rattachementOrigine" IN ('LOCAL_PROVISOIRE', 'CHOISI_PAR_L_AGENT'));

-- Le detail n'existe pas sans origine : une ligne qui porterait l'un sans l'autre ne voudrait rien dire.
ALTER TABLE "observations" ADD CONSTRAINT "observations_rattachementDetail_check"
  CHECK (("rattachementOrigine" IS NULL) = ("rattachementDetail" IS NULL));
