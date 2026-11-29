import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { violationsAccessibilite } from "../../test/accessibilite";
import { elementSuperposition, epingle } from "../../components/terrain/terrain.testutil";
import { ETAT_INITIAL_RELEVES, type EtatCoucheReleves } from "./ReleveTerrainLayer";

/**
 * Rubrique « Relevés terrain » du panneau des couches : ce que ces tests défendent.
 *
 *   - interrupteur de la couche, période (7 / 30 / 90 jours) et « état constaté à la place de l'état officiel » ;
 *   - tout ce que la carte ne peut pas dire est dit en TEXTE : zoom insuffisant, chargement, erreur avec reprise, vue trop chargée, vide, hors ligne ;
 *   - la liste des relevés de la vue est l'équivalent CLAVIER des épingles.
 */

vi.mock("../../components/terrain/PropositionsLocales", () => ({ PropositionsLocales: ({ compteId }: { compteId?: string }) => <div data-testid="locales" data-compte={compteId} /> }));
vi.mock("../../components/session/PanneauRefusDroits", () => ({
  PanneauRefusDroits: ({ files, compteId }: { files: string[]; compteId?: string }) => <div data-testid="refus" data-files={files.join(",")} data-compte={compteId} />,
}));

import { PanneauReleves, type EtatSuperposition } from "./PanneauReleves";

const SUPER: EtatSuperposition = { chargement: false, erreur: null, nbTroncons: 2, nbOuvrages: 1, horsCarte: 0, partiel: false };
const ETAT: EtatCoucheReleves = { ...ETAT_INITIAL_RELEVES, zoomSuffisant: true, epingles: [epingle(), epingle({ id: "def-1", nature: "DEFAUT", validation: "VALIDE", nbPhotos: 0 })] };

function monter(over: Partial<React.ComponentProps<typeof PanneauReleves>> = {}) {
  const props: React.ComponentProps<typeof PanneauReleves> = {
    compteId: "u-1", peutVoirReleves: true, actif: true, onActif: vi.fn(), fenetre: 30, onFenetre: vi.fn(), substituer: true, onSubstituer: vi.fn(),
    etat: ETAT, superposition: SUPER, selectionId: null, onChoisirEpingle: vi.fn(), onReessayer: vi.fn(), ...over,
  };
  return { props, ...render(<PanneauReleves {...props} />) };
}

beforeEach(() => { Object.defineProperty(navigator, "onLine", { value: true, configurable: true }); });

describe("Commandes", () => {
  it("l'interrupteur de la couche, la période et la substitution sont des commandes nommées", async () => {
    const user = userEvent.setup();
    const { props } = monter();
    await user.click(screen.getByRole("checkbox", { name: /Relevés terrain/ }));
    expect(props.onActif).toHaveBeenCalledWith(false);
    const periode = screen.getByRole("radiogroup", { name: "Période des relevés affichés" });
    expect(within(periode).getAllByRole("radio").map((r) => r.textContent)).toEqual(["7 jours", "30 jours", "90 jours"]);
    expect(within(periode).getByRole("radio", { name: "30 jours" })).toHaveAttribute("aria-checked", "true");
    await user.click(within(periode).getByRole("radio", { name: "7 jours" }));
    expect(props.onFenetre).toHaveBeenCalledWith(7);
    const sub = screen.getByRole("checkbox", { name: /Afficher l'état constaté à la place de l'état officiel/ });
    expect(sub).toBeChecked();
    await user.click(sub);
    expect(props.onSubstituer).toHaveBeenCalledWith(false);
    expect(screen.getByText(/Le liseré et la pastille « constaté » restent toujours visibles/)).toBeInTheDocument();
  });
  it("couche coupée : les réglages ne sont pas montrés", () => {
    monter({ actif: false });
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /à la place de l'état officiel/ })).toBeNull();
  });
  it("un compte qui ne lit pas les relevés (superposition seule) n'a ni période ni liste de relevés", () => {
    monter({ peutVoirReleves: false, etat: null });
    expect(screen.getByRole("checkbox", { name: /Constaté, non validé/ })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("list", { name: "Relevés de la vue" })).toBeNull();
  });
  it("ses saisies restées sur l'appareil restent visibles : un changement de droits ne les cache pas (revue m3)", () => {
    monter({ peutVoirReleves: false, etat: null });
    expect(screen.getByTestId("refus")).toHaveAttribute("data-compte", "u-1");
    expect(screen.getByTestId("locales")).toHaveAttribute("data-compte", "u-1");
  });
  it("les propositions en quarantaine de l'appareil sont montrées au compte courant seulement, pour la file des mises à jour", () => {
    monter();
    expect(screen.getByTestId("refus")).toHaveAttribute("data-files", "misesAJour");
    expect(screen.getByTestId("refus")).toHaveAttribute("data-compte", "u-1");
    expect(screen.getByTestId("locales")).toHaveAttribute("data-compte", "u-1");
  });
});

