import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { lireChronologie, type EvenementRp } from "../../lib/roadprogressApi";

import { correspond, ecart } from "./archives";

function dateLisible(date: string | null | undefined) {
  return date && Number.isFinite(Date.parse(date))
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date))
    : "Date non renseignée";
}

function ApercuPhoto({ evenement }: { evenement: Extract<EvenementRp, { type: "PHOTO" | "PHOTO_OT" }> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    const controle = new AbortController();
    let actif = true;
    let blobUrl: string | null = null;
    setErreur(false);
    api.get(`/photos/${encodeURIComponent(evenement.fichier)}`, { responseType: "blob", signal: controle.signal })
      .then(({ data }) => {
        if (!actif) return;
        blobUrl = URL.createObjectURL(data as Blob);
        setUrl(blobUrl);
      })
      .catch(() => { if (actif) setErreur(true); });
    return () => { actif = false; controle.abort(); if (blobUrl) URL.revokeObjectURL(blobUrl); setUrl(null); };
  }, [evenement.fichier]);
  if (erreur) return <div className="flex aspect-video items-center justify-center bg-gray-100 text-sm text-gray-700">Photo indisponible ou accès retiré.</div>;
  return url ? <img src={url} alt={`Travaux, ${dateLisible(evenement.date)}`} className="aspect-video w-full rounded object-cover" loading="lazy" /> : <div className="flex aspect-video items-center justify-center bg-gray-100 text-sm text-gray-700">Chargement de la photo…</div>;
}

function Photo({ evenement }: { evenement: Extract<EvenementRp, { type: "PHOTO" | "PHOTO_OT" }> }) {
  const gps = evenement.lat != null && evenement.lon != null ? `${evenement.lat.toFixed(5)}, ${evenement.lon.toFixed(5)}` : "Position non renseignée";
  const precision = evenement.type === "PHOTO" ? evenement.precisionM : null;
  return <figure className="min-w-0 rounded border border-gray-200 p-2">
    <ApercuPhoto evenement={evenement} />
    <figcaption className="mt-2 text-xs text-gray-800">
      <p className="font-medium">{dateLisible(evenement.date)}{evenement.type === "PHOTO_OT" ? ` · ${evenement.prise.toLowerCase()}` : ""}</p>
      <p>Position : {gps}{precision != null ? ` · précision déclarée ${precision} m` : ""}</p>
      {evenement.type === "PHOTO" && evenement.deposeLe && <p>Déposée le {dateLisible(evenement.deposeLe)} (distinct de la capture).</p>}
    </figcaption>
  </figure>;
}

function ApercuAudio({ evenement }: { evenement: Extract<EvenementRp, { type: "AUDIO" }> }) {
  const [demande, setDemande] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    if (!demande) return;
    const controle = new AbortController();
    let actif = true;
    let blobUrl: string | null = null;
    api.get(`/photos/${encodeURIComponent(evenement.fichier)}`, { responseType: "blob", signal: controle.signal })
      .then(({ data }) => { if (actif) { blobUrl = URL.createObjectURL(data as Blob); setUrl(blobUrl); } })
      .catch(() => { if (actif) setErreur(true); });
    return () => { actif = false; controle.abort(); if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [demande, evenement.fichier]);
  if (!demande) return <button type="button" className="min-h-10 rounded border border-gray-300 px-2 text-sm" onClick={() => setDemande(true)}>Ouvrir la note audio</button>;
  // eslint-disable-next-line jsx-a11y/media-has-caption -- La source ne fournit aucune transcription; cette limite est annoncée au lecteur.
  return erreur ? <p role="alert" className="text-xs text-red-700">Note audio inaccessible ou droit retiré.</p> : url ? <><audio controls preload="none" src={url} aria-describedby={`audio-description-${evenement.mediaId}`} className="w-full">Votre navigateur ne peut pas lire cette note audio.</audio><p id={`audio-description-${evenement.mediaId}`} className="text-xs text-gray-700">La source ne fournit pas de transcription de cette note audio.</p></> : <p className="text-xs text-gray-700">Chargement de la note audio protégée…</p>;
}

