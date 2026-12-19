import { useState } from "react";
import { Link } from "react-router-dom";
import { type EvenementRp } from "../../lib/roadprogressApi";
import { dateCourte } from "../../lib/roadprogressCarte";
import { messageErreurModule, useObservationDetail } from "../../lib/roadprogressCarteApi";

/**
 * Onglet « Inspections et observations » de la fiche projet (Lot 2 dossiers 360, §6.1 bloc Terrain et §6.4).
 *
 * LECTURE SEULE, SANS SECOND FORMULAIRE : chaque constat renvoie a son module propriétaire pour toute modification.
 * Les observations listees sont celles deja servies par la chronologie (meme perimetre, module `inspections` requis) ;
 * leur DETAIL est relit par la lecture existante du module source (`GET /api/v2/observations/:id`), qui refait les
 * memes gardes. Les inspections d'ouvrages se lisent par ouvrage (onglet Ouvrages) ; les defauts releves du module
 * Defauts n'ont aucune lecture par chantier : l'absence est dite, jamais comblee par une invention.
 */

function libelleStatutObservation(s: string): string {
  const LIBELLES: Record<string, string> = {
    BROUILLON: "Brouillon (non soumis)", PROPOSEE: "Proposée, à contrôler", VALIDEE: "Validée",
    REJETEE: "Rejetée", CONVERTIE: "Convertie (ordre de travaux)",
  };
  return LIBELLES[s] ?? s;
}

function libelleRattachement(o: string | null | undefined): string | null {
  const LIBELLES: Record<string, string> = {
    LOCAL_PROVISOIRE: "identification locale du téléphone (provisoire)", CHOISI_PAR_L_AGENT: "tronçon choisi par l'agent",
  };
  return o ? LIBELLES[o] ?? o : null;
}

