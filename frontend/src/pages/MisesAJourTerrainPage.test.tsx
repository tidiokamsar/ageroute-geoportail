import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { violationsAccessibilite } from "../test/accessibilite";
import { erreurHttp, miseAJour, nouveauClient, rendre } from "../components/terrain/terrain.testutil";

/**
 * Écran de validation des mises à jour depuis un relevé : ce que ces tests défendent.
 *
 *   - la valeur officielle et la valeur PROPOSÉE sont côte à côte, le relevé d'origine et ses photos se voient avant de trancher ;
 *   - JAMAIS pour l'auteur : le bouton n'est pas proposé et l'explication est affichée (le serveur reste la référence, son refus est expliqué) ;
 *   - ROLE : seuls ADMIN et GESTIONNAIRE tranchent (tests sur CONTENU CHARGÉ, contre-épreuve ADMIN) ;
 *   - un motif est obligatoire pour rejeter ; une proposition périmée ne peut qu'être rejetée ;
 *   - un 409 « mise à jour plus récente déjà validée » est expliqué ;
 *   - après une décision, l'état officiel de la carte se rafraîchit (invalidation des lectures officielles).
 */

const h = vi.hoisted(() => ({
  user: { id: "u-resp", role: "GESTIONNAIRE", modulesAutorises: ["inspections", "troncons"] } as { id: string; role: string; modulesAutorises: string[] },
  get: vi.fn(),
  post: vi.fn(),
  succes: vi.fn(),
  erreur: vi.fn(),
  pages: {} as Record<string, unknown>,
  detail: { type: "DEGRADATION", gravite: "FORTE", description: "Affaissement du bord", observeA: "2026-11-03T08:12:00Z", agentId: "u-agent", medias: [{ chemin: "p1.jpg" }] } as unknown,
}));

vi.mock("../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../lib/api", () => ({ api: { get: h.get, post: h.post } }));
vi.mock("../lib/toast", () => ({ toast: { success: h.succes, error: h.erreur } }));

import { MisesAJourTerrainPage } from "./MisesAJourTerrainPage";

const page = (items: unknown[], suivant: string | null = null) => ({ items, suivant });
const autre = { id: "u-resp", nom: "Responsable Exemple" };

function monter() {
  const client = nouveauClient();
  const spy = vi.spyOn(client, "invalidateQueries");
  return { spy, ...rendre(<MisesAJourTerrainPage />, client) };
}
const carte = () => screen.getByRole("listitem");
const VERIFICATION = "Vérification de l'auteur du relevé…";
/** Ouvre la zone de décision et attend que l'écran sache (ou ne puisse pas savoir) qui a fait le relevé d'origine. */
async function trancher() {
  fireEvent.click(await screen.findByRole("button", { name: "Trancher" }));
  await waitFor(() => expect(screen.queryByText(VERIFICATION)).toBeNull());
}

