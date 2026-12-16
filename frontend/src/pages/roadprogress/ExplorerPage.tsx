import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FONDS, FOND_PAR_DEFAUT, type CleFond } from "../../components/decision/carte/fonds";
import {
  ecrireFiltres, filtresActivitesActifs, lireFiltres, phraseEtats, statutChantierVisuel, type FiltresExplorer,
} from "../../lib/roadprogressCarte";
import { messageErreur, useCarteProjet, useCarteProjets, useCatalogueActivites, useOuvragesProjet, useRegions } from "../../lib/roadprogressCarteApi";
import { CarteExplorer } from "./CarteExplorer";
import { LegendeExplorer, ResumeEtatsActivites } from "./Etats";
import { FicheOuvrage, FicheProjet, FicheSection } from "./Fiches";
import { PanneauFiltres } from "./PanneauFiltres";

/**
 * RoadProgress Visualizer, mode EXPLORER (Lot 2) : `/chantiers/evolution`, espace « Travaux et budget ».
 *
 * Carte dominante, filtres et legende a gauche, fiche de consultation a droite. Tout l'etat (projet, selection, filtres, fond) vit dans
 * l'ADRESSE : un lien rouvre la meme vue, et le mode Presenter (Lot 5) la reprendra sans perte de contexte (cahier 6).
 *
 * Lecture seule : aucune saisie ici. Les donnees viennent de l'agregateur `/api/v2/roadprogress`, qui applique a chaque requete les droits
 * du module source (Chantiers) et le perimetre regional du compte. Aucun champ financier n'est servi.
 */