describe("États dits en texte", () => {
  it("zoom insuffisant : la consigne dit le zoom et l'étendue", () => {
    monter({ etat: { ...ETAT_INITIAL_RELEVES, zoomSuffisant: false } });
    expect(screen.getByText(/Rapprochez la vue pour afficher les épingles et les traces \(zoom 8 et plus/)).toBeInTheDocument();
  });
  it("chargement annoncé (relevés et constats)", () => {
    monter({ etat: { ...ETAT, chargement: true }, superposition: { ...SUPER, chargement: true } });
    expect(screen.getByText("Chargement des relevés…")).toBeInTheDocument();
    expect(screen.getByText("Chargement des constats…")).toBeInTheDocument();
  });
  it("erreur : annoncée en alerte, avec « Réessayer »", async () => {
    const { props } = monter({ etat: { ...ETAT, erreur: "Le serveur ne répond pas." } });
    expect(screen.getByRole("alert")).toHaveTextContent("Le serveur ne répond pas.");
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(props.onReessayer).toHaveBeenCalledTimes(1);
  });
  it("erreur des constats : dite, sans masquer les relevés", () => {
    monter({ superposition: { ...SUPER, erreur: "Le service est momentanément indisponible." } });
    expect(screen.getByText(/Constats indisponibles : Le service est momentanément indisponible\./)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Relevés de la vue" })).toBeInTheDocument();
  });
  it("vide : « Aucun relevé dans cette vue sur les 30 derniers jours » et « Aucun constat en attente »", () => {
    monter({ etat: { ...ETAT, epingles: [] }, superposition: { ...SUPER, nbTroncons: 0, nbOuvrages: 0 } });
    expect(screen.getByText("Aucun relevé dans cette vue sur les 30 derniers jours.")).toBeInTheDocument();
    expect(screen.getByText("Aucun constat en attente de validation.")).toBeInTheDocument();
  });
  it("décomptes, vue trop chargée, éléments non dessinables et liste incomplète sont dits", () => {
    monter({ etat: { ...ETAT, traces: [{ sessionId: "s" } as never], partiel: true, tracesTronquees: true }, superposition: { ...SUPER, horsCarte: 2, partiel: true } });
    expect(screen.getByText(/2 relevés et 1 trace de roulage dans la vue\./)).toHaveTextContent("D'autres relevés existent : rapprochez la vue");
    expect(screen.getByText(/Des traces manquent/)).toBeInTheDocument();
    const constats = screen.getByText(/2 tronçons et 1 ouvrage portent un constat non validé\./);
    expect(constats).toHaveTextContent("2 autres ne peuvent pas être dessinés");
    expect(constats).toHaveTextContent("La liste est incomplète");
  });
  it("hors ligne : le dit, les relevés déjà affichés restent", () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    monter();
    expect(screen.getByText(/Hors ligne : les relevés déjà affichés restent visibles/)).toBeInTheDocument();
  });
});

describe("Curseur temporel", () => {
  it("dit que les constats d'aujourd'hui ne sont pas superposés à une date passée, seulement quand le curseur est actif", () => {
    const { unmount } = monter({ curseurActif: true });
    expect(screen.getByText(/ne sont pas superposés à une date passée/)).toBeInTheDocument();
    unmount();
    monter();
    expect(screen.queryByText(/ne sont pas superposés à une date passée/)).toBeNull();
  });
});

describe("Liste des relevés : l'équivalent clavier des épingles", () => {
  it("chaque relevé est un bouton nommé (nature, date, statut, photos) ; Entrée l'ouvre", async () => {
    const user = userEvent.setup();
    const { props } = monter({ selectionId: "obs-1" });
    const liste = screen.getByRole("list", { name: "Relevés de la vue" });
    const boutons = within(liste).getAllByRole("button");
    expect(boutons).toHaveLength(2);
    expect(boutons[0]).toHaveTextContent("Observation · 03/11/2026");
    expect(boutons[0]).toHaveTextContent("à valider");
    expect(boutons[0]).toHaveAttribute("aria-current", "true");
    expect(boutons[1]).not.toHaveAttribute("aria-current");
    await user.tab(); // atteignable sans souris : on tabule jusqu'au bouton
    boutons[1].focus();
    await user.keyboard("{Enter}");
    expect(props.onChoisirEpingle).toHaveBeenCalledWith(expect.objectContaining({ id: "def-1" }));
  });
  it("au-delà de 25 relevés, « Voir la suite » les ajoute tous, page par page, et garde le focus sur le premier ajouté (revue M3)", async () => {
    const user = userEvent.setup();
    const { props } = monter({ etat: { ...ETAT, epingles: Array.from({ length: 60 }, (_, i) => epingle({ id: `o-${i}` })) } });
    const liste = screen.getByRole("list", { name: "Relevés de la vue" });
    const boutons = () => within(liste).getAllByRole("button");
    expect(boutons()).toHaveLength(25);
    expect(screen.getByText("25 affichés sur 60")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Voir la suite des relevés" }));
    expect(boutons()).toHaveLength(50);
    expect(boutons()[25]).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Voir la suite des relevés" }));
    expect(boutons()).toHaveLength(60);
    expect(screen.queryByRole("button", { name: "Voir la suite des relevés" })).toBeNull();
    await user.click(boutons()[59]);
    expect(props.onChoisirEpingle).toHaveBeenCalledWith(expect.objectContaining({ id: "o-59" }));
  });
});

describe("Liste des constats : l'équivalent clavier de la superposition (revue M3)", () => {
  const troncon = elementSuperposition();
  const ouvrage = elementSuperposition({ entite: "OUVRAGE", id: "o-1", code: null, nom: "Pont exemple" });

  it("chaque constat est un bouton qui nomme la cible et ce qui est constaté ; il ouvre la fiche", async () => {
    const user = userEvent.setup();
    const onChoisirConstat = vi.fn();
    monter({ constats: [troncon, ouvrage], onChoisirConstat });
    const liste = screen.getByRole("list", { name: "Constats non validés" });
    const boutons = within(liste).getAllByRole("button");
    expect(boutons).toHaveLength(2);
    expect(boutons[0]).toHaveTextContent("Tronçon");
    expect(boutons[0]).toHaveTextContent(/non validé/);
    expect(boutons[1]).toHaveTextContent("Ouvrage");
    expect(boutons[1]).toHaveTextContent("Pont exemple");
    boutons[1].focus();
    await user.keyboard("{Enter}");
    expect(onChoisirConstat).toHaveBeenCalledWith(expect.objectContaining({ id: "o-1" }));
    await user.click(boutons[0]);
    expect(onChoisirConstat).toHaveBeenLastCalledWith(expect.objectContaining({ id: troncon.id }));
  });
  it("sans limite : au-delà de 25 constats, la suite s'affiche", async () => {
    const user = userEvent.setup();
    monter({ constats: Array.from({ length: 30 }, (_, i) => elementSuperposition({ id: `t-${i}` })), onChoisirConstat: vi.fn() });
    const liste = screen.getByRole("list", { name: "Constats non validés" });
    expect(within(liste).getAllByRole("button")).toHaveLength(25);
    await user.click(screen.getByRole("button", { name: "Voir la suite des constats" }));
    expect(within(liste).getAllByRole("button")).toHaveLength(30);
  });
  it("offerte aussi à un compte qui ne lit pas les relevés (superposition seule)", () => {
    monter({ peutVoirReleves: false, etat: null, constats: [troncon], onChoisirConstat: vi.fn() });
    expect(screen.getByRole("list", { name: "Constats non validés" })).toBeInTheDocument();
  });
  it("une cible que la carte ne peut pas ouvrir est dite, sans bouton muet", () => {
    monter({ constats: [ouvrage], onChoisirConstat: vi.fn(), constatOuvrable: () => false });
    const liste = screen.getByRole("list", { name: "Constats non validés" });
    expect(within(liste).queryByRole("button")).toBeNull();
    expect(liste).toHaveTextContent("Pont exemple");
    expect(liste).toHaveTextContent("absent de la carte chargée");
  });
  it("curseur temporel : les constats d'aujourd'hui ne sont pas listés non plus", () => {
    monter({ curseurActif: true, constats: [troncon], onChoisirConstat: vi.fn() });
    expect(screen.queryByRole("list", { name: "Constats non validés" })).toBeNull();
  });
  it("aucune violation axe avec la liste des constats", async () => {
    const { container } = monter({ constats: [troncon, ouvrage], onChoisirConstat: vi.fn() });
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});

describe("Accessibilité", () => {
  it("le panneau n'a aucune violation axe", async () => {
    const { container } = monter();
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});

describe("Après un échec, les épingles affichées sont anciennes (revue m5)", () => {
  const PHRASE = /Les épingles affichées viennent de la requête précédente/;
  it("c'est dit quand des épingles restent à l'écran", () => {
    monter({ etat: { ...ETAT, erreur: "Le serveur ne répond pas." } });
    expect(screen.getByRole("alert")).toHaveTextContent(PHRASE);
  });
  it("pas quand rien n'est affiché", () => {
    monter({ etat: { ...ETAT, epingles: [], erreur: "Le serveur ne répond pas." } });
    expect(screen.getByRole("alert")).not.toHaveTextContent(PHRASE);
  });
});