/** Detail d'une observation : metadonnees du constat (mission, GPS, precision, statut, historique de validation). */
function DetailObservation({ id }: { id: string }) {
  const q = useObservationDetail(id);
  if (q.isLoading) return <p role="status" className="text-xs">Chargement du détail…</p>;
  if (q.isError) {
    const m = messageErreurModule(q.error, "Inspections");
    return <p role="alert" className="text-xs text-red-700">{m.message}</p>;
  }
  const o = q.data!;
  const gps = o.lat != null && o.lon != null ? `${o.lat.toFixed(5)}, ${o.lon.toFixed(5)}` : null;
  return (
    <div className="mt-2 rounded bg-gray-50 p-2 text-xs">
      <p>Constaté le {dateCourte(o.observeA)} · statut : {libelleStatutObservation(o.statut)}{o.gravite ? ` · gravité déclarée : ${o.gravite.replaceAll("_", " ").toLowerCase()}` : ""}</p>
      {o.description && <p className="mt-1">{o.description}</p>}
      <p className="mt-1">
        Position : {gps ? `${gps}${o.precisionM != null ? ` (précision déclarée ${o.precisionM} m)` : " (précision non renseignée)"}` : "non renseignée"}
        {o.pk != null ? ` · PK déclaré ${o.pk}` : ""}
      </p>
      {libelleRattachement(o.rattachementOrigine) && <p>Méthode de rattachement au tronçon : {libelleRattachement(o.rattachementOrigine)}.</p>}
      <p>Mission : {o.mission ? `${o.mission.code} · ${o.mission.intitule}` : "non renseignée"}</p>
      <p>Auteur : {o.agent?.nomComplet ?? "Non renseigné"}{o.valideeA ? ` · décision de validation le ${dateCourte(o.valideeA)} (distincte du constat)` : ""}{o.motifRejet ? ` · motif de rejet : ${o.motifRejet}` : ""}</p>
      <p>Médias servis : {o.medias?.length ? `${o.medias.length} pièce(s) (photos et notes, visibles dans la galerie)` : "aucun"}.</p>
      {(o.validations?.length ?? 0) > 0 && (
        <ul className="mt-1 space-y-0.5" aria-label="Historique de validation de l'observation">
          {o.validations!.map((v) => (
            <li key={v.id}>
              {dateCourte(v.decideA)} : {v.statutAvant ? `${v.statutAvant} → ` : ""}{v.statutApres}
              {v.decidePar?.nomComplet ? ` par ${v.decidePar.nomComplet}` : ""}{v.commentaire ? ` (« ${v.commentaire} »)` : ""}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1"><Link to="/inspections/terrain/observations" className="text-navy underline">Ouvrir dans le module Inspections (terrain)</Link></p>
    </div>
  );
}

export function TerrainProjet({ evenements }: { evenements: EvenementRp[] }) {
  const [ouvert, setOuvert] = useState<string | null>(null);
  const observations = evenements.filter((e): e is Extract<EvenementRp, { type: "OBSERVATION" }> => e.type === "OBSERVATION");
  const missions = evenements.filter((e): e is Extract<EvenementRp, { type: "MISSION" }> => e.type === "MISSION");
  return (
    <section aria-label="Inspections et observations">
      <p className="text-xs text-gray-700">
        Constats de terrain servis selon vos droits (module Inspections). Lecture seule : toute saisie ou validation se fait dans le module
        propriétaire. Un compte sans le module Inspections ne reçoit ni observations ni missions.
      </p>

      <section aria-labelledby="rp-obs-titre" className="mt-2">
        <h4 id="rp-obs-titre" className="text-sm font-semibold text-navy">Observations ({observations.length})</h4>
        {observations.length === 0 ? (
          <p className="text-sm text-gray-700">Aucune observation accessible pour ce projet selon vos droits.</p>
        ) : (
          <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
            {observations.map((o) => (
              <li key={o.id} className="px-2 py-1.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{o.nature.replaceAll("_", " ").toLowerCase()}</span> · {libelleStatutObservation(o.statut)} · constaté le {dateCourte(o.date)}
                    {o.agent ? ` · par ${o.agent}` : ""}
                  </span>
                  <button
                    type="button"
                    aria-expanded={ouvert === o.id}
                    aria-controls={`rp-obs-detail-${o.id}`}
                    onClick={() => setOuvert(ouvert === o.id ? null : o.id)}
                    className="min-h-9 rounded border border-gray-300 px-2 text-xs"
                  >
                    {ouvert === o.id ? "Masquer le détail" : "Afficher le détail"}
                  </button>
                </div>
                <p className="text-xs text-gray-700">
                  Mission : {o.missionCode ? `${o.missionCode}${o.missionIntitule ? ` (${o.missionIntitule})` : ""}` : "non renseignée"}
                </p>
                {ouvert === o.id && <div id={`rp-obs-detail-${o.id}`}><DetailObservation id={o.id} /></div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="rp-missions-titre" className="mt-3">
        <h4 id="rp-missions-titre" className="text-sm font-semibold text-navy">Missions ({missions.length})</h4>
        {missions.length === 0 ? (
          <p className="text-sm text-gray-700">Aucune mission accessible pour ce projet selon vos droits.</p>
        ) : (
          <ul className="mt-1 divide-y divide-gray-100 rounded border border-gray-200">
            {missions.map((m) => (
              <li key={m.id} className="px-2 py-1.5 text-sm">
                <span className="font-medium">{m.code}</span>{m.intitule ? ` · ${m.intitule}` : ""}
                {m.date ? ` · ${dateCourte(m.date)} (date métier de la mission)` : " · dates non renseignées"}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-xs"><Link to="/inspections/missions" className="text-navy underline">Ouvrir le module Missions</Link></p>
      </section>

      <section aria-labelledby="rp-insp-titre" className="mt-3">
        <h4 id="rp-insp-titre" className="text-sm font-semibold text-navy">Inspections</h4>
        <p className="text-xs text-gray-700">
          Les inspections (constats d'état datés : date, inspecteur, état observé, défauts, recommandations) sont portées par les OUVRAGES du
          projet : elles se lisent ouvrage par ouvrage, dans l'onglet Ouvrages, ou directement dans le module Inspections.
        </p>
        <p className="mt-1 text-xs"><Link to="/inspections" className="text-navy underline">Ouvrir le module Inspections</Link></p>
      </section>

      <section aria-labelledby="rp-defauts-titre" className="mt-3">
        <h4 id="rp-defauts-titre" className="text-sm font-semibold text-navy">Défauts relevés</h4>
        <p className="text-xs text-gray-700">
          Non disponible ici : les défauts du module Défauts ne sont rattachés ni au chantier ni à une section dans le schéma, et aucune
          lecture existante ne les liste par chantier. Ils se consultent dans leur module, par tronçon ou par ouvrage.
        </p>
        <p className="mt-1 text-xs"><Link to="/inspections/defauts/registre" className="text-navy underline">Ouvrir le registre des défauts</Link></p>
      </section>
    </section>
  );
}
