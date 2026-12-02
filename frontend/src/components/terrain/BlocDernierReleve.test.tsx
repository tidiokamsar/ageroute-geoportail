import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { violationsAccessibilite } from "../../test/accessibilite";
import { constat, dernierReleve, erreurHttp, miseAJour, releve, rendre } from "./terrain.testutil";

/**
 * Bloc « Dernier relevé » de la fiche du tronçon : ce que ces tests défendent.
 *
 *   - le relevé le plus récent du tronçon dit sa source, son auteur, sa date de CONSTAT, son statut et ses photos ;
 *   - l'état officiel et l'état constaté sont côte à côte quand ils diffèrent, avec « Constaté, non validé » en texte ;
 *   - les actifs ne sont lus qu'à l'ouverture de leur rubrique ; l'historique dit qui, quand, pourquoi ;
 *   - états de chargement, vide, erreur (avec reprise) et hors ligne ;
 *   - ROLE : le bouton « Proposer une mise à jour » n'existe qu'après chargement du contenu ET pour un compte autorisé (contre-épreuve ADMIN).
 */

const h = vi.hoisted(() => ({
  user: { id: "u-resp", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] } as { id: string; role: string; modulesAutorises: string[] } | null,
  appels: [] as { url: string; params?: Record<string, unknown> }[],
  dernier: null as unknown,
  erreur: null as unknown,
  actifs: {} as Record<string, unknown>,
  majs: { items: [], suivant: null } as unknown,
}));

vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string, cfg?: { params?: Record<string, unknown> }) => {
      h.appels.push({ url, params: cfg?.params });
      if (url.endsWith("/dernier-releve/actifs")) return { data: h.actifs[String(cfg?.params?.type)] ?? { tronconId: "t-1", type: cfg?.params?.type, genereLe: "x", items: [], suivant: null } };
      if (url.endsWith("/dernier-releve")) { if (h.erreur) throw h.erreur; return { data: h.dernier }; }
      if (url === "/v2/terrain/mises-a-jour") return { data: h.majs };
      if (url.startsWith("/photos/")) return { data: new Blob(["x"]) };
      throw new Error(`URL inattendue ${url}`);
    }),
    post: vi.fn(),
  },
}));

import { BlocDernierReleve } from "./BlocDernierReleve";

beforeEach(() => {
  h.user = { id: "u-resp", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] };
  h.appels.length = 0; h.dernier = dernierReleve(); h.erreur = null; h.actifs = {}; h.majs = { items: [], suivant: null };
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

const monter = () => rendre(<BlocDernierReleve tronconId="t-1" libelleTroncon="GN N0001 RN1" />);
const demandes = (fin: string) => h.appels.filter((a) => a.url.endsWith(fin));

describe("Chargement, vide, erreur", () => {
  it("affiche un état de chargement annoncé, puis le contenu", async () => {
    monter();
    expect(screen.getByRole("status", { name: /chargement du dernier relevé/i })).toBeInTheDocument();
    expect(await screen.findByText("Relevé le plus récent du tronçon")).toBeInTheDocument();
  });
  it("un tronçon sans relevé le dit, et ne laisse pas croire que la route est en bon état", async () => {
    h.dernier = dernierReleve({ dernierReleve: null, constats: { etat: null, revetement: null }, propositionsEnAttente: 0 });
    monter();
    expect(await screen.findByText(/Aucun relevé de terrain rattaché à ce tronçon/)).toHaveTextContent("Cela ne veut pas dire que la route est en bon état");
    expect(screen.queryByRole("button", { name: /Proposer une mise à jour du tronçon/ })).toBeNull();
  });
  it.each([
    [erreurHttp(404, { error: "x", code: "INTROUVABLE" }), /n'existe plus ou n'est pas dans votre périmètre/],
    [erreurHttp(403, { error: "x", code: "HORS_PERIMETRE" }), /hors de votre périmètre/],
    [erreurHttp(503, { error: "x" }), /momentanément indisponible/],
  ])("erreur du serveur expliquée, avec reprise", async (err, motif) => {
    h.erreur = err;
    monter();
    expect(await screen.findByRole("alert")).toHaveTextContent(motif);
    h.erreur = null;
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Relevé le plus récent du tronçon")).toBeInTheDocument();
  });
  it("hors ligne : l'erreur de réseau le dit", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    h.erreur = new Error("Network Error");
    monter();
    const alerte = await screen.findByRole("alert");
    expect(alerte).toHaveTextContent("Hors ligne.");
    expect(alerte).toHaveTextContent("Le serveur ne répond pas");
  });
  it("une réponse sans tronçon (serveur inattendu) est dite, sans planter", async () => {
    h.dernier = { genereLe: "x" };
    monter();
    expect(await screen.findByRole("alert")).toHaveTextContent("Réponse inattendue");
  });
});

