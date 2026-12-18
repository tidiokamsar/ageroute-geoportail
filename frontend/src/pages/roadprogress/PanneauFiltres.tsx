import { useId } from "react";
import {
  ETATS_VISUELS, STATUTS_CHANTIER, STATUTS_CHANTIER_VISUELS, STATUTS_VALIDATION, filtresReferentielActifs,
  type EntreeCatalogue, type FiltresExplorer,
} from "../../lib/roadprogressCarte";

/**
 * Filtres de l'Explorer. Tous sont appliques COTE SERVEUR (le perimetre aussi) ; l'adresse les porte. Le filtre de periode ne place jamais une
 * activite non datee : elle est ecartee et comptee (le volet le dit). Le filtre de TRONCON (Lot 1) suit la regle servie : troncon principal du
 * chantier ou troncon d'une section en vigueur ; la liste vient de la couche referentiel, elle peut etre tronquee.
 */
export function PanneauFiltres({ filtres, onChange, catalogue, regions, enProjet, troncons, tronconsTronque }: {
  filtres: FiltresExplorer;
  onChange: (f: FiltresExplorer) => void;
  catalogue: EntreeCatalogue[] | undefined;
  regions: { id: number; nom: string }[] | undefined;
  enProjet: boolean;
  /** Troncons du referentiel visible par le compte (codes et noms), pour le filtre du meme nom. */
  troncons?: { id: string; code: string; nom: string }[];
  tronconsTronque?: boolean;
}) {
  const id = useId();
  const basculer = (liste: string[] | undefined, v: string) => {
    const l = new Set(liste ?? []);
    if (l.has(v)) l.delete(v); else l.add(v);
    return [...l];
  };
  const actif = Boolean(filtres.regionId || filtres.statut?.length || filtres.activite?.length || filtres.statutValidation?.length || filtres.du || filtres.au || filtresReferentielActifs(filtres));
  return (
    <form aria-label="Filtres de la carte" className="space-y-3 rounded-lg border border-gray-200 bg-white p-3 text-sm" onSubmit={(e) => e.preventDefault()}>
      {!enProjet && (
        <>
          <div>
            <label htmlFor={`${id}-region`} className="block font-medium text-gray-900">Région</label>
            <select
              id={`${id}-region`}
              value={filtres.regionId ?? ""}
              onChange={(e) => onChange({ ...filtres, regionId: e.target.value ? Number(e.target.value) : undefined })}
              className="mt-1 min-h-11 w-full rounded border border-gray-300 px-2"
            >
              <option value="">Toutes les régions de votre périmètre</option>
              {(regions ?? []).map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-troncon`} className="block font-medium text-gray-900">Tronçon</label>
            <select
              id={`${id}-troncon`}
              value={filtres.tronconId ?? ""}
              onChange={(e) => onChange({ ...filtres, tronconId: e.target.value || undefined })}
              className="mt-1 min-h-11 w-full rounded border border-gray-300 px-2"
            >
              <option value="">Tous les tronçons touchés</option>
              {filtres.tronconId && !(troncons ?? []).some((t) => t.id === filtres.tronconId) && (
                <option value={filtres.tronconId}>Tronçon choisi (code non listé)</option>
              )}
              {(troncons ?? []).map((t) => <option key={t.id} value={t.id}>{t.code} · {t.nom}</option>)}
            </select>
            <p className="mt-0.5 text-[11px] text-gray-700">
              {tronconsTronque ? "Liste des tronçons tronquée : activez la couche Référentiel et réduisez les catégories pour voir plus de codes." : "Chantiers dont le tronçon principal ou une section en vigueur porte ce tronçon."}
            </p>
          </div>
          <fieldset>
            <legend className="font-medium text-gray-900">Statut du chantier</legend>
            <div className="mt-1 flex flex-wrap gap-x-3">
              {STATUTS_CHANTIER.map((s) => (
                <label key={s} className="inline-flex min-h-11 items-center gap-1.5">
                  <input type="checkbox" checked={filtres.statut?.includes(s) ?? false} onChange={() => onChange({ ...filtres, statut: basculer(filtres.statut, s) })} />
                  {STATUTS_CHANTIER_VISUELS[s].libelle}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      <div>
        <label htmlFor={`${id}-activite`} className="block font-medium text-gray-900">Activité documentée</label>
        <select
          id={`${id}-activite`}
          value={filtres.activite?.[0] ?? ""}
          onChange={(e) => onChange({ ...filtres, activite: e.target.value ? [e.target.value] : undefined })}
          className="mt-1 min-h-11 w-full rounded border border-gray-300 px-2"
        >
          <option value="">Toutes les activités</option>
          {(catalogue ?? []).map((a) => <option key={a.code} value={a.code}>{a.libelle}{a.actif ? "" : " (retirée du catalogue)"}</option>)}
        </select>
      </div>
      <fieldset>
        <legend className="font-medium text-gray-900">État de l'activité</legend>
        <div className="mt-1 flex flex-col">
          {STATUTS_VALIDATION.map((s) => (
            <label key={s} className="inline-flex min-h-11 items-center gap-1.5">
              <input type="checkbox" checked={filtres.statutValidation?.includes(s) ?? false} onChange={() => onChange({ ...filtres, statutValidation: basculer(filtres.statutValidation, s) })} />
              <span aria-hidden="true" className="font-bold" style={{ color: ETATS_VISUELS[s].couleur }}>{ETATS_VISUELS[s].symbole}</span>
              {ETATS_VISUELS[s].libelle}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-medium text-gray-900">Période documentée</legend>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <label className="text-xs text-gray-800">Du
            <input type="date" value={filtres.du ?? ""} onChange={(e) => onChange({ ...filtres, du: e.target.value || undefined })} className="mt-0.5 min-h-11 w-full rounded border border-gray-300 px-1" />
          </label>
          <label className="text-xs text-gray-800">Au
            <input type="date" value={filtres.au ?? ""} onChange={(e) => onChange({ ...filtres, au: e.target.value || undefined })} className="mt-0.5 min-h-11 w-full rounded border border-gray-300 px-1" />
          </label>
        </div>
        <p className="mt-1 text-xs text-gray-700">Une activité sans date n'entre dans aucune période.</p>
      </fieldset>
      {actif && (
        <button type="button" onClick={() => onChange({})} className="min-h-11 w-full rounded border border-gray-300 px-3 font-medium hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">
          Effacer les filtres
        </button>
      )}
    </form>
  );
}
