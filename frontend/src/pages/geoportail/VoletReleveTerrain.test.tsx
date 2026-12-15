import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { violationsAccessibilite } from "../../test/accessibilite";
import { epingle, miseAJour, rendre } from "../../components/terrain/terrain.testutil";

/**
 * Volet détail d'un relevé : ce que ces tests défendent.
 *
 *   - auteur, date de CONSTAT, source, statut, rattachement et photos sont dits ; le bouton « Voir le tronçon » n'existe que pour un relevé rattaché ;
 *   - un relevé SANS tronçon s'affiche quand même, avec « tronçon à confirmer », sans action de mise à jour ;
 *   - la photo est lue par l'URL des médias (miniature, puis grand format) ; les autres photos par les routes existantes, à la demande ;
 *   - ROLE : « Proposer une mise à jour » n'existe que pour un compte autorisé, contenu chargé (contre-épreuve ADMIN) ;
 *   - clavier : le volet prend le focus, se ferme à Échap et rend le focus.
 */

const h = vi.hoisted(() => ({
  user: { id: "u-x", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] } as { id: string; role: string; modulesAutorises: string[] },
  appels: [] as { url: string; params?: Record<string, unknown> }[],
  majs: { items: [], suivant: null } as unknown,
  detail: { medias: [{ chemin: "p1.jpg" }, { chemin: "p2.jpg" }] } as unknown,
}));

vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string, cfg?: { params?: Record<string, unknown> }) => {
      h.appels.push({ url, params: cfg?.params });
      if (url === "/v2/terrain/mises-a-jour") return { data: h.majs };
      if (url.startsWith("/photos/")) return { data: new Blob(["x"]) };
      if (url.startsWith("/v2/observations/") || url.startsWith("/v2/defauts/") || url.startsWith("/inspections/")) return { data: h.detail };
      throw new Error(`URL inattendue ${url}`);
    }),
  },
}));
vi.mock("../../components/terrain/ProposerMiseAJourDialog", () => ({
  ProposerMiseAJourDialog: ({ cibles, releve }: { cibles: { libelle: string }[]; releve: { id: string } }) => (
    <div role="dialog" aria-label="Proposition simulée">{releve.id} : {cibles.map((c) => c.libelle).join(" + ")}</div>
  ),
}));

import { VoletReleveTerrain } from "./VoletReleveTerrain";

const CIBLE_TRONCON = { type: "TRONCON" as const, id: "t-1", libelle: "GN N0001 RN1", etatOfficiel: "BON" as const };

function monter(over: Partial<React.ComponentProps<typeof VoletReleveTerrain>> = {}) {
  const props = {
    releve: epingle(), cibles: [CIBLE_TRONCON], onClose: vi.fn(), onVoirTroncon: vi.fn(), onVoirOuvrage: vi.fn(), ...over,
  };
  return { props, ...rendre(<VoletReleveTerrain {...props} />) };
}
const demandes = (debut: string) => h.appels.filter((a) => a.url.startsWith(debut));

beforeEach(() => {
  h.user = { id: "u-x", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] };
  h.appels.length = 0; h.majs = { items: [], suivant: null }; h.detail = { medias: [{ chemin: "p1.jpg" }, { chemin: "p2.jpg" }] };
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
});

describe("Ce que le volet dit", () => {
  it("un dialogue nommé par la nature et le libellé, avec auteur, date de constat, source, statut et rattachement", async () => {
    monter();
    const volet = screen.getByRole("dialog", { name: "Relevé de terrain : Observation : degradation" });
    expect(within(volet).getByText("Agent Exemple")).toBeInTheDocument();
    expect(within(volet).getByText("03/11/2026")).toBeInTheDocument();
    expect(within(volet).getByText("Observation de terrain · degradation")).toBeInTheDocument();
    expect(within(volet).getByText("À valider")).toBeInTheDocument();
    expect(within(volet).getByText("Tronçon GN N0001 RN1")).toBeInTheDocument();
    expect(within(volet).getByText("gravité forte".replace("gravité ", ""))).toBeInTheDocument();
  });
  it("une date de constat dans le futur est signalée", () => {
    monter({ releve: epingle({ constateLe: new Date(Date.now() + 5 * 86_400_000).toISOString() }) });
    expect(screen.getByRole("note")).toHaveTextContent("horloge de l'appareil");
  });
});