describe("Le relevé le plus récent", () => {
  it("dit la source, l'auteur, la date de CONSTAT, le statut, les photos et le rattachement", async () => {
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    const bloc = screen.getByRole("region", { name: "Dernier relevé de terrain" });
    expect(within(bloc).getByText("Observation de terrain · degradation")).toBeInTheDocument();
    expect(within(bloc).getByText("Agent Exemple")).toBeInTheDocument();
    expect(within(bloc).getByText("03/11/2026")).toBeInTheDocument(); // date du constat, pas celle de l'écriture (03/11 aussi ici : voir le test suivant)
    expect(within(bloc).getByText("À valider")).toBeInTheDocument();
    expect(within(bloc).getByText("2 photos")).toBeInTheDocument();
    expect(within(bloc).getByText("tronçon rattaché")).toBeInTheDocument();
  });
  it("la date affichée est celle du constat, jamais celle de l'écriture", async () => {
    h.dernier = dernierReleve({ dernierReleve: releve({ constateLe: "2026-10-28T08:00:00.000Z", ecritLe: "2026-11-03T14:40:12.000Z" }) });
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.getByText("28/10/2026")).toBeInTheDocument();
    expect(screen.queryByText("03/11/2026")).toBeNull();
  });
  it("une date de constat dans le futur est signalée", async () => {
    h.dernier = dernierReleve({ dernierReleve: releve({ dateFuture: true }) });
    monter();
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("horloge de l'appareil");
    expect(note).toHaveTextContent("les relevés aux dates plausibles passent avant celui-ci");
    expect(note).not.toHaveTextContent("classé comme récent");
  });
  it("la gravité est dite telle qu'écrite, sans équivalent en état", async () => {
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.getByText("Gravité relevée").nextElementSibling).toHaveTextContent("forte");
  });
  it("les relevés proches sans tronçon sont « à confirmer » et ne comptent pas comme dernier relevé", async () => {
    h.dernier = dernierReleve({ aConfirmer: [releve({ id: "p", rattachement: "A_CONFIRMER", distanceM: 22 })] });
    monter();
    expect(await screen.findByText(/à moins de 60 m du tracé/)).toHaveTextContent("Ils ne comptent pas comme dernier relevé");
  });
});

describe("État officiel et état constaté", () => {
  it("côte à côte quand ils diffèrent, avec la pastille « Constaté, non validé » et la phrase complète", async () => {
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.getByText("État officiel")).toBeInTheDocument();
    expect(screen.getByText("État constaté")).toBeInTheDocument();
    expect(screen.getByText("Constaté, non validé")).toBeInTheDocument();
    expect(screen.getByText("État officiel : Bon ; constaté le 03/11 par Agent Exemple : Mauvais (non validé)")).toBeInTheDocument();
    expect(screen.getByText(/1 proposition de mise à jour en attente de validation/)).toBeInTheDocument();
  });
  it("sans constat, seule la valeur officielle est montrée, et aucune pastille", async () => {
    h.dernier = dernierReleve({ constats: { etat: null, revetement: null }, propositionsEnAttente: 0 });
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.queryByText("État constaté")).toBeNull();
    expect(screen.queryByText("Constaté, non validé")).toBeNull();
  });
  it("un constat identique à l'officiel le dit : en attente de validation", async () => {
    h.dernier = dernierReleve({ constats: { etat: constat({ valeurConstatee: "BON" }), revetement: null } });
    monter();
    expect(await screen.findByText(/Identique à la valeur officielle/)).toBeInTheDocument();
  });
  it("le revêtement constaté est dit à côté du revêtement officiel", async () => {
    h.dernier = dernierReleve({ constats: { etat: null, revetement: constat({ champ: "revetement", valeurOfficielle: "BITUME", valeurConstatee: "LATERITE" }) } });
    monter();
    await screen.findByText("Revêtement constaté");
    expect(screen.getByText("Revêtement officiel : Bitume ; constaté le 03/11 par Agent Exemple : Latérite (non validé)")).toBeInTheDocument();
  });
  it("les autres propositions sont comptées", async () => {
    h.dernier = dernierReleve({ constats: { etat: constat({ autresPropositions: 2 }), revetement: null } });
    monter();
    expect(await screen.findByText("2 autres propositions à valider.")).toBeInTheDocument();
  });
});

