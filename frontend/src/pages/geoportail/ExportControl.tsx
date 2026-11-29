import { useState } from "react";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

/**
 * Export de la vue en image ou en PDF. Un fichier exporté circule hors de l'application : `avantCapture` laisse la page masquer ce
 * qui ne doit pas y figurer (les constats de terrain non validés), `apresCapture` le restaure, que la capture réussisse ou non.
 */
export function ExportControl({ targetRef, avantCapture, apresCapture }: {
  targetRef: React.RefObject<HTMLElement>;
  avantCapture?: () => void | Promise<void>;
  apresCapture?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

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

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 items-center px-2.5 text-sm hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Exporter la vue en image ou en PDF"
        disabled={busy}
      >
        {busy ? "Export..." : "Exporter ▾"}
      </button>
      {open && !busy && (
        <div className="absolute right-0 mt-1 w-36 bg-white rounded-lg shadow border border-gray-100 overflow-hidden z-30">
          <button onClick={exportPng} className="block w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
            Image PNG
          </button>
          <button onClick={exportPdf} className="block w-full text-left px-3 py-2 text-sm hover:bg-gray-50">
            Document PDF
          </button>
        </div>
      )}
    </div>
  );
}
