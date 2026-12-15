import { useEffect, useId, useRef, useState } from "react";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import { telechargerExport, type FiltresReseau } from "../../lib/reseauNational";
import { toast } from "../../lib/toast";
import { DialogueCartePdf, type VueCarte } from "./DialogueCartePdf";

/**
 * Centre d'export de la carte (mandat du 14/12/2026, lot 6 a 8). Le bouton « Exporter » ouvre un panneau en deux groupes :
 *
 *   1. Capture de la vue actuelle : image PNG ou PDF de ce que montre l'ecran (comportement d'origine). Un fichier exporte circule
 *      hors de l'application : `avantCapture` laisse la page masquer ce qui ne doit pas y figurer (les constats de terrain non
 *      valides), `apresCapture` le restaure, que la capture reussisse ou non.
 *   2. Reseau routier national : carte PDF mise en page (dialogue), inventaire Excel, CSV et GeoJSON produits par le serveur avec
 *      les filtres de la couche « Situation des routes et travaux » (`filtresReseau`, situations cochees comprises).
 *
 * Panneau deroulant, pas un menu ARIA : ses entrees restent des boutons. Clavier : Bas ouvre et place le focus sur la premiere
 * entree, Haut et Bas se deplacent, Echap ferme et rend le focus au bouton, un clic au dehors ferme.
 */
export function ExportControl({ targetRef, avantCapture, apresCapture, filtresReseau, vueCarte }: {
  targetRef: React.RefObject<HTMLElement>;
  avantCapture?: () => void | Promise<void>;
  apresCapture?: () => void;
  /** Filtres de la couche du reseau national a appliquer aux exports serveur et a la carte PDF (modes « actuelle » et « nationale »). */
  filtresReseau?: FiltresReseau;
  /** Vue courante de la carte, lue a la demande, pour le mode « carte actuelle » de la carte PDF. */
  vueCarte?: () => VueCarte | null;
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

  async function capture(): Promise<HTMLCanvasElement | null> {
    if (!targetRef.current) return null;
    setBusy(true);
    try {
      await avantCapture?.();
      return await html2canvas(targetRef.current, { useCORS: true, logging: false });
    } catch {
      return null;
    } finally {
      apresCapture?.();
      setBusy(false);
    }
  }

  async function exportPng() {
    const canvas = await capture();
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `geoportail-bdri-${Date.now()}.png`;
    a.click();
    setOpen(false);
  }

  async function exportPdf() {
    const canvas = await capture();
    if (!canvas) return;
    const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: [canvas.width, canvas.height] });
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, canvas.width, canvas.height);
    pdf.save(`geoportail-bdri-${Date.now()}.pdf`);
    setOpen(false);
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
            <p id={`${idPanneau}-capture`} className={TITRE_GROUPE}>Capture de la vue actuelle</p>
            <button type="button" onClick={exportPng} className={ENTREE}>Image PNG</button>
            <button type="button" onClick={exportPdf} className={ENTREE}>Document PDF</button>
          </div>
          <div role="group" aria-labelledby={`${idPanneau}-reseau`} className="border-t border-gray-100">
            <p id={`${idPanneau}-reseau`} className={TITRE_GROUPE}>Réseau routier national</p>
            <button type="button" onClick={() => { setOpen(false); setDialogue(true); }} className={ENTREE}>Carte PDF…</button>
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
        onFermetureFocus={() => declencheur.current?.focus()}
      />
    </div>
  );
}
