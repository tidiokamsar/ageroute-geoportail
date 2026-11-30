import { addPendingMiseAJour } from "./offlineDb";
import { refreshPendingCount, syncPendingOfflineData } from "./offlineSync";
import { proposerMiseAJour, type CorpsProposition } from "./terrainApi";
import { erreurTerrain, type MiseAJour } from "./terrain";

/**
 * Envoi d'UNE proposition de mise à jour : en ligne d'abord, par la file locale sinon.
 *
 * Même clé d'idempotence (`clientOperationId`) sur les deux chemins : une réponse perdue en zone blanche, puis un renvoi par la
 * file, ne crée jamais de doublon (le serveur rend la proposition déjà créée). La file locale est celle des autres saisies de
 * terrain (chiffrée, cloisonnée par compte) ; elle n'est utilisée que si le réseau manque ou que le serveur est indisponible.
 * Tout refus du serveur (400, 403, 404, 409, 422) est REMONTÉ à l'écran, jamais mis en file : l'envoyer plus tard ne changerait rien.
 */
export type IssueProposition =
  | { mode: "ENVOYEE"; miseAJour: MiseAJour; creee: boolean }
  | { mode: "EN_FILE" };

export async function soumettreProposition(
  corps: CorpsProposition,
  contexte: { userId: string; cibleLibelle?: string },
): Promise<IssueProposition> {
  if (typeof navigator === "undefined" || navigator.onLine !== false) {
    try {
      const r = await proposerMiseAJour(corps);
      return { mode: "ENVOYEE", ...r };
    } catch (e) {
      // Seuls « pas de réponse » et « service indisponible » passent par la file : le renvoi peut réussir plus tard.
      if (!erreurTerrain(e).retentable) throw e;
    }
  }
  const { clientOperationId, ...payload } = corps;
  await addPendingMiseAJour({
    localId: clientOperationId,
    ownerUserId: contexte.userId,
    payload,
    cibleLibelle: contexte.cibleLibelle,
    createdAt: new Date().toISOString(),
    status: "pending",
  });
  void refreshPendingCount().then(() => syncPendingOfflineData()).catch(() => undefined);
  return { mode: "EN_FILE" };
}
