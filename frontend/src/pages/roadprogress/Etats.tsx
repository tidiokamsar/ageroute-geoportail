import {
  ETATS_VISUELS, STATUTS_CHANTIER, STATUTS_CHANTIER_VISUELS, STATUTS_VALIDATION, etatVisuel, phraseEtats, totalEtats, type ResumeEtats,
} from "../../lib/roadprogressCarte";

/**
 * Etats visuels du visualiseur : SYMBOLE + LIBELLE + couleur (jamais la couleur seule, cahier 9 et WCAG 1.4.1).
 */

export function EtatActivite({ statut }: { statut: string }) {
  const e = etatVisuel(statut);
  return (
    <span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium" style={{ borderColor: e.couleur, color: e.couleur }}>
      <span aria-hidden="true" className="font-bold">{e.symbole}</span>
      {e.libelle}
    </span>
  );
}

/** Resume par etat d'une section ou d'un projet : un compteur PAR ETAT, jamais un etat fusionne. */
export function ResumeEtatsActivites({ etats }: { etats: ResumeEtats | undefined }) {
  if (totalEtats(etats) === 0) return <span className="text-xs text-gray-700">Aucune activité documentée</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" aria-label={`Activités : ${phraseEtats(etats)}`} role="img">
      {STATUTS_VALIDATION.filter((s) => (etats?.[s] ?? 0) > 0).map((s) => (
        <span key={s} className="inline-flex items-center gap-0.5 rounded border px-1 text-xs font-semibold" style={{ borderColor: ETATS_VISUELS[s].couleur, color: ETATS_VISUELS[s].couleur }}>
          <span aria-hidden="true">{ETATS_VISUELS[s].symbole}</span>
          <span aria-hidden="true">{etats![s]}</span>
        </span>
      ))}
    </span>
  );
}

/** Echantillon de trait (SVG) : le MOTIF porte l'information, la couleur la double. */
function Trait({ couleur, motif, epaisseur = 4 }: { couleur: string; motif: string | undefined; epaisseur?: number }) {
  return (
    <svg width="36" height="10" aria-hidden="true" className="shrink-0">
      <line x1="2" y1="5" x2="34" y2="5" stroke={couleur} strokeWidth={epaisseur} strokeDasharray={motif} strokeLinecap="butt" />
    </svg>
  );
}

export function LegendeExplorer({ modeProjet }: { modeProjet: boolean }) {
  return (
    <section aria-labelledby="rp-legende-titre" className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
      <h2 id="rp-legende-titre" className="mb-2 font-semibold text-navy">Légende</h2>
      {!modeProjet ? (
        <>
          <p className="mb-1 text-xs text-gray-700">Chantiers : statut lu dans le module Chantiers (trait et libellé).</p>
          <ul className="space-y-1">
            {STATUTS_CHANTIER.map((s) => (
              <li key={s} className="flex items-center gap-2"><Trait couleur={STATUTS_CHANTIER_VISUELS[s].couleur} motif={STATUTS_CHANTIER_VISUELS[s].trait} />{STATUTS_CHANTIER_VISUELS[s].libelle}</li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <ul className="space-y-1">
            <li className="flex items-center gap-2"><Trait couleur="#1a2942" motif={undefined} epaisseur={6} />Section de travaux avec activités documentées</li>
            <li className="flex items-center gap-2"><Trait couleur="#6b7280" motif="4 6" epaisseur={4} />Section sans activité documentée</li>
            <li className="flex items-center gap-2"><Trait couleur="#9ca3af" motif="1 6" epaisseur={3} />Section écartée par les filtres</li>
          </ul>
          <p className="mt-2 text-xs text-gray-700">Repère d'une section : nombre d'activités par état.</p>
          <ul className="mt-1 space-y-1">
            {STATUTS_VALIDATION.map((s) => (
              <li key={s} className="flex items-center gap-2">
                <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded border text-xs font-bold" style={{ borderColor: ETATS_VISUELS[s].couleur, color: ETATS_VISUELS[s].couleur }}>{ETATS_VISUELS[s].symbole}</span>
                {ETATS_VISUELS[s].libelle}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-2 text-xs text-gray-700">
        La couleur d'une section ne résume jamais l'état de ses activités : ouvrez sa fiche pour lire chacune. Aucun pourcentage n'est calculé ici.
      </p>
    </section>
  );
}
