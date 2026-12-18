import { useId, useMemo, useState } from "react";
import { ArrowRight, MapPin, X } from "lucide-react";
import { chercherVilles, cleVille, libelleVille, type Ville } from "../lib/villes";
import { useCatalogueVilles } from "../hooks/useCatalogueVilles";
import { AttributionLocalites } from "./AttributionLocalites";

export function RechercheVille({
  onAppliquer, compact,
}: {
  onAppliquer: (filtre: { a: Ville; b?: Ville } | null) => void;
  compact?: boolean;
}) {
  const { localites, manifeste } = useCatalogueVilles();
  const suggestionsId = useId();
  const [saisie, setSaisie] = useState("");
  const [villeA, setVilleA] = useState<Ville | null>(null);
  const [saisieB, setSaisieB] = useState("");
  const [villeB, setVilleB] = useState<Ville | null>(null);
  const [ouvert, setOuvert] = useState<"a" | "b" | null>(null);

  const suggestions = useMemo(
    () => chercherVilles(ouvert === "b" ? saisieB : saisie, 8, localites),
    [localites, ouvert, saisie, saisieB],
  );

  function choisir(v: Ville) {
    if (ouvert === "b") {
      setVilleB(v);
      setSaisieB(v.nom);
    } else {
      setVilleA(v);
      setSaisie(v.nom);
    }
    setOuvert(null);
  }

  function appliquer() {
    if (villeA) onAppliquer({ a: villeA, b: villeB ?? undefined });
  }

  function toutEffacer() {
    setVilleA(null);
    setVilleB(null);
    setSaisie("");
    setSaisieB("");
    setOuvert(null);
    onAppliquer(null);
  }

  function champ(
    cote: "a" | "b",
    valeur: string,
    selection: Ville | null,
    changer: (valeur: string) => void,
  ) {
    const actif = ouvert === cote;
    const suggestionsChamp = actif ? suggestions.filter((v) => !villeA || cleVille(v) !== cleVille(villeA) || cote === "a") : [];
    return (
      <div className="relative min-w-[9rem] flex-1">
        {cote === "a" && <MapPin className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" aria-hidden="true" />}
        <input
          value={valeur}
          id={suggestionsId + "-" + cote}
          role="combobox"
          aria-controls={actif && !selection ? suggestionsId + "-" + cote + "-liste" : undefined}
          aria-label={cote === "a" ? "Localité de départ" : "Localité d’arrivée"}
          aria-autocomplete="list"
          aria-expanded={actif && !selection}
          onChange={(e) => {
            changer(e.target.value);
            if (cote === "a") setVilleA(null); else setVilleB(null);
            setOuvert(cote);
          }}
          onFocus={() => setOuvert(cote)}
          onBlur={() => { window.setTimeout(() => setOuvert((o) => o === cote ? null : o), 120); }}
          placeholder={cote === "a" ? "Ville ou localité…" : "vers…"}
          className={"w-full rounded-lg border border-gray-200 bg-white py-1.5 " + (cote === "a" ? "pl-8" : "px-2.5") + " pr-7 text-sm text-navy placeholder:text-gray-400 focus:border-navy/40 focus:outline-none focus:ring-2 focus:ring-navy/20"}
        />
        {cote === "a" && valeur && (
          <button type="button" onClick={toutEffacer} aria-label="Effacer les localités" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-navy">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
        {actif && valeur.trim().length >= 2 && !selection && (
          <ul id={suggestionsId + "-" + cote + "-liste"} role="listbox" aria-label="Suggestions de localités" className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-100 bg-white py-1 shadow-lg">
            {suggestionsChamp.map((v) => (
              <li key={cleVille(v)} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choisir(v)}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-navy/5"
                >
                  <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-gray-500" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-medium">{v.nom}</span>
                    <span className="block text-[10px] text-gray-500">{libelleVille(v)}</span>
                  </span>
                </button>
              </li>
            ))}
            {suggestionsChamp.length === 0 && (
              <li className="px-3 py-2 text-xs text-gray-600">Aucune localité correspondante dans le catalogue.</li>
            )}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className={"w-full " + (compact ? "" : "max-w-xl")}>
      <div className="flex flex-wrap items-center gap-1.5">
        {champ("a", saisie, villeA, setSaisie)}
        {villeA && (
          <>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-gray-500" aria-hidden="true" />
            {champ("b", villeB ? villeB.nom : saisieB, villeB, setSaisieB)}
            <button
              type="button"
              onClick={appliquer}
              className="shrink-0 rounded-lg bg-navy px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-navy2"
            >
              Afficher
            </button>
          </>
        )}
      </div>
      <p className="mt-1 text-[10px] leading-snug text-gray-500">
        Choisissez deux localités. Le calcul privilégie les routes nationales et évite les coupures publiées par AGEROUTE.
      </p>
      <AttributionLocalites manifeste={manifeste} className="mt-1" />
    </div>
  );
}
