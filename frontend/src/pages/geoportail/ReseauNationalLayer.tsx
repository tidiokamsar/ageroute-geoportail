import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pane, Polyline, Tooltip } from "react-leaflet";
import {
  LIBELLE_CORRESPONDANCE, STYLE_SITUATION, correspondanceIncertaine, lireSections, positionsSection, styleSection,
  type EtatCoucheReseau, type SectionReseau,
} from "../../lib/reseauNational";

/**
 * Couche « Situation des routes et travaux » : une polyligne par section du reseau routier national, sur la geometrie reelle des
 * troncons rapproches. Les situations sont filtrees cote client (cocher une case ne recharge pas les geometries) ; les autres
 * filtres (route, recherche, revetement, region) partent au serveur, comme pour l'export.
 *
 * La couche est dans son propre pane, au-dessus de celui des troncons : le GeoJSON des troncons est remonte a chaque changement de
 * filtre et repasserait sinon par-dessus, en captant les clics.
 */

export const PANE_RESEAU = "reseau-national";

/** Sections de l'import actif selon les filtres serveur de la couche (rien n'est demande tant que la couche est masquee). */
export function useSectionsReseau(etat: EtatCoucheReseau) {
  return useQuery({
    queryKey: ["reseau-national", "sections", etat.filtres],
    queryFn: async () => (await lireSections(etat.filtres)) ?? [],
    enabled: etat.actif,
    staleTime: 5 * 60_000,
  });
}

/** Sections a dessiner : situations cochees uniquement. */
export function sectionsAffichees(sections: SectionReseau[] | undefined, etat: EtatCoucheReseau): SectionReseau[] {
  if (!etat.actif || !sections) return [];
  const cochees = new Set(etat.situations);
  return sections.filter((s) => cochees.has(s.situation));
}

export function ReseauNationalLayer({
  sections, selectionId, onSelect,
}: {
  sections: SectionReseau[];
  selectionId?: string | null;
  onSelect: (s: SectionReseau) => void;
}) {
  const traces = useMemo(
    () => sections.map((s) => ({ s, positions: positionsSection(s) })).filter((x) => x.positions.length > 0),
    [sections],
  );
  return (
    <Pane name={PANE_RESEAU} style={{ zIndex: 450 }}>
      {traces.map(({ s, positions }) => {
        const style = styleSection(s);
        const choisie = s.id === selectionId;
        return (
          <Polyline
            key={s.id}
            positions={positions}
            pathOptions={{ ...style, weight: choisie ? style.weight + 3 : style.weight }}
            eventHandlers={{ click: () => onSelect(s) }}
          >
            <Tooltip sticky>
              {s.route} section {s.rang} : {s.origine ?? "?"} - {s.extremite ?? "?"} ({STYLE_SITUATION[s.situation]?.libelle ?? s.situation})
              {correspondanceIncertaine(s.correspondance) && ` · tracé ${LIBELLE_CORRESPONDANCE[s.correspondance].toLowerCase()}`}
            </Tooltip>
          </Polyline>
        );
      })}
    </Pane>
  );
}
