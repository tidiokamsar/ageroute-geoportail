import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Download, FileText, HardHat, Info, Pencil, Printer, Route as RouteIcon, X } from "lucide-react";
import { InfoRow, SectionTitle, TabBar } from "./DetailPanel";
import { printFiche } from "../../lib/print";
import {
  LIBELLE_CORRESPONDANCE, SITUATIONS, STYLE_SITUATION, correspondanceIncertaine, lineaireFiable, modifierSection,
  type SectionReseau, type Situation,
} from "../../lib/reseauNational";
import { useAuth } from "../../lib/auth";
import { toast } from "../../lib/toast";
import { echapDansAutreDialogue } from "./echap";
import { TraitSituation } from "./RubriqueReseauNational";

/**
 * Fiche d'une section du reseau routier national (clic sur la couche « Situation des routes et travaux »).
 *
 * Bureau : panneau a droite ; telephone : feuille en bas (comme le volet des releves). Elle prend le focus, se ferme a Echap et rend
 * le focus. Ce qu'elle ne fait jamais : presenter la situation comme constatee (elle vient du fichier source, la mention le dit
 * toujours), ni donner une longueur geographique quand le rapprochement n'est pas exact ou fort.
 */

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const REVETEMENT: Record<string, string> = { RB: "RB : route bitumée", RT: "RT : route en terre" };

const dateFr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");


type Onglet = "infos" | "troncons" | "source";

