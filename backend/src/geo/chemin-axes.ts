import type { Point } from "./chemin.service";

interface Passage extends Point { nom: string }

// Inventaire national sections-2026-12-14, lignes 57, 24, 23 et 58.
// Positions du catalogue localites-guinee et de l’axe N21 dans osm-routes.geojson.
// Les points imposent le corridor métier dans les deux sens. Ils ne créent aucune géométrie.
const passagesKamsarFria: readonly Passage[] = [
  { nom: "Kolaboui", lat: 10.7957753, lon: -14.3994432 },
  { nom: "Tanéné (Dubréka), jonction N21", lat: 10.0819451, lon: -13.6904441 },
  { nom: "N21 vers Fria", lat: 10.2059533, lon: -13.7393991 },
  { nom: "N21 à l’approche de Fria", lat: 10.3245404, lon: -13.7020969 },
];

/** La marge couvre les centres de Kamsar et Kamsar Cité sans s’étendre à Kolaboui. */
export function passagesImposes(a: Point, b: Point): readonly Passage[] {
  const kamsar = (p: Point) => Math.abs(p.lat - 10.6643896) <= 0.017 && Math.abs(p.lon + 14.5833317) <= 0.024;
  const fria = (p: Point) => Math.abs(p.lat - 10.363036) <= 0.015 && Math.abs(p.lon + 13.581185) <= 0.015;
  if (kamsar(a) && fria(b)) return passagesKamsarFria;
  if (fria(a) && kamsar(b)) return [...passagesKamsarFria].reverse();
  return [];
}
