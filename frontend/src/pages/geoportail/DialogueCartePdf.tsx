import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../components/ui/dialog";
import { api } from "../../lib/api";
import { lireSections, type FiltresReseau } from "../../lib/reseauNational";
import {
  FORMATS, MODELES, RESOLUTIONS, chargerLogo, composerPage, empriseDepuisVue, lignesDeGeometrie, modele, nomFichierCarte,
  rendreApercu, rendrePdf, resoudreCarte,
  type CleModele, type FormatPage, type ModeCarte, type PlanPage, type Resolution, type TronconFond, type VueEcran,
} from "../../lib/exportCartePdf";
import type { Region } from "../../types";
import type { TronconGeoFeature } from "./types";

/**
 * Dialogue « Carte PDF » du centre d'export (mandat du 14/12/2026, lot 6) : choix du modele, du mode, de la region si le modele
 * l'exige, du titre, du format et de la resolution ; apercu de la page generee (meme plan que le PDF, voir `exportCartePdf.ts`),
 * puis telechargement. Rien n'est envoye au serveur hors des lectures : sections (`/v2/reseau-national/sections`) et fond
 * (`/troncons/geo`, la meme requete que la carte, donc deja en cache le plus souvent).
 *
 * Clavier : dialogue Radix (focus pose a l'ouverture et piege dedans, Echap ferme, le focus revient au bouton « Exporter »).
 */

/** Vue de la carte au moment de l'ouverture : centre [lat, lon], zoom Leaflet et taille du conteneur en pixels. */
export interface VueCarte {
  centre: [number, number];
  zoom: number;
  largeurPx: number;
  hauteurPx: number;
}

const MODES: { cle: ModeCarte; libelle: string; aide: string }[] = [
  { cle: "ACTUELLE", libelle: "Carte actuelle", aide: "La carte telle qu'affichée à l'écran (couches cochées, fond, zoom), mise en page avec légende, échelle et Nord." },
  { cle: "NATIONALE", libelle: "Carte nationale des travaux", aide: "Guinée entière : situation des routes et travaux, avec les filtres de la couche." },
  { cle: "PERSONNALISEE", libelle: "Carte à la demande", aide: "Choisissez le contenu (travaux, tout le réseau, construction, projets…) et, si besoin, une région." },
];

const CHAMP = "w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60";

