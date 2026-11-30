import { ETAT_COLORS, ETAT_LABELS } from "./types";
import { TRAIT_ETAT_DECLARE } from "./affichageTroncon";
import type { EtatPatrimoine } from "../../types";
import { COULEUR_CONSTATE, COULEUR_NATURE, COULEUR_TRACE, LETTRE_NATURE } from "./symbolesReleves";

/**
 * Legende « État de la chaussée » de la carte interne.
 *
 * Elle porte une ligne de plus que les cinq etats : le trait POINTILLE, qui marque un etat
 * seulement declare par un gestionnaire, sans releve de terrain. Sans cette ligne, un tron-
 * con pointille serait lisible comme un defaut d'affichage plutot que comme une information.
 */
export function LegendeEtat({ releves = false, substitution = false }: { releves?: boolean; substitution?: boolean }) {
  return (
    <div className="rounded-lg border border-gray-100 bg-white shadow-sm p-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">État de la chaussée</h3>
      <div className="space-y-1">
        {Object.entries(ETAT_LABELS).map(([etat, label]) => (
          <div key={etat} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: ETAT_COLORS[etat as EtatPatrimoine] }} />
            <span className="text-gray-600">{label}</span>
          </div>
        ))}
        <div className="flex items-start gap-2 border-t border-gray-100 pt-1.5 mt-1.5">
          <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true" className="mt-1 shrink-0">
            <line x1="0" y1="5" x2="22" y2="5" stroke="#6b7280" strokeWidth="3" strokeDasharray={TRAIT_ETAT_DECLARE} />
          </svg>
          <span className="text-gray-600 leading-snug">
            Trait pointillé : état déclaré, non constaté sur le terrain
          </span>
        </div>
      </div>
      {releves && <LegendeReleves substitution={substitution} />}
    </div>
  );
}

/**
 * Légende de la couche « Relevés terrain » : chaque marque est expliquée par sa FORME et son texte, la couleur ne faisant que doubler.
 * Le « constaté non validé » (violet) n'est PAS le pointillé de l'état déclaré (gris) : ce sont deux informations différentes.
 */
function LegendeReleves({ substitution }: { substitution: boolean }) {
  return (
    <div className="mt-2 space-y-1 border-t border-gray-100 pt-2" aria-label="Légende des relevés de terrain" role="group">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">Relevés de terrain</h4>
      <div className="flex items-start gap-2">
        <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true" className="mt-0.5 shrink-0">
          <line x1="0" y1="6" x2="22" y2="6" stroke={COULEUR_CONSTATE} strokeOpacity="0.7" strokeWidth="11" />
          <line x1="0" y1="6" x2="22" y2="6" stroke="#6b7280" strokeWidth="3" />
        </svg>
        <span className="text-gray-700 leading-snug">Liseré violet et pastille « Constaté, non validé » : un relevé propose une autre valeur, pas encore validée par un autre responsable. Différent du pointillé gris (état déclaré).</span>
      </div>
      {substitution && (
        <p className="leading-snug text-gray-700">Sur un tronçon à pastille, la couleur et le motif du trait sont ceux de la valeur proposée, non validée, pas de l'état officiel.</p>
      )}
      {(["OBSERVATION", "DEFAUT", "INSPECTION"] as const).map((n) => (
        <div key={n} className="flex items-center gap-2">
          <span aria-hidden="true" style={{ borderColor: COULEUR_NATURE[n], color: COULEUR_NATURE[n], borderRadius: n === "OBSERVATION" ? "50%" : "3px", transform: n === "DEFAUT" ? "rotate(45deg)" : undefined }} className="inline-flex h-5 w-5 shrink-0 items-center justify-center border-2 text-[10px] font-bold">
            <span style={{ transform: n === "DEFAUT" ? "rotate(-45deg)" : undefined }}>{LETTRE_NATURE[n]}</span>
          </span>
          <span className="text-gray-700">{n === "OBSERVATION" ? "Observation (rond)" : n === "DEFAUT" ? "Défaut (losange)" : "Inspection (carré)"}</span>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <span aria-hidden="true" style={{ borderColor: COULEUR_NATURE.OBSERVATION, borderStyle: "dashed", color: COULEUR_NATURE.OBSERVATION, borderRadius: "50%" }} className="inline-flex h-5 w-5 shrink-0 items-center justify-center border-2 text-[10px] font-bold">O</span>
        <span className="text-gray-700">Contour piqué : relevé à valider</span>
      </div>
      <div className="flex items-center gap-2">
        <svg width="22" height="6" viewBox="0 0 22 6" aria-hidden="true" className="shrink-0"><line x1="0" y1="3" x2="22" y2="3" stroke={COULEUR_TRACE} strokeWidth="3" /></svg>
        <span className="text-gray-700">Trace de roulage (jamais reliée au-delà d'un trou)</span>
      </div>
    </div>
  );
}
