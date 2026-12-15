# Exports du réseau routier national (Géoportail)

Mandat du 14/12/2026 (lots 6 à 8). Mémoire du mandat : `docs/reports/EXECUTION-RESEAU-ROUTIER-ET-TRAVAUX.md`.

## Où

Géoportail, barre d'outils de la carte, bouton **« Exporter »** (`frontend/src/pages/geoportail/ExportControl.tsx`, monté par
`BarreOutilsCarte.tsx`). Le bouton ouvre un panneau en deux groupes :

| Groupe | Entrée | Produit par | Contenu |
|---|---|---|---|
| Capture de la vue actuelle | Image PNG | navigateur (`html2canvas`) | photographie de la carte telle qu'affichée |
| Capture de la vue actuelle | Document PDF | navigateur (`html2canvas` + `jsPDF`) | la même image dans un PDF d'une page |
| Réseau routier national | Carte PDF… | navigateur (`frontend/src/lib/exportCartePdf.ts`) | carte mise en page, vectorielle (dialogue ci-dessous) |
| Réseau routier national | Inventaire Excel | serveur, `GET /api/v2/reseau-national/export.xlsx` | classeur de 9 feuilles |
| Réseau routier national | CSV | serveur, `GET /api/v2/reseau-national/export.csv` | une ligne par section |
| Réseau routier national | GeoJSON | serveur, `GET /api/v2/reseau-national/export.geojson` | une entité par section, géométrie réelle |

Clavier : Bas ouvre le panneau et place le focus sur la première entrée, Haut et Bas se déplacent, Échap ferme et rend le focus au
bouton. Les routes du serveur exigent l'authentification et le module `troncons` (`backend/src/api-v2/reseau-national.routes.ts`).

## Filtres appliqués

