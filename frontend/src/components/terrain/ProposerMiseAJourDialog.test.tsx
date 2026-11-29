import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { violationsAccessibilite } from "../../test/accessibilite";
import { erreurHttp, miseAJour, nouveauClient, rendre } from "./terrain.testutil";

/**
 * « Proposer une mise à jour » : ce que ces tests défendent.
 *
 *   - AUCUNE valeur présélectionnée ; l'état est une énumération sans NON_EVALUE ; rien n'est suggéré à partir de la gravité du relevé ;
 *   - la justification est exigée ; le corps envoyé est celui du contrat ;
 *   - idempotence : refaire le même envoi réutilise la clé, changer le contenu en crée une autre ; un champ déjà parti n'est pas renvoyé ;
 *   - chaque refus (400, 403, 404, 409, 422, 503) est expliqué et la saisie est conservée ;
 *   - hors ligne, ou serveur indisponible : la proposition part par la file locale, avec la MÊME clé.
 */

const h = vi.hoisted(() => ({
  post: vi.fn(),
  ajout: vi.fn(async () => undefined),
  user: { id: "u-agent", role: "INSPECTEUR", modulesAutorises: ["inspections"] },
}));

vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../lib/api", () => ({ api: { post: h.post, get: vi.fn() } }));
vi.mock("../../lib/offlineDb", () => ({ addPendingMiseAJour: h.ajout }));
vi.mock("../../lib/offlineSync", () => ({ refreshPendingCount: vi.fn(async () => undefined), syncPendingOfflineData: vi.fn(async () => undefined) }));

import { ProposerMiseAJourDialog, type CibleProposable } from "./ProposerMiseAJourDialog";

const RELEVE = { type: "OBSERVATION" as const, id: "obs-1", constateLe: "2026-11-03T08:12:00.000Z" };
const TRONCON = { type: "TRONCON" as const, id: "t-1", libelle: "GN N0001 RN1", etatOfficiel: "BON" as const, revetementOfficiel: "BITUME" };
const OUVRAGE = { type: "OUVRAGE" as const, id: "o-1", libelle: "Pont exemple", etatOfficiel: "MOYEN" as const };

function monter(cibles: CibleProposable[] = [TRONCON], onClose = vi.fn()) {
  const client = nouveauClient();
  const spy = vi.spyOn(client, "invalidateQueries");
  const vue = rendre(<ProposerMiseAJourDialog open onClose={onClose} releve={RELEVE} cibles={cibles} />, client);
  return { spy, onClose, ...vue };
}
const radioEtat = (nom: string) => screen.getByRole("radio", { name: new RegExp(nom, "i") });
async function remplir(etat: string, justification = "Affaissement sur 40 m") {
  fireEvent.click(radioEtat(etat));
  fireEvent.change(screen.getByLabelText("Justification"), { target: { value: justification } });
}
const envoyer = () => fireEvent.click(screen.getByRole("button", { name: "Envoyer la proposition" }));

