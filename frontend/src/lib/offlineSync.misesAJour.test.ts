// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { AxiosError } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { creerCoffre, stockageEnMemoire, sha256WebCrypto } from "../session/coffreSession";
import { empreinteCompte } from "../session/compteLocal";

/**
 * Lot F2 : la file d'envoi porte les PROPOSITIONS de mise a jour depuis un releve (`MiseAJourTerrain`, CREATE seul).
 *
 * Le vrai `offlineSync.ts` et la vraie file chiffree (fake-indexeddb) ; seul le reseau est simule par un serveur programmable qui
 * ne rend que ce que le contrat dit (docs/terrain/CONTRAT-DERNIER-RELEVE.md, section 6). Ces tests prouvent la CONDUITE DU CLIENT.
 *
 *   - le corps est exactement celui du contrat, la cle d'idempotence est l'identifiant local et ne change jamais ;
 *   - la proposition part APRES les observations de la meme file ;
 *   - un refus retentable reste en file ; un refus definitif passe `abandonnee`, visible, avec une phrase en francais ;
 *   - `DEJA_PROPOSEE` est un succes deguise ; un refus de droits part en quarantaine et se relance a la main ;
 *   - une coupure reseau n'use pas les tentatives et ne perd rien.
 */

interface OperationPush { operationId: string; entityType: string; entityId: string; operation: string; payload: Record<string, unknown> }
const pushs: OperationPush[] = [];
const serveur = {
  push: (_op: OperationPush): Record<string, unknown> => ({ statut: "SYNCHRONISE" }),
};

vi.mock("./api", () => ({
  api: {
    post: vi.fn(async (url: string, corps: unknown) => {
      if (url === "/v2/devices") return { data: { id: "device-neuf" } };
      if (url === "/v2/sync/push") {
        const op = (corps as { operations: OperationPush[] }).operations[0];
        pushs.push(op);
        const r = serveur.push(op);
        return { data: { resultats: [{ operationId: op.operationId, entityId: op.entityId, ...r }] } };
      }
      return { data: {} };
    }),
  },
}));

import { fermerCompte, ouvrirCompte, ecrireStockageLocal, NOM_CLE_APPAREIL_SYNC } from "./compteCourant";
import {
  addPendingMiseAJour, addPendingObservation, getAllPendingMisesAJour, getPendingMiseAJour, type PendingMiseAJour,
} from "./offlineDb";
import {
  configurerUtilisateurSync, leverArretSynchronisation, relancerMiseAJour, relancerRefusDroits, retirerMiseAJour, syncPendingOfflineData,
} from "./offlineSync";

function fauxLocalStorage() {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(),
  };
}

async function ouvrirA(): Promise<void> {
  const coffre = await creerCoffre({
    stockage: stockageEnMemoire(), compteId: "agent-A", appareilId: "tel-1", pin: "246810", maintenantMs: Date.now(), iterations: 1000, iterationsDeTest: true,
    profil: { userId: "agent-A", nom: "A", role: "INSPECTEUR", modules: [], regions: [] },
  });
  ouvrirCompte({ compteId: "agent-A", empreinte: await empreinteCompte("agent-A", sha256WebCrypto), chiffreur: coffre });
  configurerUtilisateurSync("agent-A");
  ecrireStockageLocal(NOM_CLE_APPAREIL_SYNC, "device-0", "agent-A");
}

const proposition = (localId: string, createdAt = "2026-11-03T14:41:00.000Z"): PendingMiseAJour => ({
  localId, ownerUserId: "agent-A", status: "pending", createdAt, cibleLibelle: "GN N0001",
  payload: {
    cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS",
    releve: { type: "OBSERVATION", id: "obs-1" }, commentaire: "Affaissement sur 40 m",
  },
});
const observation = (localId: string) => ({
  ownerUserId: "agent-A", status: "pending" as const, localId, createdAt: "2026-11-03T14:40:00.000Z",
  payload: { type: "DEGRADATION" as const, description: "x", observeA: "2026-11-03T08:12:00.000Z" },
});

const erreurReseau = () => new AxiosError("Network Error", "ERR_NETWORK");
const erreurServeur = () => new AxiosError("Request failed", "ERR_BAD_RESPONSE", undefined, undefined, {
  status: 500, statusText: "", headers: {}, config: {} as never, data: { message: "Erreur interne" },
});

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("localStorage", fauxLocalStorage());
  vi.stubGlobal("navigator", { onLine: true, userAgent: "essai", connection: { type: "wifi" } }); // Wi-Fi : voir src/test/setup.ts (D-C1-3)
  pushs.length = 0;
  serveur.push = () => ({ statut: "SYNCHRONISE" });
  fermerCompte();
  configurerUtilisateurSync(null);
  leverArretSynchronisation();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); fermerCompte(); });

