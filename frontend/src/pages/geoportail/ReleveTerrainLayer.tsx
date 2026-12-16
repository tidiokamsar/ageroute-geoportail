import { useEffect, useRef, useState } from "react";
import { Marker, Polyline, Tooltip, useMapEvents } from "react-leaflet";
import { useNavigate } from "react-router-dom";
import { chargerCarte, estAnnulation } from "../../lib/terrainApi";
import {
  ZOOM_MINIMUM_RELEVES, depuisIso, erreurTerrain, etendueAcceptable, jour, jourMois, libelleGravite, type Bbox, type Epingle, type TraceRoulage,
} from "../../lib/terrain";
import { MiniaturePhoto } from "../../components/terrain/commun";
import { COULEUR_TRACE, iconeEpingle, lignesDeTrace, titreEpingle } from "./symbolesReleves";
import { activerAuClavier } from "./activationMarqueur";

/**
 * Couche « Relevés terrain » de la carte principale : épingles (observations, défauts, inspections) et traces de roulage.
 *
 * CHARGEMENT PAR EMPRISE, comme les portions à une date et la voirie locale : rien sous le zoom minimal ou si l'emprise dépasse ce
 * que le serveur accepte (douze degrés), puis une requête à chaque déplacement. Le curseur de page est suivi (trois pages au plus) ;
 * au-delà, la couche dit que la vue est trop chargée. Chaque déplacement ANNULE la requête précédente : la réponse tardive d'une vue
 * abandonnée n'écrase jamais la vue courante.
 *
 * La couche ne dessine que ce que la route rend : aucune photo (une vignette n'est lue qu'au survol, par l'URL des médias), aucune
 * donnée du référentiel. Sans réseau, les épingles déjà chargées restent affichées et l'erreur est dite.
 */

export interface EtatCoucheReleves {
  zoomSuffisant: boolean;
  chargement: boolean;
  erreur: string | null;
  epingles: Epingle[];
  traces: TraceRoulage[];
  /** Le serveur a encore des épingles au-delà des pages suivies : rapprocher la vue. */
  partiel: boolean;
  tracesTronquees: boolean;
}

export const ETAT_INITIAL_RELEVES: EtatCoucheReleves = {
  zoomSuffisant: false, chargement: false, erreur: null, epingles: [], traces: [], partiel: false, tracesTronquees: false,
};

export function ReleveTerrainLayer({
  fenetreJours, relance = 0, selectionId, onEtat, onSelectionner,
}: {
  fenetreJours: number;
  /** Incrémenté par le bouton « Réessayer » du panneau. */
  relance?: number;
  selectionId?: string | null;
  onEtat?: (e: EtatCoucheReleves) => void;
  onSelectionner: (e: Epingle) => void;
}) {
  const [vue, setVue] = useState<{ zoom: number; bbox: Bbox } | null>(null);
  const [etat, setEtat] = useState<EtatCoucheReleves>(ETAT_INITIAL_RELEVES);
  const naviguer = useNavigate();

  const carte = useMapEvents({ moveend: () => majVue(), zoomend: () => majVue() });
  function majVue() {
    const b = carte.getBounds();
    setVue({ zoom: carte.getZoom(), bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] });
  }
  useEffect(() => { majVue(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Quatre décimales : de menus déplacements (moins de 11 m) ne relancent pas la requête.
  const cleBbox = vue ? vue.bbox.map((v) => v.toFixed(4)).join(",") : "";
  const zoomSuffisant = !!vue && vue.zoom >= ZOOM_MINIMUM_RELEVES && etendueAcceptable(vue.bbox);
  const annulation = useRef<AbortController | null>(null);

  useEffect(() => {
    annulation.current?.abort();
    if (!vue || !zoomSuffisant) {
      setEtat({ ...ETAT_INITIAL_RELEVES, zoomSuffisant: false });
      return undefined;
    }
    const ctrl = new AbortController();
    annulation.current = ctrl;
    setEtat((e) => ({ ...e, zoomSuffisant: true, chargement: true, erreur: null }));
    chargerCarte({ bbox: vue.bbox, depuis: depuisIso(fenetreJours), signal: ctrl.signal })
      .then((r) => { if (!ctrl.signal.aborted) setEtat({ zoomSuffisant: true, chargement: false, erreur: null, ...r }); })
      .catch((err) => {
        if (ctrl.signal.aborted || estAnnulation(err)) return;
        // Les épingles déjà affichées restent : une coupure ne vide pas la carte, elle le dit.
        setEtat((e) => ({ ...e, zoomSuffisant: true, chargement: false, erreur: erreurTerrain(err).message }));
      });
    return () => ctrl.abort();
    // `vue` est lu pour sa bbox, déjà résumée par `cleBbox`.
  }, [cleBbox, zoomSuffisant, fenetreJours, relance]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onEtat?.(etat); }, [etat]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!zoomSuffisant) return null;

  return (
    <>
      {etat.traces.map((t) => lignesDeTrace(t).map((positions, i) => (
        <Polyline
          key={`${t.sessionId}-${i}`}
          positions={positions}
          pathOptions={{ color: COULEUR_TRACE, weight: 4, opacity: 0.75, lineCap: "butt" }}
          // Un clic ouvre le releve de roulage (ses constats, photos et la marche a suivre pour les integrer) : la trace n'etait
          // qu'une infobulle (15/12/2026).
          eventHandlers={{ click: () => naviguer(`/inspections/releve/envoyes/${encodeURIComponent(t.sessionId)}`) }}
        >
          <Tooltip sticky>
            <span className="text-[11px]">
              Trace de roulage du {jourMois(t.debutA)}{t.agent?.nom ? `, ${t.agent.nom}` : ""}
              <br />
              {t.nbPoints.toLocaleString("fr-FR")} points{t.simplifiee ? " (tracé simplifié)" : ""}
              <br />
              <em>Cliquer pour ouvrir le relevé</em>
            </span>
          </Tooltip>
        </Polyline>
      )))}
      {etat.epingles.map((e) => (
        <Marker
          key={`${e.nature}-${e.id}`}
          position={[e.lat, e.lon]}
          icon={iconeEpingle(e, e.id === selectionId)}
          title={titreEpingle(e)}
          alt={titreEpingle(e)}
          keyboard
          zIndexOffset={e.id === selectionId ? 1000 : 0}
          eventHandlers={activerAuClavier(() => onSelectionner(e))}
        >
          <Tooltip>
            <div className="text-[11px]">
              <strong>{titreEpingle(e)}</strong>
              <br />
              {libelleGravite(e.gravite) ? <>{libelleGravite(e.gravite)}<br /></> : null}
              Constaté le {jour(e.constateLe)}
              {e.vignette && <div className="mt-1"><MiniaturePhoto fichier={e.vignette.fichier} alt="Vignette du relevé" taille="h-16 w-16" /></div>}
            </div>
          </Tooltip>
        </Marker>
      ))}
    </>
  );
}
