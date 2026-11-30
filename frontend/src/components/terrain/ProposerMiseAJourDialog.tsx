import { useRef, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { useAuth } from "../../lib/auth";
import { estErreurStockageLocal } from "../../lib/compteCourant";
import { genererUuid } from "../../session/journalEvenementsLocaux";
import { soumettreProposition } from "../../lib/propositionTerrain";
import { useInvaliderTerrain } from "../../lib/terrainHooks";
import {
  ETATS_PROPOSABLES, LIBELLE_NATURE, LIBELLE_REVETEMENT, REVETEMENTS_PROPOSABLES, erreurTerrain, jour, libelleValeur,
  type CibleType, type NatureReleve,
} from "../../lib/terrain";
import type { CorpsProposition } from "../../lib/terrainApi";
import type { EtatPatrimoine } from "../../types";
import { ValeurChamp } from "./commun";

/**
 * « Proposer une mise à jour du tronçon / de l'ouvrage » depuis un relevé rattaché.
 *
 * CE QUE LA PERSONNE FAIT, ET CE QUE L'ÉCRAN NE FAIT PAS
 *
 *   - Elle CHOISIT l'état (Bon, Moyen, Mauvais, Critique). Aucune valeur n'est présélectionnée et rien n'est suggéré à partir de la
 *     gravité du relevé : une gravité n'est pas un état. `NON_EVALUE` n'est pas proposé (ce n'est pas un constat).
 *   - Elle peut proposer aussi un revêtement (tronçon seulement). Chaque champ est une proposition à part, avec sa propre clé
 *     d'idempotence : on peut refaire l'envoi sans créer de doublon.
 *   - Une justification est demandée. Elle accompagne la proposition devant le responsable qui tranchera.
 *   - L'écran dit que la valeur OFFICIELLE ne change pas tant qu'un autre responsable n'a pas validé.
 *
 * Hors ligne, la proposition part par la file d'envoi (voir `propositionTerrain.ts`). Les refus du serveur (400, 403, 404, 409, 422,
 * 503) sont expliqués en français ; la saisie est conservée pour correction.
 */

export interface CibleProposable {
  type: CibleType;
  id: string;
  libelle: string;
  etatOfficiel?: EtatPatrimoine | null;
  revetementOfficiel?: string | null;
}

export interface ReleveDeProposition { type: NatureReleve; id: string; constateLe: string }

type Resultat = { etat: "attente" } | { etat: "ok"; mode: "ENVOYEE" | "EN_FILE" } | { etat: "erreur"; message: string };

const MAX_COMMENTAIRE = 1000;

export function ProposerMiseAJourDialog({
  open, onClose, releve, cibles, onTerminee,
}: {
  open: boolean;
  onClose: () => void;
  releve: ReleveDeProposition;
  cibles: CibleProposable[];
  onTerminee?: () => void;
}) {
  const { user } = useAuth();
  const invalider = useInvaliderTerrain();
  const [cibleId, setCibleId] = useState<string>(cibles.length === 1 ? cibles[0].id : "");
  const [etat, setEtat] = useState<string>("");
  const [revetement, setRevetement] = useState<string>("");
  const [commentaire, setCommentaire] = useState("");
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [resultats, setResultats] = useState<Record<string, Resultat>>({});
  // Une clé par contenu : refaire le MÊME envoi réutilise la clé (pas de doublon) ; changer le contenu en crée une autre
  // (sinon le serveur répondrait 409 CLE_REUTILISEE).
  const cles = useRef(new Map<string, string>());

  const cible = cibles.find((c) => c.id === cibleId);
  const termine = Object.keys(resultats).length > 0 && Object.values(resultats).every((r) => r.etat === "ok");
  const sale = () => !termine && (etat !== "" || revetement !== "" || commentaire.trim() !== "");

  function cle(champ: string, valeur: string, c: CibleProposable): string {
    const contenu = JSON.stringify([c.type, c.id, champ, valeur, commentaire.trim(), releve.type, releve.id]);
    let id = cles.current.get(contenu);
    if (!id) { id = genererUuid(); cles.current.set(contenu, id); }
    return id;
  }

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    const manques: string[] = [];
    if (!cible) manques.push("Choisissez ce que la mise à jour concerne.");
    if (!etat && !revetement) manques.push("Choisissez un état, ou un revêtement, à proposer.");
    if (commentaire.trim() === "") manques.push("Écrivez la justification : le responsable qui tranchera la lira.");
    setErreurs(manques);
    if (manques.length > 0 || !cible || !user) return;

    const demandes: { champ: "etat" | "revetement"; corps: CorpsProposition }[] = [];
    const base = { cible: { type: cible.type, id: cible.id }, releve: { type: releve.type, id: releve.id }, commentaire: commentaire.trim() };
    if (etat) demandes.push({ champ: "etat", corps: { ...base, champ: "etat", valeur: etat, clientOperationId: cle("etat", etat, cible) } });
    if (revetement && cible.type === "TRONCON") demandes.push({ champ: "revetement", corps: { ...base, champ: "revetement", valeur: revetement, clientOperationId: cle("revetement", revetement, cible) } });

    setEnvoi(true);
    const suite: Record<string, Resultat> = { ...resultats };
    for (const d of demandes) {
      if (suite[d.champ]?.etat === "ok") continue; // déjà partie : on ne la renvoie pas
      suite[d.champ] = { etat: "attente" };
      setResultats({ ...suite });
      try {
        const issue = await soumettreProposition(d.corps, { userId: user.id, cibleLibelle: cible.libelle });
        suite[d.champ] = { etat: "ok", mode: issue.mode };
      } catch (err) {
        // Le stockage local refuse (coffre verrouillé, appareil plein) : son message dit quoi faire ; sinon le contrat, en français.
        const message = estErreurStockageLocal(err) ? err.message : erreurTerrain(err).message;
        suite[d.champ] = { etat: "erreur", message };
      }
      setResultats({ ...suite });
    }
    setEnvoi(false);
    void invalider();
    if (Object.values(suite).every((r) => r.etat === "ok")) onTerminee?.();
  }

  const titre = cible?.type === "OUVRAGE" ? "Proposer une mise à jour de l'ouvrage" : cible?.type === "TRONCON" ? "Proposer une mise à jour du tronçon" : "Proposer une mise à jour";

  return (
    <Modal open={open} onClose={onClose} title={titre} sale={sale} surPanneau>
      {termine ? (
        <div className="space-y-3 text-sm">
          <p role="status" className="rounded-md border border-green-300 bg-green-50 p-3 text-green-900">
            {Object.values(resultats).some((r) => r.etat === "ok" && r.mode === "EN_FILE")
              ? "Proposition enregistrée sur cet appareil. Elle partira dès le retour du réseau."
              : "Proposition envoyée."}
          </p>
          <p className="text-gray-700">
            {Object.values(resultats).some((r) => r.etat === "ok" && r.mode === "EN_FILE")
              ? "Elle n'est pas encore affichée sur la carte : elle y apparaîtra comme « constatée, non validée » une fois envoyée et acceptée, s'il n'en existe pas de plus récente pour ce champ."
              : "S'il n'en existe pas de plus récente pour ce champ, elle s'affiche sur la carte comme « constatée, non validée »."}
            {" "}La valeur officielle ne change qu'après la validation par un autre responsable ; un rejet la retire sans rien effacer.
          </p>
          <div className="flex justify-end"><Button onClick={onClose}>Fermer</Button></div>
        </div>
      ) : (
        <form onSubmit={envoyer} noValidate className="space-y-4 text-sm">
          <p className="rounded-md bg-gray-50 p-2 text-xs text-gray-700">
            Relevé de type « {LIBELLE_NATURE[releve.type].toLowerCase()} » constaté le {jour(releve.constateLe)}. La valeur officielle ne change <strong>pas</strong> tant
            qu'un autre responsable n'a pas validé. Vous choisissez la valeur : elle n'est jamais déduite de la gravité du relevé.
          </p>

          {cibles.length > 1 && (
            <fieldset className="space-y-1">
              <legend className="text-xs font-semibold text-gray-800">Cette mise à jour concerne</legend>
              {cibles.map((c) => (
                <label key={c.id} className="flex items-center gap-2">
                  <input type="radio" name="cible" value={c.id} checked={cibleId === c.id} onChange={() => { setCibleId(c.id); setRevetement(""); }} />
                  <span>{c.type === "TRONCON" ? "Le tronçon" : "L'ouvrage"} {c.libelle}</span>
                </label>
              ))}
            </fieldset>
          )}
          {cibles.length === 1 && <p className="text-xs text-gray-800">Concerne : <strong>{cibles[0].libelle}</strong></p>}

          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold text-gray-800">
              {cible?.type === "OUVRAGE" ? "État de l'ouvrage à proposer" : "État du tronçon à proposer"}
              {cible?.etatOfficiel ? <span className="font-normal text-gray-600"> (officiel aujourd'hui : {libelleValeur("etat", cible.etatOfficiel)})</span> : null}
            </legend>
            <div className="grid grid-cols-2 gap-1">
              {ETATS_PROPOSABLES.map((v) => (
                <label key={v} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-2 py-1 ${etat === v ? "border-navy bg-gray-50" : "border-gray-200"}`}>
                  <input type="radio" name="etat" value={v} checked={etat === v} onChange={() => setEtat(v)} />
                  <ValeurChamp champ="etat" valeur={v} />
                </label>
              ))}
            </div>
          </fieldset>

          {cible?.type === "TRONCON" && (
            <div className="space-y-1">
              <label htmlFor="maj-revetement" className="text-xs font-semibold text-gray-800">
                Revêtement à proposer (facultatif)
                {cible.revetementOfficiel ? <span className="font-normal text-gray-600"> (officiel aujourd'hui : {libelleValeur("revetement", cible.revetementOfficiel)})</span> : null}
              </label>
              <select id="maj-revetement" value={revetement} onChange={(e) => setRevetement(e.target.value)} className="min-h-[44px] w-full rounded-md border border-gray-300 bg-white px-2 py-1">
                <option value="">Aucun changement de revêtement proposé</option>
                {REVETEMENTS_PROPOSABLES.map((v) => <option key={v} value={v}>{LIBELLE_REVETEMENT[v]}</option>)}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="maj-justification" className="text-xs font-semibold text-gray-800">Justification</label>
            <textarea
              id="maj-justification" value={commentaire} onChange={(e) => setCommentaire(e.target.value.slice(0, MAX_COMMENTAIRE))} rows={3}
              aria-describedby="maj-justification-aide" className="w-full rounded-md border border-gray-300 px-2 py-1" placeholder="Ce que vous avez constaté, sur quelle longueur."
            />
            <p id="maj-justification-aide" className="text-right text-[11px] text-gray-600">{commentaire.length} / {MAX_COMMENTAIRE}</p>
          </div>

          {erreurs.length > 0 && (
            <ul role="alert" className="list-disc space-y-0.5 rounded-md border border-red-300 bg-red-50 py-2 pl-6 pr-2 text-xs text-red-900">
              {erreurs.map((m) => <li key={m}>{m}</li>)}
            </ul>
          )}
          {Object.entries(resultats).map(([champ, r]) => r.etat === "erreur" && (
            <p key={champ} role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-900">
              {champ === "etat" ? "État" : "Revêtement"} : {r.message}
            </p>
          ))}
          {Object.entries(resultats).map(([champ, r]) => r.etat === "ok" && (
            <p key={champ} role="status" className="text-xs text-green-900">{champ === "etat" ? "État" : "Revêtement"} : proposition {r.mode === "EN_FILE" ? "enregistrée sur cet appareil" : "envoyée"}.</p>
          ))}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={envoi}>{envoi ? "Envoi…" : "Envoyer la proposition"}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
