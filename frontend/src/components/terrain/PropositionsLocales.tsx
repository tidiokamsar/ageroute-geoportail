import { useEffect, useState } from "react";
import { getAllPendingMisesAJour, type PendingMiseAJour } from "../../lib/offlineDb";
import { estErreurAccesFile } from "../../lib/compteCourant";
import { useOfflineSync } from "../../hooks/useOfflineSync";
import { jour, libelleValeur } from "../../lib/terrain";
import { messageStockageLocal } from "../AlerteStockageLocal";

/**
 * Les propositions de mise à jour encore sur CET appareil : en attente d'envoi, à renvoyer, refusées ou en conflit.
 *
 * Sans cette liste, une proposition faite hors ligne puis refusée définitivement par le serveur (valeur officielle plus récente, relevé
 * non retenu) resterait dans la file sans que l'agent ne le sache. Elle est montrée avec la phrase du refus ; rien n'est effacé ici.
 * Les refus pour DROITS ont leur panneau propre (`PanneauRefusDroits`) et ne sont pas répétés. Rien n'est affiché quand la file est vide
 * ou illisible parce qu'aucun compte n'est ouvert.
 */
const STATUT: Record<string, string> = {
  pending: "En attente d'envoi",
  error: "Envoi à refaire",
  abandonnee: "Refusée, non envoyée",
  conflit: "En conflit : un responsable doit trancher",
};

export function PropositionsLocales({ compteId }: { compteId: string | undefined }) {
  const { pendingCount, syncing } = useOfflineSync();
  const [items, setItems] = useState<PendingMiseAJour[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);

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
  }, [compteId, pendingCount, syncing]);

  if (items.length === 0 && !erreur) return null;

  return (
    <section aria-label="Propositions sur cet appareil" className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-950">
      <h4 className="font-semibold">Propositions sur cet appareil ({items.length})</h4>
      {erreur && <p role="alert">{erreur}</p>}
      <ul className="space-y-1">
        {items.map((m) => (
          <li key={m.localId} className="rounded border border-amber-300 bg-white p-1.5 text-gray-900">
            <p className="font-semibold">
              {m.payload.champ === "etat" ? "État" : "Revêtement"} proposé : {libelleValeur(m.payload.champ, m.payload.valeur)}
              {m.cibleLibelle ? ` · ${m.cibleLibelle}` : ""}
            </p>
            <p>{STATUT[m.status] ?? m.status} · saisie le {jour(m.createdAt)}</p>
            {m.errorMessage && m.status !== "pending" && <p className="text-gray-700">{m.errorMessage}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