describe("Actifs et historique : lus à l'ouverture seulement", () => {
  it("aucune requête d'actifs ni d'historique avant l'ouverture ; ouvrir « Ouvrages » demande le type OUVRAGE et montre le relevé de l'ouvrage", async () => {
    h.actifs.OUVRAGE = {
      tronconId: "t-1", type: "OUVRAGE", genereLe: "x", suivant: null,
      items: [{ id: "o-1", code: null, libelle: "Pont de la Sonfonia", etatOfficiel: "MOYEN", dernierReleve: releve({ id: "obs-o", nature: "INSPECTION", source: "INSPECTION", libelle: null }), motifAbsence: null, constat: constat({ valeurOfficielle: "MOYEN", valeurConstatee: "CRITIQUE" }), aConfirmer: [] }],
    };
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(demandes("/actifs")).toHaveLength(0);
    expect(demandes("mises-a-jour")).toHaveLength(0);
    fireEvent.click(screen.getByText("Ouvrages"));
    const article = await screen.findByRole("article", { name: /Ouvrages : Pont de la Sonfonia/ });
    expect(demandes("/actifs")[0].params).toMatchObject({ type: "OUVRAGE", limite: 50 });
    expect(within(article).getByText("Inspection de terrain")).toBeInTheDocument();
    expect(within(article).getByText("Constaté, non validé")).toBeInTheDocument();
    expect(within(article).getByRole("button", { name: "Proposer une mise à jour de l'ouvrage" })).toBeInTheDocument();
  });
  it("un actif sans lien de relevé dans le modèle dit pourquoi, et ses relevés proches sont « à confirmer »", async () => {
    h.actifs.POINT_NOIR = {
      tronconId: "t-1", type: "POINT_NOIR", genereLe: "x", suivant: null,
      items: [{ id: "pn-1", code: null, libelle: "Virage de Kolenté", etatOfficiel: null, dernierReleve: null, motifAbsence: "AUCUN_LIEN_DE_RELEVE_DANS_LE_MODELE", constat: null, aConfirmer: [releve({ rattachement: "A_CONFIRMER" })] }],
    };
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    fireEvent.click(screen.getByText("Points noirs"));
    const article = await screen.findByRole("article", { name: /Virage de Kolenté/ });
    expect(article).toHaveTextContent("Le modèle de données ne relie aucun relevé à ce type d'actif");
    expect(article).toHaveTextContent("1 relevé proche à confirmer");
  });
  it("une rubrique vide, une erreur de lecture avec reprise, et « Voir la suite » quand le serveur a une page suivante", async () => {
    h.actifs.POSTE = { tronconId: "t-1", type: "POSTE", genereLe: "x", items: [], suivant: null };
    h.actifs.CHANTIER = { tronconId: "t-1", type: "CHANTIER", genereLe: "x", suivant: "c2", items: [{ id: "c-1", code: null, libelle: "Réfection", etatOfficiel: null, dernierReleve: null, motifAbsence: "AUCUN_RELEVE", constat: null, aConfirmer: [] }] };
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    fireEvent.click(screen.getByText("Péages et pesages"));
    expect(await screen.findByText("Aucun actif de ce type sur ce tronçon.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Chantiers"));
    expect(await screen.findByText("Aucun relevé sur cet actif.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voir la suite" }));
    await waitFor(() => expect(demandes("/actifs").some((a) => a.params?.curseur === "c2")).toBe(true));
  });
  it("l'historique des mises à jour dit qui, quand et pourquoi, pour les trois statuts", async () => {
    h.majs = {
      suivant: null,
      items: [
        miseAJour({ id: "m1", statut: "A_VALIDER" }),
        miseAJour({ id: "m2", statut: "VALIDE", valeurProposee: "CRITIQUE", decision: { par: { id: "u-resp", nom: "Responsable Exemple" }, le: "2026-11-04T09:00:00.000Z", motif: "Confirmé sur place", valeurOfficielleALaDecision: "BON" } }),
        miseAJour({ id: "m3", statut: "REJETE", decision: { par: { id: "u-resp", nom: "Responsable Exemple" }, le: "2026-11-05T09:00:00.000Z", motif: "Constat trop ancien", valeurOfficielleALaDecision: null } }),
      ],
    };
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    fireEvent.click(screen.getByText("Historique des mises à jour"));
    expect(await screen.findByText(/Rejetée par Responsable Exemple le 05\/11\/2026 : Constat trop ancien/)).toBeInTheDocument();
    expect(screen.getByText(/Validée par Responsable Exemple le 04\/11\/2026 : Confirmé sur place/)).toBeInTheDocument();
    expect(screen.getAllByText(/Proposée par Agent Exemple/)).toHaveLength(3);
    expect(demandes("mises-a-jour")[0].params).toMatchObject({ cibleType: "TRONCON", cibleId: "t-1" });
  });
});

