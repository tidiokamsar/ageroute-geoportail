# Catalogue de recherche des localités OSM

Le catalogue est une aide de recherche locale, indépendante de la BDRI. Il contient les objets ponctuels nommés portant le tag place présents dans l’extrait de Guinée. Les noms, coordonnées, types de lieu et alias viennent des tags OSM ; niveaux et rattachements sont indicatifs.

Cette source ne garantit pas que chaque localité réelle est cartographiée : les lieux absents d’OSM et ceux représentés uniquement par des polygones ne figurent pas dans cet export. Les frontières OSM ne sont pas converties en référentiel administratif officiel.

## Génération

1. Télécharger l’extrait PBF de Guinée depuis https://download.geofabrik.de/africa/guinea/index.html.
2. Installer la dépendance dans un environnement Python isolé :

       python -m venv .venv-osm-localites
       .\.venv-osm-localites\Scripts\python -m pip install -r scripts/osm-localites/requirements.txt

3. Produire le catalogue de recherche :

       .\.venv-osm-localites\Scripts\python scripts/osm-localites/generer.py --pbf C:\donnees\guinea-latest.osm.pbf --sortie frontend/public/data/localites-guinee.json

Le JSON porte l’URL source, la date de l’extrait, son empreinte SHA-256, la licence ODbL et l’attribution. L’export est écrit atomiquement : un fichier incomplet ne remplace pas un catalogue existant.

Le Géoportail affiche l’attribution « © OpenStreetMap contributors » et charge le fichier local pour les recherches. Un nouvel extrait daté permet d’actualiser les noms, coordonnées et alias.