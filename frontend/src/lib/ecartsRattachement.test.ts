import { afterEach, describe, expect, it } from "vitest";
import { fermerCompte, ouvrirCompte, type Chiffreur } from "./compteCourant";
import { ecartsRattachement, noterArbitrage, surEcartsRattachement, viderEcartsRattachement } from "./ecartsRattachement";

/** Les ecarts de rattachement rendus par la synchronisation : notes seulement quand il y a ecart, et jamais montres au compte suivant. */

const chiffreur = { estDeverrouille: () => true } as unknown as Chiffreur;
const ouvrir = (compteId: string, empreinte: string) => ouvrirCompte({ compteId, empreinte, chiffreur });
const obs = (localId: string) => ({ localId, tronconLocalId: "t-local", observeA: "2026-11-30T09:00:00.000Z" });

afterEach(() => { viderEcartsRattachement(); fermerCompte(); });

describe("ecarts de rattachement", () => {
  it("un ecart est note, avec le troncon du telephone et celui du serveur ; sans ecart, rien", () => {
    ouvrir("agent-A", "0123456789abcdef");
    let annonces = 0;
    const retirer = surEcartsRattachement(() => { annonces += 1; });
    expect(noterArbitrage(obs("o1"), { decision: "SERVEUR", tronconId: "t-local", ecart: false })).toBeNull();
    expect(noterArbitrage(obs("o2"), undefined)).toBeNull();
    expect(noterArbitrage({ ...obs("o3"), tronconLocalId: undefined }, { decision: "SERVEUR", tronconId: "t-x", ecart: true })).toBeNull();
    expect(ecartsRattachement()).toEqual([]);
    expect(noterArbitrage(obs("o4"), { decision: "SERVEUR", tronconId: "t-serveur", ecart: true, motif: null })).toMatchObject({ observationId: "o4", tronconLocalId: "t-local", tronconServeurId: "t-serveur" });
    expect(noterArbitrage(obs("o5"), { decision: "NON_RATTACHE", tronconId: null, ecart: true, motif: "TRONCON_LOCAL_DEVANCE" })).toMatchObject({ tronconServeurId: null, motif: "TRONCON_LOCAL_DEVANCE" });
    expect(ecartsRattachement().map((e) => e.observationId)).toEqual(["o4", "o5"]);
    expect(annonces).toBe(2);
    retirer();
  });

  it("la meme observation renvoyee ne compte qu'une fois, et la liste est bornee a vingt", () => {
    ouvrir("agent-A", "0123456789abcdef");
    for (let i = 0; i < 25; i += 1) noterArbitrage(obs(`o${i}`), { tronconId: null, ecart: true });
    noterArbitrage(obs("o24"), { tronconId: "t-z", ecart: true });
    const liste = ecartsRattachement();
    expect(liste).toHaveLength(20);
    expect(liste[liste.length - 1]).toMatchObject({ observationId: "o24", tronconServeurId: "t-z" });
    // La lecture rend le MEME tableau tant que rien ne change (identite stable pour l'ecran qui s'y abonne).
    expect(ecartsRattachement()).toBe(liste);
  });

  it("les ecarts d'un compte ne sont jamais montres au compte suivant", () => {
    ouvrir("agent-A", "0123456789abcdef");
    noterArbitrage(obs("o1"), { tronconId: null, ecart: true });
    expect(ecartsRattachement()).toHaveLength(1);
    fermerCompte();
    ouvrir("agent-B", "fedcba9876543210");
    expect(ecartsRattachement()).toEqual([]);
    // Et ils ne reviennent pas si le premier compte se rouvre.
    fermerCompte();
    ouvrir("agent-A", "0123456789abcdef");
    expect(ecartsRattachement()).toEqual([]);
  });
});
