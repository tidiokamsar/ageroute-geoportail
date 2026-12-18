/**
 * RoadProgress Explorer (Lot 2-3) : la carte au centre, la fiche a cote, la chronologie
 * sous la main -- et une seule experience dont le mode presentation est une mise en scene.
 *
 * CE QUE CETTE PAGE N'EST PAS
 *
 * Ni un gestionnaire de travaux (les chantiers se gerent dans Travaux, les activites se
 * DOCUMENTENT ici comme des constats), ni un outil financier (l'API ne sert AUCUN champ
 * financier, par construction). Les indicateurs du portefeuille mesurent la COUVERTURE
 * DOCUMENTAIRE et le disent.
 *
 * LA MEME DONNEE, LES MEMES DROITS, DEUX MODES
 *
 * Explorer et Presenter partagent l'etat (selection, vue, couches) et les permissions :
 * le plein ecran est un habillage du meme composant (usePleinEcran, comme la carte de
 * l'Aide a la decision), jamais une porte de derobee.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, ScaleControl, TileLayer, Tooltip, ZoomControl, useMap } from "react-leaflet";
import { CalendarDays, Camera, HardHat, Loader2, MapPin, Play, Plus, Save, Search, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePleinEcran } from "../../components/decision/carte/usePleinEcran";
import { FONDS, FOND_PAR_DEFAUT, ZOOM_MAX, type CleFond } from "../../components/decision/carte/fonds";
import { useAuth } from "../../lib/auth";
import { GalerieProjet } from "./GalerieProjet";
import { api } from "../../lib/api";
import type { Region } from "../../types";
import {
  ErreurRoadprogress,
  ajouterScene,
  creerPresentation,
  deciderActivite,
  documenterActivite,
  figerPresentation,
  lireChronologie,
  lireFicheProjet,
  lireGeoProjets,
  lirePortefeuille,
  lirePresentations,
  lireProjets,
  peutPreparer,
  type ChronologieRp,
  type FicheProjetRp,
  type PresentationRp,
} from "../../lib/roadprogressApi";

const CENTRE_GUINEE: [number, number] = [10.4, -11.2];
const ZOOM_INITIAL = 6;
const CREDIT_DONNEES = "AGEROUTE — Console BDRI";

/** Recentre la carte quand la selection change -- jamais au premier rendu (on garde la vue nationale). */
function Recentrer({ cle, centre }: { cle: string | null; centre: [number, number] | null }) {
  const map = useMap();
  const premiere = useRef(true);
  useEffect(() => {
    if (premiere.current) {
      premiere.current = false;
      return;
    }
    if (centre) map.setView(centre, Math.max(map.getZoom(), 9), { animate: true });
  }, [cle, centre, map]);
  return null;
}

const STATUT_ACTIVITE_COULEUR: Record<string, string> = {
  A_VALIDER: "bg-amber-100 text-amber-900 border-amber-300",
  VALIDE: "bg-emerald-100 text-emerald-900 border-emerald-300",
  REJETE: "bg-red-100 text-red-900 border-red-300",
  A_CORRIGER: "bg-orange-100 text-orange-900 border-orange-300",
};

const STATUT_ACTIVITE_LIBELLE: Record<string, string> = {
  A_VALIDER: "À valider",
  VALIDE: "Validé",
  REJETE: "Rejeté",
  A_CORRIGER: "À corriger",
};

function BadgeActivite({ statut }: { statut: string }) {
  return (
    <span className={`inline-block rounded border px-1.5 py-0.5 text-xs font-medium ${STATUT_ACTIVITE_COULEUR[statut] ?? "bg-gray-100 text-gray-900 border-gray-300"}`}>
      {STATUT_ACTIVITE_LIBELLE[statut] ?? statut}
    </span>
  );
}

const dateFr = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("fr-FR") : null);

