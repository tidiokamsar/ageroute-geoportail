import { Fragment, useEffect, useMemo, useState } from "react";
import { MapContainer, Marker, Polyline, ScaleControl, TileLayer, Tooltip, ZoomControl, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { FONDS, ZOOM_CADRAGE_MAX, ZOOM_MAX, type CleFond } from "../../components/decision/carte/fonds";
import { ElementsCarteHorsTabulation } from "../../components/carte/ElementsCarteHorsTabulation";
import { ouvrageIcon, TYPE_OUVRAGE_LABEL } from "../geoportail/symbols";
import { CREDIT_DONNEES } from "../geoportail/types";
import { LIBELLE_VOIRIE, VoirieLocaleLayer, type CategorieVoirie } from "../geoportail/VoirieLocaleLayer";
import {
  ETATS_VISUELS, STATUTS_VALIDATION, lignesLatLng, limites, opaciteFeuille, phraseEtats, statutChantierVisuel, styleTroncon, totalEtats,
  type OuvrageProjet, type Opacites, type ProjetCarte, type ReponseCarteProjet, type ResumeEtats, type SectionCarte,
  type TronconCarte,
} from "../../lib/roadprogressCarte";

/**
 * Carte de l'Explorer RoadProgress (Lot 2). Elle REUTILISE le systeme cartographique existant : memes fonds (`decision/carte/fonds.ts`, ceux du
 * geoportail), memes symboles d'ouvrages (`geoportail/symbols.ts`), meme retrait des marqueurs de la tabulation que la carte d'Aide a la decision
 * (`ElementsCarteHorsTabulation`) : la voie clavier est la liste des projets, des sections et des ouvrages du volet (ExplorerPage).
 *
 * Deux vues : NATIONALE (emprise de chaque chantier, trait selon son statut) et PROJET (sections, repere par section comptant ses activites
 * par etat, ouvrages du projet). Elle dessine ce que le serveur sert et rien d'autre : une section sans geometrie n'est pas dessinee.
 */

const CENTRE_GUINEE: [number, number] = [10.4, -10.9];
export interface VueCarteExplorer { centre: [number, number]; zoom: number }
const echapper = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Repere d'une section : un compteur PAR ETAT (symbole + nombre), jamais un etat fusionne. */
export function htmlRepere(etats: ResumeEtats, selectionne: boolean): string {
  const parts = STATUTS_VALIDATION.filter((s) => etats[s] > 0)
    .map((s) => `<span style="color:${ETATS_VISUELS[s].couleur};font-weight:700">${ETATS_VISUELS[s].symbole}${etats[s]}</span>`);
  const contenu = parts.length ? parts.join(" ") : `<span style="color:#4b5563">0</span>`;
  return `<span role="img" aria-label="${echapper(`Section : ${phraseEtats(etats)}`)}" style="display:inline-flex;gap:4px;align-items:center;white-space:nowrap;padding:2px 6px;border-radius:9px;background:#fff;border:${selectionne ? "3px solid #d4a017" : "2px solid #1a2942"};font:12px/1.2 sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.3);cursor:pointer">${contenu}</span>`;
}

function iconeRepere(etats: ResumeEtats, selectionne: boolean) {
  return L.divIcon({ className: "rp-repere-section", html: htmlRepere(etats, selectionne), iconSize: undefined, iconAnchor: [20, 12] });
}

export function styleSection(s: Pick<SectionCarte, "activites" | "activitesDocumentees">, filtreActif: boolean, selectionnee: boolean) {
  const ecartee = filtreActif && s.activites.length === 0;
  if (ecartee) return { color: "#9ca3af", weight: selectionnee ? 6 : 3, dashArray: "1 6", opacity: 0.9 };
  if (s.activitesDocumentees === 0) return { color: "#6b7280", weight: selectionnee ? 7 : 4, dashArray: "4 6", opacity: 0.95 };
  return { color: selectionnee ? "#d4a017" : "#1a2942", weight: selectionnee ? 8 : 6, dashArray: undefined, opacity: 0.95 };
}

function Cadrage({ cible, cle, vueInitiale }: { cible: [[number, number], [number, number]] | null; cle: string; vueInitiale?: { centre: [number, number]; zoom: number } }) {
  const map = useMap();
  useEffect(() => {
    const c = map.getContainer?.();
    if (c) { c.setAttribute("role", "region"); c.setAttribute("aria-label", "Carte de l'évolution des travaux"); }
  }, [map]);
  useEffect(() => {
    if (vueInitiale) map.setView(vueInitiale.centre, vueInitiale.zoom, { animate: false });
    else if (cible) map.fitBounds(cible, { padding: [24, 24], maxZoom: ZOOM_CADRAGE_MAX, animate: false });
  }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function Coordonnees() {
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  useMapEvents({ mousemove: (e: L.LeafletMouseEvent) => setPos(e.latlng) });
  return (
    <div className="pointer-events-none absolute bottom-2 right-2 z-[1000] rounded bg-white/95 px-2 py-0.5 text-xs text-gray-900 shadow" aria-hidden="true">
      {pos ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)} (WGS 84)` : "WGS 84"}
    </div>
  );
}

function EtatVue({ onChange }: { onChange: (vue: VueCarteExplorer) => void }) {
  const carte = useMap();
  useEffect(() => {
    function relever() {
      const centre = carte.getCenter?.();
      const zoom = carte.getZoom?.();
      if (centre && Number.isFinite(zoom)) onChange({ centre: [centre.lat, centre.lng], zoom });
    }
    relever();
    carte.on?.("moveend zoomend", relever);
    return () => { carte.off?.("moveend zoomend", relever); };
  }, [carte, onChange]);
  return null;
}

import { positionsSection, type SectionReseau } from "../../lib/reseauNational";

/** Toutes les categories de voirie locale : le panneau des couches ne les filtre pas, la couche est deja bornee par emprise. */
const TOUTES_CATEGORIES_VOIRIE = new Set(Object.keys(LIBELLE_VOIRIE) as CategorieVoirie[]);

export interface PropsCarteExplorer {
  parcours?: SectionReseau[];
  fond: CleFond;
  projets: ProjetCarte[];
  projet: ReponseCarteProjet | null;
  ouvrages: OuvrageProjet[];
  filtreActivitesActif: boolean;
  selection: { type: "projet" | "section" | "ouvrage"; id: string } | null;
  onChoisirProjet: (id: string) => void;
  onChoisirSection: (id: string) => void;
  onChoisirOuvrage: (id: string) => void;
  vueInitiale?: VueCarteExplorer;
  onVueChange?: (vue: VueCarteExplorer) => void;
  /** Lot 1 : couches de reference. Le troncon sans trace n'arrive jamais ici (il n'a pas de geometrie). */
  referentiel?: TronconCarte[];
  /** Lot 1 : ouvrages du referentiel (vue nationale ; dans un projet, `ouvrages` porte ceux du projet). */
  ouvragesReferentiel?: OuvrageProjet[];
  /** Lot 1 : voirie locale (source externe) chargee par emprise, zoom 12 et plus. */
  voirie?: { active: boolean; opacite: number };
  /** Remonte l'etat de chargement de la voirie locale au panneau des couches. */
  onEtatVoirie?: (etat: { zoomSuffisant: boolean; chargement: boolean; voies: number; promues: number; tronque: boolean; erreur: string | null }) => void;
  /** Lot 1 : transparence par couche, en pourcent (RP-F-004). Absent : opacites par defaut. */
  opacites?: Opacites;
}

export function CarteExplorer(p: PropsCarteExplorer) {
  const f = FONDS[p.fond];
  const enProjet = p.projet !== null;
  const opacites = p.opacites;
  const opa = (cle: Parameters<typeof opaciteFeuille>[1]) => (opacites ? opaciteFeuille(opacites, cle) : 1);

  const lignesProjets = useMemo(() => p.projets.map((x) => ({ projet: x, lignes: lignesLatLng(x.geometrie) })), [p.projets]);
  const lignesSections = useMemo(() => (p.projet?.sections ?? []).map((s) => ({ section: s, lignes: lignesLatLng(s.geometrie) })), [p.projet]);
  const empriseProjet = useMemo(() => lignesLatLng(p.projet?.emprise ?? null), [p.projet]);
  const lignesReferentiel = useMemo(() => (p.referentiel ?? []).map((t) => ({ troncon: t, lignes: lignesLatLng(t.geometrie) })), [p.referentiel]);

  const cible = useMemo(() => {
    if (enProjet) return limites([...empriseProjet, ...lignesSections.flatMap((s) => s.lignes)]);
    return limites([...lignesProjets.flatMap((x) => x.lignes), ...(p.parcours ?? []).flatMap(positionsSection)]);
  }, [enProjet, empriseProjet, lignesSections, lignesProjets, p.parcours]);
  const cleCadrage = enProjet
    ? `projet-${p.projet!.projet.id}`
    : `national-${p.parcours?.[0]?.id ?? ""}-${lignesProjets.map(({ projet }) => projet.id).join(",")}`;

  return (
    <div className="relative h-full min-h-[420px] w-full overflow-hidden rounded-xl border border-gray-200 bg-gray-100">
      <MapContainer center={CENTRE_GUINEE} zoom={7} maxZoom={ZOOM_MAX} zoomControl={false} style={{ height: "100%", width: "100%" }}>
        <ZoomControl position="bottomleft" />
        <ScaleControl position="bottomleft" imperial={false} />
        <TileLayer key={p.fond} attribution={`${f.attribution} · ${CREDIT_DONNEES}`} url={f.url} maxZoom={ZOOM_MAX} maxNativeZoom={f.maxNativeZoom} />
        <Cadrage cible={cible} cle={p.vueInitiale ? `${cleCadrage}-${p.vueInitiale.centre.join(",")}-${p.vueInitiale.zoom}` : cleCadrage} vueInitiale={p.vueInitiale} />
        {p.onVueChange && <EtatVue onChange={p.onVueChange} />}
        <Coordonnees />
        <ElementsCarteHorsTabulation />

        {/* ORDRE DE DESSIN : voirie locale, referentiel, travaux (parcours RN de l'inventaire puis chantiers/sections), ouvrages.
            Les couches de reference ne captent pas le clic : la consultation passe par les listes et les fiches du volet. */}
        {p.voirie?.active && (
          <VoirieLocaleLayer categories={TOUTES_CATEGORIES_VOIRIE} opacite={p.voirie.opacite} onChargement={p.onEtatVoirie} />
        )}
        {lignesReferentiel.map(({ troncon, lignes }) => {
          const style = styleTroncon(troncon.classe);
          return lignes.map((l, k) => (
            <Polyline
              key={`ref-${troncon.id}-${k}`}
              positions={l}
              interactive={false}
              pathOptions={{ color: style.couleur, weight: style.poids, dashArray: style.motif, opacity: opa("referentiel") }}
            />
          ));
        })}

        {!enProjet && p.parcours?.map(s=>s.geometrie && <Polyline key={s.id} positions={positionsSection(s)} pathOptions={{color:"#0369a1",weight:5,opacity:0.7,dashArray:"6 4",interactive:false}} />)}
        {!enProjet && opacites?.travaux !== 0 && lignesProjets.map(({ projet, lignes }) => {
          const v = statutChantierVisuel(projet.statut);
          const choisi = p.selection?.type === "projet" && p.selection.id === projet.id;
          return lignes.map((l, k) => (
            <Polyline
              key={`${projet.id}-${k}`}
              positions={l}
              pathOptions={{ color: choisi ? "#d4a017" : v.couleur, weight: choisi ? 8 : 5, dashArray: v.trait, opacity: Math.min(0.95, opa("travaux")) }}
              eventHandlers={{ click: () => p.onChoisirProjet(projet.id) }}
            >
              <Tooltip sticky>{`${projet.intitule} (${v.libelle}) : ${totalEtats(projet.etatsActivites) ? phraseEtats(projet.etatsActivites) : "aucune activité documentée"}`}</Tooltip>
            </Polyline>
          ));
        })}

        {enProjet && opacites?.travaux !== 0 && empriseProjet.map((l, k) => (
          <Polyline key={`emprise-${k}`} positions={l} pathOptions={{ color: "#4b5563", weight: 10, opacity: 0.25 * opa("travaux"), interactive: false }} />
        ))}

        {enProjet && opacites?.travaux !== 0 && lignesSections.map(({ section, lignes }) => {
          const choisie = p.selection?.type === "section" && p.selection.id === section.id;
          const style = styleSection(section, p.filtreActivitesActif, choisie);
          return (
            <Fragment key={section.id}>
              {lignes.map((l, k) => (
                <Polyline key={`${section.id}-${k}`} positions={l} pathOptions={{ ...style, opacity: Math.min(style.opacity ?? 0.95, opa("travaux")), bubblingMouseEvents: false }} eventHandlers={{ click: () => p.onChoisirSection(section.id) }}>
                  <Tooltip sticky>{`Section ${section.troncon.code} (${section.methodeLibelle}) : ${phraseEtats(section.etats)}`}</Tooltip>
                </Polyline>
              ))}
              {section.repere && (
                <Marker
                  position={[section.repere.coordinates[1], section.repere.coordinates[0]]}
                  icon={iconeRepere(section.etats, choisie)}
                  keyboard={false}
                  zIndexOffset={choisie ? 1000 : 0}
                  opacity={opa("travaux")}
                  eventHandlers={{ click: () => p.onChoisirSection(section.id) }}
                />
              )}
            </Fragment>
          );
        })}

        {(enProjet ? p.ouvrages : p.ouvragesReferentiel ?? []).filter((o) => o.localise).map((o) => (
          <Marker key={`ouv-${o.id}`} position={[o.lat as number, o.lon as number]} icon={ouvrageIcon(o.type, o.etat, o.repris)} keyboard={false} opacity={opa("ouvrages")} eventHandlers={{ click: () => p.onChoisirOuvrage(o.id) }}>
            <Tooltip>{`${TYPE_OUVRAGE_LABEL[o.type] ?? o.type} : ${o.nom}`}</Tooltip>
          </Marker>
        ))}
      </MapContainer>
      <div className="pointer-events-none absolute right-2 top-2 z-[1000] flex h-10 w-10 flex-col items-center justify-center rounded-full border border-gray-300 bg-white/95 text-xs font-bold text-navy shadow" role="img" aria-label="Nord en haut de la carte">
        <span aria-hidden="true">▲</span><span aria-hidden="true">N</span>
      </div>
    </div>
  );
}