beforeEach(() => {
  h.user = { id: "u-resp", role: "GESTIONNAIRE", modulesAutorises: ["inspections", "troncons"] };
  h.get.mockReset(); h.post.mockReset(); h.succes.mockReset(); h.erreur.mockReset();
  h.pages = { A_VALIDER: page([miseAJour()]) };
  h.detail = { type: "DEGRADATION", gravite: "FORTE", description: "Affaissement du bord", observeA: "2026-11-03T08:12:00Z", agentId: "u-agent", medias: [{ chemin: "p1.jpg" }] };
  h.get.mockImplementation(async (url: string, cfg?: { params?: { statut?: string } }) => {
    if (url === "/v2/terrain/mises-a-jour") return { data: h.pages[String(cfg?.params?.statut)] ?? page([]) };
    if (url.startsWith("/photos/")) return { data: new Blob(["x"]) };
    return { data: h.detail };
  });
  h.post.mockResolvedValue({ data: miseAJour({ statut: "VALIDE" }) });
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

describe("La liste", () => {
  it("annonce d'entrée que rien n'est officiel avant la décision, puis montre la proposition", async () => {
    monter();
    expect(screen.getByText(/n'est pas officielle/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Chargement…");
    const c = await screen.findByRole("listitem");
    expect(c).toHaveTextContent("GN N0001");
    expect(c).toHaveTextContent("État du tronçon");
    expect(c).toHaveTextContent("Proposée par Agent Exemple");
    expect(c).toHaveTextContent("Constat du 03/11/2026");
    expect(c).toHaveTextContent("Justification : Affaissement sur 40 m");
    expect(within(c).getByText("Valeur officielle (lors de la proposition)").nextElementSibling).toHaveTextContent("Bon");
    expect(within(c).getByText("Valeur proposée, choisie par l'auteur").nextElementSibling).toHaveTextContent("Mauvais");
    expect(within(c).getByText("Constaté, non validé")).toBeInTheDocument();
    expect(h.get.mock.calls[0][1].params).toMatchObject({ statut: "A_VALIDER", limite: 25 });
  });
  it("liste vide : « Aucune mise à jour en attente de validation. »", async () => {
    h.pages.A_VALIDER = page([]);
    monter();
    expect(await screen.findByText("Aucune mise à jour en attente de validation.")).toBeInTheDocument();
  });
  it("erreur : expliquée, avec reprise", async () => {
    h.get.mockRejectedValueOnce(erreurHttp(503, { error: "x" }));
    monter();
    expect(await screen.findByRole("alert")).toHaveTextContent("momentanément indisponible");
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByRole("listitem")).toBeInTheDocument();
  });
  it("hors ligne : le dit, et aucune décision n'est proposée", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    monter();
    await screen.findByRole("listitem");
    expect(screen.getByText(/Hors ligne : la liste affichée peut être ancienne, et aucune décision ne peut être prise/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Trancher" })).toBeNull();
  });
  it("« Voir la suite » charge la page suivante par le curseur", async () => {
    h.pages.A_VALIDER = page([miseAJour()], "c2");
    monter();
    await screen.findByRole("listitem");
    fireEvent.click(screen.getByRole("button", { name: "Voir la suite" }));
    await waitFor(() => expect(h.get.mock.calls.some((c) => c[1]?.params?.curseur === "c2")).toBe(true));
  });
  it("les validées et les rejetées se consultent, sans bouton de décision, avec qui a décidé, quand et pourquoi", async () => {
    h.pages.VALIDE = page([miseAJour({ id: "v", statut: "VALIDE", decision: { par: autre, le: "2026-11-04T09:00:00.000Z", motif: "Confirmé sur place", valeurOfficielleALaDecision: "BON" } })]);
    h.pages.REJETE = page([miseAJour({ id: "r", statut: "REJETE", decision: { par: autre, le: "2026-11-05T09:00:00.000Z", motif: "Constat trop ancien", valeurOfficielleALaDecision: null } })]);
    monter();
    await screen.findByRole("listitem");
    fireEvent.click(screen.getByRole("button", { name: "Validées" }));
    expect(await screen.findByText(/Validée par Responsable Exemple le 04\/11\/2026 : Confirmé sur place/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Trancher" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rejetées" }));
    expect(await screen.findByText(/Rejetée par Responsable Exemple le 05\/11\/2026 : Constat trop ancien/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rejetées" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Qui peut trancher (contenu chargé avant de vérifier l'absence)", () => {
  it.each(["GESTIONNAIRE", "ADMIN"])("%s, qui n'est pas l'auteur, voit « Trancher »", async (role) => {
    h.user = { id: "u-resp", role, modulesAutorises: ["inspections"] };
    monter();
    await screen.findByText(/Proposée par Agent Exemple/);
    expect(screen.getByRole("button", { name: "Trancher" })).toBeInTheDocument();
  });
  it.each(["INSPECTEUR", "LECTEUR"])("%s ne voit aucun bouton de décision : liste en lecture seule, dite", async (role) => {
    h.user = { id: "u-i", role, modulesAutorises: ["inspections"] };
    monter();
    await screen.findByText(/Proposée par Agent Exemple/);
    expect(screen.queryByRole("button", { name: "Trancher" })).toBeNull();
    expect(screen.getByText(/Seuls les responsables .* peuvent trancher/)).toBeInTheDocument();
  });
  it("L'AUTEUR de la proposition ne voit pas « Trancher » : l'explication est affichée, même avec le rôle ADMIN", async () => {
    h.user = { id: "u-agent", role: "ADMIN", modulesAutorises: [] };
    monter();
    await screen.findByText(/Proposée par Agent Exemple/);
    expect(screen.queryByRole("button", { name: "Trancher" })).toBeNull();
    expect(screen.getByText(/Vous avez proposé cette mise à jour : vous ne pouvez pas la trancher/)).toBeInTheDocument();
  });
  it("contre-épreuve : le même responsable, non auteur, a le bouton", async () => {
    h.user = { id: "u-autre", role: "ADMIN", modulesAutorises: [] };
    monter();
    await screen.findByText(/Proposée par Agent Exemple/);
    expect(screen.getByRole("button", { name: "Trancher" })).toBeInTheDocument();
  });
});

describe("Décider", () => {
  async function ouvrir() {
    monter();
    await trancher();
  }
  it("valider : POST /valider avec le commentaire facultatif ; l'état officiel se rafraîchit (invalidation des lectures officielles)", async () => {
    const { spy } = monter();
    await trancher();
    expect(screen.getByText(/Valider change la valeur officielle/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Commentaire/), { target: { value: "Vu sur place" } });
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    await waitFor(() => expect(h.post).toHaveBeenCalledWith("/v2/terrain/mises-a-jour/maj-1/valider", { commentaire: "Vu sur place" }));
    await waitFor(() => expect(h.succes).toHaveBeenCalledWith("Mise à jour validée : la valeur officielle est changée."));
    const cles = spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
    for (const attendue of ['["terrain"]', '["troncons"]', '["ouvrages"]', '["troncon"]']) expect(cles).toContain(attendue);
  });
  it("valider sans commentaire : corps vide", async () => {
    await ouvrir();
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    await waitFor(() => expect(h.post).toHaveBeenCalledWith("/v2/terrain/mises-a-jour/maj-1/valider", {}));
  });
  it("rejeter SANS motif : refusé à l'écran, aucune requête ; avec motif : POST /rejeter, rien n'est effacé", async () => {
    await ouvrir();
    fireEvent.click(screen.getByRole("button", { name: "Rejeter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Le motif est obligatoire pour rejeter");
    expect(h.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Commentaire/), { target: { value: "Constat trop ancien" } });
    fireEvent.click(screen.getByRole("button", { name: "Rejeter" }));
    await waitFor(() => expect(h.post).toHaveBeenCalledWith("/v2/terrain/mises-a-jour/maj-1/rejeter", { motif: "Constat trop ancien" }));
    await waitFor(() => expect(h.succes).toHaveBeenCalledWith(expect.stringContaining("rien n'est effacé")));
  });
  it("409 « mise à jour plus récente déjà validée » : expliqué, la proposition reste, elle peut être rejetée", async () => {
    h.post.mockRejectedValueOnce(erreurHttp(409, { error: "x", code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE", explication: "Une validation du 02/11 est plus récente." }));
    await ouvrir();
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    const alerte = await screen.findByRole("alert");
    expect(alerte).toHaveTextContent("Une mise à jour plus récente a déjà été validée");
    expect(alerte).toHaveTextContent("Une validation du 02/11 est plus récente.");
    expect(screen.getByRole("button", { name: "Rejeter" })).toBeInTheDocument();
    expect(h.succes).not.toHaveBeenCalled();
  });
  it("403 AUTO_VALIDATION rendu par le serveur (auteur du relevé d'origine, que l'écran ne connaît pas toujours) : expliqué", async () => {
    h.post.mockRejectedValueOnce(erreurHttp(403, { error: "x", code: "AUTO_VALIDATION", motif: "AUTO_VALIDATION" }));
    await ouvrir();
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ni issue d'un relevé que vous avez fait");
  });
  it.each([
    [erreurHttp(403, { error: "x", code: "HORS_DELEGATION" }), /autre validateur est désigné/],
    [erreurHttp(409, { error: "x", code: "TRANSITION_INTERDITE" }), /déjà été tranchée/],
    [erreurHttp(409, { error: "x", code: "DECISION_CONCURRENTE" }), /vient de trancher/],
    [erreurHttp(404, { error: "x", code: "INTROUVABLE" }), /n'existe plus/],
    [erreurHttp(503, { error: "x" }), /momentanément indisponible/],
  ])("autre refus du serveur expliqué (%#)", async (err, motif) => {
    h.post.mockRejectedValueOnce(err);
    await ouvrir();
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(motif);
  });
  it("une proposition PÉRIMÉE ne peut plus être validée : pas de bouton « Valider », « Rejeter » reste", async () => {
    h.pages.A_VALIDER = page([miseAJour({ perimee: true })]);
    await ouvrir();
    expect(screen.getByText(/ne peut plus être validée/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rejeter" })).toBeInTheDocument();
    expect(within(carte()).getByText("Périmée : plus validable")).toBeInTheDocument();
  });
  it("« Annuler » referme la zone de décision et vide le commentaire", async () => {
    await ouvrir();
    fireEvent.change(screen.getByLabelText(/Commentaire/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByLabelText(/Commentaire/)).toBeNull();
    expect(h.post).not.toHaveBeenCalled();
  });
});

describe("Le relevé d'origine, avant de trancher", () => {
  it("se lit à la demande par la route existante : type, gravité TELLE QU'ÉCRITE, description, photos", async () => {
    const user = userEvent.setup();
    monter();
    await screen.findByRole("listitem");
    expect(h.get.mock.calls.some((c) => String(c[0]).startsWith("/v2/observations/"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Voir le relevé d'origine et ses photos" }));
    expect(await screen.findByText(/gravité forte, telle qu'écrite/)).toBeInTheDocument();
    expect(screen.getByText("Affaissement du bord")).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "Photo 1 du relevé d'origine" })).toBeInTheDocument();
    expect(h.get.mock.calls.map((c) => c[0])).toContain("/v2/observations/obs-1");
  });
  it("prévient quand le validateur est l'auteur du relevé d'origine (le serveur refusera)", async () => {
    h.user = { id: "u-agent", role: "ADMIN", modulesAutorises: [] };
    h.pages.A_VALIDER = page([miseAJour({ auteur: { id: "u-autre-agent", nom: "Autre Agent" } })]);
    monter();
    fireEvent.click(await screen.findByRole("button", { name: "Voir le relevé d'origine et ses photos" }));
    expect(await screen.findByText(/Vous avez fait le relevé d'origine : vous ne pouvez pas trancher/)).toBeInTheDocument();
  });
  it("une erreur de lecture du relevé est dite", async () => {
    h.detail = undefined;
    h.get.mockImplementation(async (url: string) => {
      if (url === "/v2/terrain/mises-a-jour") return { data: page([miseAJour()]) };
      throw erreurHttp(404, { error: "x", code: "INTROUVABLE" });
    });
    monter();
    fireEvent.click(await screen.findByRole("button", { name: "Voir le relevé d'origine et ses photos" }));
    expect(await screen.findByText(/n'existe plus ou n'est pas dans votre périmètre/)).toBeInTheDocument();
  });
});

describe("Accessibilité", () => {
  it("la liste chargée, zone de décision ouverte, n'a aucune violation axe", async () => {
    const { container } = monter();
    await trancher();
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});

describe("Relevé d'origine écarté depuis la proposition (champ facultatif)", () => {
  it("le dit avec l'explication du serveur, sans « Valider » ni le message « valeur plus récente » ; « Rejeter » reste", async () => {
    h.pages.A_VALIDER = page([miseAJour({ perimee: true, releve: { type: "OBSERVATION", id: "obs-1", etat: { validation: "REJETE", retenu: false, motif: "RELEVE_REJETE", explication: "Le relevé d'origine a été rejeté par un responsable depuis la proposition." } } })]);
    monter();
    await trancher();
    expect(screen.getByText(/Le relevé d'origine a été rejeté par un responsable/)).toHaveTextContent("Elle ne peut plus être validée");
    expect(screen.queryByText(/Une valeur plus récente existe/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rejeter" })).toBeInTheDocument();
  });
  it("un relevé écarté retire « Valider » même si le serveur ne dit pas encore « périmée »", async () => {
    h.pages.A_VALIDER = page([miseAJour({ releve: { type: "OBSERVATION", id: "obs-1", etat: { retenu: false } } })]);
    monter();
    await trancher();
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
  });
  it("relevé toujours retenu : « Valider » est proposé, rien n'est signalé", async () => {
    h.pages.A_VALIDER = page([miseAJour({ releve: { type: "OBSERVATION", id: "obs-1", etat: { validation: "VALIDE", retenu: true, motif: null, explication: null } } })]);
    monter();
    await trancher();
    expect(screen.getByRole("button", { name: "Valider" })).toBeInTheDocument();
    expect(screen.queryByText(/ne peut plus être validée/)).toBeNull();
  });
});

describe("Module de la cible (403 MODULE_NON_AUTORISE)", () => {
  async function ouvrir() {
    monter();
    await trancher();
  }
  it("sans le module « Tronçons routiers » : « Valider » n'est pas proposé, c'est dit, « Rejeter » reste", async () => {
    h.user = { id: "u-resp", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] };
    await ouvrir();
    expect(screen.getByText(/La validation exige le module « Tronçons routiers »/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rejeter" })).toBeInTheDocument();
  });
  it("une cible OUVRAGE exige le module « Ouvrages d'art » : celui des tronçons ne suffit pas ; avec lui, « Valider » est là", async () => {
    h.pages.A_VALIDER = page([miseAJour({ cible: { type: "OUVRAGE", id: "o-1", code: null } })]);
    await ouvrir();
    expect(screen.getByText(/La validation exige le module « Ouvrages d'art »/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
  });
  it("contre-épreuve : avec le module des ouvrages, ou en ADMIN, « Valider » est proposé", async () => {
    h.user = { id: "u-resp", role: "ADMIN", modulesAutorises: [] };
    h.pages.A_VALIDER = page([miseAJour({ cible: { type: "OUVRAGE", id: "o-1", code: null } })]);
    await ouvrir();
    expect(screen.getByRole("button", { name: "Valider" })).toBeInTheDocument();
    expect(screen.queryByText(/La validation exige le module/)).toBeNull();
  });
});

describe("Valeur officielle modifiée depuis la proposition (409) : confirmation explicite, jamais automatique", () => {
  const refus = () => erreurHttp(409, { error: "x", code: "OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION", valeurAuMomentDeLaProposition: "BON", valeurCourante: "CRITIQUE" });
  async function jusquAuRefus() {
    h.post.mockRejectedValueOnce(refus());
    monter();
    await trancher();
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    return screen.findByRole("alert");
  }
  it("montre la valeur au moment de la proposition et la valeur courante ; rien n'est renvoyé tout seul", async () => {
    const alerte = await jusquAuRefus();
    expect(within(alerte).getByText("Au moment de la proposition").nextElementSibling).toHaveTextContent("Bon");
    expect(within(alerte).getByText("Valeur officielle courante").nextElementSibling).toHaveTextContent("Critique");
    expect(h.post).toHaveBeenCalledTimes(1);
    expect(h.post.mock.calls[0][1]).toEqual({});
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull(); // le bouton ordinaire disparaît : pas de renvoi par habitude
    expect(screen.getByRole("button", { name: "Valider en remplaçant la valeur courante" })).toBeDisabled();
  });
  it("il faut cocher la confirmation, puis renvoyer : alors seulement « confirmerEcart: true » part", async () => {
    await jusquAuRefus();
    const case_ = screen.getByRole("checkbox", { name: /Je confirme remplacer « Critique » par « Mauvais »/ });
    expect(case_).not.toBeChecked();
    fireEvent.click(case_);
    expect(h.post).toHaveBeenCalledTimes(1); // cocher n'envoie rien
    fireEvent.click(screen.getByRole("button", { name: "Valider en remplaçant la valeur courante" }));
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(2));
    // La valeur vue accompagne la confirmation : une valeur qui aurait encore changé serait refusée par le serveur.
    expect(h.post.mock.calls[1][1]).toEqual({ confirmerEcart: true, valeurCouranteConfirmee: "CRITIQUE" });
    await waitFor(() => expect(h.succes).toHaveBeenCalled());
  });
  it("« Annuler » abandonne la confirmation ; rouvrir ne reprend ni l'écart ni la case", async () => {
    await jusquAuRefus();
    fireEvent.click(screen.getByRole("checkbox", { name: /Je confirme remplacer/ }));
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    await trancher();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Valider" })).toBeInTheDocument();
    expect(h.post).toHaveBeenCalledTimes(1);
  });
  it("la zone de confirmation n'a aucune violation axe", async () => {
    await jusquAuRefus();
    expect(await violationsAccessibilite(carte())).toEqual([]);
  });
});

describe("Autres refus 409 de la revue, et pastille d'une proposition non affichée", () => {
  it.each([
    ["RELEVE_PLUS_RETENU", /ne fonde plus cette mise à jour/],
    ["CIBLE_SUPPRIMEE", /cible a été supprimée/],
  ])("%s est expliqué ; la proposition peut encore être rejetée", async (code, motif) => {
    h.post.mockRejectedValueOnce(erreurHttp(409, { error: "x", code }));
    monter();
    await trancher();
    fireEvent.click(screen.getByRole("button", { name: "Valider" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(motif);
    expect(screen.getByRole("button", { name: "Rejeter" })).toBeInTheDocument();
  });
  it("une proposition périmée n'est plus dite « constatée » sur la carte", async () => {
    h.pages.A_VALIDER = page([miseAJour({ perimee: true })]);
    monter();
    await screen.findByRole("listitem");
    expect(screen.queryByText("Constaté, non validé")).toBeNull();
    expect(screen.getByText("Non affichée sur la carte")).toBeInTheDocument();
  });
});

describe("Revue M1 : la valeur officielle D'AUJOURD'HUI est montrée au validateur", () => {
  const modifiee = () => miseAJour({ valeurOfficielleAvant: "BON", valeurOfficielleCourante: "CRITIQUE", valeurProposee: "MOYEN" });
  const valeurDe = (libelle: string) => within(carte()).getByText(libelle).nextElementSibling;

  it("trois valeurs côte à côte : lors de la proposition, aujourd'hui, proposée", async () => {
    h.pages.A_VALIDER = page([modifiee()]);
    monter();
    await screen.findByRole("listitem");
    expect(valeurDe("Valeur officielle (lors de la proposition)")).toHaveTextContent("Bon");
    expect(valeurDe("Valeur officielle aujourd'hui")).toHaveTextContent("Critique");
    expect(valeurDe("Valeur proposée, choisie par l'auteur")).toHaveTextContent("Moyen");
  });
  it("quand elle a changé depuis la proposition : avertissement visible, avant même de trancher", async () => {
    h.pages.A_VALIDER = page([modifiee()]);
    monter();
    await screen.findByRole("listitem");
    expect(screen.getByText(/La valeur officielle a changé depuis la proposition/)).toHaveTextContent("Bon au moment de la proposition, Critique aujourd'hui");
  });
  it("la zone de décision nomme ce que « Valider » remplace : la valeur d'aujourd'hui", async () => {
    h.pages.A_VALIDER = page([modifiee()]);
    monter();
    await trancher();
    expect(screen.getByText(/Valider remplacera « Critique » par « Moyen »/)).toBeInTheDocument();
  });
  it("valeur inchangée : aucune alerte de changement ; champ absent : « non communiquée », rien d'inventé", async () => {
    h.pages.A_VALIDER = page([miseAJour({ valeurOfficielleAvant: "BON", valeurOfficielleCourante: "BON" }), miseAJour({ id: "maj-2" })]);
    monter();
    await screen.findAllByRole("listitem");
    expect(screen.queryByText(/a changé depuis la proposition/)).toBeNull();
    expect(within(screen.getAllByRole("listitem")[1]).getByText("Valeur officielle aujourd'hui").nextElementSibling).toHaveTextContent("non communiquée");
  });
});

describe("L'auteur du relevé d'origine, quand l'interface le sait (revue M6)", () => {
  const NOTE = /Vous avez fait le relevé d'origine : vous ne pouvez pas trancher/;
  const sansDecision = () => {
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rejeter" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Trancher" })).toBeNull();
  };
  const moi = () => { h.user = { id: "u-agent", role: "ADMIN", modulesAutorises: [] }; h.pages.A_VALIDER = page([miseAJour({ auteur: { id: "u-autre-agent", nom: "Autre Agent" } })]); };

  it("observation : en ouvrant la décision, ni « Valider » ni « Rejeter », et c'est expliqué", async () => {
    moi();
    monter();
    await trancher();
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    sansDecision();
    expect(h.post).not.toHaveBeenCalled();
  });
  it("défaut : l'auteur est lu dans constateParId", async () => {
    moi();
    h.pages.A_VALIDER = page([miseAJour({ auteur: { id: "u-autre-agent", nom: "Autre Agent" }, releve: { type: "DEFAUT", id: "def-1" } })]);
    h.detail = { constateParId: "u-agent", description: "Nid de poule", constateA: "2026-11-03T08:12:00Z", medias: [] };
    monter();
    await trancher();
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    sansDecision();
    expect(h.get.mock.calls.map((c) => c[0])).toContain("/v2/defauts/def-1");
  });
  it("relevé déjà consulté : « Trancher » n'est plus proposé du tout", async () => {
    moi();
    monter();
    fireEvent.click(await screen.findByRole("button", { name: "Voir le relevé d'origine et ses photos" }));
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    sansDecision();
  });
  it("tant que l'auteur n'est pas connu, « Valider » et « Rejeter » ne sont pas proposés ; contre-épreuve : ils le sont ensuite", async () => {
    let livrer: (v: unknown) => void = () => undefined;
    h.get.mockImplementation(async (url: string) => {
      if (url === "/v2/terrain/mises-a-jour") return { data: page([miseAJour()]) };
      return new Promise((r) => { livrer = r; });
    });
    monter();
    fireEvent.click(await screen.findByRole("button", { name: "Trancher" }));
    expect(screen.getByText(VERIFICATION)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rejeter" })).toBeNull();
    livrer({ data: h.detail });
    expect(await screen.findByRole("button", { name: "Valider" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rejeter" })).toBeInTheDocument();
    expect(screen.queryByText(NOTE)).toBeNull();
  });
  it("relevé illisible : la décision reste proposée, le serveur reste la référence", async () => {
    h.get.mockImplementation(async (url: string) => {
      if (url === "/v2/terrain/mises-a-jour") return { data: page([miseAJour()]) };
      throw erreurHttp(404, { error: "x", code: "INTROUVABLE" });
    });
    monter();
    await trancher();
    expect(screen.getByRole("button", { name: "Valider" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rejeter" })).toBeInTheDocument();
  });
});
