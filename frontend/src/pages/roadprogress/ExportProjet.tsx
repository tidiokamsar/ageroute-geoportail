import { useState } from "react";
import type { jsPDF as DocumentPdf } from "jspdf";
import { api } from "../../lib/api";
import { lireChronologie, type EvenementRp } from "../../lib/roadprogressApi";
import type { OuvrageProjet, ReponseCarteProjet } from "../../lib/roadprogressCarte";

type Point = [number, number];
type PhotoRp = Extract<EvenementRp, { type: "PHOTO" | "PHOTO_OT" }>;
export interface IllustrationRp { photo: PhotoRp; jpeg: string; largeur: number; hauteur: number }
const textePdf = (s: unknown) => String(s ?? "Non renseigné").normalize("NFKD").replace(/\p{Diacritic}/gu, "").replace(/[’–—]/g, "-");

async function chargerIllustrations(medias: EvenementRp[]): Promise<IllustrationRp[]> {
  const photos = medias.filter((e): e is PhotoRp => e.type === "PHOTO" || e.type === "PHOTO_OT");
  const distinctes = [...new Map(photos.map((p) => [p.fichier, p])).values()];
  const resultats: IllustrationRp[] = [];
  for (const photo of distinctes.slice(0, 4)) {
    try {
      const { data } = await api.get<Blob>(`/photos/${encodeURIComponent(photo.fichier)}`, { responseType: "blob", timeout: 10_000 });
      const image = await createImageBitmap(data);
      try {
        const r = Math.min(1, 900 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * r));
        canvas.height = Math.max(1, Math.round(image.height * r));
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resultats.push({ photo, jpeg: canvas.toDataURL("image/jpeg", 0.7), largeur: canvas.width, hauteur: canvas.height });
      } finally { image.close(); }
    } catch { /* Les métadonnées restent présentes si la photo ne peut pas être lue. */ }
  }
  return resultats;
}