Les exports serveur et la carte PDF en mode « actuelle » ou « nationale » reprennent les filtres de la couche « Situation des
routes et travaux » : situations cochées, numéro de route, origine ou extrémité, revêtement, région. Si aucune situation n'est
cochée, les trois exports serveur sont désactivés et le panneau le dit (sans ce garde, une requête sans filtre de situation
rendrait tout le réseau alors que la carte n'en montre rien). Les modèles de la carte « personnalisée » ignorent les filtres de la
couche : ils portent les leurs.

## Capture de la vue actuelle (PNG, PDF)

Comportement d'origine, inchangé. Avant la capture, la page masque les constats de terrain non validés (`avantCapture`), puis les
restaure (`apresCapture`), y compris en cas d'échec. Le fond de tuiles affiché est photographié avec le reste : c'est une copie
d'écran, à la résolution de l'écran.

## Carte PDF

Dialogue `frontend/src/pages/geoportail/DialogueCartePdf.tsx`, mise en page `frontend/src/lib/exportCartePdf.ts`.

- **Mode** : *carte actuelle* (emprise affichée à l'écran, calculée du centre, du zoom et de la taille de la carte, et filtres de
  la couche) ; *carte nationale* (Guinée entière, filtres de la couche) ; *personnalisée* (un modèle).
- **Modèles** (`MODELES`) : carte routière générale, routes nationales (colorées par route), sections en construction, en
  reconstruction, marchés attribués, projets, par région. Le modèle « Par région » exige une région : sans elle, l'aperçu est
  refusé et le dialogue le dit ; la carte est alors cadrée sur les sections de la région.
- **Titre et sous-titre** : proposés par le mode ou le modèle, modifiables.
- **Format** : A4 portrait, A4 paysage, A3 paysage. **Résolution** : normale (tracé simplifié à 0,25 mm, fichier léger) ou haute
  (0,05 mm). La page étant vectorielle, la résolution règle la finesse du tracé, celle du logo et celle de l'aperçu, pas des pixels
  de carte.
- **Aperçu puis téléchargement** : « Aperçu » lit les sections (`/v2/reseau-national/sections`, avec géométrie) et le fond
  (`/troncons/geo`, la même requête que la carte), compose la page et la dessine sur un canvas ; « Télécharger le PDF » n'est actif
  qu'après un aperçu, et tout changement de réglage rend l'aperçu caduc. Le fichier s'appelle `carte-<titre>-AAAAMMJJ.pdf`.
- **Contenu de la page** : bandeau (logo AGEROUTE, titre, sous-titre, date et heure de génération), carte (fond gris du réseau
  classé, sections colorées par situation, tirets pour « à vérifier » et « situation particulière »), légende limitée aux situations
  présentes avec leur nombre de sections, échelle graphique (1, 2 ou 5 fois une puissance de dix), flèche du nord, périmètre en
  clair (cadrage et filtres), sources et date de référence du fichier, mention du fond.

## Inventaire Excel

`backend/src/reseau-national/exports.ts`, `classeurExcel`. Feuilles : Synthèse nationale ; Inventaire général ; Construction en
cours ; Reconstruction en cours ; Marchés attribués ; En projet ; Situations particulières (avec « à vérifier ») ; Correspondances à
vérifier (partielles et à vérifier) ; Sans correspondance. Chaque feuille d'inventaire a 17 colonnes, un en-tête figé et des filtres
automatiques. La synthèse compte les sections exportées par situation et par correspondance.

## CSV

Mêmes 17 colonnes que l'inventaire, séparateur « ; », UTF-8 avec BOM (ouverture directe dans Excel), fins de ligne CRLF. Aucune
géométrie.

## GeoJSON

Une entité par section, en WGS 84 (longitude, latitude), géométrie MultiLineString des tronçons rapprochés, simplifiée au mètre
près (tolérance 0,00001 degré). Propriétés : les 17 colonnes, plus `id`, `situationCode`, `correspondanceCode` et
`longueurTronconsKm`. Une section sans correspondance a une géométrie `null`.

## Règles communes

- Trois longueurs ne sont jamais confondues : la **distance du fichier** (section entière, source), la **longueur géographique**
  des tronçons rapprochés (PostGIS, donnée seulement pour une correspondance exacte ou forte) et le **linéaire réellement en
  travaux**, inconnu (le fichier ne localise pas les travaux dans la section) et jamais calculé.
- Les situations viennent du fichier source et ne sont pas vérifiées sur le terrain ; la carte PDF et la fiche le disent.

## Limites

- **Pas de fond de tuiles** dans la carte PDF : le fond est le réseau classé du référentiel BDRI, dessiné en gris. Aucun fond
  OpenStreetMap, Esri ou autre n'y figure (ni licence à citer, ni tuile à télécharger) ; pas de relief, pas de toponymes hors des
  étiquettes de routes. Seule la capture de la vue actuelle reprend le fond affiché, en image.
- **Shapefile non fait** : seul le GeoJSON est proposé pour les SIG (QGIS et ArcGIS l'ouvrent directement). La chaîne GDAL du dépôt
  (`infra/geoconv/`) n'est pas branchée.
- Carte PDF d'une seule page, sans carton de localisation ni grille de coordonnées ; projection équirectangulaire corrigée du
  cosinus de la latitude moyenne (écart d'échelle sous 2 % sur la Guinée), suffisante pour une carte de situation, pas pour mesurer.
- La propriété GeoJSON `longueurTronconsKm` est la valeur brute, présente même quand la correspondance n'est ni exacte ni forte ; la
  colonne « Longueur géographique des tronçons (km) » est, elle, vide dans ce cas. À lire avec `correspondanceCode`.
- Mode « carte actuelle » : l'emprise est recalculée du centre et du zoom (projection Web Mercator) ; elle peut différer de quelques
  pixels de l'écran.
- Vérifications : tests Vitest (menu, dialogue, fonctions pures, rendu jsPDF réel sous Node). L'aperçu canvas et le PDF n'ont pas
  été contrôlés dans un vrai navigateur ni imprimés.
