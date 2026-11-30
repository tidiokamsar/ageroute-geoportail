import L from "leaflet";
import { libelleEpingle, type Epingle, type NatureReleve, type SourceReleve, type TraceRoulage } from "../../lib/terrain";

/**
 * Symboles de la couche « Relevés terrain » et du marquage « constaté ».
 *
 * RÈGLE : une information ne passe JAMAIS par la couleur seule.
 *   - La NATURE d'une épingle se lit à sa FORME (rond = observation, losange = défaut, carré = inspection) ET à sa lettre (O, D, I),
 *     la couleur ne faisant que doubler. Elle ne reprend aucune couleur de l'échelle d'état (vert, jaune, orange, rouge) : une épingle
 *     n'est pas un état, et la poser en rouge ferait lire une observation comme une route critique.
 *   - « À valider » se lit au CONTOUR PIQUÉ de l'épingle (comme les ouvrages repris, `symbols.ts`) et à une pastille ambre.
 *   - Le nombre de photos est écrit dans une pastille.
 *   - Le CONSTATÉ non validé a sa propre marque, violette : liseré large sous le trait, pastille « Constaté » avec le texte.
 *     Elle est volontairement distincte du pointillé de l'état DÉCLARÉ (autre drapeau, autre légende) et du pointillé fuchsia des alertes.
 */

export const COULEUR_NATURE: Record<NatureReleve, string> = {
  OBSERVATION: "#0f766e",
  DEFAUT: "#4338ca",
  INSPECTION: "#1a2942",
  PORTION: "#0f766e",
};

export const LETTRE_NATURE: Record<NatureReleve, string> = { OBSERVATION: "O", DEFAUT: "D", INSPECTION: "I", PORTION: "P" };
export const FORME_NATURE: Record<NatureReleve, "rond" | "losange" | "carre"> = { OBSERVATION: "rond", DEFAUT: "losange", INSPECTION: "carre", PORTION: "rond" };

/** Couleur du « constaté non validé » : liseré, contour des ouvrages, pastille. Violet 700 : 7:1 sur blanc. */
export const COULEUR_CONSTATE = "#6d28d9";
/** Trace d'une session de roulage : un trait continu fin, hors de l'échelle d'état. */
export const COULEUR_TRACE = "#0e7490";

/** Source d'un relevé déduite de sa nature, pour une épingle (la carte ne rend pas `source`). */
export function sourceDeNature(nature: NatureReleve): SourceReleve {
  switch (nature) {
    case "OBSERVATION": return "OBSERVATION_TERRAIN";
    case "DEFAUT": return "DEFAUT_TERRAIN";
    case "INSPECTION": return "INSPECTION";
    default: return "ROULAGE";
  }
}

/** HTML d'une épingle. Exporté pour les tests : on y lit la forme, la lettre, le contour piqué et la pastille. */
export function htmlEpingle(e: Pick<Epingle, "nature" | "validation" | "nbPhotos">, selectionnee = false): string {
  const taille = selectionnee ? 32 : 26;
  const couleur = COULEUR_NATURE[e.nature];
  const forme = FORME_NATURE[e.nature];
  const aValider = e.validation === "A_VALIDER" || e.validation === "A_CORRIGER";
  const rayon = forme === "rond" ? "50%" : "4px";
  const rot = forme === "losange" ? "transform:rotate(45deg);" : "";
  const contre = forme === "losange" ? "transform:rotate(-45deg);" : "";
  const bordure = `${selectionnee ? 3 : 2}px ${aValider ? "dashed" : "solid"} ${couleur}`;
  const photos = e.nbPhotos > 0
    ? `<span data-chip="photos" style="position:absolute;top:-7px;right:-7px;min-width:15px;height:15px;padding:0 3px;box-sizing:border-box;border-radius:8px;background:#ffffff;border:1px solid ${couleur};color:${couleur};font-size:10px;font-weight:700;line-height:13px;text-align:center;">${e.nbPhotos > 9 ? "9+" : e.nbPhotos}</span>`
    : "";
  const attente = aValider
    ? `<span data-chip="a-valider" style="position:absolute;bottom:-6px;right:-6px;width:11px;height:11px;border-radius:50%;background:#b45309;border:2px solid #ffffff;"></span>`
    : "";
  return `<div style="position:relative;width:${taille}px;height:${taille}px;">
    <div data-forme="${forme}" style="width:${taille}px;height:${taille}px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background:#ffffff;border:${bordure};border-radius:${rayon};${rot}box-shadow:0 1px 3px rgba(0,0,0,.35);color:${couleur};font-size:12px;font-weight:700;line-height:1;"><span style="${contre}">${LETTRE_NATURE[e.nature]}</span></div>${photos}${attente}</div>`;
}