function lignesGeometrie(g: { type: string; coordinates: unknown } | null): Point[][] {
  if (!g || !Array.isArray(g.coordinates)) return [];
  const lireLigne = (v: unknown): Point[] => Array.isArray(v)
    ? v.filter((p): p is Point => Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number" && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]])
    : [];
  if (g.type === "LineString") { const line = lireLigne(g.coordinates); return line.length > 1 ? [line] : []; }
  if (g.type === "MultiLineString") return g.coordinates.map(lireLigne).filter((l) => l.length > 1);
  return [];
}

function carteVectorielle(pdf: DocumentPdf, projet: ReponseCarteProjet, ouvrages: OuvrageProjet[], zone: { x: number; y: number; w: number; h: number }) {
  const lignesProjet = lignesGeometrie(projet.emprise);
  const lignesSections = projet.sections.flatMap((s) => lignesGeometrie(s.geometrie));
  const ouvragesCarto = ouvrages.flatMap((o, index) => {
    const lignes = lignesGeometrie(o.ligne);
    const point = o.lat != null && o.lon != null && Number.isFinite(o.lat) && Number.isFinite(o.lon)
      ? [o.lon, o.lat] as Point : lignes[0]?.[0];
    return o.localise && point ? [{ point, lignes, numero: index + 1 }] : [];
  });
  const points = [...lignesProjet, ...lignesSections, ...ouvragesCarto.flatMap((o) => [o.lignes.flat(), [o.point]])].flat();
  if (!points.length) {
    pdf.setFontSize(13); pdf.setTextColor(75, 85, 99); pdf.text("Aucune geometrie exploitable dans les sources du projet.", zone.x + 8, zone.y + 18);
    return;
  }
  const lat = points.reduce((n, p) => n + p[1], 0) / points.length;
  const cosine = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const [lon, y] of points) {
    const x = lon * cosine;
    xmin = Math.min(xmin, x); xmax = Math.max(xmax, x);
    ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
  }
  const dx = Math.max(xmax - xmin, 0.0001), dy = Math.max(ymax - ymin, 0.0001);
  const echelle = Math.min((zone.w - 12) / dx, (zone.h - 20) / dy);
  const ox = zone.x + (zone.w - dx * echelle) / 2;
  const oy = zone.y + (zone.h - dy * echelle) / 2;
  const xy = ([lon, y]: Point): Point => [ox + (lon * cosine - xmin) * echelle, oy + (ymax - y) * echelle];
  const tracer = (lignes: Point[][], couleur: [number, number, number], epaisseur: number) => {
    pdf.setDrawColor(...couleur); pdf.setLineWidth(epaisseur);
    for (const ligne of lignes) for (let i = 1; i < ligne.length; i++) {
      const a = xy(ligne[i - 1]), b = xy(ligne[i]); pdf.line(a[0], a[1], b[0], b[1]);
    }
  };
  tracer(lignesProjet, [156, 163, 175], 1.2);
  tracer(lignesSections, [26, 41, 66], 0.8);
  tracer(ouvragesCarto.flatMap((o) => o.lignes), [154, 52, 18], 0.6);
  pdf.setFillColor(154, 52, 18);
  pdf.setTextColor(124, 45, 18);
  pdf.setFontSize(7);
  for (const { point, numero } of ouvragesCarto) {
    const [x, y] = xy(point);
    pdf.circle(x, y, 1.2, "F");
    pdf.text(String(numero), x + 2, y - 1);
  }
  // Nord et échelle en km approximative à la latitude moyenne, WGS 84.
  pdf.setDrawColor(26, 41, 66); pdf.setTextColor(26, 41, 66); pdf.setFontSize(10); pdf.text("N", zone.x + zone.w - 5, zone.y + 6);
  pdf.line(zone.x + zone.w - 5, zone.y + 9, zone.x + zone.w - 5, zone.y + 20);
  const kmCible = (zone.w / 5) / echelle * 111.32;
  const magnitude = 10 ** Math.floor(Math.log10(kmCible));
  const km = [5, 2, 1].map((f) => f * magnitude).find((d) => d <= kmCible) ?? magnitude;
  const barre = km / 111.32 * echelle;
  if (Number.isFinite(barre) && barre > 3 && barre < zone.w / 2) {
    const bx = zone.x + 5, by = zone.y + zone.h - 4;
    pdf.setLineWidth(1.2); pdf.line(bx, by, bx + barre, by); pdf.line(bx, by - 2, bx, by + 2); pdf.line(bx + barre, by - 2, bx + barre, by + 2);
    pdf.setFontSize(8); pdf.text(km < 1 ? `~${Math.round(km * 1000)} m` : `~${km} km`, bx, by - 3);
  }
  pdf.setDrawColor(210, 214, 221); pdf.setLineWidth(0.2); pdf.rect(zone.x, zone.y, zone.w, zone.h);
}

