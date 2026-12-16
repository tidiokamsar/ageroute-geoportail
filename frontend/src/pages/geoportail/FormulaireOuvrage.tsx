import { useEffect, useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { toast } from "../../lib/toast";
import { parseApiError } from "../../lib/errors";
import { ETAT_LABELS } from "./types";
import { TYPE_OUVRAGE_LABEL } from "./symbols";

/**
 * Modification d'un ouvrage d'art depuis sa fiche de la carte (demande du 15/12/2026) : identification, etat, dimensions,
 * materiaux, remarques et travaux a prevoir. Enregistre par `PUT /api/ouvrages/:id` (ADMIN, GESTIONNAIRE, module « ouvrages »),
 * route existante, auditee. La position se corrige avec « Déplacer », les photos dans l'onglet Photos.
 */

const TYPES = ["PONT", "DALOT", "BUSE", "RADIER", "PONCEAU", "MUR_SOUTENEMENT", "TUNNEL", "PASSERELLE", "VIADUC"] as const;
const ETATS = ["BON", "MOYEN", "MAUVAIS", "CRITIQUE", "NON_EVALUE"] as const;

type Valeurs = Record<string, string>;

const TEXTES = ["nom", "code", "ficheNumero", "materiau", "materiauTablier", "materiauAppuis", "materiauPiles", "materiauAutre", "remarques", "travauxAPrevoir"] as const;
const NOMBRES = ["pk", "longueurM", "largeurM", "hauteurM", "gabaritT", "nbTravees", "longueurTravee", "anneeConstruction"] as const;

const LIBELLES: Record<string, string> = {
  nom: "Nom", code: "Code", ficheNumero: "N° de fiche", type: "Type", etat: "État", pk: "PK (km)", longueurM: "Longueur (m)",
  largeurM: "Largeur (m)", hauteurM: "Hauteur (m)", gabaritT: "Gabarit (t)", nbTravees: "Nombre de travées", longueurTravee: "Longueur de travée (m)",
  anneeConstruction: "Année de construction", derniereInspectionDate: "Dernière inspection", materiau: "Matériau", materiauTablier: "Matériau du tablier",
  materiauAppuis: "Matériau des appuis", materiauPiles: "Matériau des piles", materiauAutre: "Autre matériau", remarques: "Observations",
  travauxAPrevoir: "Travaux à prévoir",
};

export function versValeurs(o: Record<string, unknown>): Valeurs {
  const v: Valeurs = {};
  for (const k of [...TEXTES, ...NOMBRES, "type", "etat"]) v[k] = o[k] == null ? "" : String(o[k]);
  v.derniereInspectionDate = typeof o.derniereInspectionDate === "string" ? o.derniereInspectionDate.slice(0, 10) : "";
  return v;
}

/** Corps du PUT : seuls les champs modifies, nombres convertis, champ vide = non renseigne (omis). */
export function corpsModification(avant: Valeurs, apres: Valeurs): Record<string, unknown> {
  const corps: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(apres)) {
    if (val === avant[k] || val.trim() === "") continue;
    if ((NOMBRES as readonly string[]).includes(k)) {
      const n = Number(val.replace(",", "."));
      if (Number.isFinite(n)) corps[k] = k === "nbTravees" || k === "anneeConstruction" ? Math.round(n) : n;
    } else corps[k] = val.trim();
  }
  return corps;
}

export function FormulaireOuvrage({ id, onTermine }: { id: string; onTermine: () => void }) {
  const qc = useQueryClient();
  const idf = useId();
  const fiche = useQuery({ queryKey: ["ouvrages", "fiche", id], queryFn: async () => (await api.get<Record<string, unknown>>(`/ouvrages/${id}`)).data });
  const [initial, setInitial] = useState<Valeurs | null>(null);
  const [valeurs, setValeurs] = useState<Valeurs>({});
  const [enCours, setEnCours] = useState(false);
  useEffect(() => {
    if (fiche.data && !initial) { const v = versValeurs(fiche.data); setInitial(v); setValeurs(v); }
  }, [fiche.data, initial]);

  if (fiche.isLoading || !initial) return <p className="p-4 text-sm text-gray-500">{fiche.isError ? "Fiche de l'ouvrage indisponible." : "Chargement de la fiche…"}</p>;

  const maj = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setValeurs((v) => ({ ...v, [k]: e.target.value }));
  const CHAMP = "mt-0.5 w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60";
  const champ = (k: string, type: "text" | "number" | "date" = "text") => (
    <label key={k} className="block text-xs font-medium text-gray-700" htmlFor={`${idf}-${k}`}>
      {LIBELLES[k]}
      <input id={`${idf}-${k}`} type={type} step={type === "number" ? "any" : undefined} value={valeurs[k] ?? ""} onChange={maj(k)} className={CHAMP} />
    </label>
  );

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    const corps = corpsModification(initial!, valeurs);
    if (Object.keys(corps).length === 0) { onTermine(); return; }
    setEnCours(true);
    try {
      await api.put(`/ouvrages/${id}`, corps);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ouvrages"] }),
        qc.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      toast.success("Ouvrage enregistré.");
      onTermine();
    } catch (err) {
      toast.error(parseApiError(err).message);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <form onSubmit={(e) => { void enregistrer(e); }} className="space-y-3 p-4" aria-label="Modifier l'ouvrage">
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500">Identification</legend>
        {champ("nom")}
        <label className="block text-xs font-medium text-gray-700" htmlFor={`${idf}-type`}>
          {LIBELLES.type}
          <select id={`${idf}-type`} value={valeurs.type} onChange={maj("type")} className={CHAMP}>
            {TYPES.map((t) => <option key={t} value={t}>{TYPE_OUVRAGE_LABEL[t] ?? t}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">{champ("code")}{champ("ficheNumero")}</div>
        {champ("pk", "number")}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500">État</legend>
        <label className="block text-xs font-medium text-gray-700" htmlFor={`${idf}-etat`}>
          {LIBELLES.etat}
          <select id={`${idf}-etat`} value={valeurs.etat} onChange={maj("etat")} className={CHAMP}>
            {ETATS.map((x) => <option key={x} value={x}>{ETAT_LABELS[x]}</option>)}
          </select>
        </label>
        {champ("derniereInspectionDate", "date")}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500">Caractéristiques</legend>
        <div className="grid grid-cols-2 gap-2">
          {champ("longueurM", "number")}{champ("largeurM", "number")}{champ("hauteurM", "number")}{champ("gabaritT", "number")}
          {champ("nbTravees", "number")}{champ("longueurTravee", "number")}{champ("anneeConstruction", "number")}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500">Matériaux</legend>
        <div className="grid grid-cols-2 gap-2">
          {champ("materiau")}{champ("materiauTablier")}{champ("materiauAppuis")}{champ("materiauPiles")}{champ("materiauAutre")}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500">Observations</legend>
        {(["remarques", "travauxAPrevoir"] as const).map((k) => (
          <label key={k} className="block text-xs font-medium text-gray-700" htmlFor={`${idf}-${k}`}>
            {LIBELLES[k]}
            <textarea id={`${idf}-${k}`} rows={3} value={valeurs[k] ?? ""} onChange={maj(k)} className={CHAMP} />
          </label>
        ))}
      </fieldset>
      <p className="text-[11px] text-gray-500">La position se corrige avec « Déplacer », les photos dans l'onglet Photos. Toute modification est tracée.</p>
      <div className="flex gap-2">
        <button type="submit" disabled={enCours} className="rounded-lg bg-navy px-3 py-1.5 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50">
          {enCours ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" onClick={onTermine} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">Annuler</button>
      </div>
    </form>
  );
}
