import { useEffect, useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { toast } from "../../lib/toast";
import { parseApiError } from "../../lib/errors";

/**
 * Modification d'un poste (peage, pesage) ou d'un point noir depuis sa fiche de la carte (16/12/2026) : le bouton « Modifier » de ces
 * fiches n'etait relie a rien. Enregistre par les routes existantes `PUT /api/postes/:id` et `PUT /api/points-noirs/:id` (ADMIN,
 * GESTIONNAIRE, module de l'element), auditees. Seuls les champs modifies partent.
 */

type Genre = "poste" | "pointNoir";
type Champ = { cle: string; libelle: string; type: "texte" | "long" | "nombre" | "entier" | "choix"; options?: { v: string; l: string }[] };

const CHAMPS: Record<Genre, Champ[]> = {
  poste: [
    { cle: "nom", libelle: "Nom", type: "texte" },
    { cle: "type", libelle: "Type", type: "choix", options: [{ v: "PEAGE", l: "Péage" }, { v: "PESAGE", l: "Pesage" }] },
    { cle: "statut", libelle: "Statut", type: "choix", options: [{ v: "EN_SERVICE", l: "En service" }, { v: "HORS_SERVICE", l: "Hors service" }, { v: "EN_CONSTRUCTION", l: "En construction" }] },
    { cle: "pk", libelle: "PK (km)", type: "nombre" },
    { cle: "traficJma", libelle: "Trafic moyen journalier", type: "entier" },
    { cle: "recettesMensuellesGnf", libelle: "Recettes mensuelles (GNF)", type: "nombre" },
  ],
  pointNoir: [
    { cle: "description", libelle: "Description", type: "long" },
    { cle: "gravite", libelle: "Gravité", type: "choix", options: [{ v: "FAIBLE", l: "Faible" }, { v: "MOYENNE", l: "Moyenne" }, { v: "FORTE", l: "Forte" }] },
    { cle: "nbAccidents", libelle: "Nombre d'accidents", type: "entier" },
    { cle: "pk", libelle: "PK (km)", type: "nombre" },
    { cle: "causes", libelle: "Causes", type: "long" },
    { cle: "mesuresCorrectives", libelle: "Mesures correctives", type: "long" },
  ],
};

const ROUTE: Record<Genre, string> = { poste: "postes", pointNoir: "points-noirs" };

/** Corps du PUT : seuls les champs modifies, nombres convertis ; un champ vide n'est pas envoye. */
export function corpsElement(genre: Genre, avant: Record<string, string>, apres: Record<string, string>): Record<string, unknown> {
  const corps: Record<string, unknown> = {};
  for (const c of CHAMPS[genre]) {
    const v = apres[c.cle] ?? "";
    if (v === (avant[c.cle] ?? "") || v.trim() === "") continue;
    if (c.type === "nombre" || c.type === "entier") {
      const n = Number(v.replace(",", "."));
      if (Number.isFinite(n)) corps[c.cle] = c.type === "entier" ? Math.round(n) : n;
    } else corps[c.cle] = v.trim();
  }
  return corps;
}

export function FormulaireElementCarte({ genre, id, onTermine }: { genre: Genre; id: string; onTermine: () => void }) {
  const qc = useQueryClient();
  const idf = useId();
  const fiche = useQuery({ queryKey: [ROUTE[genre], "fiche", id], queryFn: async () => (await api.get<Record<string, unknown>>(`/${ROUTE[genre]}/${id}`)).data });
  const [initial, setInitial] = useState<Record<string, string> | null>(null);
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  const [enCours, setEnCours] = useState(false);
  useEffect(() => {
    if (fiche.data && !initial) {
      const v = Object.fromEntries(CHAMPS[genre].map((c) => [c.cle, fiche.data![c.cle] == null ? "" : String(fiche.data![c.cle])]));
      setInitial(v); setValeurs(v);
    }
  }, [fiche.data, initial, genre]);

  if (!initial) return <p className="p-4 text-sm text-gray-500">{fiche.isError ? "Fiche indisponible." : "Chargement de la fiche…"}</p>;

  const CL = "mt-0.5 w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60";
  const maj = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setValeurs((v) => ({ ...v, [k]: e.target.value }));

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    const corps = corpsElement(genre, initial!, valeurs);
    if (Object.keys(corps).length === 0) { onTermine(); return; }
    setEnCours(true);
    try {
      await api.put(`/${ROUTE[genre]}/${id}`, corps);
      await qc.invalidateQueries({ queryKey: [ROUTE[genre]] });
      toast.success("Modifications enregistrées.");
      onTermine();
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form onSubmit={(e) => { void enregistrer(e); }} className="space-y-2 p-4" aria-label={genre === "poste" ? "Modifier le poste" : "Modifier le point noir"}>
      {CHAMPS[genre].map((c) => (
        <label key={c.cle} className="block text-xs font-medium text-gray-700" htmlFor={`${idf}-${c.cle}`}>
          {c.libelle}
          {c.type === "choix" ? (
            <select id={`${idf}-${c.cle}`} value={valeurs[c.cle]} onChange={maj(c.cle)} className={CL}>
              {c.options!.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
            </select>
          ) : c.type === "long" ? (
            <textarea id={`${idf}-${c.cle}`} rows={3} value={valeurs[c.cle]} onChange={maj(c.cle)} className={CL} />
          ) : (
            <input id={`${idf}-${c.cle}`} type={c.type === "texte" ? "text" : "number"} step="any" value={valeurs[c.cle]} onChange={maj(c.cle)} className={CL} />
          )}
        </label>
      ))}
      <p className="text-[11px] text-gray-500">Toute modification est tracée.</p>
      <div className="flex gap-2">
        <button type="submit" disabled={enCours} className="rounded-lg bg-navy px-3 py-1.5 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50">
          {enCours ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" onClick={onTermine} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">Annuler</button>
      </div>
    </form>
  );
}