function dateHeure(s: string | null | undefined) {
  if (!s) return "Non renseignee";
  const d = new Date(s);
  return Number.isNaN(d.valueOf()) ? "Non renseignee" : d.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

export async function rapportPdf(projet: ReponseCarteProjet, ouvrages: OuvrageProjet[], medias: EvenementRp[], illustrations: IllustrationRp[] = [], tronque = false) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const w = pdf.internal.pageSize.getWidth(), h = pdf.internal.pageSize.getHeight();
  const titre = textePdf(projet.projet.intitule);
  const genereLe = new Date().toISOString();
  pdf.setFillColor(26, 41, 66); pdf.rect(0, 0, w, 27, "F");
  pdf.setTextColor(255, 255, 255); pdf.setFont("helvetica", "bold"); pdf.setFontSize(9); pdf.text("AGEROUTE GUINEE · ROADPROGRESS", 10, 9);
  pdf.setFontSize(15);
  const titreCourt = pdf.splitTextToSize(titre, w - 20) as string[];
  pdf.text(titreCourt.length > 2 ? [titreCourt[0], `${titreCourt[1].slice(0, -3)}...`] : titreCourt, 10, 17);
  pdf.setTextColor(31, 41, 55); pdf.setFont("helvetica", "normal");
  pdf.setFontSize(11); pdf.text("Carte du projet et couverture documentaire", 10, 34);
  carteVectorielle(pdf, projet, ouvrages, { x: 10, y: 40, w: 184, h: 146 });
  pdf.setDrawColor(210, 214, 221); pdf.line(200, 34, 200, h - 10);
  let y = 42;
  const ligne = (libelle: string, valeur: unknown, max = 81) => {
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(8); pdf.text(textePdf(libelle), 205, y);
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(9);
    const toutes = pdf.splitTextToSize(textePdf(valeur), max) as string[];
    const wrapped = toutes.length > 2 ? [toutes[0], `${toutes[1].slice(0, -3)}...`] : toutes;
    pdf.text(wrapped, 205, y + 5); y += 8 + (wrapped.length - 1) * 4;
  };
  ligne("Region", projet.projet.region?.nom ?? `Region ${projet.projet.regionId}`);
  ligne("Statut source", projet.projet.statut);
  ligne("Sections visibles", `${projet.sections.length} (${projet.comptes.sectionsSansGeometrie} sans geometrie)`);
  ligne("Activites documentees", `${projet.comptes.activitesDocumentees} · source Chantiers`);
  ligne("Ouvrages rattaches", `${ouvrages.length} · referentiel des ouvrages`);
  ligne("Symboles", "Trait bleu : section. Point brun numerote : ouvrage.");
  ligne("Photos / audio / documents visibles", String(medias.filter((e) => e.type === "PHOTO" || e.type === "PHOTO_OT" || e.type === "AUDIO" || e.type === "DOCUMENT").length));
  ligne("Provenance", projet.provenance.systeme);
  if (projet.provenance.inventaire?.source) ligne("Fichier de reference", projet.provenance.inventaire.source);
  if (projet.provenance.inventaire?.dateReference) ligne("Date de reference inventaire", dateHeure(projet.provenance.inventaire.dateReference));
  ligne("Genere le", dateHeure(genereLe));
  pdf.setFontSize(7); pdf.setTextColor(75, 85, 99);
  pdf.text("Les geometries illustrent le referentiel courant. Les medias et leurs dates restent descriptifs; aucune quantite ni progression n'est deduite.", 10, h - 7);

  function page(sousTitre = "Sections, activites, ouvrages et medias sources") {
    pdf.addPage("a4", "landscape");
    pdf.setFillColor(26, 41, 66); pdf.rect(0, 0, w, 18, "F");
    pdf.setTextColor(255, 255, 255); pdf.setFont("helvetica", "bold"); pdf.setFontSize(12);
    pdf.text(sousTitre, 10, 12);
    pdf.setTextColor(31, 41, 55); y = 26;
  }
  page();
  const ecrire = (texte: string, gras: boolean, garderLigneSuivante = false) => {
    const x = gras ? 10 : 12;
    pdf.setFont("helvetica", gras ? "bold" : "normal");
    pdf.setFontSize(gras ? 9 : 8);
    const lignes = pdf.splitTextToSize(textePdf(texte), w - 24) as string[];
    for (let i = 0; i < lignes.length; i++) {
      if (y + (garderLigneSuivante && i === lignes.length - 1 ? 4 : 0) > h - 14) {
        page();
        pdf.setFont("helvetica", gras ? "bold" : "normal");
        pdf.setFontSize(gras ? 9 : 8);
      }
      pdf.text(lignes[i], x, y);
      y += 4;
    }
  };
  const bloc = (titreBloc: string, corps: string) => { ecrire(titreBloc, true, true); ecrire(corps, false); y += 3; };
  if (tronque || projet.tronque.sections || projet.tronque.activites) bloc("Couverture partielle", "Le volume disponible est limite par le serveur. Le rapport reprend les donnees recues.");
  bloc("Projet", `${titre} · Source : ${projet.provenance.systeme}${projet.provenance.inventaire?.source ? ` · ${projet.provenance.inventaire.source}` : ""}.`);
  for (const section of projet.sections) {
    const activites = section.activites.length ? section.activites.map((a) => `${a.libelle} · ${a.statutValidation} · ${a.source} · documentee ${dateHeure(a.documenteeLe)}`).join(" | ") : "Aucune activite documentee";
    bloc(`${section.troncon.code} · ${section.troncon.nom}`, `Bornes depuis l'origine: ${section.debutM ?? "?"}–${section.finM ?? "?"} m · longueur ${section.longueurM ?? "non renseignee"} m · localisation ${section.methodeLibelle}. ${activites}`);
  }
  for (const a of projet.activitesHorsSection) bloc(`Activite sans section · ${a.libelle}`, `${a.statutValidation} · ${a.source} · documentee ${dateHeure(a.documenteeLe)}`);
  if (ouvrages.length) for (const [i, o] of ouvrages.entries()) bloc(`Ouvrage ${i + 1} · ${o.type} · ${o.nom}`, `Troncon ${o.tronconCode ?? "non renseigne"} · PK declare ${o.pk ?? "non renseigne"} · position ${o.localise ? "referentiel" : "non localisee"} · derniere inspection ${dateHeure(o.derniereInspectionDate)}`);
  else bloc("Ouvrages", "Aucun ouvrage rattache selon la regle du troncon principal ou des sections en vigueur.");
  const docs = medias.filter((e): e is Extract<EvenementRp, { type: "DOCUMENT" }> => e.type === "DOCUMENT");
  const mediaVisuels = medias.filter((e) => e.type === "PHOTO" || e.type === "PHOTO_OT" || e.type === "AUDIO");
  if (mediaVisuels.some((e) => e.type === "PHOTO" || e.type === "PHOTO_OT")) {
    bloc("Illustrations", `${illustrations.length} photo(s) incluse(s), dans la limite de 4. Les references ci-dessous identifient les medias accessibles dans la chronologie.`);
  }
  for (const d of docs) bloc(`Document de troncon · ${d.titre}`, `${d.categorie}${d.annee ? ` · ${d.annee}` : ""} · ${d.troncon} · date d'ajout ${dateHeure(d.date)}. Document de contexte, pas piece directement liee au chantier.`);
  for (const m of mediaVisuels) {
    const label = m.type === "PHOTO_OT" ? `Photo OT ${m.prise}` : m.type === "AUDIO" ? "Note audio d'observation" : "Photo d'observation";
    const dateCapture = m.date ? dateHeure(m.date) : "capture non datee";
    const depose = "deposeLe" in m ? ` · deposee ${dateHeure(m.deposeLe)}` : "";
    const position = "lat" in m && m.lat != null && m.lon != null ? ` · GPS ${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}` : "";
    bloc(label, `${dateCapture}${depose}${position}. Reference media ${"mediaId" in m ? m.mediaId : ""}.`);
  }
  if (!docs.length && !mediaVisuels.length) bloc("Medias et documents", "Aucun media ou document de troncon lie accessible dans les sources consultees.");
  if (illustrations.length) {
    page("Planche photographique");
    for (const [i, { photo, jpeg, largeur, hauteur }] of illustrations.entries()) {
      if (i > 0 && i % 4 === 0) page("Planche photographique");
      const x = 12 + (i % 2) * 140, haut = 25 + (Math.floor(i / 2) % 2) * 85;
      const r = Math.min(128 / largeur, 66 / hauteur);
      pdf.addImage(jpeg, "JPEG", x, haut, largeur * r, hauteur * r);
      pdf.setFont("helvetica", "normal"); pdf.setFontSize(7);
      pdf.text(`${photo.type === "PHOTO_OT" ? "Ordre de travaux" : "Observation terrain"} · ${dateHeure(photo.date)}`, x, haut + 72);
      pdf.text(`Reference ${textePdf(photo.mediaId).slice(0, 70)}`, x, haut + 77);
    }
  }
  const total = pdf.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    pdf.setPage(i);
    pdf.setFont("helvetica", "normal"); pdf.setTextColor(75, 85, 99); pdf.setFontSize(7);
    pdf.text(`Sources BDRI : Chantiers, referentiel routier et ouvrages. Genere ${dateHeure(genereLe)}. Page ${i}/${total}`, 10, h - 3);
  }
  return pdf.output("arraybuffer");
}