export function FicheSectionReseau({
  section, onClose, libelleTroncon,
}: {
  section: SectionReseau;
  onClose: () => void;
  /** Code lisible d'un troncon a partir de son identifiant interne, s'il est connu de la page. */
  libelleTroncon?: (id: string) => string | undefined;
}) {
  const racine = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const peutModifier = user?.role === "ADMIN" || user?.role === "GESTIONNAIRE";
  const qc = useQueryClient();
  const idForm = useId();
  // La fiche garde sa propre copie : apres un enregistrement, elle montre la section a jour sans attendre la carte.
  const [courante, setCourante] = useState(section);
  useEffect(() => setCourante(section), [section]);
  const [edition, setEdition] = useState(false);
  const [situation, setSituation] = useState<Situation>(courante.situation);
  const [mention, setMention] = useState(courante.mention ?? "");
  const [motif, setMotif] = useState(courante.situationMotif ?? "");
  const [enregistrement, setEnregistrement] = useState(false);
  const [onglet, setOnglet] = useState<Onglet>("infos");
  const ouvrirEdition = () => {
    setSituation(courante.situation); setMention(courante.mention ?? ""); setMotif(courante.situationMotif ?? ""); setEdition(true);
  };
  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setEnregistrement(true);
    try {
      const maj = await modifierSection(courante.id, { situation, mention, situationMotif: motif });
      setCourante(maj);
      setEdition(false);
      await qc.invalidateQueries({ queryKey: ["reseau-national"] });
      toast.success("Section enregistrée ; les chantiers ont été mis à jour.");
    } catch {
      toast.error("La section n'a pas pu être enregistrée.");
    } finally {
      setEnregistrement(false);
    }
  }
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    racine.current?.focus();
    return () => { if (avant && typeof avant.focus === "function" && document.contains(avant)) avant.focus(); };
  }, [section.id]);
  useEffect(() => {
    const surTouche = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !echapDansAutreDialogue(ev)) onClose(); };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [onClose]);

  const st = STYLE_SITUATION[courante.situation] ?? STYLE_SITUATION.SANS_INFORMATION;
  const CHAMP = "w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60";
  const titre = `${courante.route}, section ${courante.rang}`;
  const incertaine = correspondanceIncertaine(courante.correspondance);

  const tabs: { key: Onglet; icon: React.ReactNode; label: string }[] = [
    { key: "infos", icon: <Info className="h-3.5 w-3.5" />, label: "Infos" },
    { key: "troncons", icon: <RouteIcon className="h-3.5 w-3.5" />, label: "Tronçons" },
    { key: "source", icon: <FileText className="h-3.5 w-3.5" />, label: "Source" },
  ];
  const telechargerGeojson = () => {
    const contenu = { type: "Feature", properties: { route: courante.route, rang: courante.rang, origine: courante.origine, extremite: courante.extremite, situation: courante.situation, distanceKm: courante.distanceKm }, geometry: courante.geometrie ?? null };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(contenu)], { type: "application/geo+json" }));
    a.download = `${courante.route}-section-${courante.rang}.geojson`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div
      ref={racine} tabIndex={-1} role="dialog" aria-label={`Section du réseau national : ${titre}`}
      className="absolute right-0 top-0 z-[900] flex h-full w-full max-w-full flex-col border-l border-gray-200 bg-white shadow-2xl outline-none md:w-[520px]"
    >
      {/* En-tete : meme presentation que la fiche d'un troncon (DetailPanel). */}
      <div className="relative shrink-0" style={{ background: "linear-gradient(135deg, #1a2942 0%, #2a4666 100%)" }}>
        <div className="absolute right-3 top-3 flex items-center gap-1">
          <button type="button" onClick={onClose} aria-label="Fermer la fiche de la section" title="Fermer" className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 pb-4 pt-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 shrink-0 rounded-lg bg-white/10 p-2 text-white"><HardHat className="h-5 w-5" aria-hidden="true" /></div>
            <div className="min-w-0 flex-1">
              <p className="mb-0.5 text-[11px] font-medium uppercase tracking-wider text-white/70">Situation des travaux — {courante.route}</p>
              <h2 className="pr-8 text-base font-semibold leading-tight text-white">{titre}</h2>
              <p className="mt-1 text-xs text-white/70">
                {courante.origine ?? "Origine non renseignée"} – {courante.extremite ?? "extrémité non renseignée"}
                {courante.distanceKm != null ? ` · ${nf.format(courante.distanceKm)} km` : ""}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-white" style={{ backgroundColor: `${st.couleur}cc` }}>
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              {st.libelle}
            </span>
            {courante.revetementSource && (
              <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/80">
                {REVETEMENT[courante.revetementSource] ?? courante.revetementSource}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 border-t border-white/10 px-4 pb-3 pt-2.5">
          <button type="button" onClick={printFiche} title="Imprimer" className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/10 hover:text-white">
            <Printer className="h-3 w-3" /> Imprimer
          </button>
          {peutModifier && !edition && (
            <button type="button" onClick={() => { setOnglet("infos"); ouvrirEdition(); }} className="flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#f5a623] hover:bg-white/10 hover:text-white">
              <Pencil className="h-3 w-3" /> Modifier
            </button>
          )}
          <button type="button" onClick={telechargerGeojson} title="Télécharger la géométrie" className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-white/70 hover:bg-white/10 hover:text-white">
            <Download className="h-3 w-3" /> GeoJSON
          </button>
        </div>
      </div>

      {!edition && <TabBar tabs={tabs} active={onglet} onChange={setOnglet} />}

      <div className="flex-1 overflow-y-auto p-4">
        {edition ? (
          <form onSubmit={(e) => { void enregistrer(e); }} className="space-y-2" aria-label="Modifier la situation de la section">
            <SectionTitle icon={<Pencil className="h-3.5 w-3.5" />} title="Modifier la situation" />
            <div>
              <label htmlFor={`${idForm}-situation`} className="block text-xs font-medium text-gray-700">Situation</label>
              <select id={`${idForm}-situation`} value={situation} onChange={(e) => setSituation(e.target.value as Situation)} className={CHAMP}>
                {SITUATIONS.map((x) => <option key={x} value={x}>{STYLE_SITUATION[x].libelle}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={`${idForm}-mention`} className="block text-xs font-medium text-gray-700">Description des travaux</label>
              <textarea id={`${idForm}-mention`} value={mention} maxLength={500} rows={3} onChange={(e) => setMention(e.target.value)} className={CHAMP} />
            </div>
            <div>
              <label htmlFor={`${idForm}-motif`} className="block text-xs font-medium text-gray-700">Observation</label>
              <input id={`${idForm}-motif`} value={motif} maxLength={500} onChange={(e) => setMotif(e.target.value)} className={CHAMP} />
            </div>
            <p className="text-[11px] text-gray-500">Le chantier correspondant est créé, mis à jour ou archivé en conséquence.</p>
            <div className="flex gap-2">
              <button type="submit" disabled={enregistrement} className="rounded-lg bg-navy px-3 py-1.5 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50">
                {enregistrement ? "Enregistrement…" : "Enregistrer"}
              </button>
              <button type="button" onClick={() => setEdition(false)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">Annuler</button>
            </div>
          </form>
        ) : onglet === "infos" ? (
          <>
            <section aria-label="Situation">
              <SectionTitle icon={<HardHat className="h-3.5 w-3.5" />} title="Situation des travaux" />
              <div className="flex items-center gap-2 py-2 text-sm font-medium text-navy">
                <TraitSituation situation={courante.situation} />
                {st.libelle}
              </div>
              <InfoRow label="Description des travaux" value={courante.mention ? `« ${courante.mention} »` : "Aucune"} />
              <InfoRow label="Observation" value={courante.situationMotif ?? "Aucune"} />
            </section>
            <section aria-label="Identification">
              <SectionTitle icon={<RouteIcon className="h-3.5 w-3.5" />} title="Section" />
              <InfoRow label="Route" value={courante.route} />
              <InfoRow label="Rang" value={courante.rang} />
              <InfoRow label="Origine" value={courante.origine ?? "Non renseignée"} />
              <InfoRow label="Extrémité" value={courante.extremite ?? "Non renseignée"} />
              <InfoRow label="Revêtement (source)" value={courante.revetementSource ? (REVETEMENT[courante.revetementSource] ?? courante.revetementSource) : "Non renseigné"} />
              <InfoRow label="Distance (source)" value={courante.distanceKm != null ? `${nf.format(courante.distanceKm)} km` : "Non renseignée"} />
              <InfoRow
                label="Longueur géographique"
                value={lineaireFiable(courante) && courante.longueurTronconsKm != null
                  ? `${nf.format(courante.longueurTronconsKm)} km (tronçons rapprochés)`
                  : "Non fiable : la correspondance avec les tronçons n'est ni exacte ni forte."}
              />
              <InfoRow label="Régions" value={courante.regions.length ? courante.regions.join(", ") : "Aucune (pas de tronçon rapproché)"} />
            </section>
          </>
        ) : onglet === "troncons" ? (
          <section aria-label="Correspondance avec les tronçons">
            <SectionTitle icon={<RouteIcon className="h-3.5 w-3.5" />} title="Correspondance avec les tronçons" />
            <InfoRow label="Statut" value={LIBELLE_CORRESPONDANCE[courante.correspondance] ?? courante.correspondance} />
            <InfoRow label="Confiance" value={courante.confiance != null ? `${Math.round(courante.confiance * 100)} %` : "Non calculée"} />
            <InfoRow
              label="Tronçons"
              value={courante.tronconIds.length ? courante.tronconIds.map((t) => libelleTroncon?.(t) ?? t).join(", ") : "Aucun tronçon rapproché"}
            />
            {incertaine && (
              <p role="note" className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                Rapprochement {LIBELLE_CORRESPONDANCE[courante.correspondance].toLowerCase()} : le tracé affiché peut ne pas correspondre
                exactement à la section du fichier. Il est dessiné atténué sur la carte.
              </p>
            )}
          </section>
        ) : (
          <section aria-label="Source">
            <SectionTitle icon={<FileText className="h-3.5 w-3.5" />} title="Source" />
            <InfoRow label="Fichier" value={`${courante.source} (ligne ${courante.ligneSource})`} />
            <InfoRow label="Date de référence" value={dateFr(courante.dateReference)} />
          </section>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-gray-100 bg-gray-50 px-4 py-2.5">
        <div className="flex-1" />
        <button type="button" onClick={onClose} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-navy">
          <ChevronRight className="h-3 w-3" /> Fermer
        </button>
      </div>
    </div>
  );
}
