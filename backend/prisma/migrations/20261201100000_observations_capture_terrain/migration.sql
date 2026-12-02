-- Lot G2, « capture sur le telephone » : nature de capture d'une observation.
-- Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, sections 3.4 et 8.
--
-- POURQUOI UNE COLONNE
--
-- Les photos automatiques prises en roulant rejoignent les medias d'observation existants (aucun second circuit). Chaque lot de
-- photos est donc porte par une observation. Or toute observation est un RELEVE pour les lots F1 et G1 : sans marqueur, un lot de
-- photos deviendrait le « dernier releve » d'un troncon, une epingle de la carte, et pourrait fonder une proposition d'etat. Une
-- photo n'est jamais un constat : le serveur doit le savoir par une valeur qu'il porte, pas par un texte que le client redige.
--
-- ADDITIF : une colonne NULLABLE, aucune valeur par defaut, aucune ligne existante modifiee. NULL = observation ordinaire (toutes
-- celles d'avant). Une application anterieure ignore la colonne.
--
--   natureCapture   PHOTOS_AUTO : lot de photos automatiques, aucun constat

ALTER TABLE "observations" ADD COLUMN "natureCapture" TEXT;

ALTER TABLE "observations" ADD CONSTRAINT "observations_natureCapture_check"
  CHECK ("natureCapture" IS NULL OR "natureCapture" = 'PHOTOS_AUTO');

-- Un lot de photos automatiques n'est pas un constat : ni gravite, ni type qualifie. La base le refuse aussi, quel que soit le chemin
-- d'ecriture (synchronisation, arbitrage d'un conflit, script).
ALTER TABLE "observations" ADD CONSTRAINT "observations_natureCapture_constat_check"
  CHECK ("natureCapture" IS NULL OR ("type" = 'AUTRE' AND "gravite" IS NULL));