export function ExportProjet({ projet, ouvrages }: { projet: ReponseCarteProjet; ouvrages: OuvrageProjet[] }) {
  const [format, setFormat] = useState<"csv" | "geojson" | "pdf">("pdf");
  const [chargement, setChargement] = useState(false);
  const [message, setMessage] = useState("");
  const projetId = projet.projet.id;
  async function telecharger(blob: Blob, nom: string) {
    const url = URL.createObjectURL(blob);
    const lien = document.createElement("a"); lien.href = url; lien.download = nom;
    document.body.appendChild(lien); lien.click(); lien.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  async function exporter() {
    setChargement(true); setMessage("");
    try {
      if (format === "pdf") {
        const chronologie = await lireChronologie(projetId);
        const illustrations = await chargerIllustrations(chronologie.evenements);
        const pdf = await rapportPdf(projet, ouvrages, chronologie.evenements, illustrations, chronologie.tronqueDocuments);
        const resultat = await api.post(`/v2/roadprogress/projets/${encodeURIComponent(projetId)}/export-pdf`, pdf, { responseType: "blob", headers: { "Content-Type": "application/pdf" } });
        await telecharger(resultat.data as Blob, `roadprogress-rapport-projet.pdf`);
        setMessage(`Rapport PDF genere et journalise · ${resultat.headers["x-export-id"] ?? "export audite"} · SHA-256 ${resultat.headers["x-export-empreinte-sha256"] ?? "verifie par le serveur"}.`);
      } else {
        const resultat = await api.post("/v2/export/selection", { table: "chantiers", format, ids: [projetId] }, { responseType: "blob" });
        await telecharger(resultat.data as Blob, `roadprogress-projet.${format}`);
        const idExport = resultat.headers["x-export-id"];
        const lignes = resultat.headers["x-export-nb-lignes"];
        setMessage(`Export produit et journalise${lignes ? ` · ${lignes} ligne(s)` : ""}${idExport ? ` · référence ${idExport}` : ""}.`);
      }
    } catch {
      setMessage("Export refusé ou indisponible. Vérifiez vos droits et réessayez.");
    } finally { setChargement(false); }
  }
  return <section className="mt-4 border-t border-gray-200 pt-3" aria-labelledby="rp-export-titre">
    <h2 id="rp-export-titre" className="text-base font-semibold text-navy">Exporter le rapport du projet</h2>
    <p className="mt-1 text-xs text-gray-700">Le PDF reprend la carte, les sections, les ouvrages, leurs sources et jusqu’à quatre photos consultables. Le téléchargement figure dans le journal des exports.</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <label className="sr-only" htmlFor="rp-export-format">Format</label>
      <select id="rp-export-format" value={format} onChange={(e) => setFormat(e.target.value as "csv" | "geojson" | "pdf")} className="min-h-10 rounded border border-gray-300 px-2 text-sm"><option value="pdf">Rapport illustré PDF</option><option value="geojson">Géométrie GeoJSON du chantier</option><option value="csv">Données CSV du chantier</option></select>
      <button type="button" onClick={exporter} disabled={chargement} className="min-h-10 rounded border border-navy px-3 text-sm disabled:opacity-50">{chargement ? "Préparation et journalisation…" : "Télécharger"}</button>
    </div>
    <p className="mt-1 break-all text-xs text-gray-700" role="status">{message}</p>
  </section>;
}