/** Une icône par combinaison : rendre une icône neuve à chaque rendu la ferait reposer sur le DOM à chaque mise à jour de la carte. */
const ICONES = new Map<string, L.DivIcon>();
export function iconeEpingle(e: Pick<Epingle, "nature" | "validation" | "nbPhotos">, selectionnee = false): L.DivIcon {
  const cle = `${e.nature}|${e.validation}|${e.nbPhotos > 9 ? 10 : e.nbPhotos}|${selectionnee}`;
  let icone = ICONES.get(cle);
  if (!icone) {
    const t = selectionnee ? 32 : 26;
    icone = L.divIcon({ className: "bdri-releve-epingle", iconSize: [t, t], iconAnchor: [t / 2, t / 2], html: htmlEpingle(e, selectionnee) });
    ICONES.set(cle, icone);
  }
  return icone;
}

/** Pastille « Constaté » posée sur un tronçon ou un ouvrage constaté : le TEXTE dit ce que le violet suggère. */
export function htmlPastilleConstate(): string {
  return `<div data-pastille="constate" style="display:inline-flex;align-items:center;gap:3px;white-space:nowrap;padding:2px 7px;border-radius:999px;background:#f5f3ff;border:2px dashed ${COULEUR_CONSTATE};color:#4c1d95;font-size:11px;font-weight:700;line-height:1.2;box-shadow:0 1px 3px rgba(0,0,0,.3);">Constaté, non validé</div>`;
}

const PASTILLES = new Map<boolean, L.DivIcon>();
/**
 * `auDessus` : la pastille d'un OUVRAGE se pose au-dessus de son symbole (sinon elle le recouvrirait) ; celle d'un tronçon est centrée
 * sur son tracé. La largeur est connue à 10 px près, ce qui suffit pour une pastille.
 */
export function iconePastilleConstate(auDessus = false): L.DivIcon {
  let icone = PASTILLES.get(auDessus);
  if (!icone) {
    icone = L.divIcon({ className: "bdri-pastille-constate", iconSize: [132, 22], iconAnchor: [66, auDessus ? 36 : 11], html: htmlPastilleConstate() });
    PASTILLES.set(auDessus, icone);
  }
  return icone;
}

/** Libellé accessible d'une épingle (voir `libelleEpingle`) : aussi son `title`, qui la rend atteignable et nommée au clavier. */
export function titreEpingle(e: Epingle): string {
  return `${libelleEpingle(e)}${e.auteur?.nom ? `, par ${e.auteur.nom}` : ""}`;
}

/**
 * Lignes d'une trace de roulage, UNE PAR TRONÇON CONTINU. Un trou (perte du signal GPS, arrêt) sépare deux lignes d'un
 * `MultiLineString` : on ne les relie jamais, ce qui inventerait un parcours qui n'a pas eu lieu. Une ligne de moins de deux points
 * est ignorée ; une coordonnée non numérique aussi (le serveur simplifie, il ne garantit pas la forme à la lettre).
 */
export function lignesDeTrace(t: Pick<TraceRoulage, "geometrie">): [number, number][][] {
  const g = t.geometrie;
  if (!g || !Array.isArray(g.coordinates)) return [];
  const brutes: number[][][] = g.type === "LineString" ? [g.coordinates as number[][]] : (g.coordinates as number[][][]);
  const sorties: [number, number][][] = [];
  for (const ligne of brutes) {
    if (!Array.isArray(ligne)) continue;
    const pts = ligne
      .filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]))
      .map((c): [number, number] => [c[1], c[0]]); // GeoJSON [lon, lat] -> Leaflet [lat, lon]
    if (pts.length >= 2) sorties.push(pts);
  }
  return sorties;
}