/** Piece d'un troncon lie : telechargee par la route du module Documents, qui refait ses gardes. Reutilisee par l'onglet Documents de la fiche projet (Lot 2 dossiers 360). */
export function PieceTroncon({ evenement }: { evenement: Extract<EvenementRp, { type: "DOCUMENT" }> }) {
  const [message, setMessage] = useState("");
  const [chargement, setChargement] = useState(false);
  async function telecharger() {
    setChargement(true);
    setMessage("");
    try {
      const { data } = await api.get(`/documents/${encodeURIComponent(evenement.documentId)}/download`, { responseType: "blob" });
      const url = URL.createObjectURL(data as Blob);
      const lien = document.createElement("a");
      lien.href = url;
      lien.download = evenement.titre.replace(/[\\/:*?"<>|]/g, "_");
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch { setMessage("Document indisponible ou accès retiré."); }
    finally { setChargement(false); }
  }
  return <li className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-200 p-2 text-sm">
    <div><p className="font-medium">{evenement.titre}</p><p className="text-xs text-gray-700">{evenement.categorie}{evenement.annee ? ` · ${evenement.annee}` : ""} · tronçon lié : {evenement.troncon} · ajouté le {dateLisible(evenement.date)}</p>{message && <p role="alert" className="text-xs text-red-700">{message}</p>}</div>
    <button type="button" disabled={chargement} onClick={telecharger} className="min-h-10 rounded border border-navy px-3 text-sm">{chargement ? "Téléchargement…" : "Télécharger"}</button>
  </li>;
}

const PHOTOS_PAR_PAGE = 12;

export function GalerieChronologie({ projetId, onLocaliser }: { projetId: string; onLocaliser?: (evenement: EvenementRp) => void }) {
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const [filtre, setFiltre] = useState("TOUS");
  const q = useQuery({ queryKey: ["roadprogress", "chronologie", projetId, debut, fin], queryFn: () => lireChronologie(projetId, { debut: debut ? `${debut}T00:00:00.000Z` : undefined, fin: fin ? `${fin}T23:59:59.999Z` : undefined }) });
  const [lecture, setLecture] = useState(false);
  const [position, setPosition] = useState(0);
  const [pagePhotos, setPagePhotos] = useState(0);
  const [photoAvantId, setPhotoAvantId] = useState("");
  const [photoApresId, setPhotoApresId] = useState("");
  const [question,setQuestion] = useState("");
  const [pivot,setPivot] = useState("");
  const [film,setFilm] = useState(false);
  const evenements = useMemo(() => {
    const resultats = (q.data?.evenements ?? []).filter(e=>!question.trim() || correspond(e,question));
    return film ? resultats.filter(e=>e.date && Number.isFinite(Date.parse(e.date))).sort((a,b)=>Date.parse(a.date!)-Date.parse(b.date!)) : resultats;
  }, [q.data,question,film]);
  const evenementsVisibles = useMemo(() => evenements.filter((e) => filtre === "TOUS" || (filtre === "TRAVAUX" && e.type === "ACTIVITE") || (filtre === "MEDIAS" && (e.type === "PHOTO" || e.type === "PHOTO_OT" || e.type === "AUDIO" || e.type === "DOCUMENT")) || (filtre === "SUIVI" && e.type !== "ACTIVITE" && e.type !== "PHOTO" && e.type !== "PHOTO_OT" && e.type !== "AUDIO" && e.type !== "DOCUMENT")), [evenements, filtre]);
  const photos = evenements.filter((e): e is Extract<EvenementRp, { type: "PHOTO" | "PHOTO_OT" }> => e.type === "PHOTO" || e.type === "PHOTO_OT");
  const photosDatees = photos.filter((p) => p.date && Number.isFinite(Date.parse(p.date)))
    .sort((a, b) => Date.parse(a.date!) - Date.parse(b.date!));
  const debutPhotos = photosDatees[0];
  const finPhotos = photosDatees.at(-1);
  const comparerPhotos = debutPhotos && finPhotos && Date.parse(debutPhotos.date!) < Date.parse(finPhotos.date!);
  const photoAvant = photosDatees.find((p) => p.mediaId === photoAvantId && Date.parse(p.date!) < Date.parse(finPhotos!.date!)) ?? debutPhotos;
  const photoApres = photosDatees.find((p) => p.mediaId === photoApresId && photoAvant && Date.parse(p.date!) > Date.parse(photoAvant.date!)) ?? finPhotos;
  const distance = photoAvant && photoApres && ecart(photoAvant,photoApres);
  const proche = photoAvant && photosDatees.flatMap(p=>{
    const d = ecart(photoAvant,p);
    return d && d.angle != null && d.angle <= 30 && d.metres <= 100 && Date.parse(p.date!)>Date.parse(photoAvant.date!) ? [{p,d}] : [];
  }).sort((a,b)=>a.d.metres-b.d.metres)[0];
  const nombrePages = Math.max(1, Math.ceil(photos.length / PHOTOS_PAR_PAGE));
  const page = Math.min(pagePhotos, nombrePages - 1);
  const photosVisibles = photos.slice(page * PHOTOS_PAR_PAGE, (page + 1) * PHOTOS_PAR_PAGE);
  const audios = evenements.filter((e): e is Extract<EvenementRp, { type: "AUDIO" }> => e.type === "AUDIO");
  const documents = evenements.filter((e): e is Extract<EvenementRp, { type: "DOCUMENT" }> => e.type === "DOCUMENT");
  const dates = evenementsVisibles.flatMap((e) => e.date ? [Date.parse(e.date)] : []).filter(Number.isFinite);
  const debutFrise = dates.reduce((a, b) => Math.min(a, b), dates.length ? Infinity : 0);
  const finFrise = dates.reduce((a, b) => Math.max(a, b), dates.length ? -Infinity : 0);
  const reperesDates = evenementsVisibles.flatMap((e, index) => e.date && Number.isFinite(Date.parse(e.date)) ? [{ e, index }] : []);
  const pointsFrise = reperesDates.slice(0, 200);
  useEffect(() => { setPosition(0); setLecture(false); }, [projetId, filtre, debut, fin, question, film]);
  useEffect(() => { setPagePhotos(0); setPhotoAvantId(""); setPhotoApresId(""); }, [projetId, debut, fin, question, film]);
  useEffect(() => { if (!lecture || evenementsVisibles.length < 2) return; const timer = window.setInterval(() => setPosition((p) => (p + 1) % evenementsVisibles.length), film ? 5000 : 1800); return () => window.clearInterval(timer); }, [lecture, evenementsVisibles.length, film]);
  const courant = evenementsVisibles[position];
  return <section aria-labelledby="rp-medias-titre" className="mt-4 border-t border-gray-200 pt-3">
    <h2 id="rp-medias-titre" className="text-base font-semibold text-navy">Médias et chronologie documentée</h2>
    {q.isLoading && <p role="status" className="text-sm">Chargement des médias et événements…</p>}
    {q.isError && <p role="alert" className="text-sm text-red-700">{q.error instanceof Error ? q.error.message : "La chronologie est momentanément indisponible."}</p>}
    {q.data && <>
      <label className="block text-sm">Rechercher dans les archives du projet
        <input type="search" value={question} onChange={e=>setQuestion(e.target.value)} className="block min-h-11 w-full rounded border px-2" placeholder="Quelles photos en 2026 ?" />
      </label>
      <details className="my-2 rounded border p-2 text-xs">
        <summary>Comparer deux périodes documentaires</summary>
        <label>Début de la seconde période (UTC)
          <input className="block min-h-11 rounded border px-2" type="date" value={pivot} min={debut} max={fin} onChange={e=>setPivot(e.target.value)} />
        </label>
        {pivot && ((debut && pivot<=debut) || (fin && pivot>fin) ? <p>Choisissez une date dans la période après le début.</p> :
          <table className="w-full text-left"><caption>Événements datés de la sélection par source</caption>
            <thead><tr><th>Source</th><th>Avant</th><th>À partir du {dateLisible(pivot)}</th></tr></thead>
            <tbody>{[...new Set(reperesDates.map(({e})=>e.type))].map(type=>{
              const groupe = reperesDates.filter(({e})=>e.type===type);
              const avant = groupe.filter(({e})=>Date.parse(e.date!)<Date.parse(pivot)).length;
              return <tr key={type}><th>{type.replaceAll("_"," ")}</th><td>{avant || "Aucun"}</td><td>{groupe.length-avant || "Aucun"}</td></tr>;
            })}</tbody>
          </table>)}
      </details>
      <label className="block py-2 text-sm"><input type="checkbox" checked={film} onChange={e=>setFilm(e.target.checked)} /> Film historique · événements datés uniquement</label>
      {film && courant && (courant.type==="PHOTO" || courant.type==="PHOTO_OT") && <Photo key={courant.mediaId} evenement={courant} />}
      <p role="status" className="text-xs">{evenementsVisibles.length ? `${evenementsVisibles.length} résultat(s) · ${dates.length ? dateLisible(new Date(debutFrise).toISOString())+" au "+dateLisible(new Date(finFrise).toISOString()) : "sans date"} · ${evenementsVisibles.length-dates.length} sans date` : "Aucun événement accessible pour cette recherche."}</p>
      <p className="mt-1 text-xs text-gray-700">{photos.length} photo(s), {audios.length} note(s) audio et {documents.length} document(s) de tronçons liés visibles selon vos droits. Les périodes sans événement restent vides; les médias ne mesurent pas l’avancement.</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label className="text-xs">Chronologie — du<input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2" /></label>
        <label className="text-xs">Chronologie — au<input type="date" value={fin} onChange={(e) => setFin(e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2" /></label>
        <label className="text-xs">Événements<select value={filtre} onChange={(e) => setFiltre(e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2"><option value="TOUS">Tous</option><option value="TRAVAUX">Activités</option><option value="MEDIAS">Médias</option><option value="SUIVI">Observations, missions et transitions</option></select></label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setLecture((v) => !v)} disabled={evenementsVisibles.length < 2} className="min-h-10 rounded border border-navy px-3 text-sm">{lecture ? "Pause" : "Lire la chronologie"}</button>
        <button type="button" onClick={() => setPosition((p) => Math.max(0, p - 1))} disabled={!evenementsVisibles.length || position === 0} className="min-h-10 rounded border border-gray-300 px-3 text-sm">Précédent</button>
        <button type="button" onClick={() => setPosition((p) => Math.min(evenementsVisibles.length - 1, p + 1))} disabled={!evenementsVisibles.length || position >= evenementsVisibles.length - 1} className="min-h-10 rounded border border-gray-300 px-3 text-sm">Suivant</button>
        <label className="sr-only" htmlFor="rp-chronologie-position">Position dans la chronologie</label>
        <input id="rp-chronologie-position" type="range" min="0" max={Math.max(0, evenementsVisibles.length - 1)} value={position} onChange={(e) => setPosition(Number(e.target.value))} disabled={!evenementsVisibles.length} className="min-w-28 flex-1" />
      </div>
      {pointsFrise.length > 0 && <div className="mt-3" aria-label="Frise chronologique des événements datés">
        <div className="relative mx-3 h-12 border-b-2 border-navy" role="group" aria-label="Événements sur la période sélectionnée">
          {pointsFrise.map(({ e, index }) => {
            const t = Date.parse(e.date!);
            const left = debutFrise === finFrise ? 50 : ((t - debutFrise) / (finFrise - debutFrise)) * 100;
            return <button key={`${e.type}-${"id" in e ? e.id : "mediaId" in e ? e.mediaId : "documentId" in e ? e.documentId : index}`} type="button" onClick={() => { setPosition(index); onLocaliser?.(e); }} style={{ left: `${left}%` }} className="absolute bottom-[-5px] h-3 w-3 -translate-x-1/2 rounded-full border-2 border-white bg-gold shadow" aria-label={`${e.type.replaceAll("_", " ")} · ${dateLisible(e.date)}`} title={`${e.type.replaceAll("_", " ")} · ${dateLisible(e.date)}`} />;
          })}
        </div>
        <div className="mt-1 flex justify-between gap-1 text-xs text-gray-700"><span>{dateLisible(new Date(debutFrise).toISOString())}</span><span>{pointsFrise.length < reperesDates.length ? `${pointsFrise.length} repères sur ${reperesDates.length}` : `${pointsFrise.length} repère(s)`}</span><span>{dateLisible(new Date(finFrise).toISOString())}</span></div>
      </div>}
      {courant && <p aria-live="polite" className="mt-1 text-xs text-gray-700">Événement {position + 1}/{evenementsVisibles.length} · {courant.type.replaceAll("_", " ")} · {dateLisible(courant.date)}</p>}
      {courant?.type === "TRANSITION_OT" && <p className="mt-1 text-xs text-gray-800">Ordre de travaux · {courant.action.replaceAll("_", " ")} · {courant.de?.replaceAll("_", " ") ?? "État initial non renseigné"} → {courant.vers?.replaceAll("_", " ") ?? "État suivant non renseigné"}</p>}
      {courant && <div className="mt-2 flex flex-wrap items-start justify-between gap-2 rounded bg-gray-50 p-2 text-xs"><div><p className="font-medium">{courant.type === "ACTIVITE" ? courant.activite : courant.type === "DOCUMENT" ? courant.titre : courant.type === "OBSERVATION" ? courant.nature : courant.type === "AUDIO" ? "Note audio" : courant.type.replaceAll("_", " ")}</p>{"deposeLe" in courant && <p>Déposé le {dateLisible(courant.deposeLe)}; {courant.date ? `capture/événement le ${dateLisible(courant.date)}` : "date de capture non renseignée"}.</p>}{courant.type === "DOCUMENT" && <p>Référence documentaire du tronçon {courant.troncon}; lien au chantier par son tronçon, pas pièce propre au chantier.</p>}</div>{onLocaliser && (courant.type === "ACTIVITE" && courant.sectionId || "lat" in courant && courant.lat != null && courant.lon != null) && <button type="button" onClick={() => onLocaliser(courant)} className="min-h-9 rounded border border-navy px-2">Localiser sur la carte</button>}</div>}
      {photos.length === 0 && audios.length === 0 && documents.length === 0 && <p className="mt-2 text-sm text-gray-700">Aucun média accessible n’est lié aux sections de ce projet. La source n’a pas de dépôt vidéo raccordé.</p>}
      {photos.length > 0 && <>
        {comparerPhotos && photoAvant && photoApres && <div className="mt-3 rounded border border-gray-200 p-2">
          <h3 className="text-sm font-semibold">Comparer deux prises de vue</h3>
          <p className="text-xs text-gray-700">Les dates, positions et précisions sont celles des sources. Les photos peuvent avoir des points de vue différents.</p>
          {distance && <div className="text-xs">Écart GPS estimé {distance.metres} m · {distance.angle == null ? "orientation inconnue" : `écart de cap ${distance.angle}°`}
            {onLocaliser && <div><button type="button" className="p-2 underline" onClick={()=>onLocaliser(photoAvant)}>Situer avant</button><button type="button" className="p-2 underline" onClick={()=>onLocaliser(photoApres)}>Situer après</button></div>}
          </div>}
          {proche && proche.p.mediaId!==photoApres.mediaId && <button type="button" className="p-2 underline" onClick={()=>setPhotoApresId(proche.p.mediaId)}>Comparer la prise proche ({proche.d.metres} m, {proche.d.angle}°)</button>}
          {photosDatees.length > 2 && <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="text-xs">Photo antérieure
              <select value={photoAvant.mediaId} onChange={(e) => setPhotoAvantId(e.target.value)} className="block min-h-10 w-full rounded border border-gray-300 px-1">
                {photosDatees.map((p, i) => Date.parse(p.date!) < Date.parse(finPhotos.date!) && <option key={p.mediaId} value={p.mediaId}>{dateLisible(p.date)} · photo {i + 1}</option>)}
              </select>
            </label>
            <label className="text-xs">Photo postérieure
              <select value={photoApres.mediaId} onChange={(e) => setPhotoApresId(e.target.value)} className="block min-h-10 w-full rounded border border-gray-300 px-1">
                {photosDatees.map((p, i) => Date.parse(p.date!) > Date.parse(photoAvant.date!) && <option key={p.mediaId} value={p.mediaId}>{dateLisible(p.date)} · photo {i + 1}</option>)}
              </select>
            </label>
          </div>}
          <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2" aria-label="Photos avant et après">
            <div><p className="mb-1 text-xs font-medium">Prise antérieure</p><Photo key={photoAvant.mediaId} evenement={photoAvant} /></div>
            <div><p className="mb-1 text-xs font-medium">Prise postérieure</p><Photo key={photoApres.mediaId} evenement={photoApres} /></div>
          </div>
        </div>}
        <h3 className="mt-3 text-sm font-semibold">Galerie ({photos.length})</h3>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{photosVisibles.map((photo) => <Photo key={photo.mediaId} evenement={photo} />)}</div>
        {nombrePages > 1 && <nav aria-label="Pages de la galerie" className="mt-2 flex items-center gap-2 text-xs">
          <button type="button" className="min-h-10 rounded border px-2" disabled={page === 0} onClick={() => setPagePhotos(page - 1)}>Photos précédentes</button>
          <span aria-live="polite">Page {page + 1} sur {nombrePages}</span>
          <button type="button" className="min-h-10 rounded border px-2" disabled={page === nombrePages - 1} onClick={() => setPagePhotos(page + 1)}>Photos suivantes</button>
        </nav>}
      </>}
      {audios.length > 0 && <section className="mt-3"><h3 className="text-sm font-semibold">Notes audio ({audios.length})</h3><ul className="mt-1 space-y-2">{audios.map((a) => <li key={a.mediaId} className="rounded border border-gray-200 p-2"><p className="mb-1 text-xs">Capture : {dateLisible(a.date)} · dépôt : {dateLisible(a.deposeLe)}</p><ApercuAudio evenement={a} /></li>)}</ul></section>}
      {documents.length > 0 && <section className="mt-3"><h3 className="text-sm font-semibold">Documents des tronçons liés ({documents.length})</h3><p className="text-xs text-gray-700">Documents attachés au tronçon du référentiel, présentés comme contexte. Ils ne sont pas déclarés pièces du chantier.</p>{q.data.tronqueDocuments && <p className="text-xs text-amber-900">Liste plafonnée à 200 documents; affinez la période pour réduire la liste.</p>}<ul className="mt-1 space-y-2">{documents.map((d) => <PieceTroncon key={d.documentId} evenement={d} />)}</ul></section>}
      {(q.data.sansDate.photos || q.data.sansDate.audios || q.data.sansDate.activites || q.data.sansDate.missions) > 0 && <p className="mt-2 text-xs text-amber-900">Historique incomplet : {q.data.sansDate.photos} photo(s), {q.data.sansDate.audios ?? 0} note(s) audio, {q.data.sansDate.activites} activité(s) et {q.data.sansDate.missions} mission(s) sans date exploitable.</p>}
    </>}
  </section>;
}
