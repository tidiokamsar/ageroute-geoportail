import { LIBELLE_STATUT_MAJ, explicationReleveEcarte, jour, libelleChamp, releveEcarte, type MiseAJour } from "../../lib/terrain";
import { ValeurChamp } from "./commun";

/**
 * Une mise à jour proposée, en lecture : ce qui change, qui l'a proposé, quand le constat a été fait, et — une fois tranchée — qui a
 * décidé, quand et pourquoi. Utilisée par l'historique de la fiche et par l'écran de validation.
 */
export function BadgeStatutMaj({ statut, perimee }: { statut: MiseAJour["statut"]; perimee?: boolean }) {
  const classes = statut === "A_VALIDER" ? "border-amber-300 bg-amber-50 text-amber-900"
    : statut === "VALIDE" ? "border-green-300 bg-green-50 text-green-900" : "border-red-300 bg-red-50 text-red-900";
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${classes}`}>{LIBELLE_STATUT_MAJ[statut]}</span>
      {perimee && statut === "A_VALIDER" && (
        <span className="inline-flex rounded-md border border-gray-300 bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-800">Périmée : plus validable</span>
      )}
    </span>
  );
}

export function LigneMiseAJour({ m }: { m: MiseAJour }) {
  return (
    <li className="py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-navy">
          {libelleChamp(m.champ, m.cible.type)}
          {m.cible.code ? <span className="font-normal text-gray-600"> · {m.cible.code}</span> : null}
        </span>
        <BadgeStatutMaj statut={m.statut} perimee={m.perimee} />
      </div>
      <p className="mt-0.5 text-gray-800">
        <ValeurChamp champ={m.champ} valeur={m.valeurOfficielleAvant} /> <span aria-hidden="true">→</span><span className="sr-only"> proposé : </span>{" "}
        <ValeurChamp champ={m.champ} valeur={m.valeurProposee} />
      </p>
      <p className="text-gray-600">Proposée par {m.auteur.nom} (constat du {jour(m.constateLe)}, enregistrée le {jour(m.creeLe)})</p>
      {m.commentaire && <p className="mt-0.5 text-gray-800">Justification : {m.commentaire}</p>}
      {m.statut === "A_VALIDER" && releveEcarte(m) && (
        <p className="mt-0.5 text-amber-900">{explicationReleveEcarte(m)} La proposition n'est plus affichée sur la carte.</p>
      )}
      {m.decision && (
        <p className="mt-0.5 text-gray-800">
          {m.statut === "VALIDE" ? "Validée" : "Rejetée"} par {m.decision.par.nom} le {jour(m.decision.le)}
          {m.decision.motif ? ` : ${m.decision.motif}` : "."}
          {m.statut === "VALIDE" && m.decision.valeurOfficielleALaDecision != null && (
            <> Valeur officielle remplacée : <ValeurChamp champ={m.champ} valeur={m.decision.valeurOfficielleALaDecision} />.</>
          )}
        </p>
      )}
    </li>
  );
}
