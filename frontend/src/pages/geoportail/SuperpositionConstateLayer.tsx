import { useMemo } from "react";
import { CircleMarker, Marker, Pane, Polyline, Tooltip } from "react-leaflet";
import { SYMBOLES } from "../../features/geoportail/map/symbology";
import { nomElement, phrasesSuperposition, type ElementSuperposition } from "../../lib/terrain";
import { versLatLng } from "./PortionsDateLayer";
import { COULEUR_CONSTATE, iconePastilleConstate } from "./symbolesReleves";
import { activerAuClavier } from "./activationMarqueur";
import type { OuvrageGeoPoint, TronconGeoFeature } from "./types";

/**
 * Superposition « constaté » : les tronçons et ouvrages qui portent un constat NON VALIDÉ.
 *
 * D'OÙ VIENT L'INFORMATION. Du seul `GET /api/v2/terrain/superposition` : cette couche ne lit JAMAIS l'état constaté dans
 * `/troncons/geo`, qui reste le contrat de l'API publique. La superposition ne porte pas de géométrie : le tracé d'un tronçon et la
 * position d'un ouvrage viennent des couches de référence déjà chargées par la page, rapprochées par identifiant. Un élément que la
 * carte ne porte pas (tronçon issu de la voirie promue, par exemple) ne peut pas être dessiné : il est compté (`horsCarte`), jamais
 * ignoré en silence.
 *
 * LA MARQUE, qui ne repose pas sur la couleur seule : un liseré LARGE violet sous le trait d'état (un tracé de 12 px sous un trait de
 * 4 px, donc une FORME), une pastille « Constaté, non validé » au milieu du tracé (du TEXTE), et pour un ouvrage un anneau piqué. Elle est
 * toujours visible, que l'on affiche l'état officiel ou l'état constaté. Quand l'interrupteur « état constaté à la place de l'état
 * officiel » est actif, un trait de la couleur de l'état CONSTATÉ est posé par-dessus le trait officiel ; sinon, un trait invisible
 * porte seulement le survol et le clic.
 */

export interface TronconConstate { element: ElementSuperposition; troncon: TronconGeoFeature; positions: [number, number][] }
export interface OuvrageConstate { element: ElementSuperposition; ouvrage: OuvrageGeoPoint }

/** Rapproche la superposition des couches de référence. Pur : testé sans carte. */
export function elementsAffichables(
  elements: ElementSuperposition[],
  troncons: ReadonlyMap<string, TronconGeoFeature>,
  ouvrages: ReadonlyMap<string, OuvrageGeoPoint>,
): { troncons: TronconConstate[]; ouvrages: OuvrageConstate[]; horsCarte: number } {
  const sortie = { troncons: [] as TronconConstate[], ouvrages: [] as OuvrageConstate[], horsCarte: 0 };
  for (const element of elements) {
    if (element.entite === "TRONCON") {
      const troncon = troncons.get(element.id);
      const positions = troncon ? versLatLng(troncon.geometry) : [];
      if (troncon && positions.length >= 2) sortie.troncons.push({ element, troncon, positions });
      else sortie.horsCarte += 1;
    } else {
      const ouvrage = ouvrages.get(element.id);
      if (ouvrage) sortie.ouvrages.push({ element, ouvrage });
      else sortie.horsCarte += 1;
    }
  }
  return sortie;
}

function Phrases({ e }: { e: ElementSuperposition }) {
  return (
    <span className="text-[11px]">
      <strong>{nomElement(e)}</strong>
      {phrasesSuperposition(e).map((p) => <span key={p}><br />{p}</span>)}
    </span>
  );
}

