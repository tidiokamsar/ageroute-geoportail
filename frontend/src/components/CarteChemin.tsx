import { useEffect } from "react";
import { latLngBounds } from "leaflet";
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { CheminEntreVilles, LocaliteSurTrace } from "../lib/cheminVilles";

interface TraceAffichable {
  id: string;
  points: [number, number][];
}

function tracesValides(chemin: CheminEntreVilles): TraceAffichable[] {
  return chemin.troncons.flatMap((troncon) => {
    const points = Array.isArray(troncon.trace)
      ? troncon.trace.filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      : [];
    return points.length >= 2 ? [{ id: troncon.id, points }] : [];
  });
}

function AjusterVue({ lignes }: { lignes: [number, number][][] }) {
  const map = useMap();
  useEffect(() => {
    const tous = lignes.flatMap((ligne) => ligne.map(([lon, lat]) => [lat, lon] as [number, number]));
    if (tous.length >= 2) map.fitBounds(latLngBounds(tous), { padding: [24, 24], maxZoom: 13 });
  }, [lignes, map]);
  return null;
}

export function CarteChemin({
  chemin, localites, nomDepart, nomArrivee,
}: {
  chemin: CheminEntreVilles;
  localites: readonly LocaliteSurTrace[];
  nomDepart: string;
  nomArrivee: string;
}) {
  const traces = tracesValides(chemin);
  const lignes = traces.map((trace) => trace.points);
  const toutes = lignes.flatMap((ligne) => ligne.map(([lon, lat]) => [lat, lon] as [number, number]));
  if (toutes.length < 2) {
    return <p role="status" className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-950">Le serveur n’a pas fourni les géométries des tronçons. La liste seule ne permet pas de vérifier le tracé sur la carte.</p>;
  }
  const debut = toutes[0];
  const fin = toutes[toutes.length - 1];

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200">
      <div className="h-80 w-full">
        <MapContainer center={debut} zoom={7} scrollWheelZoom={false} className="h-full w-full" aria-label={"Tracé routier entre " + nomDepart + " et " + nomArrivee}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <AjusterVue lignes={lignes} />
          {traces.map((trace) => (
            <Polyline key={trace.id} positions={trace.points.map(([lon, lat]) => [lat, lon])} pathOptions={{ color: "#102a43", weight: 5, opacity: 0.9 }} />
          ))}
          <CircleMarker center={debut} radius={7} pathOptions={{ color: "#102a43", fillColor: "#e5b93f", fillOpacity: 1 }}>
            <Tooltip permanent direction="top">{nomDepart}</Tooltip>
          </CircleMarker>
          <CircleMarker center={fin} radius={7} pathOptions={{ color: "#102a43", fillColor: "#e5b93f", fillOpacity: 1 }}>
            <Tooltip permanent direction="top">{nomArrivee}</Tooltip>
          </CircleMarker>
          {localites.map((item) => (
            <CircleMarker
              key={item.ville.id ?? item.ville.nom + item.ville.lat + item.ville.lon}
              center={[item.position[1], item.position[0]]}
              radius={item.depart || item.arrivee ? 6 : 4}
              pathOptions={{ color: "#9b6f00", fillColor: "#f2ce65", fillOpacity: 0.9 }}
            >
              <Tooltip>{item.ville.nom + " · " + Math.round(item.distanceM / 100) / 10 + " km du tracé"}</Tooltip>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>
      <p className="border-t border-gray-100 px-2 py-1 text-[10px] text-gray-600">
        Chaque ligne suit la géométrie d’un tronçon du référentiel ; un intervalle visible signale une discontinuité, sans liaison dessinée.
      </p>
    </div>
  );
}