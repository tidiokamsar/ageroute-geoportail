import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, X } from "lucide-react";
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

function Ligne({ terme, children }: { terme: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9.5rem_1fr] gap-2 py-1">
      <dt className="text-xs text-gray-600">{terme}</dt>
      <dd className="text-xs text-gray-900">{children}</dd>
    </div>
  );
}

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

  return (
    <div
      ref={racine} tabIndex={-1} role="dialog" aria-label={`Section du réseau national : ${titre}`}
      className="absolute inset-x-0 bottom-0 z-[900] flex max-h-[65vh] flex-col rounded-t-xl border-t border-gray-200 bg-white shadow-2xl focus:outline-none md:inset-x-auto md:bottom-auto md:right-0 md:top-0 md:h-full md:max-h-none md:w-[400px] md:rounded-none md:border-l md:border-t-0"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 bg-navy px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-white/80">Situation des routes et travaux</p>
          <h2 className="text-base font-semibold leading-tight">{titre}</h2>
          <p className="text-xs text-white/90">{courante.origine ?? "Origine non renseignée"} - {courante.extremite ?? "extrémité non renseignée"}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fermer la fiche de la section" className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        <section aria-label="Situation">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-gray-800">Situation des travaux</h3>
            {peutModifier && !edition && (
              <button type="button" onClick={ouvrirEdition} className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-xs font-medium text-navy hover:bg-gray-50">
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Modifier
              </button>
            )}
          </div>
          {edition ? (
            <form onSubmit={(e) => { void enregistrer(e); }} className="space-y-2" aria-label="Modifier la situation de la section">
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
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm font-medium text-gray-900">
                <TraitSituation situation={courante.situation} />
                {st.libelle}
              </p>
              <dl className="mt-1 divide-y divide-gray-100">
                <Ligne terme="Description des travaux">{courante.mention ? `« ${courante.mention} »` : "Aucune"}</Ligne>
                <Ligne terme="Observation">{courante.situationMotif ?? "Aucune"}</Ligne>
              </dl>
            </>
          )}
        </section>

        <section aria-label="Identification">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Section</h3>
          <dl className="divide-y divide-gray-100">
            <Ligne terme="Route">{courante.route}</Ligne>
            <Ligne terme="Rang">{courante.rang}</Ligne>
            <Ligne terme="Origine">{courante.origine ?? "Non renseignée"}</Ligne>
            <Ligne terme="Extrémité">{courante.extremite ?? "Non renseignée"}</Ligne>
            <Ligne terme="Revêtement (source)">
              {courante.revetementSource ? (REVETEMENT[courante.revetementSource] ?? courante.revetementSource) : "Non renseigné"}
            </Ligne>
            <Ligne terme="Distance (source)">{courante.distanceKm != null ? `${nf.format(courante.distanceKm)} km` : "Non renseignée"}</Ligne>
            <Ligne terme="Longueur géographique">
              {lineaireFiable(section) && courante.longueurTronconsKm != null
                ? `${nf.format(courante.longueurTronconsKm)} km (tronçons rapprochés)`
                : "Non fiable : la correspondance avec les tronçons n'est ni exacte ni forte."}
            </Ligne>
            <Ligne terme="Régions">{courante.regions.length ? courante.regions.join(", ") : "Aucune (pas de tronçon rapproché)"}</Ligne>
          </dl>
        </section>

        <section aria-label="Correspondance avec les tronçons">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Correspondance avec les tronçons</h3>
          <dl className="divide-y divide-gray-100">
            <Ligne terme="Statut">{LIBELLE_CORRESPONDANCE[courante.correspondance] ?? courante.correspondance}</Ligne>
            <Ligne terme="Confiance">{courante.confiance != null ? `${Math.round(courante.confiance * 100)} %` : "Non calculée"}</Ligne>
            <Ligne terme="Tronçons">
              {courante.tronconIds.length
                ? courante.tronconIds.map((t) => libelleTroncon?.(t) ?? t).join(", ")
                : "Aucun tronçon rapproché"}
            </Ligne>
          </dl>
          {incertaine && (
            <p role="note" className="mt-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              Rapprochement {LIBELLE_CORRESPONDANCE[courante.correspondance].toLowerCase()} : le tracé affiché peut ne pas correspondre
              exactement à la section du fichier. Il est dessiné atténué sur la carte.
            </p>
          )}
        </section>

        <section aria-label="Source">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Source</h3>
          <dl className="divide-y divide-gray-100">
            <Ligne terme="Fichier">{courante.source} (ligne {courante.ligneSource})</Ligne>
            <Ligne terme="Date de référence">{dateFr(courante.dateReference)}</Ligne>
          </dl>
        </section>
      </div>
    </div>
  );
}