describe("Envoi d'une proposition hors ligne", () => {
  it("le corps est celui du contrat, la cle d'idempotence est l'identifiant local, et la file se vide a la confirmation", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("11111111-1111-4111-8111-111111111111"));
    await syncPendingOfflineData();

    expect(pushs).toHaveLength(1);
    expect(pushs[0]).toMatchObject({
      operationId: "11111111-1111-4111-8111-111111111111", entityId: "11111111-1111-4111-8111-111111111111",
      entityType: "MiseAJourTerrain", operation: "CREATE",
    });
    // Aucune cle de plus : le schema du serveur est strict, et la valeur est celle que l'agent a CHOISIE.
    expect(pushs[0].payload).toEqual({
      cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS",
      releve: { type: "OBSERVATION", id: "obs-1" }, commentaire: "Affaissement sur 40 m",
    });
    expect(await getAllPendingMisesAJour()).toEqual([]);
  });

  it("REJOUEE (reponse perdue puis renvoi) est un succes : la proposition quitte la file sans doublon", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => ({ statut: "REJOUEE" });
    await syncPendingOfflineData();
    expect(await getAllPendingMisesAJour()).toEqual([]);
  });

  it("part APRES les observations de la meme file : le releve d'origine est connu du serveur quand la proposition arrive", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1", "2026-11-03T14:39:00.000Z")); // saisie AVANT l'observation, mais d'un autre type
    await addPendingObservation(observation("obs-1"));
    await syncPendingOfflineData();
    expect(pushs.map((p) => p.entityType)).toEqual(["Observation", "MiseAJourTerrain"]);
  });

  it("une coupure reseau ne perd rien et n'use pas les tentatives ; le renvoi garde la MEME cle", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => { throw erreurReseau(); };
    await syncPendingOfflineData();
    await syncPendingOfflineData();
    const restee = (await getAllPendingMisesAJour())[0];
    expect(restee).toMatchObject({ localId: "p-1", status: "error", tentatives: 0 });
    serveur.push = () => ({ statut: "SYNCHRONISE" });
    await syncPendingOfflineData();
    expect(pushs.map((p) => p.operationId)).toEqual(["p-1", "p-1", "p-1"]);
    expect(await getAllPendingMisesAJour()).toEqual([]);
  });
});

describe("Refus du serveur", () => {
  it("DEJA_PROPOSEE rendu en synchronisation est un SUCCES deguise : la proposition existe deja, elle quitte la file", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => ({ statut: "REJETE", motif: "MISE_A_JOUR_REFUSEE:DEJA_PROPOSEE" });
    await syncPendingOfflineData();
    expect(await getAllPendingMisesAJour()).toEqual([]);
  });

  it("RELEVE_NON_RATTACHE (retentable) reste en file avec sa phrase, puis passe quand un responsable a confirme le rattachement", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => ({ statut: "REJETE", motif: "MISE_A_JOUR_REFUSEE:RELEVE_NON_RATTACHE", reessayerDansMs: 60_000 });
    await syncPendingOfflineData();
    const attente = (await getAllPendingMisesAJour())[0];
    expect(attente.status).toBe("error");
    expect(attente.errorMessage).toContain("rattachement");
    serveur.push = () => ({ statut: "SYNCHRONISE" });
    await syncPendingOfflineData();
    expect(await getAllPendingMisesAJour()).toEqual([]);
  });

  it("OFFICIEL_PLUS_RECENT (definitif) : abandonnee, VISIBLE, phrase en francais, plus jamais renvoyee, jamais effacee", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => ({ statut: "REJETE", motif: "MISE_A_JOUR_REFUSEE:OFFICIEL_PLUS_RECENT" });
    await syncPendingOfflineData();
    const refusee = (await getAllPendingMisesAJour())[0];
    expect(refusee).toMatchObject({ status: "abandonnee", refusDefinitif: true });
    expect(refusee.errorMessage).toContain("valeur officielle plus récente");
    expect(refusee.payload.valeur).toBe("MAUVAIS"); // la saisie de l'agent est conservee telle quelle
    pushs.length = 0;
    await syncPendingOfflineData();
    expect(pushs).toEqual([]);
  });

  it("DEJA_EXISTANTE (identifiant déjà pris) : définitif, message clair, aucun conflit, plus jamais renvoyée", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => ({ statut: "REJETE", motif: "MISE_A_JOUR_REFUSEE:DEJA_EXISTANTE" });
    await syncPendingOfflineData();
    const refusee = (await getAllPendingMisesAJour())[0];
    expect(refusee).toMatchObject({ status: "abandonnee", refusDefinitif: true });
    expect(refusee.errorMessage).toContain("Une proposition existe déjà sur le serveur sous cet identifiant");
    pushs.length = 0;
    await syncPendingOfflineData();
    await syncPendingOfflineData();
    expect(pushs).toEqual([]);
  });

  it("refus de DROITS : quarantaine (non rejouee seule), puis renvoi explicite accepte une fois les droits rendus", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => ({ statut: "REJETE", motif: "DROITS_MODIFIES", cause: "HORS_PERIMETRE", definitif: true });
    await syncPendingOfflineData();
    expect(await getPendingMiseAJour("p-1")).toMatchObject({ status: "refus_droits", causeRefusDroits: "HORS_PERIMETRE" });
    pushs.length = 0;
    await syncPendingOfflineData();
    expect(pushs).toEqual([]); // pas rejouee seule

    serveur.push = () => ({ statut: "SYNCHRONISE" });
    expect(await relancerRefusDroits("p-1", "misesAJour")).toBe("ENVOYEE");
    expect(await getPendingMiseAJour("p-1")).toBeNull();
  });
});

