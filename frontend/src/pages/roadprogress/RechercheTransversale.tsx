import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { rechercherRoadprogress } from "../../lib/roadprogressApi";

export function RechercheTransversale({ onProjet }: { onProjet: (id: string) => void }) {
  const [saisie, setSaisie] = useState("");
  const [texte, setTexte] = useState("");
  const [page, setPage] = useState(0);
  const recherche = useQuery({ queryKey: ["roadprogress", "recherche", texte, page],
    queryFn: () => rechercherRoadprogress(texte, page), enabled: texte.length >= 2, retry: false });
  return <section className="mt-3 rounded border p-2 text-sm" aria-label="Recherche dans les projets et documents">
    <form onSubmit={e => { e.preventDefault(); setPage(0); setTexte(saisie.trim()); }}>
      <label>Rechercher dans les projets et documents
        <input className="mt-1 block min-h-11 w-full rounded border px-2" value={saisie} onChange={e => setSaisie(e.target.value)} minLength={2} maxLength={100} />
      </label>
      <button className="mt-2 min-h-11 rounded bg-navy px-3 text-white" type="submit">Rechercher</button>
    </form>
    {recherche.isPending && texte && <p role="status">Recherche en cours…</p>}
    {recherche.isError && <p role="alert">Recherche indisponible ou accès retiré.</p>}
    {recherche.data && <>
      <p>{recherche.data.note}</p>
      {!recherche.data.projets.length && !recherche.data.documents.length && <p>Aucun résultat accessible sur cette page.</p>}
      {recherche.data.projets.map(p => <button key={p.id} type="button" className="block min-h-11 text-left underline" onClick={() => onProjet(p.id)}>{p.intitule} · {p.statut}</button>)}
      {recherche.data.documents.map(d => <div key={d.id} className="border-t py-2">
        <p>{d.titre} · {d.annee ?? "année inconnue"} · tronçon {d.troncon?.code ?? "inconnu"}</p>
        {d.troncon?.chantiers.map(p => <button key={p.id} type="button" className="mr-2 underline" onClick={() => onProjet(p.id)}>Ouvrir {p.intitule}</button>)}
      </div>)}
      <div className="flex gap-2"><button type="button" disabled={page===0} onClick={() => setPage(page-1)}>Précédent</button><span>Page {page+1}</span><button type="button" disabled={recherche.data.pageSuivante===null} onClick={() => setPage(page+1)}>Suivant</button></div>
    </>}
  </section>;
}
