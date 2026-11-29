-- RATTRAPAGE DU POINT DES OBSERVATIONS (defaut D1 de l'essai navigateur du 29/11/2026)
--
-- Une observation synchronisee depuis un telephone portait `lat` et `lon` mais jamais `geom` : le service de synchronisation ne posait le
-- point que pour les defauts. La carte des releves et la recherche des releves « a confirmer » filtrent sur `geom` (index GiST) : aucune de
-- ces observations n'apparaissait. Le code pose desormais le point a la creation et a chaque modification (lib/geo.ts,
-- synchroniserGeomObservation) ; cette migration rattrape les lignes deja ecrites.
--
-- CE QUE CETTE MIGRATION FAIT : pour les observations dont `geom` est NUL et dont `lat` et `lon` sont renseignes et plausibles, elle pose
-- le point WGS 84 derive de ces deux colonnes. Elle ne cree, ne supprime et ne modifie aucune autre donnee : `lat`, `lon`, les rattachements,
-- les statuts et les dates ne changent pas. Idempotente (une seconde execution ne trouve plus de ligne). Aucune structure n'est modifiee.
-- Une observation sans position reste sans point : aucune position n'est inventee.
UPDATE "observations"
   SET "geom" = ST_SetSRID(ST_MakePoint("lon"::float8, "lat"::float8), 4326)
 WHERE "geom" IS NULL
   AND "lat" IS NOT NULL AND "lon" IS NOT NULL
   AND "lat" BETWEEN -90 AND 90 AND "lon" BETWEEN -180 AND 180;