beforeEach(() => {
  h.post.mockReset(); h.ajout.mockClear();
  h.post.mockResolvedValue({ status: 201, data: miseAJour() });
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

describe("Le formulaire", () => {
  it("aucune valeur n'est présélectionnée ; quatre états, pas de NON_EVALUE ; rien ne vient de la gravité", () => {
    monter();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).checked)).toEqual([false, false, false, false]);
    expect(screen.getByRole("radio", { name: /Bon/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Critique/ })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /non évalu|non observ/i })).toBeNull();
    expect(screen.getByLabelText(/Revêtement à proposer/)).toHaveValue("");
    expect(screen.getByText(/jamais déduite de la gravité du relevé/)).toBeInTheDocument();
  });
  it("dit que la valeur officielle ne change pas avant la validation par un autre responsable, et rappelle la valeur officielle actuelle", () => {
    monter();
    expect(screen.getByText(/ne change/)).toHaveTextContent("tant qu'un autre responsable n'a pas validé");
    expect(screen.getByText(/officiel aujourd'hui : Bon/)).toBeInTheDocument();
  });
  it("pour un ouvrage : pas de revêtement proposable, état de l'ouvrage", () => {
    monter([OUVRAGE]);
    expect(screen.getByRole("dialog", { name: "Proposer une mise à jour de l'ouvrage" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Revêtement/)).toBeNull();
  });
  it("deux cibles possibles : aucune n'est présélectionnée, il faut choisir", async () => {
    monter([TRONCON, OUVRAGE]);
    const cibles = screen.getAllByRole("radio", { name: /Le tronçon|L'ouvrage/ });
    expect(cibles.map((c) => (c as HTMLInputElement).checked)).toEqual([false, false]);
    await remplir("Mauvais");
    envoyer();
    expect(await screen.findByRole("alert")).toHaveTextContent("Choisissez ce que la mise à jour concerne.");
    expect(h.post).not.toHaveBeenCalled();
  });
  it("envoi vide : trois consignes, aucune requête", async () => {
    monter();
    envoyer();
    const alerte = await screen.findByRole("alert");
    expect(alerte).toHaveTextContent("Choisissez un état, ou un revêtement");
    expect(alerte).toHaveTextContent("Écrivez la justification");
    expect(h.post).not.toHaveBeenCalled();
  });
  it("la justification est obligatoire même avec un état choisi", async () => {
    monter();
    fireEvent.click(radioEtat("Mauvais"));
    envoyer();
    expect(await screen.findByRole("alert")).toHaveTextContent("Écrivez la justification");
    expect(h.post).not.toHaveBeenCalled();
  });
  it("la justification est plafonnée à 1000 caractères et compte ce qui reste", () => {
    monter();
    fireEvent.change(screen.getByLabelText("Justification"), { target: { value: "x".repeat(1200) } });
    expect(screen.getByText("1000 / 1000")).toBeInTheDocument();
  });
});

describe("Envoi en ligne", () => {
  it("poste le corps du contrat avec une clé d'idempotence, puis dit que la valeur officielle reste inchangée", async () => {
    const { spy } = monter();
    await remplir("Mauvais");
    envoyer();
    expect(await screen.findByText("Proposition envoyée.")).toBeInTheDocument();
    expect(h.post).toHaveBeenCalledTimes(1);
    const [url, corps] = h.post.mock.calls[0];
    expect(url).toBe("/v2/terrain/mises-a-jour");
    expect(corps).toEqual({
      clientOperationId: expect.stringMatching(/^[0-9a-f-]{36}$/), cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS",
      releve: { type: "OBSERVATION", id: "obs-1" }, commentaire: "Affaissement sur 40 m",
    });
    expect(screen.getByText(/La valeur officielle ne change qu'après la validation par un autre responsable/)).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith({ queryKey: ["terrain"] }); // le constaté se rafraîchit à l'écran
  });
  it("état ET revêtement : deux propositions, deux clés différentes", async () => {
    monter();
    await remplir("Critique");
    fireEvent.change(screen.getByLabelText(/Revêtement à proposer/), { target: { value: "LATERITE" } });
    envoyer();
    await screen.findByText("Proposition envoyée.");
    expect(h.post).toHaveBeenCalledTimes(2);
    const [a, b] = h.post.mock.calls.map((c) => c[1]);
    expect([a.champ, b.champ]).toEqual(["etat", "revetement"]);
    expect(b.valeur).toBe("LATERITE");
    expect(a.clientOperationId).not.toBe(b.clientOperationId);
  });
  it("revêtement seul : une seule proposition", async () => {
    monter();
    fireEvent.change(screen.getByLabelText(/Revêtement à proposer/), { target: { value: "TERRE" } });
    fireEvent.change(screen.getByLabelText("Justification"), { target: { value: "Piste" } });
    envoyer();
    await screen.findByText("Proposition envoyée.");
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(h.post.mock.calls[0][1]).toMatchObject({ champ: "revetement", valeur: "TERRE" });
  });
});

describe("Idempotence", () => {
  it("après un échec, refaire le MÊME envoi réutilise la clé ; changer la valeur en crée une autre", async () => {
    h.post.mockRejectedValueOnce(erreurHttp(409, { error: "x", code: "DEJA_PROPOSEE" })).mockRejectedValueOnce(erreurHttp(409, { error: "x", code: "DEJA_PROPOSEE" }));
    monter();
    await remplir("Mauvais");
    envoyer();
    await screen.findByText(/déjà une mise à jour proposée/);
    envoyer();
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(2));
    expect(h.post.mock.calls[1][1].clientOperationId).toBe(h.post.mock.calls[0][1].clientOperationId);
    await screen.findByText(/déjà une mise à jour proposée/);
    fireEvent.click(radioEtat("Critique"));
    h.post.mockResolvedValueOnce({ status: 201, data: miseAJour() });
    envoyer();
    await screen.findByText("Proposition envoyée.");
    expect(h.post.mock.calls[2][1].clientOperationId).not.toBe(h.post.mock.calls[0][1].clientOperationId);
  });
  it("un champ déjà parti n'est pas renvoyé quand l'autre échoue puis est refait", async () => {
    h.post.mockResolvedValueOnce({ status: 201, data: miseAJour() }).mockRejectedValueOnce(erreurHttp(422, { error: "x", code: "VALEUR_NON_AUTORISEE" })).mockResolvedValueOnce({ status: 201, data: miseAJour({ champ: "revetement" }) });
    monter();
    await remplir("Mauvais");
    fireEvent.change(screen.getByLabelText(/Revêtement à proposer/), { target: { value: "PAVE" } });
    envoyer();
    await screen.findByText(/Revêtement : Cette valeur n'est pas un constat/);
    expect(screen.getByText("État : proposition envoyée.")).toBeInTheDocument();
    envoyer();
    await screen.findByText("Proposition envoyée.");
    expect(h.post.mock.calls.map((c) => c[1].champ)).toEqual(["etat", "revetement", "revetement"]); // l'état n'est pas renvoyé
  });
});

describe("Refus expliqués, saisie conservée", () => {
  it.each([
    [erreurHttp(400, { error: "x", code: "PARAMETRES_INVALIDES" }), /incomplète ou invalide/],
    [erreurHttp(403, { error: "x", code: "ROLE_INSUFFISANT" }), /rôle ne permet pas/],
    [erreurHttp(404, { error: "x", code: "INTROUVABLE" }), /n'existe plus ou n'est pas dans votre périmètre/],
    [erreurHttp(409, { error: "x", code: "OFFICIEL_PLUS_RECENT" }), /officielle plus récente/],
    [erreurHttp(422, { error: "x", code: "RELEVE_NON_RATTACHE" }), /confirmer le rattachement/],
    [erreurHttp(422, { error: "x", code: "DATE_DE_CONSTAT_FUTURE" }), /dans le futur/],
  ])("%#", async (err, motif) => {
    h.post.mockRejectedValue(err);
    monter();
    await remplir("Mauvais", "Ma justification");
    envoyer();
    expect(await screen.findByText(motif)).toBeInTheDocument();
    expect(screen.getByLabelText("Justification")).toHaveValue("Ma justification"); // rien n'est perdu
    expect(radioEtat("Mauvais")).toBeChecked();
    expect(h.ajout).not.toHaveBeenCalled(); // un refus ne passe pas par la file : l'envoyer plus tard ne changerait rien
  });
});

describe("Hors ligne et indisponibilité : la file d'envoi", () => {
  it("sans réseau : aucune requête, la proposition est mise en file avec la clé, sans clientOperationId dans le contenu", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    monter();
    await remplir("Mauvais");
    envoyer();
    expect(await screen.findByText(/enregistrée sur cet appareil/)).toHaveTextContent("Elle partira dès le retour du réseau");
    expect(h.post).not.toHaveBeenCalled();
    expect(h.ajout).toHaveBeenCalledTimes(1);
    const saisie = (h.ajout.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(saisie).toMatchObject({
      ownerUserId: "u-agent", status: "pending", cibleLibelle: "GN N0001 RN1",
      payload: { cible: { type: "TRONCON", id: "t-1" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: "obs-1" }, commentaire: "Affaissement sur 40 m" },
    });
    expect(saisie.localId).toMatch(/^[0-9a-f-]{36}$/);
    expect(saisie.payload).not.toHaveProperty("clientOperationId");
  });
  it("serveur indisponible (503) : la proposition part en file avec la MÊME clé que l'envoi tenté", async () => {
    h.post.mockRejectedValue(erreurHttp(503, { error: "indisponible" }));
    monter();
    await remplir("Mauvais");
    envoyer();
    await screen.findByText(/enregistrée sur cet appareil/);
    expect((h.ajout.mock.calls[0] as unknown as [{ localId: string }])[0].localId).toBe(h.post.mock.calls[0][1].clientOperationId);
  });
  it("réponse perdue (aucune réponse HTTP) : mise en file de la même façon", async () => {
    h.post.mockRejectedValue(new Error("Network Error"));
    monter();
    await remplir("Critique");
    envoyer();
    await screen.findByText(/enregistrée sur cet appareil/);
    expect(h.ajout).toHaveBeenCalledTimes(1);
  });
  it("le stockage local refuse (coffre verrouillé) : l'erreur est dite, la saisie reste à l'écran", async () => {
    const { ErreurStockageLocal } = await import("../../lib/compteCourant");
    h.ajout.mockRejectedValueOnce(new ErreurStockageLocal("COFFRE_VERROUILLE"));
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    monter();
    await remplir("Mauvais");
    envoyer();
    expect(await screen.findByRole("alert")).toHaveTextContent(/verrouill/i);
    expect(screen.getByLabelText("Justification")).toHaveValue("Affaissement sur 40 m");
  });
});

describe("Fermeture et accessibilité", () => {
  it("fermer avec une saisie en cours demande confirmation ; « Annuler » ferme sans saisie", async () => {
    const user = userEvent.setup();
    const { onClose } = monter();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(onClose).toHaveBeenCalledTimes(1); // « Annuler » ferme directement
    fireEvent.change(screen.getByLabelText("Justification"), { target: { value: "x" } });
    await user.click(screen.getByRole("button", { name: "Fermer" }));
    expect(await screen.findByText("Modifications non enregistrées")).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("le dialogue n'a aucune violation axe", async () => {
    monter();
    const dialogue = screen.getByRole("dialog");
    expect(await violationsAccessibilite(dialogue)).toEqual([]);
    expect(within(dialogue).getAllByRole("radio")).toHaveLength(4);
  });
});

describe("Empilement : au-dessus des panneaux de la carte", () => {
  it("le dialogue et son voile passent au-dessus de la fiche et du volet (z-[900])", () => {
    monter();
    const dialogue = screen.getByRole("dialog");
    expect(dialogue.parentElement!.className).toContain("z-[1000]");
    expect(dialogue.parentElement!.className).not.toContain("z-50");
  });
});

describe("Ce que le dialogue promet après l'envoi (revue m2)", () => {
  it("envoyée : elle s'affiche comme constatée seulement si elle est la plus récente du champ", async () => {
    monter();
    await remplir("Mauvais");
    envoyer();
    await screen.findByText("Proposition envoyée.");
    expect(screen.getByText(/S'il n'en existe pas de plus récente pour ce champ, elle s'affiche sur la carte comme « constatée, non validée »/)).toBeInTheDocument();
  });
  it("gardée sur l'appareil : rien n'est encore affiché sur la carte, et c'est dit", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    monter();
    await remplir("Mauvais");
    envoyer();
    await screen.findByText(/enregistrée sur cet appareil\. Elle partira/);
    expect(screen.getByText(/Elle n'est pas encore affichée sur la carte/)).toBeInTheDocument();
    expect(screen.queryByText(/elle s'affiche sur la carte/i)).toBeNull();
  });
});
