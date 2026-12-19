import { useQuery } from "@tanstack/react-query";
import { lireChronologie, type EvenementRp } from "../../lib/roadprogressApi";
import { dateCourte } from "../../lib/roadprogressCarte";
import { PieceTroncon } from "./GalerieChronologie";

/**
 * Onglets « Chronologie » et « Documents » de la fiche projet (Lot 2 dossiers 360, §6.1 et §9.1).
 *
 * Les deux lisent la MEME chronologie que la galerie (meme cle de requete : le cache de react-query est partage) et
 * n'ajoutent aucun calcul : les evenements restent classes par leur DATE METIER, et ceux sans date restent GROUPES A
 * PART, jamais dates par leur depot (cahier §9.1). Les documents restent les pieces du referentiel de troncons liees
 * au projet -- jamais des pieces du chantier (regle du Lot 3, conservee).
 */

/** Libelle lisible d'un evenement, sans rien inventer au-dela de ce qu'il porte. */
function libelleEvenement(e: EvenementRp): string {
  switch (e.type) {
    case "ACTIVITE": return e.activite;
    case "OBSERVATION": return `Observation : ${e.nature.replaceAll("_", " ").toLowerCase()}`;
    case "PHOTO": return "Photo";
    case "AUDIO": return "Note audio";
    case "PHOTO_OT": return `Photo d'ordre de travaux (${e.prise.toLowerCase()})`;
    case "DOCUMENT": return e.titre;
    case "TRANSITION_OT": return `Ordre de travaux : ${e.action.replaceAll("_", " ").toLowerCase()}`;
    case "MISSION": return `Mission ${e.code}${e.intitule ? ` : ${e.intitule}` : ""}`;
  }
}

export function useChronologiePartagee(projetId: string | null) {
  return useQuery({
    // MEME cle que la galerie (GalerieChronologie, fenetres vides) : une seule reponse sert les quatre onglets.
    queryKey: ["roadprogress", "chronologie", projetId, "", ""],
    enabled: projetId !== null,
    queryFn: () => lireChronologie(projetId!),
  });
}

export function OngletChronologie({ evenements, note, onLocaliser }: { evenements: EvenementRp[]; note?: string; onLocaliser?: (e: EvenementRp) => void }) {
  const dates = evenements.filter((e) => e.date !== null);
  const sansDate = evenements.filter((e) => e.date === null);
  const localisable = (e: EvenementRp) =>
    Boolean((e.type === "ACTIVITE" && e.sectionId) || ("lat" in e && e.lat != null && e.lon != null));
  return (
    <section aria-label="Chronologie du projet">
      {note && <p className="text-xs text-gray-700">{note}</p>}
      <p className="mt-1 text-xs text-gray-700">
        {dates.length} événement(s) daté(s){sansDate.length ? `, ${sansDate.length} sans date groupé(s) à part` : ""}. Une période sans événement reste vide : rien n'est interpolé.
      </p>
      {dates.length === 0 && sansDate.length === 0 && <p className="text-sm text-gray-700">Aucun événement accessible pour ce projet selon vos droits.</p>}
      {dates.length > 0 && (
        <ol className="mt-2 divide-y divide-gray-100 rounded border border-gray-200" aria-label="Événements datés">
          {dates.map((e, i) => (
            <li key={`${e.type}-${"id" in e ? e.id : "mediaId" in e ? e.mediaId : i}`} className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 text-sm">
              <span>
                <span className="font-medium">{dateCourte(e.date)}</span> · {e.type.replaceAll("_", " ")} · {libelleEvenement(e)}
              </span>
              {onLocaliser && localisable(e) && (
                <button type="button" onClick={() => onLocaliser(e)} className="min-h-9 rounded border border-navy px-2 text-xs">Localiser sur la carte</button>
              )}
            </li>
          ))}
        </ol>
      )}
      {sansDate.length > 0 && (
        <section aria-label="Événements sans date" className="mt-2">
          <h4 className="text-sm font-semibold text-navy">Événements sans date ({sansDate.length})</h4>
          <p className="text-xs text-amber-900">Groupés à part : aucune date ne leur est attribuée, ni la date de leur dépôt ni une date fabriquée.</p>
          <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
            {sansDate.map((e, i) => (
              <li key={`${e.type}-${"id" in e ? e.id : "mediaId" in e ? e.mediaId : i}`} className="px-2 py-1.5 text-sm">
                {e.type.replaceAll("_", " ")} · {libelleEvenement(e)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

export function OngletDocuments({ documents, tronque }: { documents: Extract<EvenementRp, { type: "DOCUMENT" }>[]; tronque?: boolean }) {
  return (
    <section aria-label="Documents du projet">
      <p className="text-xs text-gray-700">
        Documents du référentiel attachés aux TRONÇONS liés au projet (tronçon principal ou section en vigueur), présentés comme contexte.
        Ils ne sont pas déclarés pièces du chantier. Sans le module Documents, aucun n'est servi.
      </p>
      {tronque && <p className="text-xs text-amber-900">Liste plafonnée à 200 documents ; affinez la période dans la galerie pour réduire la liste.</p>}
      {documents.length === 0 ? (
        <p className="mt-1 text-sm text-gray-700">Aucun document de tronçon lié accessible pour ce projet selon vos droits.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {documents.map((d) => <PieceTroncon key={d.documentId} evenement={d} />)}
        </ul>
      )}
    </section>
  );
}
