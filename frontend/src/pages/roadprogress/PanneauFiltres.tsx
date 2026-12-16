import { useId } from "react";
import {
  ETATS_VISUELS, STATUTS_CHANTIER, STATUTS_CHANTIER_VISUELS, STATUTS_VALIDATION, type EntreeCatalogue, type FiltresExplorer,
} from "../../lib/roadprogressCarte";

/**
 * Filtres de l'Explorer. Tous sont appliques COTE SERVEUR (le perimetre aussi) ; l'adresse les porte. Le filtre de periode ne place jamais une
 * activite non datee : elle est ecartee et comptee (le volet le dit).
 */
export function PanneauFiltres({ filtres, onChange, catalogue, regions, enProjet }: {
  filtres: FiltresExplorer;
  onChange: (f: FiltresExplorer) => void;
  catalogue: EntreeCatalogue[] | undefined;
  regions: { id: number; nom: string }[] | undefined;
  enProjet: boolean;
}) {
  const id = useId();
  const basculer = (liste: string[] | undefined, v: string) => {
    const l = new Set(liste ?? []);
    if (l.has(v)) l.delete(v); else l.add(v);
    return [...l];
  };
  const actif = Boolean(filtres.regionId || filtres.statut?.length || filtres.activite?.length || filtres.statutValidation?.length || filtres.du || filtres.au);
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
