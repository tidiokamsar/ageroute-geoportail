import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M, chargerChemin, cleChemin, corridorSecuritairePourModification, tracesCheminGeoJson, tronconsUniquesDuChemin } from "../lib/cheminVilles";
import { MapContainer, TileLayer, CircleMarker, Marker, Polyline, GeoJSON, Tooltip, ZoomControl, useMap, useMapEvents } from "react-leaflet";
// Feuille de style de Leaflet servie par l'application elle-meme (precachee par le service worker) : plus de CDN tiers, la carte garde sa mise en forme hors ligne.
import "leaflet/dist/leaflet.css";
import type { Layer } from "leaflet";
import type { Feature, Geometry } from "geojson";
import MarkerClusterGroup from "react-leaflet-cluster";
import {
  Search, ChevronDown,
  ChevronLeft, ChevronRight,
  Route, Landmark, ShieldAlert, Construction, AlertTriangle, MapPinned, Layers as LayersIcon,
  Check, X, BarChart2, MapPin, Clock, ClipboardList,
} from "lucide-react";
import { api } from "../lib/api";
import { useEntityMutations } from "../hooks/useEntity";
import { toast } from "../lib/toast";
import { parseApiError } from "../lib/errors";
import { useAuth, canDelete, canWrite } from "../lib/auth";
import { Checkbox } from "../components/ui/checkbox";
import type { DashboardKpis, EtatPatrimoine, Region } from "../types";
import { DetailPanel } from "./geoportail/DetailPanel";
import { NavigationClavierCarte } from "../components/carte/NavigationClavierCarte";
import { CurseurTemporel } from "./geoportail/CurseurTemporel";
import { PortionsDateLayer, type EtatCouchePortions } from "./geoportail/PortionsDateLayer";
import { aujourdhui, ecrireCurseur, lireCurseur, SANS_CURSEUR, type Chronologie, type EtatCurseur } from "../lib/curseur";
import { MoveOuvrageLayer } from "./geoportail/MoveOuvrageLayer";
import {
  FranchissementsLayer,
  compterParCategorie,
  nomPropose,
  pointsFranchissements,
  LIBELLE_CATEGORIE,
  type CategorieVoie,
  type FranchissementPoint,
} from "./geoportail/FranchissementsLayer";
import { FRANCHISSEMENT_TYPE_OUVRAGE } from "./geoportail/symbols";
import {
  VoirieLocaleLayer,
  LIBELLE_VOIRIE,
  ZOOM_MINIMUM,
  type CategorieVoirie, legendeVoirie } from "./geoportail/VoirieLocaleLayer";
import { RechercheVille } from "../components/RechercheVille";
import { ChangerEtatCorridor } from "../components/ChangerEtatCorridor";
import { sommetDansFiltre, tronconDansFiltre, type FiltreVille } from "../lib/villes";
import { COUCHES_PAR_DEFAUT, coucheVisible, garderLeFocus, lireFocus, PARAM_VUE, sansFocus, VUE_COMPLETE, type FocusKind } from "../lib/focus";
import axios from "axios";
import { MeasureLayer, type MeasureMode } from "./geoportail/MeasureLayer";
import { DrawTronconLayer, type DrawHandle, type DrawPhase } from "./geoportail/DrawTronconLayer";
import { DrawTronconForm } from "./geoportail/DrawTronconForm";
import { BarreOutilsCarte } from "./geoportail/BarreOutilsCarte";
import { libelleTroncon } from "../lib/libelleTroncon";
import { LegendeEtat } from "./geoportail/LegendeEtat";
import { echapDansAutreDialogue } from "./geoportail/echap";
import { ecranEtroit, longueurDeclareeKm, styleTroncon } from "./geoportail/affichageTroncon";
import { TOPONYMES } from "./geoportail/toponymes";
import { ouvrageIcon, pointNoirIcon, posteIcon, chantierApproxIcon, TYPE_OUVRAGE_LABEL } from "./geoportail/symbols";
import { TronconPicker } from "../components/TronconPicker";
import { ReleveTerrainLayer, ETAT_INITIAL_RELEVES, type EtatCoucheReleves } from "./geoportail/ReleveTerrainLayer";
import { SuperpositionConstateLayer, elementsAffichables } from "./geoportail/SuperpositionConstateLayer";
import { PanneauReleves, type EtatSuperposition } from "./geoportail/PanneauReleves";
import { PropositionsLocales } from "../components/terrain/PropositionsLocales";
import { PanneauRefusDroits } from "../components/session/PanneauRefusDroits";
import { VoletReleveTerrain } from "./geoportail/VoletReleveTerrain";
import { useSuperposition } from "../lib/terrainHooks";
import { ETAT_INITIAL_COUCHE_RESEAU, STYLE_SITUATION, type EtatCoucheReseau, type SectionReseau } from "../lib/reseauNational";
import { tiretsMm, type EntreeLegendeVue } from "../lib/exportCartePdf";
import { ReseauNationalLayer, sectionsAffichees, useSectionsReseau } from "./geoportail/ReseauNationalLayer";
import { RubriqueReseauNational } from "./geoportail/RubriqueReseauNational";
import { FicheSectionReseau } from "./geoportail/FicheSectionReseau";
import {
  FENETRE_PAR_DEFAUT, ciblesProposables, erreurTerrain, phrasesSuperposition, peutVoirReleves, peutVoirSuperposition, type ElementSuperposition, type Epingle, type FenetreJours,
} from "../lib/terrain";
import {
  ETAT_COLORS,
  ETAT_LABELS,
  CHANTIER_COLORS,
  type ChantierGeoFeature,
  type OuvrageGeoPoint,
  type PointNoirGeoPoint,
  type PosteGeoPoint,
  type SelectedFeature,
  type TronconGeoFeature, CREDIT_DONNEES } from "./geoportail/types";
import type { StatutChantier } from "../types";

const GUINEE_CENTER: [number, number] = [10.5, -10.8];
const DEFAULT_ZOOM = 7;

/**
 * Fonds de plan.
 *
 * `maxNativeZoom` N'EST PAS UN DETAIL
 *
 * Chaque service s'arrete a un niveau de zoom. Au-dela, Esri ne renvoie pas une
 * erreur : il renvoie une tuile grise portant « Map data not yet available », en
 * HTTP 200. La carte devient donc uniformement grise sans qu'aucun code ne detecte
 * quoi que ce soit — c'est ce qui s'est produit le 04/09/2026 en consultant la
 * voirie de Conakry.
 *
 * `maxNativeZoom` dit a Leaflet d'arreter de DEMANDER des tuiles au-dela, et
 * d'agrandir les dernieres disponibles. Le fond devient flou plutot qu'absent, et
 * les traces — qui sont vectoriels et restent nets — continuent de se lire.
 *
 * La voirie locale se consulte entre les zooms 14 et 18 : sans cela, le fond
 * disparaissait exactement a l'echelle ou l'on regarde une rue.
 */
const BASEMAPS = {
  // Esri Light Gray et non le fond clair CARTO : basemaps.cartocdn.com renvoie
  // desormais une tuile filigranee "API KEY REQUIRED" (en HTTP 200, donc sans
  // erreur visible cote code). Esri est deja la source du fond satellite ci-dessous
  // et ne demande pas de cle.
  clair: {
    label: "Plan clair",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    attribution: "&copy; Esri, HERE, Garmin, &copy; OpenStreetMap",
    // Le service de canevas gris s'arrete a 16, partout.
    maxNativeZoom: 16,
  },
  osm: {
    label: "OpenStreetMap",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap",
    maxNativeZoom: 19,
  },
  satellite: {
    label: "Satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "&copy; Esri",
    // L'imagerie descend plus bas en ville qu'en brousse ; 18 est le niveau
    // disponible partout en Guinee.
    maxNativeZoom: 18,
  },
} as const;

/** Zoom maximal de la carte, tous fonds confondus. */
const ZOOM_MAX = 20;

type BasemapKey = keyof typeof BASEMAPS;
const LAYER_KEYS = ["troncons", "chantiers", "ouvrages", "postes", "pointsNoirs"] as const;
type LayerKey = (typeof LAYER_KEYS)[number];
const CLASSE_KEYS = ["RN", "RR", "RU", "PISTE", "NON_CLASSEE"] as const;
const CLASSE_LABELS: Record<(typeof CLASSE_KEYS)[number], string> = {
  RN: "Routes nationales (RN)",
  RR: "Routes préfectorales (RP)",
  RU: "Voiries urbaines (VU)",
  PISTE: "Pistes rurales",
  NON_CLASSEE: "Non classées",
};
const CHANTIER_STATUT_KEYS = ["PLANIFIE", "EN_COURS", "SUSPENDU", "TERMINE"] as const;
const CHANTIER_STATUT_LABELS: Record<StatutChantier, string> = {
  PLANIFIE: "Planifiés",
  EN_COURS: "En cours",
  SUSPENDU: "Suspendus",
  TERMINE: "Terminés",
};

function geoJsonToLatLngs(geometry: string): [number, number][] {
  try {
    const g = JSON.parse(geometry) as { type: string; coordinates: number[][] };
    if (g.type !== "LineString") return [];
    return g.coordinates.map(([lon, lat]) => [lat, lon]);
  } catch {
    return [];
  }
}

function FlyTo({ position }: { position: [number, number] | null }) {
  const map = useMap();
  if (position) map.flyTo(position, 13, { duration: 0.8 });
  return null;
}

function ViewTracker({ onChange }: { onChange: (center: [number, number], zoom: number) => void }) {
  useMapEvents({
    moveend(e) {
      const c = e.target.getCenter();
      onChange([c.lat, c.lng], e.target.getZoom());
    },
  });
  return null;
}

// Section repliable du panneau lateral : evite un panneau interminable une fois
// toutes les couches/filtres affiches, et donne un rendu "carte" plus moderne
// que les blocs de texte empiles de l'ancienne version.
function PanelSection({
  icon, title, defaultOpen = true, children,
}: { icon: React.ReactNode; title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border border-gray-100 bg-white shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-gray-50"
      >
        <span className="text-navy">{icon}</span>
        <span className="text-xs font-semibold uppercase tracking-wide text-gray-600 flex-1">{title}</span>
        <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 text-gray-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-3 pb-3 space-y-1.5 text-sm">{children}</div>}
    </div>
  );
}

function LayerRow({ checked, onChange, label, bold }: { checked: boolean; onChange: () => void; label: string; bold?: boolean }) {
  return (
    <label className={`flex items-center gap-2 cursor-pointer ${bold ? "font-medium text-navy" : "text-gray-600"}`}>
      <Checkbox checked={checked} onCheckedChange={onChange} />
      {label}
    </label>
  );
}