/** Un evenement de chronologie : date METIER, et les sans-date visibles, jamais ranges au hasard. */
function LigneEvenement({ e }: { e: ChronologieRp["evenements"][number] }) {
  const icone =
    e.type === "ACTIVITE" ? <HardHat className="h-4 w-4 shrink-0 text-navy" aria-hidden="true" />
    : e.type === "PHOTO" || e.type === "PHOTO_OT" ? <Camera className="h-4 w-4 shrink-0 text-navy" aria-hidden="true" />
    : e.type === "MISSION" ? <MapPin className="h-4 w-4 shrink-0 text-navy" aria-hidden="true" />
    : <CalendarDays className="h-4 w-4 shrink-0 text-navy" aria-hidden="true" />;
  const quand = dateFr(e.date) ?? "sans date";
  let quoi = "";
  if (e.type === "ACTIVITE") quoi = e.activite;
  else if (e.type === "OBSERVATION") quoi = `Observation ${e.nature} (${e.statut})`;
  else if (e.type === "PHOTO") quoi = "Photo d'observation";
  else if (e.type === "PHOTO_OT") quoi = `Photo d'ordre de travaux (${e.prise})`;
  else if (e.type === "TRANSITION_OT") quoi = `Ordre de travaux : ${e.action}${e.vers ? ` → ${e.vers}` : ""}`;
  else if (e.type === "MISSION") quoi = e.intitule ? `Mission ${e.code} — ${e.intitule}` : `Mission ${e.code}`;
  return (
    <li className="flex items-start gap-2 py-1.5 text-sm">
      {icone}
      <div className="min-w-0">
        <span className="font-medium text-gray-900">{quoi}</span>{" "}
        <span className="text-gray-600">· {quand}</span>
        {e.type === "ACTIVITE" && "statutValidation" in e && e.statutValidation && (
          <span className="ml-1"><BadgeActivite statut={e.statutValidation} /></span>
        )}
      </div>
    </li>
  );
}