describe("Quota d'abandon et issues d'une proposition (revue M5)", () => {
  const nonRattache = () => ({ statut: "REJETE", motif: "MISE_A_JOUR_REFUSEE:RELEVE_NON_RATTACHE", reessayerDansMs: 60_000 });

  it("un refus retentable ne consomme pas le quota : sept passages plus tard la proposition part encore", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = nonRattache;
    for (let i = 0; i < 7; i++) await syncPendingOfflineData();
    expect(pushs).toHaveLength(7);
    expect(await getPendingMiseAJour("p-1")).toMatchObject({ status: "error", tentatives: 0, attenteServeur: true });
    serveur.push = () => ({ statut: "SYNCHRONISE" });
    await syncPendingOfflineData();
    expect(await getPendingMiseAJour("p-1")).toBeNull();
  });

  it("cinq erreurs du serveur : abandonnee, non définitive, « renvoyer » la remet en file avec la même clé", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => { throw erreurServeur(); };
    for (let i = 0; i < 6; i++) await syncPendingOfflineData();
    expect(pushs).toHaveLength(5);
    const abandonnee = await getPendingMiseAJour("p-1");
    expect(abandonnee?.status).toBe("abandonnee");
    expect(abandonnee?.refusDefinitif).toBeUndefined();

    expect(await relancerMiseAJour("p-1")).toBe("FAIT");
    expect(await getPendingMiseAJour("p-1")).toMatchObject({ status: "pending", tentatives: 0 });
    serveur.push = () => ({ statut: "SYNCHRONISE" });
    await syncPendingOfflineData();
    expect(pushs.at(-1)?.operationId).toBe("p-1");
    expect(await getPendingMiseAJour("p-1")).toBeNull();
  });

  it("refus définitif : pas de renvoi ; le retrait enlève la saisie de l'appareil sans aucune requête", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = () => ({ statut: "REJETE", motif: "MISE_A_JOUR_REFUSEE:OFFICIEL_PLUS_RECENT" });
    await syncPendingOfflineData();
    expect(await relancerMiseAJour("p-1")).toBe("IMPOSSIBLE");
    expect(await getPendingMiseAJour("p-1")).toMatchObject({ status: "abandonnee" });
    pushs.length = 0;
    expect(await retirerMiseAJour("p-1")).toBe("FAIT");
    expect(await getAllPendingMisesAJour()).toEqual([]);
    expect(pushs).toEqual([]);
  });

  it("le retrait ne touche ni une saisie jamais envoyée ni une saisie dont la réponse s'est perdue ; il reprend une attente du serveur", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    expect(await retirerMiseAJour("p-1")).toBe("IMPOSSIBLE");
    serveur.push = () => { throw erreurReseau(); };
    await syncPendingOfflineData();
    expect(await retirerMiseAJour("p-1")).toBe("IMPOSSIBLE");
    serveur.push = nonRattache;
    await syncPendingOfflineData();
    serveur.push = () => { throw erreurReseau(); };
    await syncPendingOfflineData(); // la derniere reponse s'est perdue : on ne sait plus
    expect(await retirerMiseAJour("p-1")).toBe("IMPOSSIBLE");
    serveur.push = nonRattache;
    await syncPendingOfflineData();
    expect(await retirerMiseAJour("p-1")).toBe("FAIT");
    expect(await getAllPendingMisesAJour()).toEqual([]);
  });

  it("pendant une synchronisation, rien n'est retiré", async () => {
    await ouvrirA();
    await addPendingMiseAJour(proposition("p-1"));
    serveur.push = nonRattache;
    await syncPendingOfflineData();
    let issue: Promise<string> | undefined;
    serveur.push = () => { issue = retirerMiseAJour("p-1"); return nonRattache(); };
    await syncPendingOfflineData();
    expect(await issue).toBe("SYNCHRONISATION_EN_COURS");
    expect(await getPendingMiseAJour("p-1")).not.toBeNull();
  });
});