export function GeoportailPage() {
  const [params, setParams] = useSearchParams();

  // Mode « un seul element » : l'URL en est la source de verite (voir lib/focus.ts). Arriver par un lien
  // « Carte » ou choisir un resultat de recherche n'affiche QUE cet element, pas le reseau de la region.
  const focus = useMemo(() => lireFocus(params), [params]);
  const isoler = useCallback(
    (kind: FocusKind, id: string) => {
      const next = new URLSearchParams(params);
      next.delete(PARAM_VUE);
      next.set("select", kind);
      next.set("id", id);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );
  const toutAfficher = useCallback(() => setParams(sansFocus(params), { replace: true }), [params, setParams]);

  const [layers, setLayers] = useState<Record<LayerKey, boolean>>(() => {
    const fromUrl = params.get("layers");
    if (!fromUrl) return { ...COUCHES_PAR_DEFAUT };
    const active = new Set(fromUrl.split(","));
    return Object.fromEntries(LAYER_KEYS.map((k) => [k, active.has(k)])) as Record<LayerKey, boolean>;
  });
  const [regionFilter, setRegionFilter] = useState(params.get("region") ?? "");
  // Recherche par ville : une ville = troncons a moins de 20 km ; deux villes =
  // corridor entre les deux. Seuls ces troncons restent affiches.
  const [villeFiltre, setVilleFiltre] = useState<FiltreVille | null>(null);
  const [etatFilter, setEtatFilter] = useState(params.get("etat") ?? "");
  const [basemap, setBasemap] = useState<BasemapKey>(((params.get("bg") as BasemapKey) in BASEMAPS ? (params.get("bg") as BasemapKey) : null) || "osm");
  const [search, setSearch] = useState("");
  const [flyTarget, setFlyTarget] = useState<[number, number] | null>(null);
  const [selectedFeature, setSelectedFeature] = useState<SelectedFeature | null>(null);
  const [measureMode, setMeasureMode] = useState<MeasureMode>("off");
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const [measureResult, setMeasureResult] = useState({ distanceKm: 0, areaKm2: null as number | null });
  const [shareCopied, setShareCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [classeFilter, setClasseFilter] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(CLASSE_KEYS.map((k) => [k, true]))
  );
  const [chantierStatutFilter, setChantierStatutFilter] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(CHANTIER_STATUT_KEYS.map((k) => [k, true]))
  );
  const [showAlertes, setShowAlertes] = useState(false);
  const [showToponymes, setShowToponymes] = useState(false);
  // Contour du pays : un repere de fond, allume par defaut. Il vient des limites administratives de
  // niveau 1 (source OCHA COD-AB), pas d'une frontiere officielle : la case le dit.
  const [showContour, setShowContour] = useState(true);
  // D9 (validée) : affichage complet des franchissements OSM en propositions,
  // et repositionnement terrain des ouvrages en attendant la mission.
  const [showPontsOsm, setShowPontsOsm] = useState(false);
  // Le jeu compte 3 178 franchissements dont 1 102 sur des chemins et sentiers.
  // Par defaut on n'affiche que le reseau classe : c'est la seule categorie ou la
  // question « ouvrage AGEROUTE manquant ? » se pose sans ambiguite.
  const [categoriesFranchissement, setCategoriesFranchissement] = useState<Set<CategorieVoie>>(
    () => new Set<CategorieVoie>(["CLASSE"])
  );
  // Ajoutes pendant la session. Le croisement OSM/BDRI est un fichier statique
  // recalcule hors ligne : sans cette memoire, un franchissement ajoute resterait
  // affiche « a instruire » jusqu'au prochain recalcul.
  const [franchissementsAjoutes, setFranchissementsAjoutes] = useState<Set<string>>(() => new Set());
  const [deplacementOuvrage, setDeplacementOuvrage] = useState<{ id: string; nom: string; lat: number; lon: number } | null>(null);
  const { data: pontsOsm } = useQuery({
    queryKey: ["ponts-osm"],
    queryFn: async () => (await axios.get<GeoJSON.FeatureCollection>("/data/ponts-osm.geojson")).data,
    staleTime: Infinity,
    enabled: showPontsOsm,
  });
  // Comptes par categorie, calcules une fois le jeu charge : le panneau annonce ce
  // que chaque filtre recouvre reellement plutot qu'un total figé.
  const comptesFranchissements = useMemo(
    () => (pontsOsm ? compterParCategorie(pointsFranchissements(pontsOsm)) : null),
    [pontsOsm]
  );
  const [drawMode, setDrawMode] = useState(false);
  // Lot F2 : releves de terrain (epingles, traces) et superposition « constate, non valide ». Rien de cet etat n'est ecrit dans
  // l'adresse ni dans le stockage local : ce sont des donnees de terrain, relues du serveur a chaque ouverture.
  const [relevesActifs, setRelevesActifs] = useState(true);
  const [fenetreReleves, setFenetreReleves] = useState<FenetreJours>(FENETRE_PAR_DEFAUT);
  // ARBITRAGE : actif par defaut. Les comptes internes veulent voir le dernier releve ; le marquage « constate » reste TOUJOURS visible,
  // que l'on affiche l'etat constate ou l'etat officiel, et l'interrupteur se coupe d'un geste.
  const [substituerConstate, setSubstituerConstate] = useState(true);
  const [etatReleves, setEtatReleves] = useState<EtatCoucheReleves>(ETAT_INITIAL_RELEVES);
  const [relanceReleves, setRelanceReleves] = useState(0);
  const [releveSelectionne, setReleveSelectionne] = useState<Epingle | null>(null);
  // Couche « Situation des routes et travaux » (reseau routier national, mandat du 14/12/2026) : couche de travaux par defaut,
  // independante des categories routieres. L'etat est ici pour que l'export puisse le lire sans toucher a la couche.
  const [coucheReseau, setCoucheReseau] = useState<EtatCoucheReseau>(ETAT_INITIAL_COUCHE_RESEAU);
  const [sectionChoisie, setSectionChoisie] = useState<SectionReseau | null>(null);
  const sectionsReseau = useSectionsReseau(coucheReseau);
  // Export PNG/PDF en cours : AUCUN constat non valide n'entre dans le fichier, qui circule hors de l'application (revue F2, M2).
  const [captureEnCours, setCaptureEnCours] = useState(false);
  const masquerPourExport = useCallback(async () => {
    flushSync(() => setCaptureEnCours(true));
    // Deux images pour que les couches retirees soient repeintes ; un delai de secours si le navigateur n'anime pas.
    await new Promise<void>((fin) => {
      const secours = setTimeout(fin, 250);
      requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(secours); fin(); }));
    });
  }, []);
  const restaurerApresExport = useCallback(() => setCaptureEnCours(false), []);
  // Replie par defaut sous le breakpoint `md` : ouvert, le panneau (18 rem) ne laisse presque rien
  // de la carte sur un telephone. Sur bureau, le comportement historique (ouvert) est inchange.
  const [sidebarOpen, setSidebarOpen] = useState(() => !ecranEtroit());
  const [rechercheVilleOuverte, setRechercheVilleOuverte] = useState(false);
  // Voirie locale : couche de 262 656 objets, servie par emprise au-dela du zoom 12.
  // Par defaut, seules les voies carrossables — les 175 283 chemins et sentiers font
  // les deux tiers du volume pour l'usage le moins etabli.
  const [showVoirie, setShowVoirie] = useState(false);
  // Curseur temporel : voir le reseau a une date. Lu depuis le lien (valide, jamais a moitie).
  const [curseur, setCurseur] = useState<EtatCurseur>(
    () => lireCurseur(params.toString()) ?? { ...SANS_CURSEUR, date: aujourdhui() },
  );
  const [couchePortions, setCouchePortions] = useState<EtatCouchePortions | null>(null);
  const { data: chronologie, isLoading: chronologieEnCours, error: chronologieErreur } = useQuery({
    queryKey: ["portions-chronologie"],
    // Seulement quand le curseur est allume : la page ne paie rien tant qu'on ne s'en sert pas.
    enabled: curseur.actif,
    queryFn: async () => (await api.get<Chronologie>("/v2/portions/chronologie")).data,
  });
  const [categoriesVoirie, setCategoriesVoirie] = useState<Set<CategorieVoirie>>(
    () => new Set<CategorieVoirie>(["VOIE_LOCALE", "RESIDENTIELLE", "ACCES"])
  );
  const [etatVoirie, setEtatVoirie] = useState({
    zoomSuffisant: false, chargement: false, voies: 0, promues: 0, tronque: false,
    erreur: null as string | null,
  });
  const [drawPhase, setDrawPhase] = useState<DrawPhase>("drawing");
  const [drawLengthKm, setDrawLengthKm] = useState(0);
  const [drawnPoints, setDrawnPoints] = useState<[number, number][] | null>(null);
  const drawRef = useRef<DrawHandle>(null);

  const [itineraireOpen, setItineraireOpen] = useState(false);
  const [itinFromId, setItinFromId] = useState<string | undefined>(undefined);
  const [itinToId, setItinToId] = useState<string | undefined>(undefined);
  const [itinResult, setItinResult] = useState<{
    distanceKm: number; fromCode: string; fromNom: string; toCode: string; toNom: string; regionsTraversees: string[];
  } | null>(null);
  const [itinError, setItinError] = useState<string | null>(null);
  const [itinLoading, setItinLoading] = useState(false);

  // Ce calcul n'est PAS un itineraire routier : le service trace une droite entre
  // les centroides des deux troncons et renvoie la distance a vol d'oiseau. Le nom de
  // la fonction est conserve pour ne pas toucher a l'API, mais l'interface ne doit
  // jamais promettre un trajet — elle promettait « Itineraire » sur le bouton, et ne
  // detrompait l'utilisateur qu'apres coup, dans le resultat.
  async function calculerItineraire() {
    if (!itinFromId || !itinToId) return;
    setItinLoading(true);
    setItinError(null);
    setItinResult(null);
    try {
      const { data } = await api.get("/troncons/itineraire", { params: { fromId: itinFromId, toId: itinToId } });
      setItinResult(data);
    } catch {
      setItinError("Calcul impossible (tronçons introuvables).");
    } finally {
      setItinLoading(false);
    }
  }

  const { user } = useAuth();
  const peutReleves = peutVoirReleves(user);
  const peutSuperposition = peutVoirSuperposition(user);
  const { remove: removeOuvrage, create: createOuvrage } = useEntityMutations("ouvrages");
  const { remove: removePointNoir } = useEntityMutations("points-noirs");
  const { remove: removePoste } = useEntityMutations("postes");
  const { remove: removeChantier } = useEntityMutations("chantiers");

  /**
   * D9 : création d'ouvrage depuis un franchissement OSM validé — une par une,
   * avec confirmation, écriture auditée (POST /ouvrages via crud-factory).
   * Type déduit de la nature (Pont→PONT, Gué→RADIER, Tunnel→TUNNEL) ; région
   * déduite de la région indicative du croisement.
   */
  async function creerOuvrageDepuisFranchissement(f: FranchissementPoint) {
    const type = FRANCHISSEMENT_TYPE_OUVRAGE[f.franchissement] ?? "PONT";
    // Le nom suit la nature du franchissement : un gue ne s'appelle pas « Pont ».
    const nom = nomPropose(f);
    const region = (regions ?? []).find((r) => r.nom === f.region);
    if (!region) {
      toast.error(`Région « ${f.region || "?"} » introuvable — créez l'ouvrage depuis le module Ouvrages.`);
      return;
    }
    try {
      // useEntityMutations invalide deja ["ouvrages"] et signale le succes : pas de
      // second toast ni de rechargement manuel. Le retour specifique passe par la
      // carte — le marqueur prend la couleur du patrimoine — et par le compteur du
      // panneau, qui disent lequel a ete ajoute plutot qu'un simple « Enregistre ».
      await createOuvrage.mutateAsync({
        nom, type, regionId: region.id, lat: f.lat, lon: f.lon,
      });
      setFranchissementsAjoutes((prev) => new Set(prev).add(f.id));
    } catch (err) {
      toast.error(parseApiError(err).message);
    }
  }

  function archiveSelectedFeature() {
    if (!selectedFeature || selectedFeature.kind === "toponyme" || selectedFeature.kind === "troncon") return;
    const mutations = { ouvrage: removeOuvrage, pointNoir: removePointNoir, poste: removePoste, chantier: removeChantier };
    const mutation = mutations[selectedFeature.kind as keyof typeof mutations];
    mutation?.mutate(selectedFeature.data.id);
    setSelectedFeature(null);
  }

  const initialView = useMemo<{ center: [number, number]; zoom: number }>(() => {
    const lat = parseFloat(params.get("lat") ?? "");
    const lng = parseFloat(params.get("lng") ?? "");
    const zoom = parseFloat(params.get("zoom") ?? "");
    if (!isNaN(lat) && !isNaN(lng) && !isNaN(zoom)) return { center: [lat, lng], zoom };
    return { center: GUINEE_CENTER, zoom: DEFAULT_ZOOM };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const viewRef = useRef(initialView);

  const exportRef = useRef<HTMLDivElement>(null);

  const { data: contour } = useQuery({
    queryKey: ["contour-pays"],
    queryFn: async () => (await api.get<Feature<Geometry, { source: string; valideLe: string | null; avertissement: string }>>("/v2/geo/contour")).data,
    // 404 si la base ne porte aucune limite : on n'insiste pas, et rien n'est invente a la place.
    retry: false,
    staleTime: 3_600_000,
  });

  const { data: regions } = useQuery({
    queryKey: ["regions"],
    queryFn: async () => (await api.get<Region[]>("/regions")).data,
  });
  const { data: kpis } = useQuery({
    queryKey: ["dashboard", "kpis"],
    queryFn: async () => (await api.get<DashboardKpis>("/dashboard/kpis")).data,
  });
  // refetchTroncons : la carte se rafraichit apres un changement d'etat de corridor
  // (couleur des troncons = etat, le changement doit se VOIR immediatement).
  const { data: troncons, isLoading, refetch: refetchTroncons } = useQuery({
    queryKey: ["troncons", "geo"],
    queryFn: async () => (await api.get<TronconGeoFeature[]>("/troncons/geo")).data,
  });
  const { data: ouvrages } = useQuery({
    queryKey: ["ouvrages", "geo"],
    queryFn: async () => (await api.get<OuvrageGeoPoint[]>("/ouvrages/geo")).data,
  });
  const { data: pointsNoirs } = useQuery({
    queryKey: ["points-noirs", "geo"],
    queryFn: async () => (await api.get<PointNoirGeoPoint[]>("/points-noirs/geo")).data,
  });
  const { data: postes } = useQuery({
    queryKey: ["postes", "geo"],
    queryFn: async () => (await api.get<PosteGeoPoint[]>("/postes/geo")).data,
  });
  const { data: chantiers } = useQuery({
    queryKey: ["chantiers", "geo"],
    queryFn: async () => (await api.get<ChantierGeoFeature[]>("/chantiers/geo")).data,
  });

  // Le constate vient de /v2/terrain/superposition, JAMAIS de /troncons/geo : ce dernier reste le contrat de l'API publique.
  const regionIdFiltre = regionFilter ? regions?.find((r) => r.nom === regionFilter)?.id : undefined;
  const superpositionActive = relevesActifs && peutSuperposition && !focus;
  const superposition = useSuperposition({ actif: superpositionActive, regionId: regionIdFiltre });
  // Curseur temporel allume : la carte montre une DATE PASSEE ; y poser les constats d'aujourd'hui dirait faux.
  const superpositionDessinee = superpositionActive && !curseur.actif && !captureEnCours;

  // Arrivee depuis un lien externe (page Alertes/Rapports : "?select=ouvrage&id=...") :
  // une fois la couche correspondante chargee, on centre la carte et on ouvre la fiche
  // directement, sans que l'utilisateur ait a rechercher l'element manuellement.
  const selectKind = params.get("select");
  const selectId = params.get("id");
  useEffect(() => {
    if (!selectKind || !selectId) return;
    if (selectKind === "troncon") {
      const t = troncons?.find((x) => x.id === selectId);
      if (!t) {
        // La couche est chargee et le troncon n'y est pas : sans trace, ou hors du reseau affiche. Le dire, au lieu
        // de laisser une carte muette (BDRI, lot B).
        if (troncons) toast.error("Ce tronçon n'est pas sur la carte : il n'a pas de tracé, ou n'appartient pas au réseau affiché.");
        return;
      }
      const pts = geoJsonToLatLngs(t.geometry);
      if (pts.length) setFlyTarget(pts[Math.floor(pts.length / 2)]);
      setSelectedFeature({ kind: "troncon", data: t });
    } else if (selectKind === "ouvrage") {
      const o = ouvrages?.find((x) => x.id === selectId);
      if (!o) return;
      setFlyTarget([o.lat, o.lon]);
      setSelectedFeature({ kind: "ouvrage", data: o });
    } else if (selectKind === "pointNoir") {
      const p = pointsNoirs?.find((x) => x.id === selectId);
      if (!p) return;
      setFlyTarget([p.lat, p.lon]);
      setSelectedFeature({ kind: "pointNoir", data: p });
    } else if (selectKind === "poste") {
      const p = postes?.find((x) => x.id === selectId);
      if (!p) return;
      setFlyTarget([p.lat, p.lon]);
      setSelectedFeature({ kind: "poste", data: p });
    } else if (selectKind === "chantier") {
      const c = chantiers?.find((x) => x.id === selectId);
      if (!c) return;
      if (c.lat != null && c.lon != null) setFlyTarget([c.lat, c.lon]);
      else {
        const pts = geoJsonToLatLngs(c.geometry ?? "");
        if (pts.length) setFlyTarget(pts[Math.floor(pts.length / 2)]);
      }
      setSelectedFeature({ kind: "chantier", data: c });
    }
  }, [selectKind, selectId, troncons, ouvrages, pointsNoirs, postes, chantiers]);

  // Deux villes : calcul de l’itinéraire sur le réseau côté serveur.
  // Pour deux villes, seuls les tronçons effectivement parcourus sont affichés.
  const cheminVille = useQuery({
    queryKey: villeFiltre?.b ? cleChemin(villeFiltre.a, villeFiltre.b) : ["chemin-villes", "vide"],
    queryFn: () => chargerChemin(villeFiltre!.a, villeFiltre!.b!),
    enabled: Boolean(villeFiltre?.b),
    retry: false,
    staleTime: 60_000,
  });
  const idsChemin = useMemo(() => (cheminVille.data ? new Set(cheminVille.data.troncons.map((t) => t.id)) : null), [cheminVille.data]);
  const tronconsDuChemin = useMemo(() => tronconsUniquesDuChemin(cheminVille.data?.troncons ?? []), [cheminVille.data]);
  const tronconsCheminById = useMemo(() => new Map(tronconsDuChemin.map((t) => [t.id, t])), [tronconsDuChemin]);
  const tronconsEntiers = useMemo(() => tracesCheminGeoJson((cheminVille.data?.troncons ?? [])
    .filter((t) => t.traceEntiere)
    .map((t) => ({ id: t.id, trace: t.traceEntiere! }))), [cheminVille.data]);
  const routeExacte = Boolean(villeFiltre?.b && idsChemin);
  const accrochagesSurs = cheminVille.data
    ? cheminVille.data.depart.accrochageM <= ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M && cheminVille.data.arrivee.accrochageM <= ACCROCHAGE_CORRIDOR_MAX_MODIFIABLE_M
    : false;
  const detourExcessif = Boolean(cheminVille.data && cheminVille.data.longueurM > cheminVille.data.droiteM * 2);
  const corridorModifiable = routeExacte && !!cheminVille.data && corridorSecuritairePourModification(cheminVille.data);

  const filteredTroncons = useMemo(
    () =>
      (troncons ?? []).filter(
        (t) =>
          (!regionFilter || t.region === regionFilter) &&
          (!etatFilter || t.etat === etatFilter) &&
          classeFilter[t.classe] !== false &&
          (!villeFiltre || (villeFiltre.b ? idsChemin?.has(t.id) : tronconDansFiltre(t.geometry, villeFiltre)))
      ),
    [troncons, regionFilter, etatFilter, classeFilter, villeFiltre, idsChemin]
  );

  const alertTroncons = useMemo(
    () => (troncons ?? []).filter((t) => t.etat === "CRITIQUE" || t.etat === "MAUVAIS"),
    [troncons]
  );
  const alertOuvrages = useMemo(() => (ouvrages ?? []).filter((o) => o.etat === "CRITIQUE"), [ouvrages]);

  /**
   * Validation des ouvrages repris.
   *
   * `reprisSeulement` restreint la couche a ce qui reste a verifier. Sans ce filtre,
   * retrouver 963 epingles a contour discontinu parmi 1 089 releve de la chasse au
   * tresor, et la validation ne se fait pas.
   */
  const [reprisSeulement, setReprisSeulement] = useState(false);
  const ouvragesRepris = useMemo(() => (ouvrages ?? []).filter((o) => o.repris).length, [ouvrages]);
  const ouvragesInventories = (ouvrages?.length ?? 0) - ouvragesRepris;

  const toggleClasse = (key: string) => setClasseFilter((c) => ({ ...c, [key]: !c[key] }));
  const toggleChantierStatut = (key: string) => setChantierStatutFilter((c) => ({ ...c, [key]: !c[key] }));
  const filteredChantiers = useMemo(
    () => (chantiers ?? []).filter((c) => chantierStatutFilter[c.statut] !== false),
    [chantiers, chantierStatutFilter]
  );

  // Ce que la carte DESSINE. Le filtre par ville ne restreignait que les troncons : tous les actifs
  // (ouvrages, postes, points noirs, chantiers) restaient affiches, ou qu'ils soient. Il s'applique
  // maintenant a tous. En mode « un seul element », les filtres sont ignores (l'element demande
  // s'affiche meme si un filtre l'aurait ecarte) et rien d'autre n'est dessine.
  const dansLaVille = useCallback(
    (lat: number, lon: number) => !villeFiltre || ((!villeFiltre.b || routeExacte) && sommetDansFiltre(lat, lon, villeFiltre)),
    [villeFiltre, routeExacte],
  );
  const tronconsAffiches = useMemo(
    () => garderLeFocus(focus ? (troncons ?? []) : filteredTroncons, focus, "troncon"),
    [focus, troncons, filteredTroncons],
  );
  const chantiersAffiches = useMemo(
    () =>
      garderLeFocus(
        focus
          ? (chantiers ?? [])
          : filteredChantiers.filter((c) =>
              !villeFiltre ||
              (c.lat != null && c.lon != null
                ? dansLaVille(c.lat, c.lon)
                : geoJsonToLatLngs(c.geometry ?? "").some(([la, lo]) => dansLaVille(la, lo))),
            ),
        focus,
        "chantier",
      ),
    [focus, chantiers, filteredChantiers, villeFiltre, dansLaVille],
  );
  const ouvragesAffiches = useMemo(
    () =>
      garderLeFocus(
        focus
          ? (ouvrages ?? [])
          : (ouvrages ?? []).filter(
              (o) => (!regionFilter || o.region === regionFilter) && (!reprisSeulement || o.repris) && dansLaVille(o.lat, o.lon),
            ),
        focus,
        "ouvrage",
      ),
    [focus, ouvrages, regionFilter, reprisSeulement, dansLaVille],
  );
  const postesAffiches = useMemo(
    () =>
      garderLeFocus(
        focus ? (postes ?? []) : (postes ?? []).filter((p) => (!regionFilter || p.region === regionFilter) && dansLaVille(p.lat, p.lon)),
        focus,
        "poste",
      ),
    [focus, postes, regionFilter, dansLaVille],
  );
  const pointsNoirsAffiches = useMemo(
    () =>
      garderLeFocus(
        focus
          ? (pointsNoirs ?? [])
          : (pointsNoirs ?? []).filter((p) => (!regionFilter || p.region === regionFilter) && dansLaVille(p.lat, p.lon)),
        focus,
        "pointNoir",
      ),
    [focus, pointsNoirs, regionFilter, dansLaVille],
  );
  const libelleFocus = useMemo(() => {
    if (!focus) return "";
    if (focus.kind === "troncon") { const t = (troncons ?? []).find((x) => x.id === focus.id); return t ? libelleTroncon(t.code, t.nom) : "tronçon"; }
    if (focus.kind === "ouvrage") return (ouvrages ?? []).find((x) => x.id === focus.id)?.nom ?? "ouvrage";
    if (focus.kind === "chantier") return (chantiers ?? []).find((x) => x.id === focus.id)?.intitule ?? "chantier";
    if (focus.kind === "poste") return (postes ?? []).find((x) => x.id === focus.id)?.nom ?? "poste";
    return (pointsNoirs ?? []).find((x) => x.id === focus.id)?.description ?? "point noir";
  }, [focus, troncons, ouvrages, chantiers, postes, pointsNoirs]);

  // Superposition « constate » : rapprochee des couches de reference deja chargees (la route ne porte pas de geometrie).
  const tronconsParId = useMemo(() => new Map((troncons ?? []).map((t) => [t.id, t])), [troncons]);
  const ouvragesParId = useMemo(() => new Map((ouvrages ?? []).map((o) => [o.id, o])), [ouvrages]);
  const elementsConstates = useMemo<ElementSuperposition[]>(() => superposition.data?.elements ?? [], [superposition.data]);
  const constatsOuvrages = useMemo(() => new Map(elementsConstates.filter((e) => e.entite === "OUVRAGE").map((e) => [e.id, e])), [elementsConstates]);
  const constatsTroncons = useMemo(() => new Map(elementsConstates.filter((e) => e.entite === "TRONCON").map((e) => [e.id, e])), [elementsConstates]);
  const etatSuperposition = useMemo<EtatSuperposition>(() => {
    const a = elementsAffichables(elementsConstates, tronconsParId, ouvragesParId);
    return {
      chargement: superposition.isLoading,
      erreur: superposition.isError ? erreurTerrain(superposition.error).message : null,
      nbTroncons: elementsConstates.filter((e) => e.entite === "TRONCON").length,
      nbOuvrages: constatsOuvrages.size,
      horsCarte: a.horsCarte,
      partiel: superposition.data?.partiel ?? false,
    };
  }, [elementsConstates, tronconsParId, ouvragesParId, constatsOuvrages, superposition.isLoading, superposition.isError, superposition.error, superposition.data]);
  // L'etat d'un ouvrage affiche sur la carte : le constate quand l'interrupteur le demande, sinon l'officiel. Le marquage, lui, reste.
  const etatOuvrageAffiche = (o: OuvrageGeoPoint) => (superpositionDessinee && substituerConstate ? constatsOuvrages.get(o.id)?.etatConstate : null) ?? o.etat;

  // Recherche unifiee (tous types confondus) : un utilisateur cherchant "Kindia" ou un nom
  // d'ouvrage ne devrait pas avoir a deviner dans quel module chercher. Chaque resultat
  // porte sa propre cible de centrage (point ou milieu de trace).
  interface SearchHit {
    key: string;
    label: string;
    sub: string;
    onSelect: () => void;
  }
  /**
   * Ouvre la fiche editable d'un troncon issu de la voirie promue.
   *
   * Ces troncons ne sont PAS dans `troncons` : la couche de la carte ne transporte
   * que le reseau de reference, sans quoi elle pesserait 132 Mo. La recherche du
   * geoportail filtrant ce tableau, ils en etaient absents aussi — plus de cent mille
   * troncons au registre et injoignables depuis l'interface.
   *
   * On va donc chercher la fiche par son identifiant, ce qui est de toute facon la
   * seule maniere d'obtenir les champs que la couche voirie ne porte pas (revetement,
   * PK, trafic).
   */
  const ouvrirTronconPromu = useCallback(async (tronconId: string) => {
    try {
      // L'endpoint rend la relation `region` en objet la ou la carte attend le nom
      // seul : le type est donc volontairement large ici, et normalise juste apres.
      const { data } = await api.get<Record<string, unknown>>(`/troncons/${tronconId}`);
      const region = data.region;
      setSelectedFeature({
        kind: "troncon",
        data: {
          ...data,
          region:
            typeof region === "string"
              ? region
              : ((region as { nom?: string } | null)?.nom ?? null),
        } as unknown as TronconGeoFeature,
      });
    } catch (e) {
      toast.error(parseApiError(e).message);
    }
  }, []);

  const searchResults = useMemo<SearchHit[]>(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const hits: SearchHit[] = [];
    for (const t of troncons ?? []) {
      if (hits.length >= 10) break;
      if (t.code.toLowerCase().includes(q) || t.nom.toLowerCase().includes(q)) {
        hits.push({
          key: `troncon-${t.id}`,
          label: libelleTroncon(t.code, t.nom),
          sub: "Tronçon",
          onSelect: () => {
            isoler("troncon", t.id);
            const pts = geoJsonToLatLngs(t.geometry);
            if (pts.length) setFlyTarget(pts[Math.floor(pts.length / 2)]);
            setSelectedFeature({ kind: "troncon", data: t });
          },
        });
      }
    }
    for (const o of ouvrages ?? []) {
      if (hits.length >= 10) break;
      if (o.nom.toLowerCase().includes(q)) {
        hits.push({
          key: `ouvrage-${o.id}`,
          label: o.nom,
          sub: `Ouvrage — ${o.type}`,
          onSelect: () => {
            isoler("ouvrage", o.id);
            setFlyTarget([o.lat, o.lon]);
            setSelectedFeature({ kind: "ouvrage", data: o });
          },
        });
      }
    }
    for (const c of chantiers ?? []) {
      if (hits.length >= 10) break;
      if (c.intitule.toLowerCase().includes(q)) {
        hits.push({
          key: `chantier-${c.id}`,
          label: c.intitule,
          sub: "Chantier",
          onSelect: () => {
            isoler("chantier", c.id);
            if (c.lat != null && c.lon != null) setFlyTarget([c.lat, c.lon]);
            else {
              const pts = geoJsonToLatLngs(c.geometry ?? "");
              if (pts.length) setFlyTarget(pts[Math.floor(pts.length / 2)]);
            }
            setSelectedFeature({ kind: "chantier", data: c });
          },
        });
      }
    }
    for (const p of pointsNoirs ?? []) {
      if (hits.length >= 10) break;
      if (p.description.toLowerCase().includes(q)) {
        hits.push({
          key: `pointNoir-${p.id}`,
          label: p.description,
          sub: "Point noir",
          onSelect: () => {
            isoler("pointNoir", p.id);
            setFlyTarget([p.lat, p.lon]);
            setSelectedFeature({ kind: "pointNoir", data: p });
          },
        });
      }
    }
    for (const p of postes ?? []) {
      if (hits.length >= 10) break;
      if (p.nom.toLowerCase().includes(q)) {
        hits.push({
          key: `poste-${p.id}`,
          label: p.nom,
          sub: `Poste — ${p.type}`,
          onSelect: () => {
            isoler("poste", p.id);
            setFlyTarget([p.lat, p.lon]);
            setSelectedFeature({ kind: "poste", data: p });
          },
        });
      }
    }
    return hits.slice(0, 10);
  }, [troncons, ouvrages, chantiers, pointsNoirs, postes, search, isoler]);

  /**
   * Complement serveur : les troncons que la carte ne transporte pas.
   *
   * La recherche ci-dessus filtre `troncons`, c'est-a-dire ce que /troncons/geo a
   * rendu — le reseau de reference seul. Les troncons issus de la voirie promue en
   * sont exclus pour que la couche ne pese pas 132 Mo, et ils etaient donc
   * introuvables : plus de cent mille au registre, absents de la recherche de la
   * carte.
   *
   * On n'interroge le serveur que si la recherche locale ne suffit pas. Cadrer le
   * complement sur ce qui manque evite un appel a chaque frappe quand la reponse est
   * deja a l'ecran.
   */
  const requeteDistante = search.trim().length >= 3 && searchResults.length < 10 ? search.trim() : "";

  const { data: resultatsDistants } = useQuery({
    queryKey: ["recherche-troncons", requeteDistante],
    queryFn: async () =>
      (await api.get<{ troncons: { id: string; code: string; nom: string }[] }>(
        "/search", { params: { q: requeteDistante } },
      )).data.troncons ?? [],
    enabled: requeteDistante.length >= 3,
    staleTime: 30_000,
  });

  const resultatsComplets = useMemo<SearchHit[]>(() => {
    const dejaVus = new Set((troncons ?? []).map((t) => t.id));
    const complement = (resultatsDistants ?? [])
      .filter((t) => !dejaVus.has(t.id))
      .slice(0, 10 - searchResults.length)
      .map<SearchHit>((t) => ({
        key: `distant-${t.id}`,
        label: libelleTroncon(t.code, t.nom),
        sub: "Tronçon (hors carte)",
        // La geometrie n'est pas chargee : on ouvre la fiche, qui va la chercher.
        onSelect: () => { void ouvrirTronconPromu(t.id); },
      }));
    return [...searchResults, ...complement];
  }, [searchResults, resultatsDistants, troncons, ouvrirTronconPromu]);

  // Rendu en une seule couche GeoJSON plutot qu'en ~1700 <Polyline> React individuelles :
  // le nombre d'elements SVG dessines par Leaflet reste le meme, mais on supprime le cout
  // de reconciliation React (diff de ~1700 composants) a chaque re-render (changement de
  // filtre, ouverture d'un modal, etc.) — sensible sur un reseau de cette taille.
  const tronconsById = useMemo(() => new Map(tronconsAffiches.map((t) => [t.id, t])), [tronconsAffiches]);
  const tronconsFeatureCollection = useMemo(() => {
    // Le calcul fournit les abscisses réellement parcourues sur les premier et dernier tronçons.
    // Dessiner toute leur géométrie ajoutait des branches hors trajet et donnait une fausse emprise.
    if (routeExacte && cheminVille.data) {
      // Le graphe contient aussi les voies locales promues, absentes de la couche
      // générale optimisée. La réponse du calcul porte leur géométrie exacte.
      return tracesCheminGeoJson(cheminVille.data.troncons);
    }
    const features: Feature<Geometry, { id: string }>[] = [];
    for (const t of tronconsAffiches) {
      try {
        features.push({ type: "Feature", geometry: JSON.parse(t.geometry), properties: { id: t.id } });
      } catch {
        // geometrie illisible : on l'ignore plutot que de casser toute la couche
      }
    }
    return { type: "FeatureCollection" as const, features };
  }, [tronconsAffiches, routeExacte, cheminVille.data]);

  const repartitionParEtat = useMemo(() => {
    const totals = new Map<EtatPatrimoine, number>();
    let total = 0;
    for (const t of troncons ?? []) {
      totals.set(t.etat, (totals.get(t.etat) ?? 0) + t.longueurKm);
      total += t.longueurKm;
    }
    return Array.from(totals.entries())
      .map(([etat, km]) => ({ etat, km, pct: total > 0 ? (km / total) * 100 : 0 }))
      .sort((a, b) => b.km - a.km);
  }, [troncons]);

  const longueurDeclaree = useMemo(() => longueurDeclareeKm(troncons ?? []), [troncons]);

  // Un seul volet a la fois : choisir un releve ferme la fiche d'un element, et inversement.
  const selectionnerReleve = useCallback((e: Epingle) => { setSelectedFeature(null); setReleveSelectionne(e); setFlyTarget([e.lat, e.lon]); }, []);
  useEffect(() => { if (selectedFeature) setReleveSelectionne(null); }, [selectedFeature]);
  // Fiche d'une section du reseau national : meme regle, un seul volet ouvert.
  const choisirSection = useCallback((s: SectionReseau) => { setSelectedFeature(null); setReleveSelectionne(null); setSectionChoisie(s); }, []);
  useEffect(() => { if (selectedFeature || releveSelectionne) setSectionChoisie(null); }, [selectedFeature, releveSelectionne]);
  const fermerSection = useCallback(() => setSectionChoisie(null), []);
  const codeTroncon = useCallback((id: string) => {
    const t = troncons?.find((x) => x.id === id);
    return t ? libelleTroncon(t.code, t.nom) : undefined;
  }, [troncons]);
  const sectionsReseauAffichees = useMemo(() => sectionsAffichees(sectionsReseau.data, coucheReseau), [sectionsReseau.data, coucheReseau]);
  // Legende de la carte PDF « actuelle » : ce que montrent les couches cochees, dans l'ordre de la carte.
  const legendeVue = (): EntreeLegendeVue[] => {
    const l: EntreeLegendeVue[] = [];
    const situations = new Set(sectionsReseauAffichees.map((x) => x.situation));
    for (const sit of coucheReseau.situations) {
      if (situations.has(sit)) l.push({ libelle: STYLE_SITUATION[sit].libelle, couleur: STYLE_SITUATION[sit].couleur, forme: "ligne", tirets: tiretsMm(STYLE_SITUATION[sit].tirets) });
    }
    if (layers.troncons) for (const [etat, libelle] of Object.entries(ETAT_LABELS)) l.push({ libelle: `Tronçon : ${libelle}`, couleur: ETAT_COLORS[etat as EtatPatrimoine], forme: "ligne" });
    if (layers.ouvrages) l.push({ libelle: "Ouvrages d'art", couleur: "#1a2942", forme: "point" });
    if (layers.postes) l.push({ libelle: "Péages et pesages", couleur: "#1a2942", forme: "point" });
    if (layers.pointsNoirs) l.push({ libelle: "Points noirs", couleur: "#dc2626", forme: "point" });
    if (layers.chantiers) l.push({ libelle: "Registre antérieur des chantiers", couleur: "#b45309", forme: "point" });
    if (layers.ouvrages || layers.postes || layers.pointsNoirs) l.push({ libelle: "Cercle numéroté : regroupement de points", couleur: "#f5c542", forme: "point" });
    return l;
  };
  // Une seule cible : celle que le serveur accepte (un releve d'ouvrage met a jour l'ouvrage, jamais le troncon).
  const tronconDuReleve = releveSelectionne?.tronconId ? tronconsParId.get(releveSelectionne.tronconId) : undefined;
  const ouvrageDuReleve = releveSelectionne?.ouvrageId ? ouvragesParId.get(releveSelectionne.ouvrageId) : undefined;
  const ciblesDuReleve = releveSelectionne
    ? ciblesProposables(
        releveSelectionne,
        tronconDuReleve ? { libelle: libelleTroncon(tronconDuReleve.code, tronconDuReleve.nom), etat: tronconDuReleve.etat, revetement: tronconDuReleve.revetement } : undefined,
        ouvrageDuReleve ? { libelle: ouvrageDuReleve.nom, etat: ouvrageDuReleve.etat } : undefined,
      )
    : [];
  function voirTronconDuReleve(id: string) {
    setReleveSelectionne(null);
    const t = tronconsParId.get(id);
    if (!t) { void ouvrirTronconPromu(id); return; }
    const pts = geoJsonToLatLngs(t.geometry);
    if (pts.length) setFlyTarget(pts[Math.floor(pts.length / 2)]);
    setSelectedFeature({ kind: "troncon", data: t });
  }
  function voirOuvrageDuReleve(id: string) {
    const o = ouvragesParId.get(id);
    if (!o) return;
    setReleveSelectionne(null);
    setFlyTarget([o.lat, o.lon]);
    setSelectedFeature({ kind: "ouvrage", data: o });
  }

  // Echap quitte le plein ecran, mais seulement quand aucune fiche n'est ouverte : la fiche
  // consomme le premier Echap (elle se ferme, avec confirmation si une saisie est en cours),
  // le suivant ramene la carte a sa taille normale.
  useEffect(() => {
    if (!fullscreen) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || echapDansAutreDialogue(e) || selectedFeature || releveSelectionne) return;
      setFullscreen(false);
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [fullscreen, selectedFeature, releveSelectionne]);

  const toggleLayer = (key: LayerKey) => setLayers((l) => ({ ...l, [key]: !l[key] }));
  const bm = BASEMAPS[basemap];

  const handleViewChange = useCallback((center: [number, number], zoom: number) => {
    viewRef.current = { center, zoom };
  }, []);

  function buildShareUrl(): string {
    const next = new URLSearchParams();
    next.set("layers", LAYER_KEYS.filter((k) => layers[k]).join(","));
    if (regionFilter) next.set("region", regionFilter);
    if (etatFilter) next.set("etat", etatFilter);
    next.set("bg", basemap);
    // Un lien PARTAGE rouvre la vue complete (avec l'element ouvert) : il n'isole pas l'element.
    next.set(PARAM_VUE, VUE_COMPLETE);
    next.set("lat", viewRef.current.center[0].toFixed(5));
    next.set("lng", viewRef.current.center[1].toFixed(5));
    next.set("zoom", String(viewRef.current.zoom));
    // L'element ouvert fait partie de ce que l'on partage : la page sait deja le relire
    // (`select` + `id`), le lien ne l'ecrivait pas.
    if (selectedFeature && "id" in selectedFeature.data && typeof selectedFeature.data.id === "string") {
      next.set("select", selectedFeature.kind);
      next.set("id", selectedFeature.data.id);
    }
    // Le curseur fait partie de ce que l'on partage : la date vue (et l'axe systeme, les
    // propositions) se retrouvent a l'ouverture du lien.
    return `${window.location.origin}${window.location.pathname}?${ecrireCurseur(next.toString(), curseur)}`;
  }

  async function handleShare() {
    const url = buildShareUrl();
    if (!focus) setParams(new URLSearchParams(url.split("?")[1]), { replace: true });
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {
      window.prompt("Copiez ce lien :", url);
    }
  }

  function clearMeasure() {
    setMeasurePoints([]);
    setMeasureResult({ distanceKm: 0, areaKm2: null });
  }

  useEffect(() => {
    if (measureMode === "off") clearMeasure();
  }, [measureMode]);


  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 bg-white flex"
          : "h-full rounded-xl overflow-hidden border border-gray-200 relative flex"
      }
      ref={exportRef}
    >
      {isLoading && (
        <p className="absolute z-20 top-2 left-1/2 -translate-x-1/2 bg-white px-3 py-1 rounded shadow text-sm">
          Chargement de la carte...
        </p>
      )}

      {/* Rangee du haut : recherche a gauche, outils a droite, jamais superposees.
          La version precedente centrait la recherche et calait les outils a droite :
          au-dela de six boutons, les deux blocs se recouvraient. */}
      {/* Le decalage gauche suit la largeur du panneau : cette rangee se cale sur
          l'enveloppe externe, qui englobe le panneau ET la carte. Sans cela, la
          recherche se pose sur le panneau des couches. */}
      <div
        className={`pointer-events-none absolute top-3 right-3 z-20 flex items-start justify-between gap-4 transition-all duration-200 ${
          sidebarOpen ? "left-[19rem] max-md:left-[3.25rem]" : "left-[3.25rem]"
        }`}
      >
      <div className="pointer-events-auto flex w-80 min-w-[9rem] max-w-[46%] shrink flex-col items-center gap-2">
        <div className="relative w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-500" />
          <input
            type="search"
            aria-label="Rechercher un tronçon, un ouvrage ou un chantier"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher (tronçon, ouvrage, chantier...)"
            className="w-full rounded-full border border-gray-200 bg-white pl-9 pr-3 py-2 text-sm shadow-md focus:outline-none focus:ring-2 focus:ring-gold/50"
          />
        </div>
        {/* Recherche par ville : outil occasionnel, replie par defaut. Deploye en
            permanence, il occupait le haut de la carte et masquait les commandes de
            zoom — pour une fonction utilisee ponctuellement. */}
        {!rechercheVilleOuverte ? (
          <button
            type="button"
            onClick={() => setRechercheVilleOuverte(true)}
            className="flex items-center gap-1.5 self-start rounded-full border border-gray-200 bg-white/95 px-3 py-1 text-[12px] font-medium text-navy shadow-md backdrop-blur hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/50"
          >
            <MapPin className="h-3.5 w-3.5 text-gray-500" />
            Filtrer par ville
          </button>
        ) : (
          <div className="w-full rounded-lg border border-gray-200 bg-white/95 px-2 py-1.5 shadow-md backdrop-blur">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Filtrer par ville
              </span>
              <button
                type="button"
                onClick={() => setRechercheVilleOuverte(false)}
                aria-label="Fermer le filtre par ville"
                className="rounded p-0.5 text-gray-500 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <RechercheVille compact onAppliquer={setVilleFiltre} />
          </div>
        )}
        {focus && (
          <button
            type="button"
            onClick={toutAfficher}
            className="flex items-center gap-1.5 self-start rounded-full bg-gold px-3 py-1 text-xs font-medium text-navy shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-navy/40"
          >
            Affichage limité à : {libelleFocus} — Afficher tout
            <X className="h-3 w-3" />
          </button>
        )}
        {villeFiltre && (
          <button
            onClick={() => setVilleFiltre(null)}
            className="flex items-center gap-1.5 rounded-full bg-navy px-3 py-1 text-xs font-medium text-white shadow-md"
          >
            <MapPin className="h-3 w-3" />
            {villeFiltre.a.nom}{villeFiltre.b ? ` ↔ ${villeFiltre.b.nom}` : " (20 km)"}
            {villeFiltre.b && !routeExacte
              ? cheminVille.isLoading ? " · calcul…" : " · trajet indisponible"
              : ` — ${routeExacte ? tronconsDuChemin.length : filteredTroncons.length} tronçon(s)${routeExacte ? " · réseau BDRI" : ""}`}
            <X className="h-3 w-3" />
          </button>
        )}
        {villeFiltre && villeFiltre.b && !routeExacte && !cheminVille.isLoading && (
          <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            {cheminVille.error instanceof Error ? cheminVille.error.message : "Route non calculée."}
          </p>
        )}
        {villeFiltre?.b && routeExacte && cheminVille.data && (
          <div
            role={accrochagesSurs && !detourExcessif ? "status" : "alert"}
            className={`rounded-lg border px-3 py-2 text-xs ${accrochagesSurs && !detourExcessif ? "border-gray-200 bg-white text-gray-800" : "border-amber-400 bg-amber-50 text-amber-950"}`}
          >
            <p>
              Accrochage au réseau : départ {Math.round(cheminVille.data.depart.accrochageM)} m, arrivée {Math.round(cheminVille.data.arrivee.accrochageM)} m.
              {cheminVille.data.troncons.some((t) => t.traceEntiere) && " Le pointillé gris prolonge les tronçons partiels jusqu’à leurs extrémités. Le trait plein suit l’itinéraire."}
            </p>
            <p className="mt-1">Le trajet suit les tronçons BDRI disponibles. Les routes visibles sur le fond OpenStreetMap ne complètent pas automatiquement le référentiel.</p>
            {tronconsDuChemin.some((t) => t.sourceReference?.startsWith("voirie_locale:")) && (
              <p className="mt-1">Le trajet inclut {tronconsDuChemin.filter((t) => t.sourceReference?.startsWith("voirie_locale:")).length} tronçon(s) de voirie locale; ils sont inclus dans la carte et dans le changement d’état du corridor.</p>
            )}
            {cheminVille.data.avertissements.length > 0 && (
              <ul className="mt-1 list-disc pl-4">{cheminVille.data.avertissements.map((a) => <li key={a}>{a}</li>)}</ul>
            )}
            {!corridorModifiable && <p className="mt-1 font-semibold">Accrochage éloigné ou détour important : vérifiez le tracé; le changement d’état en masse est désactivé.</p>}
          </div>
        )}
        {/* Le changement d'etat en masse n'est propose QUE pour la route exacte entre deux villes.
            Pour une ville seule, les troncons affiches sont la bande de 20 km autour d'elle, routes
            voisines comprises : y appliquer un etat reviendrait a modifier des routes qui n'ont
            rien a voir avec la decision. */}
        {villeFiltre?.b && corridorModifiable && canWrite(user?.role) && tronconsDuChemin.length > 0 && tronconsDuChemin.length <= 500 && (
          <ChangerEtatCorridor
            ids={tronconsDuChemin.map((t) => t.id)}
            etatsActuels={tronconsDuChemin.map((t) => t.etat)}
            libelle={`${villeFiltre.a.nom} ↔ ${villeFiltre.b.nom}`}
            onApplique={() => { void refetchTroncons(); }}
          />
        )}
        {resultatsComplets.length > 0 && (
          <div className="w-full bg-white rounded-lg shadow-lg border border-gray-100 overflow-hidden">
            {resultatsComplets.map((hit) => (
              <button
                key={hit.key}
                className="flex w-full items-center justify-between gap-2 text-left px-3 py-2 text-sm hover:bg-gray-50"
                onClick={() => {
                  hit.onSelect();
                  setSearch("");
                }}
              >
                <span className="font-medium truncate">{hit.label}</span>
                <span className="text-[11px] text-gray-500 shrink-0">{hit.sub}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <BarreOutilsCarte
        peutEcrire={canWrite(user?.role)}
        modeDessin={drawMode}
        onBasculerDessin={() => {
          if (drawMode) {
            drawRef.current?.cancel();
            setDrawMode(false);
          } else {
            setMeasureMode("off");
            setItineraireOpen(false);
            setDrawMode(true);
          }
        }}
        modeMesure={measureMode}
        onMesure={(mode) => setMeasureMode(measureMode === mode ? "off" : mode)}
        onEffacerMesure={clearMeasure}
        itineraireOuvert={itineraireOpen}
        onBasculerItineraire={() => setItineraireOpen((v) => !v)}
        onPartager={handleShare}
        copie={shareCopied}
        pleinEcran={fullscreen}
        onBasculerPleinEcran={() => setFullscreen((v) => !v)}
        cibleExport={exportRef}
        avantExport={masquerPourExport}
        apresExport={restaurerApresExport}
        filtresReseau={{ ...coucheReseau.filtres, situation: coucheReseau.situations }}
        legendeVue={legendeVue}
        vueCarte={() => { const c = exportRef.current?.querySelector<HTMLElement>(".leaflet-container"); return { centre: viewRef.current.center, zoom: viewRef.current.zoom, largeurPx: c?.clientWidth || 1024, hauteurPx: c?.clientHeight || 768 }; }}
      />
      </div>

      {measureMode !== "off" && (
        <div className="absolute z-20 top-16 right-3 bg-white rounded-lg shadow-lg border border-gray-100 px-3 py-2 text-sm">
          <p className="text-gray-500 text-[11px]">Cliquez sur la carte pour ajouter des points</p>
          <p className="font-semibold text-navy">Distance : {measureResult.distanceKm.toFixed(2)} km</p>
          {measureMode === "area" && (
            <p className="font-semibold text-navy">Surface : {(measureResult.areaKm2 ?? 0).toFixed(2)} km²</p>
          )}
        </div>
      )}

      {drawMode && (
        <div className="absolute z-20 top-16 right-3 w-64 bg-white rounded-lg shadow-lg border border-red-100 px-3 py-2.5 text-sm space-y-2">
          <p className="text-xs font-semibold text-red-600 uppercase tracking-wide">
            {drawPhase === "drawing" ? "Mode dessin actif" : "Édition des sommets"}
          </p>
          {drawPhase === "drawing" ? (
            <>
              <p className="text-[11px] text-gray-500">
                Cliquez pour placer des points • <strong>Double-clic</strong> pour terminer le tracé
              </p>
              <p className="text-[11px] text-gray-500">
                Les cercles orange indiquent un accrochage à un tronçon existant.
              </p>
            </>
          ) : (
            <p className="text-[11px] text-gray-500">
              Glissez les sommets pour ajuster • Clic droit sur un sommet pour le supprimer.
            </p>
          )}
          <p className="font-semibold text-navy">Longueur : {drawLengthKm.toFixed(3)} km</p>
          {drawPhase === "editing" && (
            <button
              onClick={() => drawRef.current?.finish()}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-navy text-white px-3 py-1.5 text-sm font-medium hover:bg-navy/90"
            >
              <Check className="h-3.5 w-3.5" /> Valider le tracé
            </button>
          )}
          <button
            onClick={() => { drawRef.current?.cancel(); setDrawMode(false); }}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50"
          >
            <X className="h-3.5 w-3.5" /> Annuler
          </button>
        </div>
      )}

      {itineraireOpen && (
        <div className="absolute z-20 top-16 right-3 w-72 bg-white rounded-lg shadow-lg border border-gray-100 p-3 text-sm space-y-2">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Estimation de distance</p>
          <div>
            <label htmlFor="geoportail-page-champ-1" className="block text-xs text-gray-500 mb-1">Tronçon de départ</label>
            <TronconPicker id="geoportail-page-champ-1" value={itinFromId} onChange={setItinFromId} />
          </div>
          <div>
            <label htmlFor="geoportail-page-champ-2" className="block text-xs text-gray-500 mb-1">Tronçon d'arrivée</label>
            <TronconPicker id="geoportail-page-champ-2" value={itinToId} onChange={setItinToId} />
          </div>
          <button
            onClick={calculerItineraire}
            disabled={!itinFromId || !itinToId || itinLoading}
            className="w-full rounded-lg bg-navy text-white px-3 py-1.5 text-sm disabled:opacity-50"
          >
            {itinLoading ? "Calcul..." : "Calculer"}
          </button>
          {itinError && <p className="text-xs text-red-600">{itinError}</p>}
          {itinResult && (
            <div className="pt-2 border-t border-gray-100 space-y-1">
              <p className="font-semibold text-navy">
                {itinResult.distanceKm.toFixed(1)} km à vol d'oiseau
              </p>
              <p className="text-xs text-gray-500">
                {itinResult.fromCode} ({itinResult.fromNom}) → {itinResult.toCode} ({itinResult.toNom})
              </p>
              {itinResult.regionsTraversees.length > 0 && (
                <p className="text-xs text-gray-500">
                  Régions proches du tracé direct : {itinResult.regionsTraversees.join(", ")}
                </p>
              )}
              <p className="text-[11px] text-gray-500">
                Distance en ligne droite, pas un calcul d'itinéraire routier précis.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Panneau gauche collapsible */}
      <aside
        className={`relative z-10 bg-gray-50 border-r border-gray-100 text-sm flex flex-col flex-shrink-0 transition-all duration-200 ease-in-out ${
          // Sous `md`, le panneau ouvert se superpose a la carte (voir le contenu ci-dessous) au lieu de
          // la comprimer : l'encombrement reste celui du bandeau replie (w-10).
          sidebarOpen ? "w-72 max-md:w-10 max-md:z-30" : "w-10"
        }`}
      >
        {/* Bouton toggle */}
        <button
          onClick={() => setSidebarOpen((v) => !v)}
          title={sidebarOpen ? "Réduire le panneau" : "Afficher le panneau"}
          aria-label={sidebarOpen ? "Réduire le panneau des couches" : "Afficher le panneau des couches"}
          aria-expanded={sidebarOpen}
          className={`absolute top-3 z-10 max-md:z-40 flex items-center justify-center w-6 h-6 rounded-full bg-white border border-gray-200 shadow-sm hover:bg-gray-50 text-gray-500 transition-all ${
            sidebarOpen ? "right-2" : "left-1/2 -translate-x-1/2"
          }`}
        >
          {sidebarOpen ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>

        {/* Contenu (masqué quand replié) */}
        <div
          className={`flex-1 overflow-y-auto p-3 pt-10 space-y-3 transition-opacity duration-150 ${
            sidebarOpen
              ? "opacity-100 max-md:absolute max-md:left-0 max-md:top-0 max-md:z-30 max-md:h-full max-md:w-[min(18rem,85vw)] max-md:border-r max-md:border-gray-200 max-md:bg-gray-50 max-md:shadow-xl"
              : "opacity-0 pointer-events-none overflow-hidden"
          }`}
        >
          {/* KPIs réseau */}
          {kpis && (
            <PanelSection icon={<BarChart2 className="h-4 w-4" />} title="Tableau de bord">
              {/* Deux registres, deux traitements. Les longueurs MESURENT le reseau :
                  elles portent l'information principale et occupent toute la largeur.
                  Les comptes INVENTORIENT : ils tiennent sur une rangee compacte.
                  L'ancienne grille a deux colonnes mettait les six sur le meme plan,
                  et « Longueur renseignée » se cassait en deux lignes dans 130 px. */}
              <div className="mb-2 space-y-1.5">
                <Mesure
                  label="Longueur renseignée"
                  valeur={kpis.longueurTotaleKm.toLocaleString("fr-FR", { maximumFractionDigits: 0 })}
                  unite="km"
                  accent="#1a2942"
                />
                {kpis.reseau?.geometrique?.totalKm > 0 && (
                  <Mesure
                    label="Calculé depuis la géométrie"
                    valeur={kpis.reseau.geometrique.totalKm.toLocaleString("fr-FR", { maximumFractionDigits: 0 })}
                    unite="km"
                    accent="#0891b2"
                  />
                )}
                <div className="grid grid-cols-4 divide-x divide-gray-100 rounded-md bg-gray-50 py-1.5">
                  <Compte valeur={kpis.tronconsCount} label="Tronçons" />
                  <Compte valeur={kpis.ouvragesCount} label="Ouvrages" />
                  <Compte valeur={kpis.chantiersEnCours} label="Chantiers" />
                  <Compte valeur={kpis.pointsNoirsCount} label="Pts noirs" />
                </div>
              </div>
              <div className="space-y-1 pt-1 border-t border-gray-100">
                {repartitionParEtat.map((r) => (
                  <div key={r.etat} className="flex items-center gap-1.5 text-[11px]">
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: ETAT_COLORS[r.etat] }} />
                    <span className="flex-1 text-gray-600 truncate">{ETAT_LABELS[r.etat]}</span>
                    <span className="text-gray-500 shrink-0">{r.km.toFixed(0)} km</span>
                    <span className="text-gray-500 shrink-0 w-7 text-right">{r.pct.toFixed(0)}%</span>
                  </div>
                ))}
                {longueurDeclaree > 0 && (
                  <p className="pt-1 text-[11px] leading-snug text-gray-500">
                    Dont {longueurDeclaree.toFixed(0)} km à l'état seulement déclaré, non constaté sur le terrain
                    (tracés en pointillé).
                  </p>
                )}
              </div>
            </PanelSection>
          )}

          <PanelSection icon={<Clock className="h-4 w-4" />} title="Temps" defaultOpen={curseur.actif}>
            <CurseurTemporel
              etat={curseur}
              onChange={setCurseur}
              chronologie={chronologie}
              couche={curseur.actif ? couchePortions : null}
              chargementChronologie={chronologieEnCours}
              erreurChronologie={chronologieErreur ? "Chronologie indisponible." : null}
            />
          </PanelSection>

          {peutSuperposition && !captureEnCours && (
            <PanelSection icon={<ClipboardList className="h-4 w-4" />} title="Relevés terrain">
              <PanneauReleves
                compteId={user?.id}
                peutVoirReleves={peutReleves}
                actif={relevesActifs}
                onActif={setRelevesActifs}
                fenetre={fenetreReleves}
                onFenetre={setFenetreReleves}
                substituer={substituerConstate}
                onSubstituer={setSubstituerConstate}
                etat={relevesActifs && peutReleves && !focus ? etatReleves : null}
                superposition={superpositionActive ? etatSuperposition : null}
                curseurActif={curseur.actif}
                selectionId={releveSelectionne?.id}
                onChoisirEpingle={selectionnerReleve}
                constats={superpositionActive ? elementsConstates : []}
                onChoisirConstat={(e) => (e.entite === "TRONCON" ? voirTronconDuReleve(e.id) : voirOuvrageDuReleve(e.id))}
                constatOuvrable={(e) => e.entite === "TRONCON" || ouvragesParId.has(e.id)}
                onReessayer={() => setRelanceReleves((n) => n + 1)}
              />
            </PanelSection>
          )}

          {/* Module « inspections » retiré : la rubrique disparaît, mais les saisies restées sur cet appareil restent visibles. */}
          {!peutSuperposition && !captureEnCours && (
            <>
              <PropositionsLocales compteId={user?.id} />
              <PanneauRefusDroits compteId={user?.id} files={["misesAJour"]} />
            </>
          )}

          <PanelSection icon={<Route className="h-4 w-4" />} title="Réseau routier">
            <LayerRow checked={layers.troncons} onChange={() => toggleLayer("troncons")} label="Tous les tronçons" bold />
            {layers.troncons && (
              <div className="ml-5 space-y-1 border-l border-gray-100 pl-2">
                {CLASSE_KEYS.map((k) => (
                  <LayerRow key={k} checked={classeFilter[k] !== false} onChange={() => toggleClasse(k)} label={CLASSE_LABELS[k]} />
                ))}
              </div>
            )}
          </PanelSection>

          <PanelSection icon={<Landmark className="h-4 w-4" />} title="Patrimoine">
            <LayerRow checked={layers.ouvrages} onChange={() => toggleLayer("ouvrages")} label="Ouvrages d'art" />
            {/* Le decompte n'est pas decoratif : il chiffre le travail de validation
                restant. 963 des 1 089 ouvrages viennent d'une source externe et
                n'ont jamais ete visites — c'est l'inventaire d'AGEROUTE qui est
                minoritaire sur sa propre carte, et rien ne le disait. */}
            {layers.ouvrages && ouvragesRepris > 0 && (
              <div className="ml-6 space-y-1">
                <LayerRow
                  checked={reprisSeulement}
                  onChange={() => setReprisSeulement((v) => !v)}
                  label={`À valider seulement (${ouvragesRepris})`}
                />
                <p className="text-[11px] leading-snug text-gray-500">
                  Contour discontinu : repris d'une source externe, jamais visité.
                  {" "}{ouvragesInventories} inventorié{ouvragesInventories > 1 ? "s" : ""} par AGEROUTE.
                </p>
              </div>
            )}
            <LayerRow checked={layers.postes} onChange={() => toggleLayer("postes")} label="Péage / Pesage" />
            <LayerRow checked={layers.pointsNoirs} onChange={() => toggleLayer("pointsNoirs")} label="Points noirs" />
            {/* Légende des natures : la forme identifie l'objet, la couleur porte
                l'information d'état/grité — sans cette clé, un dalot et un pont
                se lisaient comme deux points identiques. */}
            {/* Legende repliee par defaut : huit symboles et deux phrases de cle
                occupaient un tiers du panneau en permanence. On la consulte une fois,
                puis on la connait. */}
            <details className="group mt-2 border-t border-gray-100 pt-2">
              <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-navy">
                <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" />
                Nature des symboles
              </summary>
              <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-gray-600">
                <span><span className="font-bold text-gray-800">⌒</span> Pont / viaduc</span>
                <span><span className="font-bold text-gray-800">▤</span> Dalot</span>
                <span><span className="font-bold text-gray-800">◉</span> Buse / ponceau</span>
                <span><span className="font-bold text-gray-800">≈</span> Radier</span>
                <span><span className="font-bold text-gray-800">∩</span> Tunnel</span>
                <span><span className="font-bold text-gray-800">▦</span> Mur soutènement</span>
                <span><span className="font-bold text-gray-800">▮▮</span> Péage</span>
                <span><span className="font-bold text-gray-800">⚖</span> Pesage</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-gray-500">
                La <strong className="font-semibold text-gray-700">forme</strong> identifie
                l'objet, la <strong className="font-semibold text-gray-700">couleur</strong> son
                état — vert bon, rouge critique.
                <br />
                Points noirs : ▲ gravité forte · ◆ moyenne · ● faible
              </p>
            </details>
            {/* Voirie locale : les traces eux-memes, par opposition aux
                franchissements qui ne sont que des ouvrages ponctuels. */}
            <div className="mt-2 border-t border-gray-100 pt-2">
              <LayerRow
                checked={showVoirie}
                onChange={() => setShowVoirie((v) => !v)}
                label="Voirie locale"
              />
              {showVoirie && (
                <div className="ml-6 mt-1 space-y-1.5">
                  {!etatVoirie.zoomSuffisant ? (
                    <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-800">
                      Rapprochez la vue pour afficher les tracés — cette couche compte
                      262 656 voies et ne se charge qu'à l'échelle d'une ville
                      (zoom {ZOOM_MINIMUM}).
                    </p>
                  ) : etatVoirie.erreur ? (
                    <p className="rounded-md bg-red-50 px-2 py-1.5 text-[11px] leading-snug text-red-700">
                      {etatVoirie.erreur}
                    </p>
                  ) : (
                    <p className="text-[11px] text-gray-500">
                      {etatVoirie.chargement
                        ? "Chargement…"
                        : legendeVoirie(etatVoirie.voies, etatVoirie.promues)}
                      {etatVoirie.tronque && (
                        <span className="text-amber-700"> — affichage tronqué, rapprochez la vue</span>
                      )}
                    </p>
                  )}

                  {(["VOIE_LOCALE", "RESIDENTIELLE", "ACCES", "CHEMIN", "SENTIER"] as CategorieVoirie[]).map((c) => (
                    <label key={c} className="flex cursor-pointer items-center gap-2 text-[11px] text-gray-600">
                      <Checkbox
                        checked={categoriesVoirie.has(c)}
                        onCheckedChange={() =>
                          setCategoriesVoirie((prev) => {
                            const n = new Set(prev);
                            if (n.has(c)) n.delete(c); else n.add(c);
                            return n;
                          })
                        }
                      />
                      {LIBELLE_VOIRIE[c]}
                    </label>
                  ))}

                  <p className="text-[11px] leading-snug text-gray-500">
                    Tracés gris, hiérarchisés par épaisseur — la couleur reste réservée
                    à l'état du réseau AGEROUTE. Donnée externe, non validée : elle
                    n'appartient pas au patrimoine tant qu'AGEROUTE ne l'a pas retenue.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-2 pt-2 border-t border-gray-100">
              <LayerRow checked={showPontsOsm} onChange={() => setShowPontsOsm((v) => !v)} label="Franchissements (propositions)" />
              {showPontsOsm && (
                <div className="ml-6 mt-1 space-y-1.5">
                  {/* Le filtre par categorie de voie n'est pas un confort d'affichage.
                      1 102 des 3 178 franchissements portent sur des chemins ou des
                      sentiers : les montrer sans distinction laisserait croire a
                      3 178 ouvrages manquants. */}
                  {/* Les categories nomment la VOIE FRANCHIE, les nombres comptent les
                      FRANCHISSEMENTS. Sans cet intitule, « Reseau classe · 990 » se lit
                      comme 990 routes — signale a l'usage. */}
                  <p className="text-[11px] font-medium text-gray-600">
                    Ouvrages de franchissement, selon la voie franchie
                  </p>
                  {(["CLASSE", "AUTRE_ROUTE", "CHEMIN"] as CategorieVoie[]).map((c) => (
                    <label key={c} className="flex items-center gap-2 cursor-pointer text-[11px] text-gray-600">
                      <Checkbox
                        checked={categoriesFranchissement.has(c)}
                        onCheckedChange={() =>
                          setCategoriesFranchissement((prev) => {
                            const n = new Set(prev);
                            if (n.has(c)) n.delete(c); else n.add(c);
                            return n;
                          })
                        }
                      />
                      <span>
                        {LIBELLE_CATEGORIE[c]}
                        {comptesFranchissements && (
                          <span className="text-gray-500">
                            {" · "}
                            {comptesFranchissements[c]}
                            {c === "CLASSE" ? " franchissements" : ""}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}

                  {/* Legende en grille : en une seule coulee de texte, elle se cassait
                      sur trois lignes et les couples couleur/sens se perdaient. */}
                  <div className="rounded-md bg-gray-50 px-2 py-1.5">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                      Couleur — verdict du croisement
                    </p>
                    <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-1.5 gap-y-0.5 text-[11px]">
                      <dt style={{ color: "#b91c1c" }}>●</dt>
                      <dd className="text-gray-600">à instruire</dd>
                      <dt style={{ color: "#16a34a" }}>●</dt>
                      <dd className="text-gray-600">correspondance AGEROUTE</dd>
                      <dt style={{ color: "#1a2942" }}>●</dt>
                      <dd className="text-gray-600">ajouté à l'inventaire</dd>
                    </dl>

                    <p className="mt-1.5 mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                      Glyphe — nature de l'ouvrage
                    </p>
                    <p className="text-[11px] text-gray-600">⌒ pont · ≈ gué · ∩ tunnel</p>
                  </div>

                  <p className="text-[11px] leading-snug text-gray-500">
                    Cette couche n'affiche <strong className="font-semibold">que des ouvrages
                    de franchissement</strong> — jamais le tracé des routes elles-mêmes.
                    Un franchissement sur chemin n'est pas nécessairement un ouvrage du
                    patrimoine. La provenance figure sur la fiche de chaque objet.
                  </p>

                  {franchissementsAjoutes.size > 0 && (
                    <p className="text-[11px] font-medium text-navy">
                      {franchissementsAjoutes.size} ajouté{franchissementsAjoutes.size > 1 ? "s" : ""} à
                      l'inventaire pendant cette session
                    </p>
                  )}
                </div>
              )}
            </div>
          </PanelSection>

          <PanelSection icon={<Construction className="h-4 w-4" />} title="Situation des routes et travaux">
            <RubriqueReseauNational
              etat={coucheReseau}
              onChange={setCoucheReseau}
              regions={regions}
              sections={sectionsReseau.data}
              chargement={coucheReseau.actif && sectionsReseau.isLoading}
              erreur={sectionsReseau.isError}
            />
          </PanelSection>

          {/* Registre des chantiers importe avant le referentiel national (decision 3 du mandat du 14/12/2026) : conserve et
              consultable, desactive par defaut ; la couche ci-dessus est la couche de travaux de reference. */}
          <PanelSection icon={<Construction className="h-4 w-4" />} title="Travaux">
            <LayerRow checked={layers.chantiers} onChange={() => toggleLayer("chantiers")} label="Registre antérieur des chantiers" bold />
            {layers.chantiers && (
              <div className="ml-5 space-y-1 border-l border-gray-100 pl-2">
                {CHANTIER_STATUT_KEYS.map((k) => (
                  <label key={k} className="flex items-center gap-2 text-gray-600 cursor-pointer">
                    <Checkbox checked={chantierStatutFilter[k] !== false} onCheckedChange={() => toggleChantierStatut(k)} />
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: CHANTIER_COLORS[k] }} />
                    {CHANTIER_STATUT_LABELS[k]}
                  </label>
                ))}
              </div>
            )}
          </PanelSection>

          <PanelSection icon={<ShieldAlert className="h-4 w-4" />} title="Alertes" defaultOpen={false}>
            <LayerRow checked={showAlertes} onChange={() => setShowAlertes((v) => !v)} label="Tronçons / ouvrages à risque" />
            {showAlertes && (
              <p className="text-[11px] text-gray-500 ml-6">
                {alertTroncons.length} tronçon(s), {alertOuvrages.length} ouvrage(s) en état mauvais/critique
              </p>
            )}
          </PanelSection>

          <PanelSection icon={<MapPinned className="h-4 w-4" />} title="Repères" defaultOpen={false}>
            <LayerRow checked={showContour} onChange={() => setShowContour((v) => !v)} label="Contour de la Guinée" />
            {showContour && contour && (
              <p className="text-[11px] text-gray-500 ml-6">
                Repère de fond tiré des limites des 8 régions ({contour.properties.source}, valides au {contour.properties.valideLe ?? "date inconnue"}), simplifié. Ce n'est pas une frontière officielle.
              </p>
            )}
            {showContour && !contour && (
              <p className="text-[11px] text-gray-500 ml-6">Aucune limite administrative en base : le contour ne peut pas être tracé.</p>
            )}
            <LayerRow checked={showToponymes} onChange={() => setShowToponymes((v) => !v)} label="Ponts, tunnels, parkings" />
          </PanelSection>

          <PanelSection icon={<AlertTriangle className="h-4 w-4" />} title="Filtres" defaultOpen={false}>
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 mb-2 text-sm"
            >
              <option value="">Toutes les régions</option>
              {regions?.map((r) => (
                <option key={r.id} value={r.nom}>{r.nom}</option>
              ))}
            </select>
            <select
              value={etatFilter}
              onChange={(e) => setEtatFilter(e.target.value)}
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm"
            >
              <option value="">Tous les états</option>
              {Object.entries(ETAT_LABELS).map(([etat, label]) => (
                <option key={etat} value={etat}>{label}</option>
              ))}
            </select>
          </PanelSection>

          <PanelSection icon={<LayersIcon className="h-4 w-4" />} title="Fond de carte" defaultOpen={false}>
            <div className="grid grid-cols-3 gap-1.5">
              {Object.entries(BASEMAPS).map(([key, b]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={basemap === key}
                  onClick={() => setBasemap(key as BasemapKey)}
                  className={`rounded-md border px-1.5 py-1.5 text-[11px] text-center leading-tight ${
                    basemap === key ? "border-navy bg-navy text-white" : "border-gray-200 hover:bg-gray-50 text-gray-600"
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </PanelSection>

          <LegendeEtat releves={superpositionActive && !captureEnCours} substitution={substituerConstate && !curseur.actif} />
        </div>

        {/* Icônes visibles quand replié */}
        {!sidebarOpen && (
          <div className="flex flex-col items-center gap-4 pt-14 text-gray-500">
            <Route className="h-4 w-4" />
            <Landmark className="h-4 w-4" />
            <Construction className="h-4 w-4" />
            <LayersIcon className="h-4 w-4" />
          </div>
        )}
      </aside>

      {/* Carte. z-0 cree un contexte d'empilement local : les panes Leaflet internes
          (z-index jusqu'a 700 pour les popups) restent ainsi contenus ici et ne
          peuvent plus "fuiter" au-dessus des modals (z-50) au niveau racine du
          document — sans ce confinement, .leaflet-container ayant z-index:auto
          ne cree aucun contexte d'empilement, et ses enfants positionnes (panes)
          sont compares directement aux elements de la racine. */}
      <div className="flex-1 relative z-0">
        <MapContainer
          center={initialView.center}
          zoom={initialView.zoom}
          maxZoom={ZOOM_MAX}
          zoomControl={false}
          style={{ height: "100%", width: "100%" }}
        >
          {/* Le zoom est en bas a gauche : en haut a gauche, la recherche le recouvrait. */}
          <ZoomControl position="bottomleft" />
          {/* Un seul arret de Tab pour tous les elements de la carte, parcourus aux fleches (Entree ouvre la fiche). */}
          <NavigationClavierCarte />
          <TileLayer
            attribution={`${bm.attribution} · ${CREDIT_DONNEES}`}
            url={bm.url}
            crossOrigin="anonymous"
            maxZoom={ZOOM_MAX}
            maxNativeZoom={bm.maxNativeZoom}
          />
          {showContour && contour && (
            <GeoJSON
              key="contour-pays"
              data={contour}
              interactive={false}
              style={{ color: "#1a2942", weight: 2, opacity: 0.75, dashArray: "8 5", fill: false }}
            />
          )}
          {flyTarget && <FlyTo position={flyTarget} />}
          <ViewTracker onChange={handleViewChange} />
          <MeasureLayer
            mode={measureMode}
            points={measurePoints}
            onAddPoint={(p) => setMeasurePoints((pts) => [...pts, p])}
            onResult={setMeasureResult}
          />

          {drawMode && (
            <DrawTronconLayer
              ref={drawRef}
              troncons={troncons ?? []}
              onComplete={(pts, km) => {
                setDrawLengthKm(km);
                setDrawnPoints(pts);
                setDrawMode(false);
              }}
              onCancel={() => setDrawMode(false)}
              onPhaseChange={setDrawPhase}
              onLengthChange={setDrawLengthKm}
            />
          )}

          {routeExacte && coucheVisible(focus, layers, "troncons") && tronconsEntiers.features.length > 0 && (
            <GeoJSON
              key={`contour-troncons-${cheminVille.dataUpdatedAt}`}
              data={tronconsEntiers}
              style={{ color: "#64748b", weight: 4, dashArray: "5 6", interactive: false }}
            />
          )}
          {coucheVisible(focus, layers, "troncons") && (
            <GeoJSON
              key={`troncons-${focus ? `seul-${focus.id}` : "tous"}-${curseur.actif ? "ref" : "etat"}-${tronconsFeatureCollection.features.length}-${regionFilter}-${etatFilter}-${Object.values(classeFilter).join("")}-${villeFiltre?.b ? `${cleChemin(villeFiltre.a, villeFiltre.b).join("-")}-${cheminVille.dataUpdatedAt}` : villeFiltre?.a.nom ?? ""}`}
              data={tronconsFeatureCollection}
              style={(feature) => {
                const t = feature?.properties?.id ? tronconsById.get(feature.properties.id) : undefined;
                const chemin = feature?.properties?.id ? tronconsCheminById.get(feature.properties.id) : undefined;
                // Trait pointille pour un etat seulement declare : voir affichageTroncon.ts.
                if (t) return { ...styleTroncon(t, curseur.actif), ...(chemin ? { smoothFactor: 0 } : {}) };
                if (!chemin) return styleTroncon(undefined, curseur.actif);
                return { color: curseur.actif ? "#9aa0aa" : (ETAT_COLORS[chemin.etat as EtatPatrimoine] ?? "#1a2942"), weight: 4, opacity: 0.9, smoothFactor: 0 };
              }}
              onEachFeature={(feature, layer: Layer) => {
                const t = tronconsById.get(feature.properties?.id);
                const chemin = tronconsCheminById.get(feature.properties?.id);
                if (!t && !chemin) return;
                if (!t && chemin) {
                  layer.bindTooltip(`${libelleTroncon(chemin.code, chemin.nom)} · ${ETAT_LABELS[chemin.etat as EtatPatrimoine] ?? chemin.etat}`, { sticky: true });
                  layer.on("click", () => { void ouvrirTronconPromu(chemin.id); });
                  return;
                }
                if (!t) return;
                layer.bindTooltip(
                  t.etatDeclare ? `${libelleTroncon(t.code, t.nom)} (état déclaré)` : libelleTroncon(t.code, t.nom),
                  { sticky: true },
                );
                layer.on("click", () => setSelectedFeature({ kind: "troncon", data: t }));
              }}
            />
          )}

          {/* Curseur temporel : les portions vraies a la date choisie, AU-DESSUS du trace de reference. */}
          {curseur.actif && (
            <PortionsDateLayer
              date={curseur.date}
              connu={curseur.connu}
              inclureAValider={curseur.inclureAValider}
              officielSeulement={captureEnCours}
              onChargement={setCouchePortions}
            />
          )}

          {/* Couche Alertes : surbrillance des tronçons/ouvrages en mauvais/critique
              état, independante des couches de base (visible meme si "Tous les
              tronçons" est decoche) pour un reperage rapide des points a traiter
              en urgence — inspire du calque "Alertes" de l'observatoire de reference. */}
          {showAlertes && !focus &&
            alertTroncons.map((t) => {
              const positions = geoJsonToLatLngs(t.geometry);
              if (!positions.length) return null;
              return (
                <Polyline
                  key={`alert-${t.id}`}
                  positions={positions}
                  pathOptions={{ color: "#d946ef", weight: 6, opacity: 0.55, dashArray: "1 8" }}
                  eventHandlers={{ click: () => setSelectedFeature({ kind: "troncon", data: t }) }}
                >
                  <Tooltip sticky>⚠ {libelleTroncon(t.code, t.nom)} ({ETAT_LABELS[t.etat]})</Tooltip>
                </Polyline>
              );
            })}

          {coucheVisible(focus, layers, "chantiers") &&
            chantiersAffiches
              .filter((c) => !c.approximate)
              .map((c) => {
                const positions = geoJsonToLatLngs(c.geometry ?? "");
                if (!positions.length) return null;
                return (
                  <Polyline
                    key={c.id}
                    positions={positions}
                    pathOptions={{
                      color: CHANTIER_COLORS[c.statut],
                      weight: 6,
                      dashArray: c.statut === "TERMINE" ? undefined : "6 6",
                    }}
                    eventHandlers={{ click: () => setSelectedFeature({ kind: "chantier", data: c }) }}
                  >
                    <Tooltip sticky>{c.intitule} — {CHANTIER_STATUT_LABELS[c.statut]}</Tooltip>
                  </Polyline>
                );
              })}

          {/* Situation des routes et travaux : au-dessus des troncons (pane dedie), masquee en mode « un seul element ». */}
          {coucheReseau.actif && !focus && (
            <ReseauNationalLayer sections={sectionsReseauAffichees} selectionId={sectionChoisie?.id} onSelect={choisirSection} />
          )}

          {showAlertes && !focus &&
            alertOuvrages.map((o) => (
              <CircleMarker
                key={`alert-${o.id}`}
                center={[o.lat, o.lon]}
                radius={14}
                pathOptions={{ color: "#d946ef", weight: 3, fillOpacity: 0, opacity: 0.8 }}
                eventHandlers={{ click: () => setSelectedFeature({ kind: "ouvrage", data: o }) }}
              >
                <Tooltip>⚠ {o.nom} — état critique</Tooltip>
              </CircleMarker>
            ))}

          {/* D9 : franchissements OSM en propositions — une couche GeoJSON unique.
              Rouge = aucun ouvrage BDRI a 250 m (a instruire), vert = correspondance. */}
          {/* Voirie locale AVANT les troncons : le reseau AGEROUTE doit rester
              au-dessus, c'est lui qu'on consulte. */}
          {showVoirie && !focus && (
            <VoirieLocaleLayer
              categories={categoriesVoirie}
              onChargement={setEtatVoirie}
              onOuvrirTroncon={ouvrirTronconPromu}
            />
          )}

          {showPontsOsm && !focus && pontsOsm && (
            <FranchissementsLayer
              key="ponts-osm-symboles"
              data={pontsOsm}
              categories={categoriesFranchissement}
              ajoutes={franchissementsAjoutes}
              onCreerOuvrage={creerOuvrageDepuisFranchissement}
            />
          )}

          {/* D9 : mode déplacement d'un ouvrage (mission terrain) */}
          {deplacementOuvrage && (
            <MoveOuvrageLayer ouvrage={deplacementOuvrage} onTerminer={() => setDeplacementOuvrage(null)} />
          )}

          {/* Lot F2 : superposition « constate, non valide » (liseré, pastille, trait de l'etat constate) puis releves de terrain. */}
          {superpositionDessinee && (
            <SuperpositionConstateLayer
              elements={elementsConstates}
              troncons={coucheVisible(focus, layers, "troncons") ? tronconsById : new Map()}
              ouvrages={coucheVisible(focus, layers, "ouvrages") ? new Map(ouvragesAffiches.map((o) => [o.id, o])) : new Map()}
              substituer={substituerConstate}
              onSelectTroncon={(t) => setSelectedFeature({ kind: "troncon", data: t })}
              onSelectOuvrage={(o) => setSelectedFeature({ kind: "ouvrage", data: o })}
            />
          )}
          {relevesActifs && peutReleves && !focus && !captureEnCours && (
            <ReleveTerrainLayer
              fenetreJours={fenetreReleves}
              relance={relanceReleves}
              selectionId={releveSelectionne?.id}
              onEtat={setEtatReleves}
              onSelectionner={selectionnerReleve}
            />
          )}

          {/* Marqueurs ponctuels regroupes (clustering) pour la lisibilite au dezoom */}
          <MarkerClusterGroup chunkedLoading maxClusterRadius={50}>
            {coucheVisible(focus, layers, "chantiers") &&
              chantiersAffiches
                .filter((c) => c.approximate && c.lat != null && c.lon != null)
                .map((c) => (
                  <Marker
                    key={c.id}
                    position={[c.lat as number, c.lon as number]}
                    icon={chantierApproxIcon(CHANTIER_COLORS[c.statut])}
                    eventHandlers={{ click: () => setSelectedFeature({ kind: "chantier", data: c }) }}
                  >
                    <Tooltip>
                      {c.intitule} — {CHANTIER_STATUT_LABELS[c.statut]} (position approx., région {c.region})
                    </Tooltip>
                  </Marker>
                ))}

            {showToponymes && !focus &&
              TOPONYMES.map((t, i) => (
                <CircleMarker
                  key={`topo-${i}`}
                  center={[t.lat, t.lon]}
                  radius={5}
                  pathOptions={{ color: "#fff", weight: 1, fillColor: "#0891b2", fillOpacity: 0.9 }}
                  eventHandlers={{ click: () => setSelectedFeature({ kind: "toponyme", data: t }) }}
                >
                  <Tooltip>{t.nature} — {t.nom}</Tooltip>
                </CircleMarker>
              ))}

            {coucheVisible(focus, layers, "ouvrages") &&
              ouvragesAffiches
                .map((o) => (
                  <Marker
                    key={o.id}
                    position={[o.lat, o.lon]}
                    icon={ouvrageIcon(o.type, etatOuvrageAffiche(o), o.repris)}
                    eventHandlers={{ click: () => setSelectedFeature({ kind: "ouvrage", data: o }) }}
                  >
                    <Tooltip>
                      {TYPE_OUVRAGE_LABEL[o.type] ?? o.type} — {o.nom} ({ETAT_LABELS[o.etat]})
                      <br />
                      {/* Le contour discontinu se voit ; encore faut-il savoir ce
                          qu'il veut dire. Le survol l'ecrit, plutot que d'attendre
                          d'un agent qu'il devine une convention. */}
                      {superpositionDessinee && constatsOuvrages.has(o.id) && phrasesSuperposition(constatsOuvrages.get(o.id)!).map((p) => (
                        <span key={p} className="block font-medium">{p}</span>
                      ))}
                      <span className="text-gray-500">
                        {o.repris
                          ? "repris d'une source externe — à valider sur le terrain"
                          : "position héritée, non vérifiée"}
                      </span>
                    </Tooltip>
                  </Marker>
                ))}

            {coucheVisible(focus, layers, "postes") &&
              postesAffiches
                .map((p) => (
                  <Marker
                    key={p.id}
                    position={[p.lat, p.lon]}
                    icon={posteIcon(p.type)}
                    eventHandlers={{ click: () => setSelectedFeature({ kind: "poste", data: p }) }}
                  >
                    <Tooltip>{p.type === "PESAGE" ? "Pesage" : "Péage"} — {p.nom}</Tooltip>
                  </Marker>
                ))}

            {coucheVisible(focus, layers, "pointsNoirs") &&
              pointsNoirsAffiches
                .map((p) => (
                  <Marker
                    key={p.id}
                    position={[p.lat, p.lon]}
                    icon={pointNoirIcon(p.gravite)}
                    eventHandlers={{ click: () => setSelectedFeature({ kind: "pointNoir", data: p }) }}
                  >
                    <Tooltip>Point noir ({p.gravite.toLowerCase()}) — {p.description}</Tooltip>
                  </Marker>
                ))}
          </MarkerClusterGroup>
        </MapContainer>

        {drawnPoints && (
          <DrawTronconForm
            points={drawnPoints}
            lengthKm={drawLengthKm}
            onClose={() => setDrawnPoints(null)}
            onSaved={() => {
              setDrawnPoints(null);
              setDrawLengthKm(0);
            }}
          />
        )}

      </div>

      {/* DetailPanel hors du stacking context z-0 → s'affiche au-dessus de la toolbar.
          key : remonte le panneau à chaque changement d'objet — sans elle, les
          drafts d'édition (état, statut, avancement) du chantier A survivaient
          à la sélection du chantier B et s'y appliquaient par erreur. */}
      {selectedFeature && (
        <DetailPanel
          key={`${selectedFeature.kind}-${(selectedFeature.data as { id?: string }).id ?? (selectedFeature.data as { nom?: string }).nom ?? ""}`}
          feature={selectedFeature}
          onClose={() => setSelectedFeature(null)}
          onArchive={archiveSelectedFeature}
          canArchive={canDelete(user?.role)}
          canEdit={canWrite(user?.role)}
          onDeplacerOuvrage={(o) => setDeplacementOuvrage(o)}
          onZoomTo={(center) => setFlyTarget(center)}
          afficherDernierReleve={peutReleves && !captureEnCours}
          constatTerrain={
            !superpositionDessinee ? null
              : selectedFeature.kind === "troncon" ? (constatsTroncons.get(selectedFeature.data.id) ?? null)
                : selectedFeature.kind === "ouvrage" ? (constatsOuvrages.get(selectedFeature.data.id) ?? null)
                  : null
          }
        />
      )}

      {sectionChoisie && !captureEnCours && (
        <FicheSectionReseau key={sectionChoisie.id} section={sectionChoisie} onClose={fermerSection} libelleTroncon={codeTroncon} />
      )}

      {releveSelectionne && !captureEnCours && (
        <VoletReleveTerrain
          key={`${releveSelectionne.nature}-${releveSelectionne.id}`}
          releve={releveSelectionne}
          cibles={ciblesDuReleve}
          onClose={() => setReleveSelectionne(null)}
          onVoirTroncon={voirTronconDuReleve}
          onVoirOuvrage={voirOuvrageDuReleve}
        />
      )}
    </div>
  );
}

/** Une mesure du reseau : le libelle au-dessus, le chiffre en grand, l'unite en
 *  retrait. `tabular-nums` pour que deux mesures empilees s'alignent. */
function Mesure({ label, valeur, unite, accent }: {
  label: string; valeur: string; unite: string; accent: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-md bg-gray-50 py-1.5 pl-3 pr-2">
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: accent }} />
      <p className="text-[9.5px] font-semibold uppercase leading-tight tracking-wide text-gray-500">
        {label}
      </p>
      <p className="text-[20px] font-bold leading-none text-navy tabular-nums">
        {valeur}
        <span className="ml-1 text-[12px] font-semibold text-gray-500">{unite}</span>
      </p>
    </div>
  );
}

/** Un compte d'inventaire : registre secondaire, rangee compacte. */
function Compte({ valeur, label }: { valeur: number; label: string }) {
  return (
    <div className="px-1 text-center">
      <p className="text-[15px] font-bold leading-none text-navy tabular-nums">{valeur}</p>
      <p className="mt-0.5 text-[9.5px] leading-tight text-gray-500">{label}</p>
    </div>
  );
}

