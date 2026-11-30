// @vitest-environment node
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { creerCoffre, stockageEnMemoire, sha256WebCrypto } from "../session/coffreSession";
import { empreinteCompte, nomBaseOffline } from "../session/compteLocal";
import { fermerCompte, ouvrirCompte } from "./compteCourant";
import { addPendingMiseAJour, compterFile, getAllPendingMisesAJour } from "./offlineDb";

/**
 * Revue F2, M4 : la file des propositions de mise a jour NE CHANGE PAS la base locale existante.
 *
 * Une base passee a une version superieure ne s'ouvre plus avec l'ancienne : apres un retour arriere du frontend, plus aucune
 * inspection, observation, defaut ou portion ne pourrait etre enregistree sur les telephones deja mis a jour. La base du compte
 * reste donc en version 5, et les propositions vivent dans une base SEPAREE.
 */

/** La base telle que l'application d'avant le lot F2 l'ouvre : version 5, memes magasins, memes index. */
function ouvrirCommeAvant(nom: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(nom, 5);
    r.onupgradeneeded = () => {
      for (const m of ["pending_inspections", "pending_defauts", "pending_portions", "pending_observations"]) {
        if (!r.result.objectStoreNames.contains(m)) r.result.createObjectStore(m, { keyPath: "localId" }).createIndex("compteId", "compteId", { unique: false });
      }
      if (!r.result.objectStoreNames.contains("pending_photos")) r.result.createObjectStore("pending_photos", { keyPath: "cle" }).createIndex("parSaisie", "saisie", { unique: false });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

const ecrire = (db: IDBDatabase, magasin: string, valeur: unknown) => new Promise<void>((resolve, reject) => {
  const tx = db.transaction([magasin], "readwrite");
  tx.objectStore(magasin).put(valeur);
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
});
const cles = (db: IDBDatabase, magasin: string) => new Promise<string[]>((resolve) => {
  const r = db.transaction([magasin], "readonly").objectStore(magasin).getAllKeys();
  r.onsuccess = () => resolve(r.result as string[]);
});

let empreinte = "";
async function ouvrirAgentA() {
  const coffre = await creerCoffre({
    stockage: stockageEnMemoire(), compteId: "agent-A", appareilId: "tel-1", pin: "246810", maintenantMs: Date.now(), iterations: 1000, iterationsDeTest: true,
    profil: { userId: "agent-A", nom: "A", role: "INSPECTEUR", modules: [], regions: [] },
  });
  empreinte = await empreinteCompte("agent-A", sha256WebCrypto);
  ouvrirCompte({ compteId: "agent-A", empreinte, chiffreur: coffre });
}

const proposition = {
  localId: "p-1", ownerUserId: "agent-A", status: "pending" as const, createdAt: "2026-11-03T14:41:00.000Z",
  payload: { cible: { type: "TRONCON" as const, id: "t-1" }, champ: "etat" as const, valeur: "MAUVAIS", releve: { type: "OBSERVATION" as const, id: "o-1" } },
};

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("localStorage", { length: 0, key: () => null, getItem: () => null, setItem: () => undefined, removeItem: () => undefined, clear: () => undefined });
  fermerCompte();
});
afterEach(() => { vi.unstubAllGlobals(); fermerCompte(); });

describe("Retour a l'ancienne version apres usage de la file des propositions", () => {
  it("la base du compte reste en version 5, intacte, et l'ancienne application l'ouvre et y ecrit encore", async () => {
    await ouvrirAgentA();
    const nom = nomBaseOffline(empreinte);
    const avant = await ouvrirCommeAvant(nom);
    await ecrire(avant, "pending_observations", { localId: "obs-v5", compteId: "agent-A", status: "pending", createdAt: "2026-10-20T08:04:00.000Z" });
    avant.close();

    // Le nouveau code compte la file, ecrit une proposition et la relit.
    await addPendingMiseAJour(proposition);
    expect((await getAllPendingMisesAJour()).map((p) => p.localId)).toEqual(["p-1"]);
    expect((await compterFile()).parFile).toMatchObject({ observations: 1, misesAJour: 1 });

    // Retour arriere : l'ancienne application ouvre la MEME base en version 5.
    const apres = await ouvrirCommeAvant(nom);
    expect(apres.version).toBe(5);
    expect(Array.from(apres.objectStoreNames).sort()).toEqual(["pending_defauts", "pending_inspections", "pending_observations", "pending_photos", "pending_portions"]);
    expect(await cles(apres, "pending_observations")).toEqual(["obs-v5"]);
    await ecrire(apres, "pending_inspections", { localId: "insp-apres-retour", compteId: "agent-A", status: "pending", createdAt: "x" });
    expect(await cles(apres, "pending_inspections")).toEqual(["insp-apres-retour"]);
    apres.close();
  });

  it("les propositions vivent dans une base separee, propre au compte", async () => {
    await ouvrirAgentA();
    await addPendingMiseAJour(proposition);
    const noms = (await indexedDB.databases()).map((d) => d.name).sort();
    expect(noms).toContain(`bdri-maj-${empreinte}`);
    expect((await getAllPendingMisesAJour())[0].payload.valeur).toBe("MAUVAIS");
  });
});
