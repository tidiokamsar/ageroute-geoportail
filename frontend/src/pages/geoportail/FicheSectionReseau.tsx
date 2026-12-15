import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import {
  LIBELLE_CORRESPONDANCE, MENTION_NON_VERIFIE, STYLE_SITUATION, correspondanceIncertaine, lineaireFiable,
  type SectionReseau,
} from "../../lib/reseauNational";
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

  const st = STYLE_SITUATION[section.situation] ?? STYLE_SITUATION.SANS_INFORMATION;
  const titre = `${section.route}, section ${section.rang}`;
  const incertaine = correspondanceIncertaine(section.correspondance);

  return (
    <div
      ref={racine} tabIndex={-1} role="dialog" aria-label={`Section du réseau national : ${titre}`}
      className="absolute inset-x-0 bottom-0 z-[900] flex max-h-[65vh] flex-col rounded-t-xl border-t border-gray-200 bg-white shadow-2xl focus:outline-none md:inset-x-auto md:bottom-auto md:right-0 md:top-0 md:h-full md:max-h-none md:w-[400px] md:rounded-none md:border-l md:border-t-0"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 bg-navy px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-white/80">Situation des routes et travaux</p>
          <h2 className="text-base font-semibold leading-tight">{titre}</h2>
          <p className="text-xs text-white/90">{section.origine ?? "Origine non renseignée"} - {section.extremite ?? "extrémité non renseignée"}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fermer la fiche de la section" className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        <section aria-label="Situation">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Situation</h3>
          <p className="flex items-center gap-2 text-sm font-medium text-gray-900">
            <TraitSituation situation={section.situation} />
            {st.libelle}
          </p>
          <p role="note" className="mt-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            Situation {MENTION_NON_VERIFIE}.
          </p>
          <dl className="mt-1 divide-y divide-gray-100">
            <Ligne terme="Mention du fichier">{section.mention ? `« ${section.mention} »` : "Aucune mention"}</Ligne>
            <Ligne terme="Motif">{section.situationMotif ?? "Non précisé"}</Ligne>
          </dl>
        </section>

        <section aria-label="Identification">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Section</h3>
          <dl className="divide-y divide-gray-100">
            <Ligne terme="Route">{section.route}</Ligne>
            <Ligne terme="Rang">{section.rang}</Ligne>
            <Ligne terme="Origine">{section.origine ?? "Non renseignée"}</Ligne>
            <Ligne terme="Extrémité">{section.extremite ?? "Non renseignée"}</Ligne>
            <Ligne terme="Revêtement (source)">
              {section.revetementSource ? (REVETEMENT[section.revetementSource] ?? section.revetementSource) : "Non renseigné"}
            </Ligne>
            <Ligne terme="Distance (source)">{section.distanceKm != null ? `${nf.format(section.distanceKm)} km` : "Non renseignée"}</Ligne>
            <Ligne terme="Longueur géographique">
              {lineaireFiable(section) && section.longueurTronconsKm != null
                ? `${nf.format(section.longueurTronconsKm)} km (tronçons rapprochés)`
                : "Non fiable : la correspondance avec les tronçons n'est ni exacte ni forte."}
            </Ligne>
            <Ligne terme="Régions">{section.regions.length ? section.regions.join(", ") : "Aucune (pas de tronçon rapproché)"}</Ligne>
          </dl>
        </section>

        <section aria-label="Correspondance avec les tronçons">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Correspondance avec les tronçons</h3>
          <dl className="divide-y divide-gray-100">
            <Ligne terme="Statut">{LIBELLE_CORRESPONDANCE[section.correspondance] ?? section.correspondance}</Ligne>
            <Ligne terme="Confiance">{section.confiance != null ? `${Math.round(section.confiance * 100)} %` : "Non calculée"}</Ligne>
            <Ligne terme="Tronçons">
              {section.tronconIds.length
                ? section.tronconIds.map((t) => libelleTroncon?.(t) ?? t).join(", ")
                : "Aucun tronçon rapproché"}
            </Ligne>
          </dl>
          {incertaine && (
            <p role="note" className="mt-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              Rapprochement {LIBELLE_CORRESPONDANCE[section.correspondance].toLowerCase()} : le tracé affiché peut ne pas correspondre
              exactement à la section du fichier. Il est dessiné atténué sur la carte.
            </p>
          )}
        </section>

        <section aria-label="Source">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Source</h3>
          <dl className="divide-y divide-gray-100">
            <Ligne terme="Fichier">{section.source} (ligne {section.ligneSource})</Ligne>
            <Ligne terme="Date de référence">{dateFr(section.dateReference)}</Ligne>
          </dl>
        </section>
      </div>
    </div>
  );
}