export function ExplorerPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [recherche, setRecherche] = useState("");
  const [regionId, setRegionId] = useState<number | null>(null);
  const [projetId, setProjetId] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<"fiche" | "chronologie" | "galerie">("fiche");
  const [fond, setFond] = useState<CleFond>(FOND_PAR_DEFAUT);
  const [messageRefus, setMessageRefus] = useState<string | null>(null);

  const racine = useRef<HTMLDivElement>(null);
  const boutonPleinEcran = useRef<HTMLButtonElement>(null);
  const { pleinEcran, basculer: basculerPleinEcran } = usePleinEcran(racine, boutonPleinEcran);

  const portefeuille = useQuery({ queryKey: ["roadprogress", "portefeuille"], queryFn: lirePortefeuille, staleTime: 60_000 });
  const regions = useQuery({ queryKey: ["regions"], queryFn: async () => (await api.get<Region[]>("/regions")).data, staleTime: 10 * 60_000 });
  const projets = useQuery({
    queryKey: ["roadprogress", "projets", regionId ?? null],
    queryFn: () => lireProjets({ regionId: regionId ?? undefined, limite: 200 }),
    staleTime: 30_000,
  });
  const fiche = useQuery({
    queryKey: ["roadprogress", "fiche", projetId],
    queryFn: () => lireFicheProjet(projetId!),
    enabled: projetId !== null,
  });
  const chronologie = useQuery({
    queryKey: ["roadprogress", "chronologie", projetId],
    queryFn: () => lireChronologie(projetId!),
    enabled: projetId !== null && onglet === "chronologie",
  });
  const traces = useQuery({ queryKey: ["roadprogress", "traces"], queryFn: lireGeoProjets, staleTime: 5 * 60_000 });
  const presentations = useQuery({ queryKey: ["roadprogress", "presentations"], queryFn: lirePresentations, staleTime: 30_000 });

  // Le fond de carte ne charge que des tuiles autorisees par nginx (aucun fournisseur ajoute).
  const f = FONDS[fond];

  const projetsFiltres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return (projets.data?.projets ?? []).filter((p) => {
      if (regionId !== null && p.regionId !== regionId) return false;
      if (q && !p.intitule.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projets.data, recherche, regionId]);

  const traceSelectionnee = useMemo(() => {
    const fc = traces.data;
    if (!fc || !projetId) return null;
    return fc.features.find((x) => x.properties && (x.properties as { id?: string }).id === projetId) ?? null;
  }, [traces.data, projetId]);

  // Le tracé sélectionné cadrent la carte ; sans tracé, on reste où l'on est (le
  // chantier sans géométrie ne provoque pas un saut national).
  useEffect(() => {
    if (traceSelectionnee && fiche.data) setOnglet("fiche");
  }, [traceSelectionnee, fiche.data]);

  const mutationActivite = useMutation<unknown, Error, { catalogueCode: string; sectionId?: string; source: string }>({
    mutationFn: (corps: { catalogueCode: string; sectionId?: string; source: string }) =>
      projetId ? documenterActivite(projetId, corps) : Promise.reject(new Error("aucun projet")),
    onSuccess: () => {
      setMessageRefus(null);
      queryClient.invalidateQueries({ queryKey: ["roadprogress", "fiche", projetId] });
      queryClient.invalidateQueries({ queryKey: ["roadprogress", "portefeuille"] });
    },
    onError: (e) => {
      setMessageRefus(e instanceof ErreurRoadprogress ? e.message : "L'activité n'a pas été enregistrée.");
    },
  });

  const mutationDecision = useMutation({
    mutationFn: ({ id, decision, commentaire }: { id: string; decision: "VALIDE" | "A_CORRIGER"; commentaire?: string }) =>
      deciderActivite(id, { decision, commentaire }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["roadprogress", "fiche", projetId] }),
    onError: (e) => setMessageRefus(e instanceof ErreurRoadprogress ? e.message : "La décision a été refusée."),
  });

  const mutationCreerScene = useMutation<unknown, Error, { presentationId: string; titre: string }>({
    mutationFn: async ({ presentationId, titre }: { presentationId: string; titre: string }) => {
      const map = racine.current?.querySelector(".leaflet-container") as { _leaflet_pos?: unknown } | null;
      // La vue courante est relue depuis l'instance Leaflet posee par MapContainer : le
      // centre et le zoom de L'UTILISATEUR, pas une constante.
      const inst = (racine.current as unknown as { __carteRp?: { centre: [number, number]; zoom: number } }).__carteRp;
      const centre: [number, number] = inst?.centre ?? CENTRE_GUINEE;
      const zoom = inst?.zoom ?? ZOOM_INITIAL;
      void map;
      return ajouterScene(presentationId, {
        titre,
        vue: {
          centre,
          zoom,
          couches: { chantiers: true, sections: true, activites: true },
          selection: projetId ? { type: "chantier", id: projetId } : null,
        },
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["roadprogress", "presentations"] }),
  });

  const mutationCreerPresentation = useMutation<unknown, Error, string>({
    mutationFn: (titre: string) => creerPresentation({ titre, chantierId: projetId ?? undefined }),
    onSuccess: (p) => {
      queryClient.invalidateQueries({ queryKey: ["roadprogress", "presentations"] });
      const id = (p as { id?: string }).id;
      if (id) mutationCreerScene.mutate({ presentationId: id, titre: "Vue courante" });
    },
  });

  const figer = useMutation({
    mutationFn: (id: string) => figerPresentation(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["roadprogress", "presentations"] }),
    onError: (e) => setMessageRefus(e instanceof ErreurRoadprogress ? e.message : "Le figage a été refusé."),
  });

  // Expose la vue courante pour l'enregistrement de scene : le composant CapteVue ci-dessous l'ecrit.
  const surVueCarte = useCallback((centre: [number, number], zoom: number) => {
    (racine.current as unknown as { __carteRp?: { centre: [number, number]; zoom: number } }).__carteRp = { centre, zoom };
  }, []);

  if (portefeuille.isError || projets.isError) {
    return (
      <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
        Le visualiseur n'a pas pu lire les projets. Rechargez la page ou reconnectez-vous.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Bandeau d'indicateurs : chaque chiffre porte sa methode (title), et l'avertissement
          dit ce qu'ils NE sont pas -- couverture documentaire, pas avancement. */}
      <section aria-label="Portefeuille" className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7" data-testid="portefeuille">
        {portefeuille.isPending ? (
          <p className="col-span-full flex items-center gap-2 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Lecture du portefeuille…</p>
        ) : (
          <>
            {(Object.entries(portefeuille.data?.indicateurs ?? {}) as [string, number][]).map(([cle, valeur]) => (
              <div key={cle} className="rounded-md border border-gray-300 bg-white px-3 py-2" title={portefeuille.data?.methodes[cle] ?? ""}>
                <p className="text-lg font-semibold text-navy">{valeur}</p>
                <p className="text-xs text-gray-600">{cle.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}</p>
              </div>
            ))}
            <p role="note" data-testid="avertissement-avancement" className="col-span-full text-xs text-gray-600">
              {portefeuille.data?.avertissement}
            </p>
          </>
        )}
      </section>

      <div ref={racine} className={pleinEcran ? "fixed inset-0 z-modale bg-white p-2" : "grid gap-3 lg:grid-cols-[20rem_1fr_24rem]"}>
        {/* Liste des projets */}
        {!pleinEcran && (
          <section aria-label="Projets" className="rounded-md border border-gray-300 bg-white p-2">
            <label className="block">
              <span className="sr-only">Rechercher un projet</span>
              <div className="flex items-center gap-1 rounded border border-gray-300 px-2">
                <Search className="h-4 w-4 text-gray-500" aria-hidden="true" />
                <input
                  type="search"
                  value={recherche}
                  onChange={(e) => setRecherche(e.target.value)}
                  placeholder="Rechercher un projet…"
                  className="w-full py-1.5 text-sm outline-none"
                  data-testid="recherche-projet"
                />
              </div>
            </label>
            <select
              value={regionId ?? ""}
              onChange={(e) => setRegionId(e.target.value ? Number(e.target.value) : null)}
              className="mt-2 w-full rounded border border-gray-300 px-2 py-1.5 text-sm"
              aria-label="Filtrer par région"
            >
              <option value="">Toutes les régions</option>
              {(regions.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.nom}</option>
              ))}
            </select>
            <ul className="mt-2 max-h-[70vh] space-y-1 overflow-auto" data-testid="liste-projets">
              {projetsFiltres.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => { setProjetId(p.id); setOnglet("fiche"); }}
                    aria-current={p.id === projetId}
                    className={`w-full rounded px-2 py-1.5 text-left text-sm ${p.id === projetId ? "bg-navy text-white" : "hover:bg-gray-100"}`}
                  >
                    <span className="block truncate font-medium">{p.intitule}</span>
                    <span className={`block text-xs ${p.id === projetId ? "text-white/80" : "text-gray-600"}`}>
                      {p.statut} · {p.avancementPct} % déclarés{p.cartographie ? " · tracé" : ""}
                    </span>
                  </button>
                </li>
              ))}
              {projetsFiltres.length === 0 && <li className="px-2 py-1 text-sm text-gray-600">Aucun projet.</li>}
            </ul>
          </section>
        )}

        {/* La carte dominante */}
        <section aria-label="Carte des projets" className="relative min-h-[28rem] overflow-hidden rounded-md border border-gray-300">
          <MapContainer center={CENTRE_GUINEE} zoom={ZOOM_INITIAL} maxZoom={ZOOM_MAX} zoomControl={false} style={{ height: "100%", width: "100%" }}>
            <ZoomControl position="bottomleft" />
            <ScaleControl position="bottomleft" imperial={false} />
            <TileLayer key={fond} attribution={`${f.attribution} · ${CREDIT_DONNEES}`} url={f.url} maxZoom={ZOOM_MAX} maxNativeZoom={f.maxNativeZoom} />
            <CapteVue onVue={surVueCarte} />
            <Recentrer cle={projetId} centre={traceSelectionnee ? centreDe(traceSelectionnee) : null} />
            {traces.data && traces.data.features.length > 0 && (
              <GeoJSON
                key={`traces-${fond}`}
                data={traces.data}
                style={(ft) => ({
                  color: ft?.properties && (ft.properties as { id?: string }).id === projetId ? "#b45309" : "#1e3a8a",
                  weight: ft?.properties && (ft.properties as { id?: string }).id === projetId ? 5 : 3,
                  opacity: 0.85,
                })}
              >
                <Tooltip>Chantier géoréférencé</Tooltip>
              </GeoJSON>
            )}
          </MapContainer>
          <div className="pointer-events-none absolute right-2 top-2 flex gap-1">
            <div className="pointer-events-auto flex overflow-hidden rounded-md border border-gray-300 bg-white text-sm shadow-md">
              {(Object.keys(FONDS) as CleFond[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFond(c)}
                  aria-pressed={fond === c}
                  className={`px-2 py-1 ${fond === c ? "bg-navy text-white" : "hover:bg-gray-100"}`}
                >
                  {FONDS[c].label}
                </button>
              ))}
            </div>
            <button
              ref={boutonPleinEcran}
              type="button"
              onClick={basculerPleinEcran}
              aria-pressed={pleinEcran}
              title={pleinEcran ? "Quitter le plein écran" : "Plein écran"}
              className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-md border border-gray-300 bg-white text-navy shadow-md hover:bg-gray-50"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {messageRefus && (
            <div role="alert" className="absolute left-2 top-2 max-w-sm rounded border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="refus-activite">
              <span className="block">{messageRefus}</span>
              <button type="button" onClick={() => setMessageRefus(null)} className="mt-1 underline"><X className="inline h-3 w-3" aria-hidden="true" /> Fermer</button>
            </div>
          )}
        </section>

        {/* Fiche latérale : consultation, jamais un second formulaire de gestion */}
        {!pleinEcran && (
          <section aria-label="Détail du projet" className="max-h-[80vh] overflow-auto rounded-md border border-gray-300 bg-white p-3" data-testid="fiche-projet">
            {!projetId || !fiche.data ? (
              <p className="text-sm text-gray-600">Sélectionnez un projet pour consulter ses sections, activités et relevés.</p>
            ) : (
              <div className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-navy">{fiche.data.projet.intitule}</h2>
                  <p className="text-xs text-gray-600">
                    {fiche.data.projet.region.nom} · {fiche.data.projet.statut} · avancement déclaré {fiche.data.projet.avancementPct} %
                  </p>
                  {(fiche.data.projet.pkDebut !== null || fiche.data.projet.pkFin !== null) && (
                    <p className="text-xs text-gray-600">PK {fiche.data.projet.pkDebut ?? "?"} → {fiche.data.projet.pkFin ?? "?"}</p>
                  )}
                </div>

                <div role="tablist" className="flex gap-1 text-sm">
                  {(["fiche", "chronologie", "galerie"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={onglet === t}
                      onClick={() => setOnglet(t)}
                      className={`rounded px-2 py-1 ${onglet === t ? "bg-navy text-white" : "border border-gray-300 hover:bg-gray-100"}`}
                    >
                      {t === "fiche" ? "Fiche" : t === "chronologie" ? "Chronologie" : "Galerie"}
                    </button>
                  ))}
                </div>

                {onglet === "fiche" ? (
                  <FicheProjet
                    fiche={fiche.data}
                    peutDocumenter={user?.role === "ADMIN" || user?.role === "GESTIONNAIRE" || user?.role === "INSPECTEUR"}
                    peutValider={user?.role === "ADMIN" || user?.role === "GESTIONNAIRE"}
                    surDocumenter={(corps) => mutationActivite.mutate(corps)}
                    surDecider={(d) => mutationDecision.mutate(d)}
                  />
                ) : onglet === "chronologie" ? (
                  <Chronologie
                    requete={chronologie}
                    onRafraichir={() => queryClient.invalidateQueries({ queryKey: ["roadprogress", "chronologie", projetId] })}
                  />
                ) : (
                  <GalerieProjet projetId={projetId} />
                )}

                {peutPreparer(user?.role) && (
                  <Presentations
                    presentations={presentations.data?.presentations ?? []}
                    surScene={(id, titre) => mutationCreerScene.mutate({ presentationId: id, titre })}
                    surCreer={() => mutationCreerPresentation.mutate(`Présentation — ${fiche.data.projet.intitule}`)}
                    surFiger={(id) => figer.mutate(id)}
                    projetId={projetId}
                  />
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

/** Extrait le centre d'une feature LineString pour le recentrage. */
function centreDe(ft: GeoJSON.Feature): [number, number] | null {
  const g = ft.geometry as GeoJSON.LineString | null;
  if (!g || !g.coordinates || g.coordinates.length === 0) return null;
  const prem = g.coordinates[0] as [number, number];
  return [prem[1], prem[0]];
}

/** Ecrit la vue courante dans le ref racine : la scene enregistree est CELLE DE L'UTILISATEUR. */
function CapteVue({ onVue }: { onVue: (centre: [number, number], zoom: number) => void }) {
  const map = useMap();
  useEffect(() => {
    const dire = () => onVue([map.getCenter().lat, map.getCenter().lng], map.getZoom());
    dire();
    map.on("moveend zoomend", dire);
    return () => { map.off("moveend zoomend", dire); };
  }, [map, onVue]);
  return null;
}

function FicheProjet({
  fiche,
  peutDocumenter,
  peutValider,
  surDocumenter,
  surDecider,
}: {
  fiche: FicheProjetRp;
  peutDocumenter: boolean;
  peutValider: boolean;
  surDocumenter: (corps: { catalogueCode: string; sectionId?: string; source: string }) => void;
  surDecider: (d: { id: string; decision: "VALIDE" | "A_CORRIGER"; commentaire?: string }) => void;
}) {
  const [code, setCode] = useState("TERRASSEMENT");
  const [sectionId, setSectionId] = useState<string | undefined>(undefined);
  return (
    <div className="space-y-3 text-sm">
      <div>
        <h3 className="font-medium text-gray-900">Sections ({fiche.sections.length})</h3>
        {fiche.sections.length === 0 ? (
          <p className="text-xs text-gray-600">Aucune section enregistrée — voir la page Chantiers.</p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-xs text-gray-700" data-testid="sections">
            {fiche.sections.map((s) => (
              <li key={s.id}>
                {s.troncon.nom}
                {s.portion ? ` · portion ${s.portion.debutM}–${s.portion.finM} m` : s.debutM !== null ? ` · ${s.debutM}–${s.finM} m` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="font-medium text-gray-900">Activités documentées ({fiche.activites.length})</h3>
        {fiche.activites.length === 0 ? (
          <p className="text-xs text-gray-600">Aucune activité documentée sur ce chantier.</p>
        ) : (
          <ul className="mt-1 space-y-1" data-testid="activites">
            {fiche.activites.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-1 text-xs text-gray-700">
                <span className="font-medium text-gray-900">{a.catalogue.libelle}</span>
                <BadgeActivite statut={a.statutValidation} />
                <span className="text-gray-600">· {dateFr(a.debutLe) ?? "?"} → {dateFr(a.finLe) ?? "?"} · {a.source}</span>
                {peutValider && a.statutValidation === "A_VALIDER" && (
                  <span className="ml-auto flex gap-1">
                    <button type="button" onClick={() => surDecider({ id: a.id, decision: "VALIDE" })} className="rounded border border-emerald-600 px-1.5 py-0.5 text-emerald-800 hover:bg-emerald-50">Valider</button>
                    <button type="button" onClick={() => { const c = window.prompt("Que faut-il reprendre ?"); if (c) surDecider({ id: a.id, decision: "A_CORRIGER", commentaire: c }); }} className="rounded border border-orange-500 px-1.5 py-0.5 text-orange-800 hover:bg-orange-50">Corriger</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="font-medium text-gray-900">Relevés et médias (dans votre périmètre)</h3>
        <p className="text-xs text-gray-600" data-testid="comptages">
          {fiche.comptages.missions !== null
            ? `${fiche.comptages.missions} mission(s)`
            : "missions hors de vos modules"}
          {" · "}
          {Object.values(fiche.comptages.observations).reduce((a, b) => a + b, 0)} observation(s) · {fiche.comptages.mediasObservation} photo(s) d'observations
          {fiche.comptages.photosOrdresTravaux !== null ? ` · ${fiche.comptages.photosOrdresTravaux} photo(s) d'ordres de travaux` : " · photos d'OT hors de vos modules"}
        </p>
      </div>

      {peutDocumenter && (
        <form
          className="flex flex-wrap items-end gap-2 border-t border-gray-200 pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            surDocumenter({ catalogueCode: code, sectionId, source: "saisie_console" });
          }}
          data-testid="form-activite"
        >
          <label className="text-xs">
            <span className="block text-gray-700">Type d'activité</span>
            <select value={code} onChange={(e) => setCode(e.target.value)} className="mt-0.5 rounded border border-gray-300 px-2 py-1">
              {["DEBROUSSAILLAGE", "DECAPAGE", "TERRASSEMENT", "REMBLAI", "COUCHE_FORME", "FONDATION", "COUCHE_BASE", "IMPREGNATION", "REVETEMENT", "ASSAINISSEMENT", "SIGNALISATION", "EQUIPEMENTS"].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="block text-gray-700">Section (facultative)</span>
            <select value={sectionId ?? ""} onChange={(e) => setSectionId(e.target.value || undefined)} className="mt-0.5 rounded border border-gray-300 px-2 py-1">
              <option value="">Emprise principale</option>
              {fiche.sections.map((s) => (
                <option key={s.id} value={s.id}>{s.troncon.nom}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="flex items-center gap-1 rounded-md bg-navy px-2 py-1.5 text-xs font-medium text-white hover:bg-navy/90">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Documenter
          </button>
        </form>
      )}
    </div>
  );
}

function Chronologie({ requete, onRafraichir }: { requete: { isPending: boolean; data?: ChronologieRp }; onRafraichir: () => void }) {
  if (requete.isPending) {
    return <p className="flex items-center gap-2 text-sm text-gray-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Lecture des événements…</p>;
  }
  const c = requete.data;
  if (!c) return null;
  const sansDate = Object.values(c.sansDate).reduce((a, b) => a + b, 0);
  return (
    <div className="text-sm" data-testid="chronologie">
      <p className="mb-1 text-xs text-gray-600">{c.note}</p>
      <ul className="divide-y divide-gray-100">
        {c.evenements.map((e, i) => <LigneEvenement key={i} e={e} />)}
      </ul>
      {sansDate > 0 && (
        <p className="mt-1 text-xs text-gray-600">
          {sansDate} événement(s) sans date documentée : comptés ci-dessous, jamais glissés dans la frise.
        </p>
      )}
      <button type="button" onClick={onRafraichir} className="mt-2 rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50">Rafraîchir</button>
    </div>
  );
}

function Presentations({
  presentations,
  projetId,
  surScene,
  surCreer,
  surFiger,
}: {
  presentations: PresentationRp[];
  projetId: string;
  surScene: (id: string, titre: string) => void;
  surCreer: () => void;
  surFiger: (id: string) => void;
}) {
  return (
    <div className="border-t border-gray-200 pt-2 text-sm" data-testid="presentations">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-gray-900">Présentations</h3>
        <div className="flex gap-1">
          <button type="button" onClick={surCreer} className="flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50" title="Créer une présentation ancrée sur ce projet et y enregistrer la vue courante comme première scène">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Nouvelle + scène courante
          </button>
        </div>
      </div>
      {presentations.length === 0 ? (
        <p className="mt-1 text-xs text-gray-600">Aucune présentation. « Nouvelle + scène courante » enregistre exactement ce que vous voyez.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-xs" data-testid="liste-presentations">
          {presentations.map((p) => (
            <li key={p.id} className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-gray-900">{p.titre}</span>
              <button type="button" onClick={() => surScene(p.id, "Vue courante")} className="rounded border border-gray-300 px-1.5 py-0.5 hover:bg-gray-50" title="Ajouter la vue courante comme scène">
                <Save className="inline h-3 w-3" aria-hidden="true" /> Scène
              </button>
              <button type="button" onClick={() => surFiger(p.id)} className="rounded border border-gray-300 px-1.5 py-0.5 hover:bg-gray-50">Figer</button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] text-gray-500">Projet ancré : {projetId ? "oui" : "national"}. Les versions figées sont reproductibles.</p>
    </div>
  );
}