describe("Droits : le bouton « Proposer une mise à jour » (contenu chargé avant de vérifier l'absence)", () => {
  it.each(["ADMIN", "GESTIONNAIRE", "INSPECTEUR"])("%s voit le bouton, une fois le contenu chargé", async (role) => {
    h.user = { id: "u-x", role, modulesAutorises: ["inspections"] };
    monter();
    expect(await screen.findByText("Relevé le plus récent du tronçon")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Proposer une mise à jour du tronçon" })).toBeInTheDocument();
  });
  // CONTRAT MODIFIE (D-C1-6, 01/12/2026) : le LECTEUR lit SES relevés (le serveur borne la portée) ; un rôle hors liste ne voit rien.
  it("un rôle hors de la liste ne voit pas le bloc et rien n'est demandé au serveur", async () => {
    h.user = { id: "u-l", role: "VISITEUR", modulesAutorises: ["inspections"] };
    const { container } = monter();
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
    expect(h.appels).toHaveLength(0);
  });
  it("un compte sans le module `inspections` ne voit pas le bloc (l'ADMIN, exempté, le voit : contre-épreuve)", async () => {
    h.user = { id: "u-g", role: "GESTIONNAIRE", modulesAutorises: ["troncons"] };
    const { container, unmount } = monter();
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
    expect(h.appels).toHaveLength(0);
    unmount();
    h.user = { id: "u-a", role: "ADMIN", modulesAutorises: [] };
    monter();
    expect(await screen.findByRole("button", { name: "Proposer une mise à jour du tronçon" })).toBeInTheDocument();
  });
  it("un relevé rejeté n'ouvre pas d'action de mise à jour", async () => {
    h.dernier = dernierReleve({ dernierReleve: releve({ validation: "REJETE" }) });
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.queryByRole("button", { name: "Proposer une mise à jour du tronçon" })).toBeNull();
  });
  it("le bouton ouvre la proposition, centrée sur le tronçon", async () => {
    monter();
    fireEvent.click(await screen.findByRole("button", { name: "Proposer une mise à jour du tronçon" }));
    expect(await screen.findByRole("dialog", { name: "Proposer une mise à jour du tronçon" })).toBeInTheDocument();
    expect(screen.getByText("GN N0001 RN1")).toBeInTheDocument();
  });
});

describe("Accessibilité", () => {
  it("le bloc chargé n'a aucune violation axe", async () => {
    h.actifs.OUVRAGE = { tronconId: "t-1", type: "OUVRAGE", genereLe: "x", suivant: null, items: [] };
    const { container } = monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(await violationsAccessibilite(container)).toEqual([]);
  });
});

