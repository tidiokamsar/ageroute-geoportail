import { useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FONDS, FOND_PAR_DEFAUT, type CleFond } from "../../components/decision/carte/fonds";
import {
  ecrireCouches, ecrireFiltres, ecrireOpacites, filtresActivitesActifs, lireCouches, lireFiltres, lireOpacites,
  phraseEtats, statutChantierVisuel, type CleCouche, type EtatCouches, type FiltresExplorer, type Opacites,
} from "../../lib/roadprogressCarte";
import {
  messageErreur, useCarteProjet, useCarteProjets, useCatalogueActivites, useOuvragesProjet, useOuvragesReferentiel,
  useReferentielCarte, useRegions,
} from "../../lib/roadprogressCarteApi";
import { CarteExplorer, type VueCarteExplorer } from "./CarteExplorer";
import { LegendeExplorer, ResumeEtatsActivites } from "./Etats";
import { FicheActivite, FicheOuvrage, FicheProjet, FicheSection } from "./Fiches";
import { OngletChronologie, OngletDocuments, useChronologiePartagee } from "./ChronologieOnglet";
import { PanneauCouches, type EtatVoirieLocale } from "./PanneauCouches";
import { PanneauFiltres } from "./PanneauFiltres";
import { GalerieChronologie } from "./GalerieChronologie";
import { PreuvesProjet } from "./PreuvesProjet";
import { PresentationProjet } from "./PresentationProjet";
import { ExportProjet } from "./ExportProjet";
import { QualiteProjet } from "./QualiteProjet";
import { RechercheTransversale } from "./RechercheTransversale";
import { TerrainProjet } from "./TerrainProjet";
import { lireOnglet, type OngletProjet } from "../../lib/roadprogressCarte";

import { useQuery } from "@tanstack/react-query";
import { lireSections, MENTION_NON_VERIFIE } from "../../lib/reseauNational";

