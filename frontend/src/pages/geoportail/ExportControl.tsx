import { useEffect, useId, useRef, useState } from "react";
import html2canvas from "html2canvas";
import type { EntreeLegendeVue, VueEcran } from "../../lib/exportCartePdf";
import { telechargerExport, type FiltresReseau } from "../../lib/reseauNational";
import { toast } from "../../lib/toast";
import { DialogueCartePdf, type VueCarte } from "./DialogueCartePdf";

/**
 * Centre d'export de la carte (mandat du 14/12/2026, lots 6 a 8). Le bouton « Exporter » ouvre un panneau en deux groupes :
 *
 *   1. La carte : PDF mis en page (dialogue : carte actuelle telle qu'affichee, carte nationale des travaux ou modele), image PNG ou
 *      JPEG de la carte seule. Les captures ne prennent que la carte (ni le volet ni les boutons). Un fichier exporte circule hors de
 *      l'application : `avantCapture` laisse la page masquer ce qui ne doit pas y figurer (les constats de terrain non valides),
 *      `apresCapture` le restaure, que la capture reussisse ou non.
 *   2. Donnees du reseau routier national : inventaire Excel, CSV et GeoJSON produits par le serveur avec les filtres de la couche
 *      « Situation des routes et travaux » (`filtresReseau`, situations cochees comprises).
 *
 * Panneau deroulant, pas un menu ARIA : ses entrees restent des boutons. Clavier : Bas ouvre et place le focus sur la premiere
 * entree, Haut et Bas se deplacent, Echap ferme et rend le focus au bouton, un clic au dehors ferme.
 */