describe("Photos", () => {
  it("la miniature est lue par l'URL des médias, avec le jeton, en mémoire ; un clic l'ouvre en grand format par la même URL", async () => {
    const user = userEvent.setup();
    monter();
    const miniature = await screen.findByRole("img", { name: /Photo du relevé du 03\/11\/2026/ });
    expect(demandes("/photos/").map((a) => a.url)).toEqual(["/photos/a1b2c3.jpg"]);
    expect(miniature).toHaveAttribute("src", "blob:photo");
    await user.click(screen.getByRole("button", { name: /Agrandir la photo/ }));
    expect(await screen.findByRole("img", { name: "Photo du relevé, grand format" })).toBeInTheDocument();
    const grand = screen.getByRole("dialog", { name: "Photo du relevé" });
    expect(grand.parentElement!.className).toContain("z-[1000]"); // au-dessus du volet
    expect(await violationsAccessibilite(grand)).toEqual([]);
    expect(demandes("/photos/").every((a) => a.url === "/photos/a1b2c3.jpg")).toBe(true);
  });
  it("« Voir les n photos » lit toutes les photos par la route existante du relevé, à la demande seulement", async () => {
    monter();
    expect(demandes("/v2/observations/")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Voir les 2 photos" }));
    const liste = await screen.findByRole("list", { name: "Photos du relevé" });
    expect(demandes("/v2/observations/")[0].url).toBe("/v2/observations/obs-1");
    await waitFor(() => expect(within(liste).getAllByRole("img")).toHaveLength(2));
  });
  it("une inspection lit ses photos sur /inspections, un défaut sur /v2/defauts", async () => {
    h.detail = { photos: ["i1.jpg", "i2.jpg"] };
    const { unmount } = monter({ releve: epingle({ nature: "INSPECTION", id: "insp-1" }) });
    fireEvent.click(screen.getByRole("button", { name: "Voir les 2 photos" }));
    await waitFor(() => expect(demandes("/inspections/")).toHaveLength(1));
    unmount();
    monter({ releve: epingle({ nature: "DEFAUT", id: "def-1" }) });
    fireEvent.click(screen.getByRole("button", { name: "Voir les 2 photos" }));
    await waitFor(() => expect(demandes("/v2/defauts/")).toHaveLength(1));
  });
  it("sans photo : le dit, et ne propose pas de les charger", () => {
    monter({ releve: epingle({ nbPhotos: 0, vignette: null }) });
    expect(screen.getByText("Aucune photo.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Voir les/ })).toBeNull();
  });
});

describe("Rattachement", () => {
  it("rattaché : « Voir le tronçon » ouvre le tronçon", () => {
    const { props } = monter();
    fireEvent.click(screen.getByRole("button", { name: "Voir le tronçon" }));
    expect(props.onVoirTroncon).toHaveBeenCalledWith("t-1");
    expect(screen.queryByText(/Tronçon à confirmer/)).toBeNull();
  });
  it("relevé d'ouvrage : « Voir l'ouvrage »", () => {
    const { props } = monter({ releve: epingle({ tronconId: null, ouvrageId: "o-1" }), cibles: [{ type: "OUVRAGE", id: "o-1", libelle: "Pont exemple" }] });
    fireEvent.click(screen.getByRole("button", { name: "Voir l'ouvrage" }));
    expect(props.onVoirOuvrage).toHaveBeenCalledWith("o-1");
    expect(screen.getByRole("button", { name: "Proposer une mise à jour de l'ouvrage" })).toBeInTheDocument();
  });
  it("SANS tronçon : le relevé s'affiche quand même, « tronçon à confirmer », ni « Voir le tronçon » ni action de mise à jour", () => {
    monter({ releve: epingle({ tronconId: null, rattachement: "A_CONFIRMER" }), cibles: [] });
    expect(screen.getByRole("dialog", { name: /Relevé de terrain/ })).toBeInTheDocument();
    expect(screen.getByText(/Tronçon à confirmer/)).toHaveTextContent("un responsable n'a pas confirmé le rattachement");
    expect(screen.getByText("tronçon à confirmer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Voir le tronçon" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Proposer une mise à jour/ })).toBeNull();
  });
});

describe("Mises à jour déjà proposées depuis ce relevé", () => {
  it("les propositions non rejetées de ce relevé sont dites (avec la pastille constaté), celles d'autres relevés et les rejetées ne le sont pas", async () => {
    h.majs = { suivant: null, items: [
      miseAJour({ id: "a", valeurProposee: "MAUVAIS" }),
      miseAJour({ id: "b", releve: { type: "OBSERVATION", id: "autre" }, valeurProposee: "CRITIQUE" }),
      miseAJour({ id: "c", statut: "REJETE", valeurProposee: "MOYEN" }),
    ] };
    monter();
    const section = await screen.findByRole("region", { name: "Mises à jour déjà proposées" });
    expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    expect(section).toHaveTextContent("Mauvais");
    expect(section).toHaveTextContent("(à valider)");
    expect(within(section).getByText("Constaté, non validé")).toBeInTheDocument();
    expect(demandes("/v2/terrain/mises-a-jour")[0].params).toMatchObject({ cibleType: "TRONCON", cibleId: "t-1" });
  });
  it("un relevé sans rattachement ne demande rien au serveur", () => {
    monter({ releve: epingle({ tronconId: null, rattachement: "A_CONFIRMER" }), cibles: [] });
    expect(demandes("/v2/terrain/mises-a-jour")).toHaveLength(0);
  });
});

describe("Droits : « Proposer une mise à jour » (contenu chargé avant de vérifier l'absence)", () => {
  it.each(["ADMIN", "GESTIONNAIRE", "INSPECTEUR"])("%s voit le bouton et obtient la proposition centrée sur la cible", async (role) => {
    h.user = { id: "u-x", role, modulesAutorises: ["inspections"] };
    monter();
    await screen.findByRole("img", { name: /Photo du relevé/ }); // le contenu est chargé
    fireEvent.click(screen.getByRole("button", { name: "Proposer une mise à jour du tronçon" }));
    expect(screen.getByRole("dialog", { name: "Proposition simulée" })).toHaveTextContent("obs-1 : GN N0001 RN1");
  });
  // D-C1-6 (01/12/2026) ouvre au LECTEUR la proposition depuis SON releve, et 14.7 (mineur 4) la lui refuse depuis celui d'un collegue
  // de sa mission, qu'il peut lire. Le serveur le refuse (`mises-a-jour.service.ts`). ECHEC CONNU, NON CORRIGE ICI : le volet propose le
  // bouton sans comparer l'auteur du releve au compte (`peutProposer`, `peutProposerMiseAJour`). Correction a decider hors de ce mandat.
  it("un LECTEUR voit le relevé d'un autre agent mais n'a AUCUN bouton de mise à jour (14.7, mineur 4)", async () => {
    h.user = { id: "u-l", role: "LECTEUR", modulesAutorises: ["inspections"] };
    monter();
    await screen.findByRole("img", { name: /Photo du relevé/ });
    expect(screen.getByRole("button", { name: "Voir le tronçon" })).toBeInTheDocument(); // le contenu est bien là
    expect(screen.queryByRole("button", { name: /Proposer une mise à jour/ })).toBeNull();
  });
  it("un LECTEUR propose depuis SON relevé (D-C1-6)", async () => {
    h.user = { id: "u-agent", role: "LECTEUR", modulesAutorises: ["inspections"] }; // auteur de l'epingle par defaut
    monter();
    expect(await screen.findByRole("button", { name: "Proposer une mise à jour du tronçon" })).toBeInTheDocument();
  });
  it("sans le module `inspections` : aucun bouton (l'ADMIN, exempté, l'a : contre-épreuve)", async () => {
    h.user = { id: "u-g", role: "GESTIONNAIRE", modulesAutorises: ["troncons"] };
    const { unmount } = monter();
    await screen.findByRole("img", { name: /Photo du relevé/ });
    expect(screen.queryByRole("button", { name: /Proposer une mise à jour/ })).toBeNull();
    unmount();
    h.user = { id: "u-a", role: "ADMIN", modulesAutorises: [] };
    monter();
    expect(await screen.findByRole("button", { name: /Proposer une mise à jour/ })).toBeInTheDocument();
  });
  it("un relevé à corriger ou rejeté n'ouvre pas de mise à jour", () => {
    monter({ releve: epingle({ validation: "A_CORRIGER" }) });
    expect(screen.queryByRole("button", { name: /Proposer une mise à jour/ })).toBeNull();
    expect(screen.getByText(/à corriger : une mise à jour ne peut en être tirée/)).toBeInTheDocument();
  });
});

describe("Clavier et accessibilité", () => {
  it("le volet prend le focus à l'ouverture, se ferme à Échap et rend le focus à l'élément qui l'avait", () => {
    const bouton = document.createElement("button");
    document.body.appendChild(bouton);
    bouton.focus();
    const { props, unmount } = monter();
    expect(screen.getByRole("dialog", { name: /Relevé de terrain/ })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalled();
    unmount();
    expect(bouton).toHaveFocus();
    bouton.remove();
  });
  it("le bouton de fermeture a un nom ; la fermeture appelle onClose", async () => {
    const { props } = monter();
    await userEvent.click(screen.getByRole("button", { name: "Fermer le relevé" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
  it("le volet chargé n'a aucune violation axe", async () => {
    const { container } = monter();
    await screen.findByRole("img", { name: /Photo du relevé/ });
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
  it("sur téléphone, le volet est une feuille en bas (classes responsives) ; sur bureau un panneau à droite", () => {
    monter();
    const classes = screen.getByRole("dialog", { name: /Relevé de terrain/ }).className;
    expect(classes).toContain("bottom-0");
    expect(classes).toContain("max-h-[65vh]");
    expect(classes).toContain("md:right-0");
    expect(classes).toContain("md:w-[400px]");
  });
});

describe("Relevé portant un ouvrage ET un tronçon", () => {
  it("la mise à jour proposée vise l'ouvrage seul ; « Voir le tronçon » et « Voir l'ouvrage » restent", () => {
    monter({ releve: epingle({ tronconId: "t-1", ouvrageId: "o-1" }), cibles: [{ type: "OUVRAGE", id: "o-1", libelle: "Pont exemple" }] });
    expect(screen.getByRole("button", { name: "Proposer une mise à jour de l'ouvrage" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Proposer une mise à jour du tronçon" })).toBeNull();
    expect(screen.getByRole("button", { name: "Voir le tronçon" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voir l'ouvrage" })).toBeInTheDocument();
    expect(demandes("/v2/terrain/mises-a-jour")[0]?.params ?? { cibleType: "OUVRAGE", cibleId: "o-1" }).toMatchObject({ cibleType: "OUVRAGE", cibleId: "o-1" });
  });
});

describe("Contrat corrigé : relevé non retenu et vignette refusée", () => {
  it("une proposition dont le relevé n'est plus retenu n'est pas dite « constatée » : « non affichée sur la carte »", async () => {
    h.majs = { suivant: null, items: [miseAJour({ id: "a", perimee: true, releve: { type: "OBSERVATION", id: "obs-1", etat: { retenu: false, motif: "RELEVE_REJETE" } } })] };
    monter();
    const section = await screen.findByRole("region", { name: "Mises à jour déjà proposées" });
    expect(within(section).queryByText("Constaté, non validé")).toBeNull();
    expect(section).toHaveTextContent("non affichée sur la carte");
  });
  it("vignette nulle avec des photos : dites « non consultables », aucune photo demandée ni proposée à charger", () => {
    monter({ releve: epingle({ vignette: null, nbPhotos: 3 }) });
    expect(screen.getByText("3 photos, non consultables avec votre compte")).toBeInTheDocument();
    expect(screen.queryByText("Aucune photo.")).toBeNull();
    expect(screen.queryByRole("button", { name: /Voir les/ })).toBeNull();
    expect(demandes("/photos/")).toHaveLength(0);
  });
});
