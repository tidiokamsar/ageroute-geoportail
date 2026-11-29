import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { violationsAccessibilite } from "../../test/accessibilite";
import { ErreurStockageLocal } from "../../lib/compteCourant";
import type { PendingMiseAJour } from "../../lib/offlineDb";

/**
 * Propositions restées sur l'appareil : une proposition refusée à la synchronisation doit se VOIR, avec sa phrase ; les refus de droits
 * ont leur panneau ; les saisies d'un autre compte ne sont jamais montrées.
 */

const h = vi.hoisted(() => ({
  liste: [] as unknown[], erreur: null as unknown,
  relancer: vi.fn(async (_id: string) => "FAIT"), retirer: vi.fn(async (_id: string) => "FAIT"), synchroniser: vi.fn(async () => undefined),
}));
vi.mock("../../lib/offlineSync", () => ({ relancerMiseAJour: h.relancer, retirerMiseAJour: h.retirer, synchroniserManuellement: h.synchroniser }));
vi.mock("../../lib/offlineDb", () => ({ getAllPendingMisesAJour: vi.fn(async () => { if (h.erreur) throw h.erreur; return h.liste; }) }));
vi.mock("../../hooks/useOfflineSync", () => ({ useOfflineSync: () => ({ pendingCount: 1, syncing: false }) }));

import { PropositionsLocales } from "./PropositionsLocales";

const saisie = (over: Partial<PendingMiseAJour> = {}): PendingMiseAJour => ({
  localId: "p1", ownerUserId: "u-1", createdAt: "2026-11-03T14:41:00.000Z", status: "pending", cibleLibelle: "GN N0001",
  payload: { cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: "o" } }, ...over,
});

beforeEach(() => {
  h.liste = []; h.erreur = null;
  h.relancer.mockClear().mockResolvedValue("FAIT"); h.retirer.mockClear().mockResolvedValue("FAIT"); h.synchroniser.mockClear();
});

describe("PropositionsLocales", () => {
  it("file vide : rien n'est affiché", async () => {
    const { container } = render(<PropositionsLocales compteId="u-1" />);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });
  it("montre l'attente, le refus définitif avec sa phrase et l'envoi à refaire ; ni un autre compte, ni un refus de droits", async () => {
    h.liste = [
      saisie(),
      saisie({ localId: "p2", status: "abandonnee", errorMessage: "Une valeur officielle plus récente existe déjà." }),
      saisie({ localId: "p3", status: "error", errorMessage: "Le serveur ne répond pas." }),
      saisie({ localId: "p4", ownerUserId: "u-2", cibleLibelle: "AUTRE COMPTE" }),
      saisie({ localId: "p5", status: "refus_droits", cibleLibelle: "REFUS DROITS" }),
    ];
    const { container } = render(<PropositionsLocales compteId="u-1" />);
    expect(await screen.findByText("Propositions sur cet appareil (3)")).toBeInTheDocument();
    expect(screen.getByText(/En attente d'envoi/)).toBeInTheDocument();
    expect(screen.getByText(/Refusée, non envoyée/)).toBeInTheDocument();
    expect(screen.getByText("Une valeur officielle plus récente existe déjà.")).toBeInTheDocument();
    expect(screen.getByText(/Envoi à refaire/)).toBeInTheDocument();
    expect(screen.queryByText(/AUTRE COMPTE/)).toBeNull();
    expect(screen.queryByText(/REFUS DROITS/)).toBeNull();
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
  it("coffre verrouillé : silencieux ; autre erreur de lecture : dite", async () => {
    h.erreur = new ErreurStockageLocal("COFFRE_VERROUILLE");
    const { container, unmount } = render(<PropositionsLocales compteId="u-1" />);
    await Promise.resolve(); await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
    unmount();
    h.erreur = new Error("lecture impossible");
    render(<PropositionsLocales compteId="u-1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/n'ont pas pu être lues|pas pu/);
  });
});


describe("PropositionsLocales : renvoyer ou retirer (revue M5)", () => {
  const ligne = (texte: string) => screen.getByText(texte).closest("li") as HTMLElement;
  const trois = () => [
    saisie({ localId: "def", status: "abandonnee", refusDefinitif: true, errorMessage: "Refus définitif." }),
    saisie({ localId: "usee", status: "abandonnee", errorMessage: "Abandon après 5 échecs." }),
    saisie({ localId: "attente", status: "error", attenteServeur: true, errorMessage: "Rattachement à confirmer." }),
    saisie({ localId: "reseau", status: "error", errorMessage: "Réseau muet." }),
    saisie({ localId: "neuve", status: "pending", cibleLibelle: "NEUVE" }),
  ];

  it("les boutons suivent la situation de chaque proposition", async () => {
    h.liste = trois();
    const { container } = render(<PropositionsLocales compteId="u-1" />);
    await screen.findByText("Refus définitif.");
    const noms = (el: HTMLElement) => within(el).queryAllByRole("button").map((b) => b.textContent);
    expect(noms(ligne("Refus définitif."))).toEqual(["Retirer de cet appareil"]);
    expect(noms(ligne("Abandon après 5 échecs."))).toEqual(["Renvoyer", "Retirer de cet appareil"]);
    expect(noms(ligne("Rattachement à confirmer."))).toEqual(["Retirer de cet appareil"]);
    expect(noms(ligne("Réseau muet."))).toEqual([]);
    expect(await violationsAccessibilite(container)).toEqual([]);
  });

  it("« Renvoyer » remet en file puis synchronise", async () => {
    h.liste = trois();
    render(<PropositionsLocales compteId="u-1" />);
    await screen.findByText("Abandon après 5 échecs.");
    await userEvent.click(within(ligne("Abandon après 5 échecs.")).getByRole("button", { name: /Renvoyer/ }));
    expect(h.relancer).toHaveBeenCalledWith("usee");
    await waitFor(() => expect(h.synchroniser).toHaveBeenCalledTimes(1));
  });

  it("« Retirer » demande confirmation : annuler ne retire rien, confirmer retire et la ligne disparaît", async () => {
    const user = userEvent.setup();
    h.liste = trois();
    render(<PropositionsLocales compteId="u-1" />);
    await screen.findByText("Refus définitif.");
    await user.click(within(ligne("Refus définitif.")).getByRole("button", { name: /Retirer/ }));
    const boite = await screen.findByRole("dialog", { name: "Retirer la proposition" });
    expect(boite).toHaveTextContent("ne sera pas envoyée");
    expect(boite).toHaveTextContent("Rien n'est modifié sur le serveur");
    await user.click(within(boite).getByRole("button", { name: "Annuler" }));
    expect(h.retirer).not.toHaveBeenCalled();

    await user.click(within(ligne("Refus définitif.")).getByRole("button", { name: /Retirer/ }));
    const confirmation = await screen.findByRole("dialog", { name: "Retirer la proposition" });
    h.liste = trois().slice(1);
    await user.click(within(confirmation).getByRole("button", { name: "Confirmer" }));
    expect(h.retirer).toHaveBeenCalledWith("def");
    await waitFor(() => expect(screen.queryByText("Refus définitif.")).toBeNull());
  });

  it("synchronisation en cours : le retrait est refusé et cela est dit", async () => {
    const user = userEvent.setup();
    h.liste = trois();
    h.retirer.mockResolvedValue("SYNCHRONISATION_EN_COURS");
    render(<PropositionsLocales compteId="u-1" />);
    await screen.findByText("Refus définitif.");
    await user.click(within(ligne("Refus définitif.")).getByRole("button", { name: /Retirer/ }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirmer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Une synchronisation est en cours");
  });
});