export function ExportControl({ targetRef, avantCapture, apresCapture, filtresReseau, vueCarte, legendeVue }: {
  targetRef: React.RefObject<HTMLElement>;
  avantCapture?: () => void | Promise<void>;
  apresCapture?: () => void;
  /** Filtres de la couche du reseau national a appliquer aux exports serveur et a la carte PDF (modes « actuelle » et « nationale »). */
  filtresReseau?: FiltresReseau;
  /** Vue courante de la carte, lue a la demande, pour le mode « carte actuelle » de la carte PDF. */
  vueCarte?: () => VueCarte | null;
  /** Legende de ce que montre la carte (couches cochees), pour la carte PDF « actuelle ». */
  legendeVue?: () => EntreeLegendeVue[];
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialogue, setDialogue] = useState(false);
  const idPanneau = useId();
  const racine = useRef<HTMLDivElement>(null);
  const declencheur = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const dehors = (e: MouseEvent) => { if (racine.current && !racine.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", dehors);
    return () => document.removeEventListener("mousedown", dehors);
  }, [open]);

  const entrees = () => Array.from(panneau.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
  const fermer = (rendreFocus = true) => { setOpen(false); if (rendreFocus) declencheur.current?.focus(); };

  /** La carte seule (conteneur Leaflet sans ses boutons), agrandie `facteur` fois pour la nettete. */
  async function capture(facteur = 2): Promise<HTMLCanvasElement | null> {
    const carte = targetRef.current?.querySelector<HTMLElement>(".leaflet-container") ?? targetRef.current;
    if (!carte) return null;
    setBusy(true);
    try {
      await avantCapture?.();
      return await capturerCarte(carte, facteur);
    } catch {
      return null;
    } finally {
      apresCapture?.();
      setBusy(false);
    }
  }

  async function exportImage(type: "png" | "jpeg") {
    const canvas = await capture(2);
    if (!canvas) { toast.error("La carte n'a pas pu être capturée. Attendez la fin du chargement puis réessayez."); return; }
    const a = document.createElement("a");
    a.href = type === "png" ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.92);
    a.download = `carte-bdri-${new Date().toISOString().slice(0, 10)}.${type === "png" ? "png" : "jpg"}`;
    a.click();
    setOpen(false);
  }

  /** Pour la carte PDF « actuelle » : image de la carte, vue (zoom, latitude) et legende des couches affichees. */
  async function captureVue(facteur: number): Promise<VueEcran | null> {
    const v = vueCarte?.();
    const conteneur = targetRef.current?.querySelector<HTMLElement>(".leaflet-container");
    if (!v || !conteneur) return null;
    const canvas = await capture(facteur);
    if (!canvas) return null;
    const attribution = (conteneur.querySelector(".leaflet-control-attribution")?.textContent ?? "").replace(/^\s*Leaflet\s*\|\s*/, "").trim();
    return {
      dataUrl: canvas.toDataURL("image/jpeg", 0.9),
      largeurPx: conteneur.clientWidth, hauteurPx: conteneur.clientHeight,
      zoom: v.zoom, latCentre: v.centre[0],
      legende: legendeVue?.() ?? [],
      attribution: attribution || "OpenStreetMap",
    };
  }

  async function exportServeur(format: "xlsx" | "csv" | "geojson") {
    setBusy(true);
    try {
      await telechargerExport(format, filtresReseau ?? {});
      setOpen(false);
    } catch {
      toast.error("L'export n'a pas pu être produit. Réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  }

  // Aucune situation cochee : la carte n'en montre aucune, un export « sans filtre » donnerait pourtant tout le reseau.
  const aucuneSituation = filtresReseau?.situation !== undefined && filtresReseau.situation.length === 0;

  const auClavier = (e: React.KeyboardEvent) => {
    const liste = entrees();
    const i = liste.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") { e.stopPropagation(); fermer(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); liste[(i + 1) % liste.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); liste[(i - 1 + liste.length) % liste.length]?.focus(); }
  };

  useEffect(() => { if (open) entrees()[0]?.focus(); }, [open]);

  const ENTREE = "block w-full px-3 py-2 text-left text-sm hover:bg-gray-50 focus:bg-gray-50 focus:outline-none disabled:cursor-not-allowed disabled:text-gray-400";
  const TITRE_GROUPE = "px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500";

  return (
    <div ref={racine} className="relative">
      <button
        ref={declencheur}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } else if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}
        className="flex h-9 items-center px-2.5 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        aria-expanded={open}
        aria-controls={open ? idPanneau : undefined}
        title="Exporter : capture de la vue, carte PDF, inventaire Excel, CSV ou GeoJSON"
        disabled={busy}
      >
        {busy ? "Export..." : "Exporter ▾"}
      </button>
      {open && !busy && (
        <div
          id={idPanneau} ref={panneau} onKeyDown={auClavier}
          className="absolute right-0 z-30 mt-1 w-64 overflow-hidden rounded-lg border border-gray-100 bg-white pb-1 shadow-lg"
        >
          <div role="group" aria-labelledby={`${idPanneau}-capture`}>
            <p id={`${idPanneau}-capture`} className={TITRE_GROUPE}>La carte</p>
            <button type="button" onClick={() => { setOpen(false); setDialogue(true); }} className={ENTREE}>
              Carte PDF mise en page…
              <span className="block text-[11px] text-gray-500">Titre, légende, échelle, Nord ; A4 ou A3</span>
            </button>
            <button type="button" onClick={() => { void exportImage("png"); }} className={ENTREE}>Image de la carte (PNG)</button>
            <button type="button" onClick={() => { void exportImage("jpeg"); }} className={ENTREE}>Image de la carte (JPEG)</button>
          </div>
          <div role="group" aria-labelledby={`${idPanneau}-reseau`} className="border-t border-gray-100">
            <p id={`${idPanneau}-reseau`} className={TITRE_GROUPE}>Données du réseau routier national</p>
            <button type="button" disabled={aucuneSituation} onClick={() => { void exportServeur("xlsx"); }} className={ENTREE}>Inventaire Excel</button>
            <button type="button" disabled={aucuneSituation} onClick={() => { void exportServeur("csv"); }} className={ENTREE}>CSV</button>
            <button type="button" disabled={aucuneSituation} onClick={() => { void exportServeur("geojson"); }} className={ENTREE}>GeoJSON</button>
            <p className="px-3 pt-1 text-[11px] leading-snug text-gray-500">
              {aucuneSituation ? "Aucune situation cochée dans la couche : rien à exporter." : "Avec les filtres de la couche « Situation des routes et travaux »."}
            </p>
          </div>
        </div>
      )}
      <DialogueCartePdf
        ouvert={dialogue}
        onFermer={() => setDialogue(false)}
        filtresCourants={filtresReseau}
        vueCarte={vueCarte}
        captureVue={captureVue}
        onFermetureFocus={() => declencheur.current?.focus()}
      />
    </div>
  );
}

const PANNEAUX_DESSUS = ["leaflet-marker-pane", "leaflet-shadow-pane", "leaflet-tooltip-pane", "leaflet-popup-pane"];
const aClasse = (el: Element, classes: string[]) => classes.some((c) => el.classList?.contains(c));

/**
 * Image de la carte telle qu'affichee, en trois couches superposees dans l'ordre de Leaflet :
 *   1. le fond (tuiles) par html2canvas ;
 *   2. les traces vectoriels (SVG de Leaflet) dessines ici a leur position exacte a l'ecran : html2canvas les decalait (Leaflet les
 *      place par `translate3d`, qu'il ne suit pas pour un SVG) ;
 *   3. les marqueurs, regroupements et etiquettes, par html2canvas sur fond transparent.
 * Les boutons de la carte (zoom, attribution) n'y figurent pas.
 */
export async function capturerCarte(carte: HTMLElement, facteur: number): Promise<HTMLCanvasElement> {
  const controles = (el: Element) => el.classList?.contains("leaflet-control-container") ?? false;
  const traces = (el: Element) => el.tagName?.toLowerCase() === "svg" && !!el.closest(".leaflet-pane");
  const fond = await html2canvas(carte, {
    useCORS: true, logging: false, scale: facteur, backgroundColor: "#ffffff",
    ignoreElements: (el) => controles(el) || traces(el) || aClasse(el, PANNEAUX_DESSUS),
  });
  const ctx = fond.getContext("2d");
  if (!ctx) return fond;
  // html2canvas laisse son echelle sur le contexte : on dessine ici en pixels de l'image.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const base = carte.getBoundingClientRect();
  for (const svg of Array.from(carte.querySelectorAll<SVGSVGElement>(".leaflet-pane svg"))) {
    const r = svg.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const copie = svg.cloneNode(true) as SVGSVGElement;
    copie.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copie.setAttribute("width", String(r.width));
    copie.setAttribute("height", String(r.height));
    copie.removeAttribute("style");
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copie)], { type: "image/svg+xml" }));
    try {
      const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
      ctx.drawImage(img, (r.left - base.left) * facteur, (r.top - base.top) * facteur, r.width * facteur, r.height * facteur);
    } catch {
      /* un calque illisible manque a l'image, le reste est garde */
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (carte.querySelector(PANNEAUX_DESSUS.map((c) => `.${c} > *`).join(","))) {
    const dessus = await html2canvas(carte, {
      useCORS: true, logging: false, scale: facteur, backgroundColor: null,
      ignoreElements: (el) => controles(el) || traces(el) || aClasse(el, ["leaflet-tile-pane", "leaflet-overlay-pane"]),
      // Le conteneur Leaflet a un fond gris : copie tel quel, il recouvrait le fond de carte et tous les traces (15/12/2026,
      // seules les pastilles d'ouvrages restaient). Dans la COPIE du document, ce calque du dessus devient transparent.
      onclone: (doc) => {
        doc.querySelectorAll<HTMLElement>(".leaflet-container").forEach((el) => { el.style.background = "transparent"; });
      },
    });
    ctx.drawImage(dessus, 0, 0);
  }
  return fond;
}
