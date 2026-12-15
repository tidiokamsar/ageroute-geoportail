-- Chantiers issus du referentiel du reseau routier national (demande du 15/12/2026) : le fichier « RESEAU ROUTIER NATIONAL »
-- devient la source des chantiers. Une section en travaux du fichier (route + rang) = un chantier, retrouve d'un import a l'autre
-- par cette reference. Ajout seul : une colonne facultative et son index unique partiel ; aucune ligne existante n'est modifiee.
ALTER TABLE "chantiers" ADD COLUMN "referenceReseauNational" TEXT;
CREATE UNIQUE INDEX "chantiers_reference_reseau_national_key" ON "chantiers" ("referenceReseauNational") WHERE "referenceReseauNational" IS NOT NULL;
COMMENT ON COLUMN "chantiers"."referenceReseauNational" IS 'Route et rang de la section du referentiel du reseau national (ex. RN23#1) dont ce chantier est issu ; nul pour un chantier saisi ou importe autrement.';