describe("Provenance de l'état officiel (champ facultatif)", () => {
  it("un état écrit directement par une inspection et non validé par un tiers est signalé à côté de la valeur officielle", async () => {
    h.dernier = dernierReleve({ troncon: { ...dernierReleve().troncon, etatProvenance: { source: "INSPECTION_TERRAIN", valideParUnTiers: false, mention: "Écrit directement par une inspection, non validé par un tiers" } } });
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.getByRole("note")).toHaveTextContent("Écrit directement par une inspection, non validé par un tiers");
  });
  it("sans le champ, ou sans mention, rien n'est ajouté", async () => {
    h.dernier = dernierReleve({ troncon: { ...dernierReleve().troncon, etatProvenance: { mention: null } } });
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("Contrat corrigé après la revue du backend", () => {
  it("valideParUnTiers faux : la mention est affichée en note, même sans phrase du serveur", async () => {
    h.dernier = dernierReleve({ troncon: { ...dernierReleve().troncon, etatProvenance: { source: "INSPECTION_TERRAIN", valideParUnTiers: false } } });
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.getByRole("note")).toHaveTextContent("Écrit directement par une inspection, non validé par un tiers");
  });
  it("la même mention apparaît sur un ouvrage dont l'état n'a pas été validé", async () => {
    h.actifs.OUVRAGE = { tronconId: "t-1", type: "OUVRAGE", genereLe: "x", suivant: null, items: [{ id: "o-1", code: null, libelle: "Pont exemple", etatOfficiel: "MOYEN", dernierReleve: null, motifAbsence: "AUCUN_RELEVE", constat: null, etatProvenance: { valideParUnTiers: false }, aConfirmer: [] }] };
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    fireEvent.click(screen.getByText("Ouvrages"));
    const article = await screen.findByRole("article", { name: /Pont exemple/ });
    expect(within(article).getByRole("note")).toHaveTextContent("non validé par un tiers");
  });
  it("auteur du constat et identifiant du relevé nuls : aucun nom n'est inventé", async () => {
    h.dernier = dernierReleve({ constats: { etat: constat({ constatePar: null, source: { type: "OBSERVATION", id: null } }), revetement: null }, dernierReleve: releve({ auteur: null }) });
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.getByText("État officiel : Bon ; constaté le 03/11 : Mauvais (non validé)")).toBeInTheDocument();
    expect(screen.getByText("auteur non renseigné")).toBeInTheDocument();
    expect(screen.queryByText("Agent Exemple")).toBeNull();
  });
  it("l'historique dit pourquoi une proposition en attente n'est plus affichée", async () => {
    h.majs = { suivant: null, items: [miseAJour({ id: "m1", perimee: true, releve: { type: "OBSERVATION", id: "obs-1", etat: { retenu: false, motif: "RELEVE_SUPPRIME" } } })] };
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    fireEvent.click(screen.getByText("Historique des mises à jour"));
    expect(await screen.findByText(/Le relevé d'origine a été supprimé\. La proposition n'est plus affichée sur la carte\./)).toBeInTheDocument();
  });
});

describe("Impression de la fiche (revue M2)", () => {
  it("le bloc, qui porte le constaté non validé, est exclu de l'impression", async () => {
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    expect(screen.getByRole("region", { name: "Dernier relevé de terrain" }).className).toContain("print:hidden");
  });
});

describe("Relevé à corriger (revue m1)", () => {
  it("ni sur le tronçon ni sur un actif : le serveur refuserait la proposition", async () => {
    h.dernier = dernierReleve({ dernierReleve: releve({ validation: "A_CORRIGER" }) });
    h.actifs.OUVRAGE = {
      tronconId: "t-1", type: "OUVRAGE", genereLe: "x", suivant: null,
      items: [{ id: "o-1", code: null, libelle: "Pont exemple", etatOfficiel: "MOYEN", dernierReleve: releve({ id: "obs-o", validation: "A_CORRIGER" }), motifAbsence: null, constat: null, aConfirmer: [] }],
    };
    monter();
    await screen.findByText("Relevé le plus récent du tronçon");
    fireEvent.click(screen.getByText("Ouvrages"));
    await screen.findByRole("article", { name: /Pont exemple/ });
    expect(screen.queryByRole("button", { name: /Proposer une mise à jour/ })).toBeNull();
  });
});
