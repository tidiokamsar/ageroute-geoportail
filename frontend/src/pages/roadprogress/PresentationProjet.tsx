import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ajouterScene, creerPresentation, figerPresentation, lirePresentations, type PresentationRp, type SceneRp } from "../../lib/roadprogressApi";
import type { ProjetCarte, ReponseCarteProjet, ReponseOuvrages } from "../../lib/roadprogressCarte";
import type { CleFond } from "../../components/decision/carte/fonds";
import { useCarteProjet } from "../../lib/roadprogressCarteApi";
import { filtresActivitesActifs, type FiltresExplorer } from "../../lib/roadprogressCarte";
import { CarteExplorer, type VueCarteExplorer } from "./CarteExplorer";
import { GalerieChronologie } from "./GalerieChronologie";

export function PresentationProjet({ filtres, projet, fond, selection, projets, ouvrages, vueCarte, dateReference, filtreActivitesActif = false }: { filtres: FiltresExplorer; projet: ReponseCarteProjet; fond: CleFond; selection: { type: "section" | "ouvrage"; id: string } | null; projets: ProjetCarte[]; ouvrages: ReponseOuvrages["ouvrages"]; vueCarte?: VueCarteExplorer; dateReference?: string; filtreActivitesActif?: boolean }) {
  const qc = useQueryClient();
  const liste = useQuery({ queryKey: ["roadprogress", "presentations"], queryFn: lirePresentations });
  const [titre, setTitre] = useState(`Présentation · ${projet.projet.intitule}`);
  const [presentationId, setPresentationId] = useState("");
  const [sceneActive, setSceneActive] = useState<SceneRp | null>(null);
  const contexte = sceneActive?.vue.filtres;
  const relecture = useCarteProjet(contexte ? projet.projet.id : null, contexte ?? {});
  const carteScene = contexte ? relecture.data : projet;
  const [message, setMessage] = useState("");
  const [mediasOuverts, setMediasOuverts] = useState(false);
  const fermerRef = useRef<HTMLButtonElement>(null);
  const ancre = useMemo(() => projet.sections.find((s) => s.repere)?.repere?.coordinates, [projet.sections]);
  const presentationsProjet = (liste.data?.presentations ?? []).filter((p) => p.chantierId === projet.projet.id);
  const enregistrer = useMutation({
    mutationFn: async () => {
      const vue = vueCarte ?? (ancre ? { centre: [ancre[1], ancre[0]] as [number, number], zoom: 10 } : undefined);
      if (!vue) throw new Error("Carte indisponible pour enregistrer la scène.");
      const presentation = presentationId
        ? (presentationsProjet.find((p) => p.id === presentationId) as PresentationRp | undefined)
        : await creerPresentation({ titre: titre.trim() || projet.projet.intitule, chantierId: projet.projet.id });
      if (!presentation) throw new Error("Présentation introuvable dans votre périmètre.");
      const scene = await ajouterScene(presentation.id, {
        titre: projet.projet.intitule,
        ordre: (presentation.scenes?.length ?? 0) + 1,
        commentaire: "Scène enregistrée depuis Explorer.",
        vue: { ...vue, fond, filtres, dateReference: dateReference ? `${dateReference}T00:00:00.000Z` : null, couches: { chantiers: true, sections: true, activites: true, ouvrages: true, medias: true }, selection: selection ? { ...selection } : { type: "chantier", id: projet.projet.id } },
      });
      return { presentation, scene };
    },
    onSuccess: async ({ presentation, scene }) => {
      setPresentationId(presentation.id);
      setMessage("Scène enregistrée et auditable dans la présentation.");
      await qc.invalidateQueries({ queryKey: ["roadprogress", "presentations"] });
      await qc.invalidateQueries({ queryKey: ["roadprogress", "presentation", presentation.id] });
      setSceneActive(scene);
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Enregistrement impossible."),
  });
  const presentation = presentationsProjet.find((p) => p.id === presentationId);
  const scenes = useMemo(() => presentation?.scenes ?? [], [presentation?.scenes]);
  const indexScene = sceneActive ? scenes.findIndex((s) => s.id === sceneActive.id) : -1;
  useEffect(() => {
    if (!sceneActive) return;
    fermerRef.current?.focus();
    const clavier = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSceneActive(null);
      if (e.key === "ArrowLeft" && indexScene > 0) setSceneActive(scenes[indexScene - 1]);
      if (e.key === "ArrowRight" && indexScene >= 0 && indexScene < scenes.length - 1) setSceneActive(scenes[indexScene + 1]);
    };
    window.addEventListener("keydown", clavier);
    return () => window.removeEventListener("keydown", clavier);
  }, [sceneActive, indexScene, scenes]);
  const figer = useMutation({ mutationFn: () => figerPresentation(presentationId), onSuccess: async () => { setMessage("Version figée enregistrée."); await qc.invalidateQueries({ queryKey: ["roadprogress", "presentations"] }); }, onError: () => setMessage("Impossible de figer cette présentation.") });
  return <section className="mt-4 border-t border-gray-200 pt-3" aria-labelledby="rp-presentation-titre">
    <h2 id="rp-presentation-titre" className="text-base font-semibold text-navy">Présenter ce projet</h2>
    <p className="mt-1 text-xs text-gray-700">Une scène conserve le cadrage, le zoom et l’objet sélectionné.</p>
    <label htmlFor="rp-presentation-nom" className="mt-2 block text-sm">Nouvelle présentation</label>
    <input id="rp-presentation-nom" value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={160} className="mt-1 min-h-10 w-full rounded border border-gray-300 px-2 text-sm" />
    <label htmlFor="rp-presentation-existante" className="mt-2 block text-sm">Ou ajouter une scène à une présentation existante</label>
    <select id="rp-presentation-existante" value={presentationId} onChange={(e) => setPresentationId(e.target.value)} className="mt-1 min-h-10 w-full rounded border border-gray-300 px-2 text-sm">
      <option value="">Créer une nouvelle</option>{presentationsProjet.map((p) => <option key={p.id} value={p.id}>{p.titre}</option>)}
    </select>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" disabled={(!ancre && !vueCarte) || enregistrer.isPending} onClick={() => enregistrer.mutate()} className="min-h-10 rounded bg-navy px-3 text-sm text-white disabled:opacity-50">{enregistrer.isPending ? "Enregistrement…" : "Enregistrer cette scène"}</button>
      {presentationId && presentation && <button type="button" disabled={!presentation.scenes?.length || figer.isPending} onClick={() => figer.mutate()} className="min-h-10 rounded border border-navy px-3 text-sm">Figer une version</button>}
      {presentation?.scenes?.map((scene) => <button type="button" key={scene.id} onClick={() => setSceneActive(scene)} className="min-h-10 rounded border border-gray-300 px-3 text-sm">Voir : {scene.titre}</button>)}
    </div>
    <p className="mt-1 text-xs text-gray-700" role="status">{message}</p>
    {sceneActive && <div className="fixed inset-0 z-[2000] flex flex-col bg-white" role="dialog" aria-modal="true" aria-label={`Présentation : ${sceneActive.titre}`}>
      <header className="flex items-center justify-between gap-3 bg-navy px-4 py-3 text-white"><div><h2 className="text-lg font-semibold">{sceneActive.titre}</h2><p className="text-xs">{projet.projet.intitule} · mêmes autorisations · données source consultées en direct</p></div><div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setMediasOuverts((x) => !x)} className="min-h-11 rounded border border-white px-3">{mediasOuverts ? "Masquer chronologie" : "Chronologie et médias"}</button>{scenes.length > 1 && <><button type="button" disabled={indexScene <= 0} onClick={() => setSceneActive(scenes[indexScene - 1])} className="min-h-11 rounded border border-white px-3 disabled:opacity-50" aria-label="Scène précédente">←</button><span className="self-center text-sm">{indexScene + 1}/{scenes.length}</span><button type="button" disabled={indexScene < 0 || indexScene >= scenes.length - 1} onClick={() => setSceneActive(scenes[indexScene + 1])} className="min-h-11 rounded border border-white px-3 disabled:opacity-50" aria-label="Scène suivante">→</button></>}<button ref={fermerRef} type="button" onClick={() => setSceneActive(null)} className="min-h-11 rounded border border-white px-3">Quitter la présentation</button></div></header>
      <p className="px-4 py-1 text-sm text-gray-700">La géométrie affichée est celle du référentiel courant; l’archive de version ne fige pas le tracé historique.</p>
      <div className="min-h-0 flex-1 p-2">{carteScene ? <CarteExplorer key={sceneActive.id} fond={sceneActive.vue.fond ?? fond} projets={projets} projet={carteScene} ouvrages={sceneActive.vue.couches?.ouvrages === false ? [] : ouvrages} filtreActivitesActif={contexte ? filtresActivitesActifs(contexte) : filtreActivitesActif} selection={sceneActive.vue.selection ? { type: sceneActive.vue.selection.type === "chantier" ? "projet" : sceneActive.vue.selection.type as "section" | "ouvrage" | "projet", id: sceneActive.vue.selection.id } : null} vueInitiale={{ centre: sceneActive.vue.centre, zoom: sceneActive.vue.zoom }} onChoisirProjet={() => undefined} onChoisirSection={() => undefined} onChoisirOuvrage={() => undefined} /> : <p role="status">{relecture.isError ? "Vue indisponible ou accès retiré." : "Chargement de la scène…"}</p>}</div>
      {mediasOuverts && <div className="max-h-[38vh] shrink-0 overflow-y-auto border-t border-gray-200 px-4 pb-4"><GalerieChronologie projetId={projet.projet.id} /></div>}
    </div>}
  </section>;
}
