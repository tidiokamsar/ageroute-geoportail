#!/usr/bin/env python3
"""Build an attributed local search catalogue from a dated Guinea OSM extract."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import osmium


SOURCE_URL = "https://download.geofabrik.de/africa/guinea-latest.osm.pbf"
SOURCE_NAME = "OpenStreetMap contributors / extrait Geofabrik Guinée"
LICENCE = "ODbL 1.0"
ATTRIBUTION = "© OpenStreetMap contributors"

NIVEAUX = {
    "city": "Ville",
    "town": "Ville",
    "borough": "Arrondissement",
    "suburb": "Quartier",
    "quarter": "Quartier",
    "neighbourhood": "Quartier",
    "village": "Village",
    "hamlet": "Hameau",
    "isolated_dwelling": "Habitat isolé",
    "locality": "Lieu-dit",
    "farm": "Ferme",
    "allotments": "Lotissement",
}


def sha256_fichier(path: Path) -> str:
    empreinte = hashlib.sha256()
    with path.open("rb") as flux:
        for bloc in iter(lambda: flux.read(1024 * 1024), b""):
            empreinte.update(bloc)
    return empreinte.hexdigest()


def aliases_de(tags: dict[str, str], nom: str) -> list[str]:
    valeurs: list[str] = []
    for cle in ("alt_name", "old_name", "short_name", "name:fr"):
        valeur = tags.get(cle, "")
        valeurs.extend(part.strip() for part in valeur.split(";") if part.strip())
    vus = {nom.casefold()}
    aliases: list[str] = []
    for valeur in valeurs:
        cle = valeur.casefold()
        if cle not in vus:
            vus.add(cle)
            aliases.append(valeur)
    return aliases


class ExtracteurLocalites(osmium.SimpleHandler):
    def __init__(self) -> None:
        super().__init__()
        self.localites: list[dict[str, Any]] = []

    def node(self, node: Any) -> None:
        if not node.location.valid():
            return
        place = (node.tags.get("place") or "").strip().casefold()
        if not place:
            return
        nom = (node.tags.get("name:fr") or node.tags.get("name") or "").strip()
        if not nom:
            return
        tags = {tag.k: tag.v for tag in node.tags}

        prefecture = (
            tags.get("addr:county")
            or tags.get("is_in:county")
            or tags.get("addr:district")
            or tags.get("is_in:district")
            or None
        )
        sous_prefecture = tags.get("addr:subdistrict") or tags.get("is_in:subdistrict") or None
        region = tags.get("addr:state") or tags.get("is_in:state") or tags.get("addr:region") or ""
        self.localites.append(
            {
                "id": f"osm:node:{node.id}",
                "nom": nom,
                "lat": node.location.lat,
                "lon": node.location.lon,
                "region": region,
                "niveau": NIVEAUX.get(place, "Localité") + " (OSM)",
                "prefecture": prefecture,
                "sousPrefecture": sous_prefecture,
                "aliases": aliases_de(tags, nom),
                "source": "OpenStreetMap",
                "osmType": "node",
                "osmId": str(node.id),
                "centreType": "point OSM",
                "rattachementSource": "balises OSM" if prefecture or sous_prefecture or region else None,
            }
        )


def ecrire_atomiquement(sortie: Path, contenu: dict[str, Any]) -> None:
    sortie.parent.mkdir(parents=True, exist_ok=True)
    fd, temporaire = tempfile.mkstemp(prefix=sortie.name + ".", suffix=".tmp", dir=sortie.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as flux:
            json.dump(contenu, flux, ensure_ascii=False, separators=(",", ":"))
            flux.write("\n")
            flux.flush()
            os.fsync(flux.fileno())
        os.replace(temporaire, sortie)
    except BaseException:
        try:
            os.unlink(temporaire)
        except FileNotFoundError:
            pass
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pbf", required=True, type=Path, help="Extrait OSM de Guinée au format PBF")
    parser.add_argument("--sortie", required=True, type=Path, help="Fichier JSON produit")
    args = parser.parse_args()

    pbf = args.pbf.resolve(strict=True)
    extracteur = ExtracteurLocalites()
    extracteur.apply_file(str(pbf), locations=False)
    extracteur.localites.sort(key=lambda lieu: (lieu["nom"].casefold(), lieu["id"]))

    manifeste = {
        "source": SOURCE_NAME,
        "sourceUrl": SOURCE_URL,
        "dateExtrait": datetime.fromtimestamp(pbf.stat().st_mtime, timezone.utc).date().isoformat(),
        "sha256Pbf": sha256_fichier(pbf),
        "licence": LICENCE,
        "attribution": ATTRIBUTION,
        "methode": "objets ponctuels nommés avec place=* ; niveaux et rattachements indicatifs",
    }
    ecrire_atomiquement(args.sortie.resolve(), {"manifeste": manifeste, "localites": extracteur.localites})
    print(f"{len(extracteur.localites)} localités ponctuelles exportées vers {args.sortie}")


if __name__ == "__main__":
    main()