function axeInventaire(reference: string | null) {
  const match = reference?.trim().match(/^RN\s*(\d+)(?=$|\s|#)/i);
  return match ? `RN${Number(match[1])}` : null;
}

function normaliserRecherche(texte: string) {
  return texte.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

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
  // Lot 2 dossiers 360 : l'onglet ouvert de la fiche projet et l'activite consultee vivent dans l'ADRESSE (§5.4 :
  // ouvrir une fiche puis revenir conserve le projet, la section, les filtres et la periode).
  const onglet = lireOnglet(params);
  const activiteId = params.get("activite");
  const focusLat = Number(params.get("focusLat"));
  const focusLon = Number(params.get("focusLon"));
  const fondParam = params.get("fond");
  const fond: CleFond = fondParam && fondParam in FONDS ? (fondParam as CleFond) : FOND_PAR_DEFAUT;
  const [recherche, setRecherche] = useState("");
  const [vueCarte, setVueCarte] = useState<VueCarteExplorer>();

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
  // Chronologie partagee par la galerie, l'onglet Chronologie, l'onglet Documents, l'onglet Terrain et le bloc
  // Qualite : une seule cle de requete, une seule reponse (cache react-query).
  const chrono = useChronologiePartagee(projetId);

  // Lot 1 : les couches vivent dans l'adresse comme les filtres. La voirie locale (source externe, 262 000 objets) est
  // DESACTIVEE par defaut : elle se charge par emprise, a partir du zoom 12 seulement.
  const couches = useMemo(() => lireCouches(params), [params]);
  const opacites = useMemo(() => lireOpacites(params), [params]);
  const [etatVoirie, setEtatVoirie] = useState<EtatVoirieLocale | null>(null);
  const referentiel = useReferentielCarte(filtres, couches.referentiel);
  const ouvragesReferentiel = useOuvragesReferentiel(filtres, couches.ouvrages && !projetId);
  const changerCouches = (e: EtatCouches) => setParams(ecrireCouches(ecrireOpacites(params, opacites), e));
  const changerOpacite = (cle: CleCouche, valeur: number) => {
    const o: Opacites = { ...opacites, [cle]: valeur };
    setParams(ecrireOpacites(ecrireCouches(params, couches), o));
  };

  const choisirProjet = (id: string) => maj((p) => { p.set("projet", id); p.delete("section"); p.delete("ouvrage"); p.delete("activite"); p.delete("focusLat"); p.delete("focusLon"); });
  const choisirSection = (id: string) => maj((p) => { p.set("section", id); p.delete("ouvrage"); p.delete("activite"); p.delete("focusLat"); p.delete("focusLon"); });
  const choisirOuvrage = (id: string) => maj((p) => { p.set("ouvrage", id); p.delete("section"); p.delete("activite"); });
  const choisirActivite = (id: string) => maj((p) => { p.set("activite", id); });
  const fermerActivite = () => maj((p) => { p.delete("activite"); });
  const majOnglet = (o: OngletProjet) => maj((p) => { if (o === "synthese") p.delete("onglet"); else p.set("onglet", o); });
  const fermerProjet = () => maj((p) => { p.delete("projet"); p.delete("section"); p.delete("ouvrage"); p.delete("activite"); p.delete("focusLat"); p.delete("focusLon"); });
  const fermerDetail = () => maj((p) => { p.delete("section"); p.delete("ouvrage"); p.delete("activite"); });
  const changerFiltres = (f: FiltresExplorer) => setParams(ecrireFiltres(params, f));

  const projets = carte.data?.projets ?? [];
  const axe = params.get("axe") ?? "";
  const pkTexte = params.get("pk") ?? "";
  const pk = /^\d+(?:[.,]\d+)?$/.test(pkTexte.trim()) ? Number(pkTexte.replace(",", ".")) : null;
  const terme = normaliserRecherche(recherche);
  const briefing = useRef<HTMLDialogElement>(null);
  const [presenter,setPresenter] = useState(false);
  const [reseau, setReseau] = useState(false);
  const catalogueRN = useQuery({queryKey:["rp","axes"], queryFn:()=>lireSections({}, false), enabled:reseau, retry:false});
  const sectionsRN = useQuery({queryKey:["rp","axe",axe], queryFn:()=>lireSections({route:axe}), enabled:reseau && /^RN[0-9]{1,3}$/.test(axe), retry:false});
  const parcours = reseau && axe ? [...(sectionsRN.data ?? [])].sort((a,b)=>a.rang-b.rang) : [];
  const axes = [...new Set([...(reseau ? catalogueRN.data ?? [] : []).map(s=>s.route), ...projets.map((x) => axeInventaire(x.referenceReseauNational)).filter((a): a is string => a !== null)])]
    .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  const atlas = params.get("atlas")==="1";
  const visibles = projets.filter((x) => {
    if (atlas && (x.statut!=="TERMINE" || !x.etatsActivites.VALIDE)) return false;
    if (terme && !normaliserRecherche(`${x.intitule} ${x.referenceReseauNational ?? ""}`).includes(terme)) return false;
    if (axe && axeInventaire(x.referenceReseauNational) !== axe) return false;
    if (!axe || pk === null) return true;
    if (x.pkDebut === null || x.pkFin === null) return false;
    return pk >= Math.min(x.pkDebut, x.pkFin) && pk <= Math.max(x.pkDebut, x.pkFin);
  });
  const nonLocalises = projets.filter((x) => x.geometrie === null);
  const ouvrage = ouvrageId ? ouvrages.data?.ouvrages.find((o) => o.id === ouvrageId) ?? null : null;
  // Vue nationale : un ouvrage du REFERENTIEL peut etre ouvert depuis la carte (RP-F-007). Sa fiche est celle du geoportail,
  // la meme que dans un projet ; seul le retour change de libelle.
  const ouvrageNational = !projetId && ouvrageId ? ouvragesReferentiel.data?.ouvrages.find((o) => o.id === ouvrageId) ?? null : null;
  const selection = sectionId ? { type: "section" as const, id: sectionId } : ouvrageId ? { type: "ouvrage" as const, id: ouvrageId } : projetId ? { type: "projet" as const, id: projetId } : null;

  // Fil d'Ariane (RP-F-007) : chaque etape remonte d'un niveau dans l'adresse, sans jamais perdre les filtres de donnees.
  const nomRegion = regions.data?.find((r) => r.id === filtres.regionId)?.nom ?? "Région";
  const titreProjet = projet.data?.projet.intitule ?? "Projet";
  const sectionChoisie = projet.data?.sections.find((s) => s.id === sectionId) ?? null;
  const titreOuvrage = ouvrage?.nom ?? ouvrageNational?.nom ?? "Ouvrage";
  const retourNational = () => maj((p) => { p.delete("projet"); p.delete("section"); p.delete("ouvrage"); p.delete("focusLat"); p.delete("focusLon"); p.delete("region"); });
  const retourRegion = () => maj((p) => { p.delete("projet"); p.delete("section"); p.delete("ouvrage"); p.delete("focusLat"); p.delete("focusLon"); });
  const vueInitiale = Number.isFinite(focusLat) && Number.isFinite(focusLon) && params.has("focusLat") && params.has("focusLon")
    ? { centre: [focusLat, focusLon] as [number, number], zoom: 14 }
    : undefined;
  const localiserEvenement = (evenement: import("../../lib/roadprogressApi").EvenementRp) => maj((p) => {
    if (evenement.type === "ACTIVITE" && evenement.sectionId) {
      p.set("section", evenement.sectionId); p.delete("ouvrage"); p.delete("focusLat"); p.delete("focusLon");
    } else if ("lat" in evenement && evenement.lat != null && evenement.lon != null) {
      p.set("focusLat", String(evenement.lat)); p.set("focusLon", String(evenement.lon)); p.delete("section"); p.delete("ouvrage");
    }
  });

  return (
    <div className="flex flex-col gap-3">
      <header>
        <h1 className="text-xl font-semibold text-navy">Évolution des travaux</h1>
        <p className="text-sm text-gray-700">
          Où, quoi et quand les travaux sont documentés, chantier par chantier. Consultation seulement : les sources restent les modules Chantiers,
          Tronçons et Ouvrages. Aucun montant ni avancement calculé n'est montré.
        </p>
        <nav aria-label="Fil d'Ariane" className="mt-1 text-sm">
          <ol className="flex flex-wrap items-center gap-1">
            <li>
              {projetId || filtres.regionId
                ? <button type="button" className="underline text-navy min-h-11" onClick={retourNational}>National</button>
                : <span aria-current="page" className="font-medium text-gray-900">National</span>}
            </li>
            {filtres.regionId && (
              <li className="flex items-center gap-1">
                <span aria-hidden="true" className="text-gray-500">›</span>
                {projetId
                  ? <button type="button" className="underline text-navy min-h-11" onClick={retourRegion}>{nomRegion}</button>
                  : <span aria-current="page" className="font-medium text-gray-900">{nomRegion}</span>}
              </li>
            )}
            {projetId && (
              <li className="flex items-center gap-1">
                <span aria-hidden="true" className="text-gray-500">›</span>
                {sectionId || ouvrageId
                  ? <button type="button" className="underline text-navy min-h-11" onClick={fermerDetail}>{titreProjet}</button>
                  : <span aria-current="page" className="font-medium text-gray-900">{titreProjet}</span>}
              </li>
            )}
            {sectionId && sectionChoisie && (
              <li className="flex items-center gap-1">
                <span aria-hidden="true" className="text-gray-500">›</span>
                <span aria-current="page" className="font-medium text-gray-900">Section {sectionChoisie.troncon.code}</span>
              </li>
            )}
            {ouvrageId && (ouvrage || ouvrageNational) && (
              <li className="flex items-center gap-1">
                <span aria-hidden="true" className="text-gray-500">›</span>
                <span aria-current="page" className="font-medium text-gray-900">{titreOuvrage}</span>
              </li>
            )}
          </ol>
        </nav>
      </header>

      <div className="grid gap-3 xl:grid-cols-[18rem_minmax(0,1fr)_24rem]">
        <aside aria-label="Filtres et légende" className="space-y-3">
          <PanneauFiltres
            filtres={filtres}
            onChange={changerFiltres}
            catalogue={catalogue.data}
            regions={regions.data}
            enProjet={projetId !== null}
            troncons={(referentiel.data?.troncons ?? []).map((t) => ({ id: t.id, code: t.code, nom: t.nom }))}
            tronconsTronque={referentiel.data?.tronque ?? false}
          />
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
            <label htmlFor="rp-fond" className="block font-medium text-gray-900">Fond de plan</label>
            <select id="rp-fond" value={fond} onChange={(e) => maj((p) => p.set("fond", e.target.value))} className="mt-1 min-h-11 w-full rounded border border-gray-300 px-2">
              {(Object.keys(FONDS) as CleFond[]).map((k) => <option key={k} value={k}>{FONDS[k].label}</option>)}
            </select>
          </div>
          <PanneauCouches
            etat={couches}
            opacites={opacites}
            onChangeEtat={changerCouches}
            onChangeOpacite={changerOpacite}
            onChangeFiltres={changerFiltres}
            filtres={filtres}
            referentiel={referentiel.data}
            ouvrages={ouvragesReferentiel.data}
            etatVoirie={etatVoirie}
          />
          {!projetId && carte.data && <>
            <button type="button" className="min-h-11 rounded bg-navy px-3 text-white" onClick={()=>{briefing.current?.showModal();setPresenter(true);}}>Présenter la sélection</button>
            <dialog ref={briefing} aria-label="Briefing géographique" onClose={()=>setPresenter(false)} className="fixed inset-0 m-0 h-full max-h-full w-full max-w-full p-0">
              {presenter && <div className="flex h-full flex-col">
                <header className="flex items-center justify-between bg-navy p-3 text-white">
                  <h2>{atlas ? "Atlas des réalisations" : "Évolution des travaux"} · {filtres.regionId ? visibles[0]?.region ?? "Sélection régionale" : "Guinée"} {axe} · {visibles.length} chantier(s) dont {visibles.filter(x=>!x.geometrie).length} sans tracé {carte.data.tronque && " · liste tronquée"}</h2>
                  <button type="button" className="min-h-11 rounded border px-3" onClick={()=>briefing.current?.close()}>Quitter le briefing</button>
                </header>
                <div className="min-h-0 flex-1">
                  <CarteExplorer fond={fond} projets={visibles} parcours={parcours} projet={null} ouvrages={[]} filtreActivitesActif={filtresActivitesActifs(filtres)} selection={null}
                    onChoisirProjet={id=>{briefing.current?.close();choisirProjet(id);}} onChoisirSection={()=>undefined} onChoisirOuvrage={()=>undefined} />
                </div>
              </div>}
            </dialog>
          </>}
          <LegendeExplorer modeProjet={projetId !== null} />
          {!projetId && <RechercheTransversale onProjet={choisirProjet} />}
        </aside>

        <section aria-label="Carte" className="h-[min(78vh,760px)] min-h-[420px]">
          <CarteExplorer
            fond={fond}
            projets={visibles} parcours={parcours}
            projet={projetId ? projet.data ?? null : null}
            ouvrages={ouvrages.data?.ouvrages ?? []}
            filtreActivitesActif={filtresActivitesActifs(filtres)}
            selection={selection}
            vueInitiale={vueInitiale}
            onVueChange={setVueCarte}
            referentiel={couches.referentiel ? referentiel.data?.troncons : undefined}
            ouvragesReferentiel={couches.ouvrages ? ouvragesReferentiel.data?.ouvrages : undefined}
            voirie={couches.voirie ? { active: true, opacite: Math.max(0.05, opacites.voirie / 100) } : { active: false, opacite: 1 }}
            onEtatVoirie={setEtatVoirie}
            opacites={opacites}
            onChoisirProjet={choisirProjet}
            onChoisirSection={choisirSection}
            onChoisirOuvrage={choisirOuvrage}
          />
        </section>

        <aside aria-label="Fiche" className="max-h-[min(78vh,760px)] overflow-y-auto rounded-lg border border-gray-200 bg-white p-3">
          {!projetId && ouvrageNational && (
            <FicheOuvrage ouvrage={ouvrageNational} onFermer={fermerDetail} libelleFermer="Retour à la carte nationale" />
          )}
          {!projetId && !ouvrageNational && (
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
                  <label className="block py-2"><input type="checkbox" checked={atlas} onChange={e=>maj(p=>{if(e.target.checked)p.set("atlas","1");else p.delete("atlas");})} /> Atlas des réalisations</label>
                  {atlas && <p className="text-xs">Chantiers terminés avec activité validée dans la sélection. Consultation interne uniquement.</p>}
                  <label className="block py-2"><input type="checkbox" checked={reseau} onChange={e=>setReseau(e.target.checked)} /> Inclure les RN sans chantier</label>
                  {reseau && (catalogueRN.isError || sectionsRN.isError) && <p role="alert">Réseau national indisponible ou accès refusé.</p>}
                  <label htmlFor="rp-recherche" className="mt-2 block font-medium text-gray-900">Rechercher un chantier</label>
                  <input id="rp-recherche" type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Intitulé ou référence (RN1#2)" className="mt-1 min-h-11 w-full rounded border border-gray-300 px-2" />
                  <div className="my-2 grid grid-cols-2 gap-2">
                    <label className="text-xs font-medium">Axe national
                      <select value={axe} onChange={(e) => maj((p) => { if (e.target.value) p.set("axe", e.target.value); else p.delete("axe"); p.delete("pk"); })} className="mt-1 block min-h-11 w-full rounded border border-gray-300 px-2 text-sm">
                        <option value="">Tous les axes</option>
                        {axe && !axes.includes(axe) && <option value={axe}>{axe}</option>}
                        {axes.map((a) => <option key={a} value={a}>{a}</option>)}
                      </select>
                    </label>
                    {axe && <label className="text-xs font-medium">PK déclaré (km)
                      <input inputMode="decimal" value={pkTexte} onChange={(e) => { const p = new URLSearchParams(params); if (e.target.value) p.set("pk", e.target.value); else p.delete("pk"); setParams(p, { replace: true }); }} className="mt-1 block min-h-11 w-full rounded border border-gray-300 px-2 text-sm" />
                    </label>}
                  </div>
                  {axe && <p className="mb-1 text-xs text-gray-700">Le filtre PK utilise les bornes déclarées des chantiers de l’axe.</p>}
                  {axe && pkTexte.trim() && pk === null && <p role="status" className="text-xs text-amber-900">Saisissez un PK en kilomètres, par exemple 12,4.</p>}
                    {axe && <details open className="rounded border p-2 text-xs">
                      <summary>Passeport {axe} · {visibles.length} chantier(s)</summary>
                      <p>PK déclarés par chantier. Aucun point interpolé.</p>
                      {reseau && <p>Tracé bleu de référence hors filtre PK · {MENTION_NON_VERIFIE}</p>}
                      {parcours.map(s=><details key={s.id} className="py-1">
                        <summary>{s.rang} · {s.origine ?? "?"} → {s.extremite ?? "?"}</summary>
                        <p>{s.situation.replaceAll("_"," ")} · {s.source} · {s.dateReference} · {s.correspondance}{!s.geometrie && " · tracé absent"}</p>
                        {s.tronconIds.map((id,i)=><a key={id} className="mr-2 underline" href={`/geoportail?select=troncon&id=${encodeURIComponent(id)}`}>Tronçon {i+1}</a>)}
                      </details>)}
                    </details>}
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
          {projetId && projet.data && activiteId && <FicheActivite id={activiteId} onFermer={fermerActivite} />}
          {projetId && projet.data && !activiteId && sectionId && <FicheSection id={sectionId} onFermer={fermerDetail} onChoisirActivite={choisirActivite} />}
          {projetId && projet.data && !activiteId && !sectionId && ouvrage && <FicheOuvrage ouvrage={ouvrage} onFermer={fermerDetail} />}
          {projetId && projet.data && !activiteId && !sectionId && !ouvrage && (
            <FicheProjet
              donnees={projet.data}
              ouvrages={ouvrages.data?.ouvrages ?? []}
              methodeOuvrages={ouvrages.data?.methode ?? null}
              filtreActif={filtresActivitesActifs(filtres)}
              sectionChoisie={sectionId}
              onglet={onglet}
              onOnglet={majOnglet}
              onChoisirSection={choisirSection}
              onChoisirOuvrage={choisirOuvrage}
              onChoisirActivite={choisirActivite}
              onFermer={fermerProjet}
              contenus={{
                // Lot 3 IQ : l'index des preuves (métadonnées, filtres, rattachements confirmés,
                // règle de prudence) au-dessus des archives et de la chronologie existantes,
                // qui restent telles quelles (comparaison, film, notes audio, documents).
                medias: <>
                  <PreuvesProjet projetId={projetId} ouvrages={(ouvrages.data?.ouvrages ?? []).map((o) => ({ id: o.id, nom: o.nom }))} />
                  <GalerieChronologie key={`archives-${projetId}`} projetId={projetId} onLocaliser={localiserEvenement} />
                </>,
                terrain: <TerrainProjet evenements={chrono.data?.evenements ?? []} />,
                documents: <OngletDocuments documents={(chrono.data?.evenements ?? []).filter((e): e is Extract<import("../../lib/roadprogressApi").EvenementRp, { type: "DOCUMENT" }> => e.type === "DOCUMENT")} tronque={chrono.data?.tronqueDocuments} />,
                chronologie: <OngletChronologie evenements={chrono.data?.evenements ?? []} note={chrono.data?.note} />,
                qualite: <QualiteProjet donnees={projet.data} chrono={chrono.data} ouvrages={ouvrages.data?.ouvrages ?? []} />,
              }}
            />
          )}
          {projetId && projet.data && (
            <p className="sr-only" aria-live="polite">{`${projet.data.projet.intitule} : ${projet.data.sections.length} section(s), ${phraseEtats(
              projet.data.sections.reduce((r, s) => { for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] += s.etats[k]; return r; }, { A_VALIDER: 0, VALIDE: 0, A_CORRIGER: 0, REJETE: 0 }),
            )}`}</p>
          )}
          {projetId && projet.data && !activiteId && <PresentationProjet filtres={filtres} key={projetId} projet={projet.data} fond={fond} projets={carte.data?.projets ?? []} ouvrages={ouvrages.data?.ouvrages ?? []} vueCarte={vueCarte} dateReference={filtres.au ?? filtres.du} filtreActivitesActif={filtresActivitesActifs(filtres)} selection={selection && (selection.type === "section" || selection.type === "ouvrage") ? selection : null} />}
          {projetId && projet.data && !activiteId && !sectionId && !ouvrage && <ExportProjet projet={projet.data} ouvrages={ouvrages.data?.ouvrages ?? []} />}
        </aside>
      </div>
    </div>
  );
}