export function ExplorerPage() {
  const [params, setParams] = useSearchParams();
  const filtres = useMemo(() => lireFiltres(params), [params]);
  const projetId = params.get("projet");
  const sectionId = params.get("section");
  const ouvrageId = params.get("ouvrage");
  const fondParam = params.get("fond");
  const fond: CleFond = fondParam && fondParam in FONDS ? (fondParam as CleFond) : FOND_PAR_DEFAUT;
  const [recherche, setRecherche] = useState("");

  const maj = useCallback((modif: (p: URLSearchParams) => void) => {
    const n = new URLSearchParams(params);
    modif(n);
    setParams(n, { replace: false });
  }, [params, setParams]);

  const catalogue = useCatalogueActivites();
  const regions = useRegions();
  const carte = useCarteProjets(filtres);
  const projet = useCarteProjet(projetId, filtres);
  const ouvrages = useOuvragesProjet(projetId);

  const choisirProjet = (id: string) => maj((p) => { p.set("projet", id); p.delete("section"); p.delete("ouvrage"); });
  const choisirSection = (id: string) => maj((p) => { p.set("section", id); p.delete("ouvrage"); });
  const choisirOuvrage = (id: string) => maj((p) => { p.set("ouvrage", id); p.delete("section"); });
  const fermerProjet = () => maj((p) => { p.delete("projet"); p.delete("section"); p.delete("ouvrage"); });
  const fermerDetail = () => maj((p) => { p.delete("section"); p.delete("ouvrage"); });
  const changerFiltres = (f: FiltresExplorer) => setParams(ecrireFiltres(params, f));

  const projets = carte.data?.projets ?? [];
  const visibles = recherche.trim()
    ? projets.filter((x) => x.intitule.toLowerCase().includes(recherche.trim().toLowerCase()) || (x.referenceReseauNational ?? "").toLowerCase().includes(recherche.trim().toLowerCase()))
    : projets;
  const nonLocalises = projets.filter((x) => x.geometrie === null);
  const ouvrage = ouvrageId ? ouvrages.data?.ouvrages.find((o) => o.id === ouvrageId) ?? null : null;
  const selection = sectionId ? { type: "section" as const, id: sectionId } : ouvrageId ? { type: "ouvrage" as const, id: ouvrageId } : projetId ? { type: "projet" as const, id: projetId } : null;

  return (
    <div className="flex flex-col gap-3">
      <header>
        <h1 className="text-xl font-semibold text-navy">Évolution des travaux</h1>
        <p className="text-sm text-gray-700">
          Où, quoi et quand les travaux sont documentés, chantier par chantier. Consultation seulement : les sources restent les modules Chantiers,
          Tronçons et Ouvrages. Aucun montant ni avancement calculé n'est montré.
        </p>
      </header>

      <div className="grid gap-3 xl:grid-cols-[18rem_minmax(0,1fr)_24rem]">
        <aside aria-label="Filtres et légende" className="space-y-3">
          <PanneauFiltres filtres={filtres} onChange={changerFiltres} catalogue={catalogue.data} regions={regions.data} enProjet={projetId !== null} />
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
            <label htmlFor="rp-fond" className="block font-medium text-gray-900">Fond de plan</label>
            <select id="rp-fond" value={fond} onChange={(e) => maj((p) => p.set("fond", e.target.value))} className="mt-1 min-h-11 w-full rounded border border-gray-300 px-2">
              {(Object.keys(FONDS) as CleFond[]).map((k) => <option key={k} value={k}>{FONDS[k].label}</option>)}
            </select>
          </div>
          <LegendeExplorer modeProjet={projetId !== null} />
        </aside>

        <section aria-label="Carte" className="h-[min(78vh,760px)] min-h-[420px]">
          <CarteExplorer
            fond={fond}
            projets={visibles}
            projet={projetId ? projet.data ?? null : null}
            ouvrages={ouvrages.data?.ouvrages ?? []}
            filtreActivitesActif={filtresActivitesActifs(filtres)}
            selection={selection}
            onChoisirProjet={choisirProjet}
            onChoisirSection={choisirSection}
            onChoisirOuvrage={choisirOuvrage}
          />
        </section>

        <aside aria-label="Fiche" className="max-h-[min(78vh,760px)] overflow-y-auto rounded-lg border border-gray-200 bg-white p-3">
          {!projetId && (
            <div className="text-sm">
              <h2 className="text-base font-semibold text-navy">Chantiers</h2>
              {carte.isLoading && <p role="status">Chargement des chantiers…</p>}
              {carte.isError && (
                <div role="alert" className="text-red-700">
                  <p>{messageErreur(carte.error).message}</p>
                  <button type="button" onClick={() => carte.refetch()} className="mt-1 min-h-11 rounded border border-red-300 px-3">Réessayer</button>
                </div>
              )}
              {carte.data && (
                <>
                  <p role="status" className="text-xs text-gray-700">
                    {carte.data.total} chantier(s) dans votre périmètre avec ces filtres{carte.data.tronque ? `, ${carte.data.projets.length} affichés (liste tronquée)` : ""} ;
                    {" "}{carte.data.nonLocalises} non localisé(s), listé(s) sans être placé(s) sur la carte.
                  </p>
                  <label htmlFor="rp-recherche" className="mt-2 block font-medium text-gray-900">Rechercher un chantier</label>
                  <input id="rp-recherche" type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Intitulé ou référence (RN1#2)" className="mt-1 min-h-11 w-full rounded border border-gray-300 px-2" />
                  {visibles.length === 0 ? <p className="mt-2 text-gray-700">Aucun chantier avec ces critères.</p> : (
                    <ul className="mt-2 divide-y divide-gray-100 rounded border border-gray-200" aria-label="Chantiers">
                      {visibles.map((x) => (
                        <li key={x.id}>
                          <button type="button" onClick={() => choisirProjet(x.id)} className="flex min-h-11 w-full flex-col items-start gap-0.5 px-2 py-1.5 text-left hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/60">
                            <span className="font-medium">{x.intitule}</span>
                            <span className="text-xs text-gray-700">
                              {statutChantierVisuel(x.statut).libelle} · {x.region ?? "Région non renseignée"} · {x.sectionsEnVigueur} section(s){x.geometrie === null ? " · non localisé" : ""}
                            </span>
                            <ResumeEtatsActivites etats={x.etatsActivites} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {nonLocalises.length > 0 && (
                    <p className="mt-2 text-xs text-amber-900">Non localisés : un chantier sans géométrie propre et sans section localisable n'est jamais placé au hasard sur la carte.</p>
                  )}
                </>
              )}
            </div>
          )}

          {projetId && projet.isLoading && <p role="status" className="text-sm">Chargement du chantier…</p>}
          {projetId && projet.isError && (
            <div role="alert" className="text-sm text-red-700">
              <p>{messageErreur(projet.error).message}</p>
              <button type="button" onClick={fermerProjet} className="mt-1 min-h-11 rounded border border-gray-300 px-3 text-gray-900">Retour à la carte nationale</button>
            </div>
          )}
          {projetId && projet.data && sectionId && <FicheSection id={sectionId} onFermer={fermerDetail} />}
          {projetId && projet.data && !sectionId && ouvrage && <FicheOuvrage ouvrage={ouvrage} onFermer={fermerDetail} />}
          {projetId && projet.data && !sectionId && !ouvrage && (
            <FicheProjet
              donnees={projet.data}
              ouvrages={ouvrages.data?.ouvrages ?? []}
              methodeOuvrages={ouvrages.data?.methode ?? null}
              filtreActif={filtresActivitesActifs(filtres)}
              sectionChoisie={sectionId}
              onChoisirSection={choisirSection}
              onChoisirOuvrage={choisirOuvrage}
              onFermer={fermerProjet}
            />
          )}
          {projetId && projet.data && (
            <p className="sr-only" aria-live="polite">{`${projet.data.projet.intitule} : ${projet.data.sections.length} section(s), ${phraseEtats(
              projet.data.sections.reduce((r, s) => { for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] += s.etats[k]; return r; }, { A_VALIDER: 0, VALIDE: 0, A_CORRIGER: 0, REJETE: 0 }),
            )}`}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
