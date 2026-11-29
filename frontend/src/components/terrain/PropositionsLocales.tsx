import { useEffect, useState } from "react";
import { getAllPendingMisesAJour, type PendingMiseAJour } from "../../lib/offlineDb";
import { estErreurAccesFile } from "../../lib/compteCourant";
import { useOfflineSync } from "../../hooks/useOfflineSync";
import { useConfirm } from "../../hooks/useConfirm";
import { relancerMiseAJour, retirerMiseAJour, synchroniserManuellement, type IssueFileMiseAJour } from "../../lib/offlineSync";
import { jour, libelleValeur } from "../../lib/terrain";
import { messageStockageLocal } from "../AlerteStockageLocal";

/**
 * Les propositions de mise à jour encore sur CET appareil : en attente d'envoi, à renvoyer ou refusées.
 *
 * Sans cette liste, une proposition faite hors ligne puis refusée définitivement par le serveur (valeur officielle plus récente, relevé
 * non retenu) resterait dans la file sans que l'agent ne le sache. Elle est montrée avec la phrase du refus. Son auteur peut renvoyer
 * un abandon non définitif, ou retirer de CET APPAREIL une proposition que le serveur n'a pas prise, après confirmation ; rien n'est
 * effacé sans ce geste.
 * Les refus pour DROITS ont leur panneau propre (`PanneauRefusDroits`) et ne sont pas répétés. Rien n'est affiché quand la file est vide
 * ou illisible parce qu'aucun compte n'est ouvert.
 */
const STATUT: Record<string, string> = {
  pending: "En attente d'envoi",
  error: "Envoi à refaire",
  abandonnee: "Refusée, non envoyée",
};

const CLASSE_ACTION = "rounded border border-gray-300 px-2 py-1 font-semibold text-navy hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy";

export function PropositionsLocales({ compteId }: { compteId: string | undefined }) {
  const { pendingCount, syncing } = useOfflineSync();
  const [items, setItems] = useState<PendingMiseAJour[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [relecture, setRelecture] = useState(0);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    let actif = true;
    getAllPendingMisesAJour()
      .then((liste) => {
        if (!actif) return;
        setErreur(null);
        setItems(liste.filter((m) => m.ownerUserId === compteId && m.status !== "refus_droits").sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      })
      .catch((e) => {
        if (!actif) return;
        setItems([]);
        // Coffre verrouillé ou aucun compte : la file n'est pas lisible maintenant, ce n'est pas une erreur à signaler ici.
        setErreur(estErreurAccesFile(e) ? null : (messageStockageLocal(e) ?? "Les propositions de cet appareil n'ont pas pu être lues. Elles ne sont pas perdues."));
      });
    return () => { actif = false; };
  }, [compteId, pendingCount, syncing, relecture]);

  const titre = (m: PendingMiseAJour) =>
    `${m.payload.champ === "etat" ? "État" : "Revêtement"} proposé : ${libelleValeur(m.payload.champ, m.payload.valeur)}${m.cibleLibelle ? ` · ${m.cibleLibelle}` : ""}`;

  async function agir(action: () => Promise<IssueFileMiseAJour>): Promise<boolean> {
    setInfo(null);
    try {
      const issue = await action();
      if (issue === "SYNCHRONISATION_EN_COURS") setInfo("Une synchronisation est en cours : réessayez dans un instant.");
      if (issue === "IMPOSSIBLE") setInfo("La situation de cette proposition a changé : la liste a été relue.");
      return issue === "FAIT";
    } catch (e) {
      setInfo(messageStockageLocal(e) ?? "L'opération n'a pas pu être faite sur cet appareil. La proposition n'est pas perdue.");
      return false;
    } finally {
      setRelecture((n) => n + 1);
    }
  }

  async function renvoyer(m: PendingMiseAJour) {
    if (await agir(() => relancerMiseAJour(m.localId))) await synchroniserManuellement();
  }

  async function retirer(m: PendingMiseAJour) {
    const oui = await confirm(
      `Retirer « ${titre(m)} » de cet appareil ? Elle ne sera pas envoyée et ne pourra pas être retrouvée. Rien n'est modifié sur le serveur.`,
      { title: "Retirer la proposition", danger: true, surPanneau: true },
    );
    if (oui) await agir(() => retirerMiseAJour(m.localId));
  }

  if (items.length === 0 && !erreur && !info) return <>{dialog}</>;

  return (
    <section aria-label="Propositions sur cet appareil" className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-950">
      <h4 className="font-semibold">Propositions sur cet appareil ({items.length})</h4>
      {erreur && <p role="alert">{erreur}</p>}
      {info && <p role="alert">{info}</p>}
      <ul className="space-y-1">
        {items.map((m) => (
          <li key={m.localId} className="rounded border border-amber-300 bg-white p-1.5 text-gray-900">
            <p id={`proposition-${m.localId}`} className="font-semibold">{titre(m)}</p>
            <p>{STATUT[m.status] ?? m.status} · saisie le {jour(m.createdAt)}</p>
            {m.errorMessage && m.status !== "pending" && <p className="text-gray-700">{m.errorMessage}</p>}
            {(m.status === "abandonnee" || (m.status === "error" && m.attenteServeur)) && (
              <div className="mt-1 flex flex-wrap gap-2">
                {m.status === "abandonnee" && !m.refusDefinitif && (
                  <button type="button" aria-describedby={`proposition-${m.localId}`} onClick={() => void renvoyer(m)} className={CLASSE_ACTION}>Renvoyer</button>
                )}
                <button type="button" aria-describedby={`proposition-${m.localId}`} onClick={() => void retirer(m)} className={CLASSE_ACTION}>Retirer de cet appareil</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {dialog}
    </section>
  );
}