export function SuperpositionConstateLayer({
  elements, troncons, ouvrages, substituer, onSelectTroncon, onSelectOuvrage,
}: {
  elements: ElementSuperposition[];
  troncons: ReadonlyMap<string, TronconGeoFeature>;
  ouvrages: ReadonlyMap<string, OuvrageGeoPoint>;
  substituer: boolean;
  onSelectTroncon: (t: TronconGeoFeature) => void;
  onSelectOuvrage: (o: OuvrageGeoPoint) => void;
}) {
  const aff = useMemo(() => elementsAffichables(elements, troncons, ouvrages), [elements, troncons, ouvrages]);
  const pastille = useMemo(() => iconePastilleConstate(), []);
  const pastilleOuvrage = useMemo(() => iconePastilleConstate(true), []);

  return (
    <>
      {/* Liseré SOUS le trait d'état : un volet intermédiaire (au-dessus des tuiles, sous les tracés) le fait déborder de chaque côté. */}
      <Pane name="constate-lisere" style={{ zIndex: 390 }}>
        {aff.troncons.map(({ element, positions }) => (
          <Polyline
            key={`liserei-${element.id}`}
            positions={positions}
            interactive={false}
            pathOptions={{ color: COULEUR_CONSTATE, weight: 12, opacity: 0.7, lineCap: "butt" }}
          />
        ))}
      </Pane>

      {/* Au-dessus de la couche réseau (400) et sous les marqueurs (600) : sans volet propre, un rechargement de cette couche
          (filtre, curseur) recouvrirait le trait constaté, selon le seul ordre d'ajout des tracés. */}
      <Pane name="constate-trait" style={{ zIndex: 450 }}>
        {aff.troncons.map(({ element, troncon, positions }) => {
          const constate = substituer && element.etatConstate ? SYMBOLES[element.etatConstate] : null;
          return (
            <Polyline
              key={`constate-${element.id}`}
              positions={positions}
              // Trait posé PAR-DESSUS le trait officiel : couleur ET motif de l'état constaté. Sinon, un trait invisible qui porte le
              // survol et le clic (la couche réseau, dessous, garde son infobulle sans parler du constaté).
              pathOptions={constate
                ? { color: constate.trait, weight: 5, opacity: 1, dashArray: constate.tirets, lineCap: "butt" }
                : { color: COULEUR_CONSTATE, weight: 8, opacity: 0 }}
              eventHandlers={{ click: () => onSelectTroncon(troncon) }}
            >
              <Tooltip sticky><Phrases e={element} /></Tooltip>
            </Polyline>
          );
        })}
        {aff.ouvrages.map(({ element, ouvrage }) => (
          <CircleMarker
            key={`anneau-${element.id}`}
            center={[ouvrage.lat, ouvrage.lon]}
            radius={19}
            pathOptions={{ color: COULEUR_CONSTATE, weight: 3, fillOpacity: 0, opacity: 0.95, dashArray: "5 4" }}
            eventHandlers={{ click: () => onSelectOuvrage(ouvrage) }}
          >
            <Tooltip><Phrases e={element} /></Tooltip>
          </CircleMarker>
        ))}
      </Pane>

      {aff.troncons.map(({ element, troncon, positions }) => (
        <Marker
          key={`pastille-${element.id}`}
          position={positions[Math.floor(positions.length / 2)]}
          icon={pastille}
          title={`${nomElement(element)} : ${phrasesSuperposition(element).join(" ; ")}`}
          alt={`Constaté, non validé : ${nomElement(element)}`}
          keyboard
          zIndexOffset={500}
          eventHandlers={activerAuClavier(() => onSelectTroncon(troncon))}
        >
          <Tooltip><Phrases e={element} /></Tooltip>
        </Marker>
      ))}

      {aff.ouvrages.map(({ element, ouvrage }) => (
        <Marker
          key={`pastille-ouvrage-${element.id}`}
          position={[ouvrage.lat, ouvrage.lon]}
          icon={pastilleOuvrage}
          title={`${nomElement(element)} : ${phrasesSuperposition(element).join(" ; ")}`}
          alt={`Constaté, non validé : ${nomElement(element)}`}
          keyboard
          zIndexOffset={500}
          eventHandlers={activerAuClavier(() => onSelectOuvrage(ouvrage))}
        >
          <Tooltip direction="bottom" offset={[0, 6]}><Phrases e={element} /></Tooltip>
        </Marker>
      ))}
    </>
  );
}
