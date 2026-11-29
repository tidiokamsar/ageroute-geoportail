import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { violationsAccessibilite } from "../../test/accessibilite";
import { ErreurStockageLocal } from "../../lib/compteCourant";
import type { PendingMiseAJour } from "../../lib/offlineDb";

/**
 * Propositions restées sur l'appareil : une proposition refusée à la synchronisation doit se VOIR, avec sa phrase ; les refus de droits
 * ont leur panneau ; les saisies d'un autre compte ne sont jamais montrées.
 */

const h = vi.hoisted(() => ({ liste: [] as unknown[], erreur: null as unknown }));
vi.mock("../../lib/offlineDb", () => ({ getAllPendingMisesAJour: vi.fn(async () => { if (h.erreur) throw h.erreur; return h.liste; }) }));
vi.mock("../../hooks/useOfflineSync", () => ({ useOfflineSync: () => ({ pendingCount: 1, syncing: false }) }));

import { PropositionsLocales } from "./PropositionsLocales";

const saisie = (over: Partial<PendingMiseAJour> = {}): PendingMiseAJour => ({
  localId: "p1", ownerUserId: "u-1", createdAt: "2026-11-03T14:41:00.000Z", status: "pending", cibleLibelle: "GN N0001",
  payload: { cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: "o" } }, ...over,
});

beforeEach(() => { h.liste = []; h.erreur = null; });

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