export function DialogueCartePdf({
  ouvert, onFermer, filtresCourants, vueCarte, captureVue, onFermetureFocus,
}: {
  ouvert: boolean;
  onFermer: () => void;
  /** Filtres de la couche « Situation des routes et travaux » (situations cochees comprises). */
  filtresCourants?: FiltresReseau;
  /** Vue courante, lue a la demande (la page la garde dans une reference). */
  vueCarte?: () => VueCarte | null;
  /** Capture de la carte affichee (mode « carte actuelle »), agrandie `facteur` fois. Null si la capture echoue. */
  captureVue?: (facteur: number) => Promise<VueEcran | null>;
  /** Rend le focus au declencheur a la fermeture. */
  onFermetureFocus?: () => void;
}) {
  const id = useId();
  const [mode, setMode] = useState<ModeCarte>(captureVue ? "ACTUELLE" : "NATIONALE");
  const [cleModele, setCleModele] = useState<CleModele>("GENERALE");
  const [regionId, setRegionId] = useState<number | "">("");
  const [titreSaisi, setTitreSaisi] = useState<string | null>(null);
  const [sousTitreSaisi, setSousTitreSaisi] = useState<string | null>(null);
  const [format, setFormat] = useState<FormatPage>("A4_PAYSAGE");
  const [resolution, setResolution] = useState<Resolution>("NORMALE");
  const [plan, setPlan] = useState<PlanPage | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [genereLe, setGenereLe] = useState<Date | null>(null);
  const [etat, setEtat] = useState<"repos" | "preparation" | "erreur">("repos");

  const regions = useQuery({
    queryKey: ["regions"],
    queryFn: async () => (await api.get<Region[]>("/regions")).data,
    enabled: ouvert,
  });
  // Meme cle et meme requete que la carte : le fond est en general deja en cache.
  const troncons = useQuery({
    queryKey: ["troncons", "geo"],
    queryFn: async () => (await api.get<TronconGeoFeature[]>("/troncons/geo")).data,
    enabled: ouvert,
  });

  const modeleChoisi = modele(cleModele);
  const exigeRegion = mode === "PERSONNALISEE" && modeleChoisi.cle === "REGION";
  const choixRegion = mode === "PERSONNALISEE";
  const region = regionId === "" ? null : (regions.data ?? []).find((r) => r.id === regionId) ?? null;
  const regionsRef = useMemo(() => (regions.data ?? []).map((r) => ({ id: r.id, nom: r.nom })), [regions.data]);

  // La page peut passer un objet neuf a chaque rendu : on compare les filtres par leur contenu.
  const cleFiltres = JSON.stringify(filtresCourants ?? {});
  const filtres = useMemo(() => JSON.parse(cleFiltres) as FiltresReseau, [cleFiltres]);

  const resolue = useMemo(() => {
    const v = mode === "ACTUELLE" ? vueCarte?.() ?? null : null;
    return resoudreCarte({
      mode,
      filtresCourants: filtres,
      empriseVue: v ? empriseDepuisVue(v.centre, v.zoom, v.largeurPx, v.hauteurPx) : null,
      cleModele,
      region: choixRegion ? region : null,
    }, regionsRef);
    // `ouvert` : la vue est relue a chaque ouverture (la carte a pu bouger entre deux, sans rendre la page).
  }, [mode, filtres, vueCarte, cleModele, region, regionsRef, ouvert]);

  const ecran = mode === "ACTUELLE" && !!captureVue;
  const titre = titreSaisi ?? (ecran ? "Réseau routier de la Guinée" : resolue.titre);
  const sousTitre = sousTitreSaisi ?? (ecran ? "Géoportail routier d'AGEROUTE Guinée" : resolue.sousTitre);
  const perimetre = ecran ? "Vue affichée à l'écran au moment de l'export : emprise, zoom et couches cochées." : resolue.perimetre;

  // Tout changement de parametre rend l'apercu caduc : on ne telecharge que ce que l'on a vu. Une preparation en cours est abandonnee
  // (son resultat est ignore a son arrivee).
  const generation = useRef(0);
  useEffect(() => { generation.current += 1; setPlan(null); setApercu(null); setEtat("repos"); }, [mode, cleModele, regionId, titre, sousTitre, format, resolution, cleFiltres, ouvert]);
  // Un nouveau mode ou un nouveau modele propose son propre titre.
  useEffect(() => { setTitreSaisi(null); setSousTitreSaisi(null); }, [mode, cleModele, regionId]);

  const situationsVides = ((mode === "ACTUELLE" && !ecran) || mode === "NATIONALE") && filtres.situation !== undefined && filtres.situation.length === 0;
  const manque = exigeRegion && !region
    ? "Choisissez une région : le modèle « Par région » cadre la carte sur ses sections."
    : situationsVides
      ? "Aucune situation n'est cochée dans la couche : cochez-en une ou choisissez une carte personnalisée."
      : null;

  async function preparer() {
    if (manque) return;
    const g = ++generation.current;
    const aJour = () => g === generation.current;
    setEtat("preparation");
    setPlan(null);
    setApercu(null);
    try {
      if (ecran && captureVue) {
        const [vue, logo] = await Promise.all([captureVue(resolution === "HAUTE" ? 3 : 2), chargerLogo()]);
        if (!aJour()) return;
        if (!vue) { setEtat("erreur"); return; }
        const maintenant = new Date();
        const p = composerPage({
          format, resolution, titre, sousTitre, perimetre, dateReference: null, genereLe: maintenant,
          coloration: "situation", cadrage: { type: "sections" }, sections: [], troncons: [], logo, vueEcran: vue,
        });
        const image = await rendreApercu(p, Math.min(RESOLUTIONS[resolution].pxParMm, 3));
        if (!aJour()) return;
        setPlan(p);
        setGenereLe(maintenant);
        setApercu(image);
        setEtat("repos");
        return;
      }
      const [sections, fond, logo] = await Promise.all([
        lireSections(resolue.filtres, true),
        troncons.data ? Promise.resolve(troncons.data) : troncons.refetch().then((r) => r.data ?? []),
        chargerLogo(),
      ]);
      const tronconsFond: TronconFond[] = fond.flatMap((t) => {
        try {
          const lignes = lignesDeGeometrie(JSON.parse(t.geometry) as GeoJSON.Geometry);
          return lignes.length ? [{ classe: t.classe, lignes }] : [];
        } catch {
          return [];
        }
      });
      if (!aJour()) return;
      const maintenant = new Date();
      const p = composerPage({
        format, resolution, titre, sousTitre, perimetre: resolue.perimetre,
        dateReference: sections[0]?.dateReference ?? null, genereLe: maintenant,
        coloration: resolue.coloration, cadrage: resolue.cadrage, sections, troncons: tronconsFond, logo,
      });
      const image = await rendreApercu(p, Math.min(RESOLUTIONS[resolution].pxParMm, 3));
      if (!aJour()) return;
      setPlan(p);
      setGenereLe(maintenant);
      setApercu(image);
      setEtat("repos");
    } catch {
      if (aJour()) setEtat("erreur");
    }
  }

  function telecharger() {
    if (!plan || !genereLe) return;
    rendrePdf(plan, { titre, format }).save(nomFichierCarte(titre, genereLe));
  }

  return (
    <Dialog open={ouvert} onOpenChange={(o) => { if (!o) onFermer(); }}>
      <DialogContent
        masquerCroix
        surPanneau
        className="max-h-[92vh] max-w-3xl overflow-y-auto"
        onCloseAutoFocus={(e) => { if (onFermetureFocus) { e.preventDefault(); onFermetureFocus(); } }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle className="text-base font-semibold text-navy">Carte PDF mise en page</DialogTitle>
            <DialogDescription className="mt-1 text-xs text-gray-600">
              Logo, titre, date, légende, échelle, Nord, sources et pagination. « Carte actuelle » reprend la carte affichée ; les cartes
              des travaux sont dessinées en vectoriel sur le réseau classé, avec les situations du fichier source (non vérifiées sur le terrain).
            </DialogDescription>
          </div>
          <button type="button" onClick={onFermer} aria-label="Fermer" className="shrink-0 rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-navy/30">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-[minmax(0,17rem)_1fr]">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void preparer(); }}>
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-gray-700">Mode</legend>
              <div className="space-y-1">
                {MODES.map((m) => (
                  <label key={m.cle} className="flex cursor-pointer items-start gap-2 text-sm text-gray-800">
                    <input type="radio" name={`${id}-mode`} value={m.cle} checked={mode === m.cle} onChange={() => setMode(m.cle)} className="mt-1" />
                    <span>{m.libelle}<span className="block text-[11px] text-gray-500">{m.aide}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>

            {mode === "PERSONNALISEE" && (
              <div>
                <label htmlFor={`${id}-modele`} className="block text-xs font-medium text-gray-700">Contenu</label>
                <select id={`${id}-modele`} value={cleModele} onChange={(e) => setCleModele(e.target.value as CleModele)} className={CHAMP}>
                  {MODELES.map((m) => <option key={m.cle} value={m.cle}>{m.libelle}</option>)}
                </select>
              </div>
            )}

            {choixRegion && (
              <div>
                <label htmlFor={`${id}-region`} className="block text-xs font-medium text-gray-700">Région</label>
                <select
                  id={`${id}-region`} value={regionId === "" ? "" : String(regionId)} required={exigeRegion} aria-required={exigeRegion}
                  onChange={(e) => setRegionId(e.target.value ? Number(e.target.value) : "")} className={CHAMP}
                >
                  <option value="">{exigeRegion ? "Choisir une région" : "Toute la Guinée"}</option>
                  {(regions.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
                </select>
              </div>
            )}

            <div>
              <label htmlFor={`${id}-titre`} className="block text-xs font-medium text-gray-700">Titre</label>
              <input id={`${id}-titre`} type="text" value={titre} maxLength={120} onChange={(e) => setTitreSaisi(e.target.value)} className={CHAMP} />
            </div>
            <div>
              <label htmlFor={`${id}-sous-titre`} className="block text-xs font-medium text-gray-700">Sous-titre</label>
              <input id={`${id}-sous-titre`} type="text" value={sousTitre} maxLength={160} onChange={(e) => setSousTitreSaisi(e.target.value)} className={CHAMP} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor={`${id}-format`} className="block text-xs font-medium text-gray-700">Format</label>
                <select id={`${id}-format`} value={format} onChange={(e) => setFormat(e.target.value as FormatPage)} className={CHAMP}>
                  {(Object.keys(FORMATS) as FormatPage[]).map((f) => <option key={f} value={f}>{FORMATS[f].libelle}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${id}-resolution`} className="block text-xs font-medium text-gray-700">Résolution</label>
                <select id={`${id}-resolution`} value={resolution} onChange={(e) => setResolution(e.target.value as Resolution)} className={CHAMP}>
                  {(Object.keys(RESOLUTIONS) as Resolution[]).map((r) => <option key={r} value={r}>{RESOLUTIONS[r].libelle}</option>)}
                </select>
              </div>
            </div>

            <p className="text-[11px] leading-snug text-gray-600">{perimetre}</p>
            {manque && <p role="alert" className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">{manque}</p>}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit" disabled={!!manque || etat === "preparation"}
                className="rounded-lg border border-navy px-3 py-1.5 text-sm font-medium text-navy hover:bg-navy/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {etat === "preparation" ? "Préparation…" : "Aperçu"}
              </button>
              <button
                type="button" onClick={telecharger} disabled={!plan || etat === "preparation"}
                className="rounded-lg bg-navy px-3 py-1.5 text-sm font-medium text-white hover:bg-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Télécharger le PDF
              </button>
            </div>
          </form>

          <div className="flex min-h-[14rem] flex-col items-center justify-center rounded-lg border border-gray-200 bg-gray-50 p-2" aria-live="polite">
            {etat === "erreur" ? (
              <p role="alert" className="text-sm text-red-700">
                {ecran ? "La carte affichée n'a pas pu être capturée. Attendez la fin du chargement de la carte puis réessayez." : "La carte n'a pas pu être préparée (sections ou fond indisponibles). Réessayez."}
              </p>
            ) : etat === "preparation" ? (
              <p className="text-sm text-gray-600">Préparation de la page…</p>
            ) : plan ? (
              <>
                {apercu
                  ? <img src={apercu} alt={`Aperçu de la page : ${titre}`} className="max-h-[60vh] w-auto border border-gray-300 bg-white shadow-sm" />
                  : <p className="text-sm text-gray-600">Aperçu indisponible dans ce navigateur ; le PDF peut être téléchargé.</p>}
                {ecran ? (
                  <p role="status" className="mt-2 text-center text-[11px] text-gray-600">Carte affichée, mise en page.</p>
                ) : (
                <p role="status" className="mt-2 text-center text-[11px] text-gray-600">
                  {plan.sectionsDessinees} section{plan.sectionsDessinees > 1 ? "s" : ""} dessinée{plan.sectionsDessinees > 1 ? "s" : ""}
                  {plan.sectionsSansGeometrie > 0 && `, ${plan.sectionsSansGeometrie} sans tracé (non dessinée${plan.sectionsSansGeometrie > 1 ? "s" : ""})`}.
                  {plan.sectionsDessinees === 0 && " Aucune section ne répond à ce choix : la page ne montre que le fond."}
                </p>
                )}
              </>
            ) : (
              <p className="text-center text-sm text-gray-500">Choisissez les réglages puis « Aperçu ». Le téléchargement suit l'aperçu.</p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
