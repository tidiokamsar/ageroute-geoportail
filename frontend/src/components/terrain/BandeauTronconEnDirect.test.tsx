import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { violationsAccessibilite } from "../../test/accessibilite";
import { construireIndex, type IndexPack } from "../../terrainDirect/indexPack";
import { encoderPolyligne } from "../../terrainDirect/polyligne";
import type { OuvragePack, TronconPack } from "../../terrainDirect/types";
import type { PendingMiseAJour, PendingObservation } from "../../lib/offlineDb";
import type { ResumePack } from "../../lib/packTroncons";

/**
 * Bandeau « Vous êtes sur... » et saisie directe, SUR CONTENU CHARGÉ : un vrai pack indexé par le vrai noyau, des positions émises par
 * un faux GPS, les vraies fonctions de saisie. Seuls le stockage (file locale, pack), le réseau et l'envoi sont simulés.
 *
 * Ce que ces tests défendent : le bandeau ne désigne un tronçon que quand il est trouvé ; état officiel, « déclaré » et « constaté non
 * validé » ne se confondent jamais ; aucune valeur d'état n'est présélectionnée ; une saisie porte le tronçon ET la position, avec
 * l'origine du rattachement ; un changement de tronçon est annoncé ; zéro violation d'accessibilité dans chaque état.
 */

const h = vi.hoisted(() => ({
  index: null as unknown,
  resume: null as unknown,
  telechargements: [] as unknown[],
  issueTelechargement: null as unknown,
  observations: [] as unknown[],
  propositions: [] as unknown[],
  enFile: [] as unknown[],
  echecObservation: null as unknown,
  dernierReleve: null as unknown,
  synchronisations: 0,
  ecouteursPack: new Set<() => void>(),
  abonnesFile: new Set<() => void>(),
  /** Tant que cette promesse n'est pas tenue, le stockage local n'a pas répondu. */
  attentePack: null as Promise<void> | null,
}));

vi.mock("../../lib/packTroncons", async (importOriginal) => {
  const reel = await importOriginal<typeof import("../../lib/packTroncons")>();
  return {
    ...reel,
    chargerIndexPack: vi.fn(async () => { if (h.attentePack) await h.attentePack; return h.index ? { index: h.index, resume: h.resume } : null; }),
    etatPack: vi.fn(async () => h.resume ?? reel.RESUME_ABSENT),
    verifierFraicheurPack: vi.fn(async () => h.resume ?? reel.RESUME_ABSENT),
    surChangementPack: (r: () => void) => { h.ecouteursPack.add(r); return () => { h.ecouteursPack.delete(r); }; },
    telechargerPack: vi.fn(async (demande: unknown) => { h.telechargements.push(demande); return h.issueTelechargement; }),
  };
});
vi.mock("../../lib/offlineDb", async (importOriginal) => {
  const reel = await importOriginal<typeof import("../../lib/offlineDb")>();
  return {
    ...reel,
    addPendingObservation: vi.fn(async (o: unknown) => { if (h.echecObservation) throw h.echecObservation; h.observations.push(o); }),
    // Comme la vraie file : l'écriture change le compteur, et les écrans abonnés au compteur se redessinent.
    addPendingMiseAJour: vi.fn(async (m: unknown) => { h.propositions.push(m); h.enFile = [...h.enFile, m]; for (const a of [...h.abonnesFile]) a(); }),
    getAllPendingMisesAJour: vi.fn(async () => h.enFile),
  };
});
vi.mock("../../lib/offlineSync", () => ({
  refreshPendingCount: vi.fn(async () => undefined),
  syncPendingOfflineData: vi.fn(async () => { h.synchronisations += 1; }),
}));
vi.mock("../../hooks/useOfflineSync", async () => {
  const { useSyncExternalStore } = await import("react");
  const abonner = (r: () => void) => { h.abonnesFile.add(r); return () => { h.abonnesFile.delete(r); }; };
  return {
    useOfflineSync: () => {
      const pendingCount = useSyncExternalStore(abonner, () => h.enFile.length);
      return { pendingCount, syncing: false, refusDroitsCount: 0, online: true, fileVerrouillee: false };
    },
  };
});
vi.mock("../../lib/terrainApi", () => ({ chargerDernierReleve: vi.fn(async () => { if (!h.dernierReleve) throw new Error("404"); return h.dernierReleve; }) }));
vi.mock("../../lib/roulageHote", () => ({ demanderStockagePersistant: vi.fn(async () => true) }));
vi.mock("../../lib/api", () => ({ api: { get: vi.fn(async () => ({ data: [{ id: 3, nom: "Kindia" }, { id: 4, nom: "Boké" }] })) } }));
vi.mock("../../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { BandeauTronconEnDirect } from "./BandeauTronconEnDirect";
import { CLE_PRE_REMPLISSAGE_DEFAUT } from "./SaisieDirecteTroncon";
import { ErreurStockageLocal } from "../../lib/compteCourant";
import { noterArbitrage, viderEcartsRattachement } from "../../lib/ecartsRattachement";

// --- Le terrain d'essai : A est-ouest (9,50000), C parallèle à 30 m, E qui prolonge A. Voir identification.test.ts pour les distances.
const troncon = (id: string, points: [number, number][], p: Partial<TronconPack> = {}): TronconPack => ({
  id, code: `GN ${id}`, nom: `Route ${id}`, classe: "RN", revetement: "BITUME", etat: "BON", etatDeclare: false, longueurM: 2193, longueurKm: 2.2,
  regionId: 3, pkDebut: 0, pkFin: 0, evalueLe: null, trace: encoderPolyligne(points), ...p,
});
const A = troncon("A", [[9.5, -13.51], [9.5, -13.49]], { evalueLe: "2026-10-02T00:00:00.000Z" });
const C = troncon("C", [[9.50027, -13.51], [9.50027, -13.49]], { etat: "MOYEN", etatDeclare: true, revetement: "LATERITE", classe: "RR" });
const E = troncon("E", [[9.5, -13.49], [9.5, -13.48]], { longueurM: 1097 });
const PONT: OuvragePack = { id: "o1", nom: "Pont de la Fatala", type: "PONT", etat: "MAUVAIS", tronconId: "A", regionId: 3, lat: 9.5, lon: -13.495, abscisseM: 1645, pk: null };

const RESUME: ResumePack = {
  etat: "COMPLET", troncons: 3, tronconsAttendus: 3, ouvrages: 1, octets: 36 * 1024, telechargeLe: "2026-11-30T08:00:00.000Z", empreinte: "e1",
  regions: ["Kindia"], mission: null, reseau: "reference", motifPerime: null, demande: {},
};

function poserPack(troncons: TronconPack[] = [A, C, E], resume: Partial<ResumePack> = {}) {
  h.index = construireIndex({ version: 1, empreinte: "e1" }, troncons, [PONT]) as IndexPack;
  h.resume = { ...RESUME, troncons: troncons.length, ...resume };
}

// --- Faux GPS
let succes: ((p: GeolocationPosition) => void) | null = null;
let echec: ((e: GeolocationPositionError) => void) | null = null;
let veillesOuvertes = 0;
// L'horloge du faux GPS part de l'heure REELLE, a chaque test. Elle etait fixee au 30/11/2026 a 9 h : la saisie directe compare
// l'horodatage de la position a `Date.now()`, et des que l'heure reelle a depasse cette date, la position est devenue « ancienne »
// (mention ajoutee a la description du constat) : le test « Constat » echouait pour toujours. Trouve le 30/11 au soir.
let horloge = Date.now();

function installerGps() {
  succes = null; echec = null; veillesOuvertes = 0;
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      watchPosition: (s: (p: GeolocationPosition) => void, e: (x: GeolocationPositionError) => void) => { succes = s; echec = e; veillesOuvertes += 1; return veillesOuvertes; },
      clearWatch: () => { veillesOuvertes -= 1; },
    },
  });
}

/** Émet une position ; l'heure avance de 2 s par défaut (au-delà de la cadence minimale d'une seconde). */
async function position(lat: number, lon: number, p: { precision?: number; cap?: number | null; vitesse?: number | null; apresMs?: number } = {}) {
  horloge += p.apresMs ?? 2000;
  await act(async () => {
    succes?.({ timestamp: horloge, coords: { latitude: lat, longitude: lon, accuracy: p.precision ?? 8, heading: p.cap === undefined ? 90 : p.cap, speed: p.vitesse === undefined ? 11 : p.vitesse, altitude: null, altitudeAccuracy: null } } as unknown as GeolocationPosition);
    await Promise.resolve();
  });
}

function Destination() {
  const loc = useLocation();
  return <p data-testid="destination">{loc.pathname} {JSON.stringify(loc.state)}</p>;
}

async function rendre(props: Partial<Parameters<typeof BandeauTronconEnDirect>[0]> = {}) {
  const r = render(
    <MemoryRouter initialEntries={["/inspections/terrain/observations"]}>
      <Routes>
        <Route path="/inspections/terrain/observations" element={<BandeauTronconEnDirect userId="agent-1" {...props} />} />
        <Route path="/inspections/terrain/defauts" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  );
  // Le pack se charge de façon asynchrone au montage.
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return r;
}

const bandeau = () => screen.getByRole("region", { name: "Vous êtes sur" });
/** Le tronçon que le bandeau DÉSIGNE (son titre), à ne pas confondre avec un code cité ailleurs (candidats, tronçons parcourus). */
const nomAffiche = () => screen.getByTestId("troncon-en-direct-nom").textContent;

beforeEach(() => {
  horloge = Date.now();
  h.index = null; h.resume = null; h.telechargements = []; h.issueTelechargement = null; h.observations = []; h.propositions = []; h.enFile = [];
  h.echecObservation = null; h.dernierReleve = null; h.synchronisations = 0; h.ecouteursPack.clear(); h.abonnesFile.clear(); h.attentePack = null;
  vi.clearAllMocks();
  installerGps();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: vi.fn(() => true) });
  viderEcartsRattachement();
});
afterEach(cleanup);

describe("états du bandeau", () => {
  it("recherche du GPS : le bandeau le dit, et ne désigne rien", async () => {
    poserPack();
    await rendre();
    expect(within(bandeau()).getByText(/Recherche du signal GPS/)).toBeInTheDocument();
    expect(screen.queryByTestId("troncon-en-direct-nom")).not.toBeInTheDocument();
    expect(screen.queryByText(/GN A/)).not.toBeInTheDocument();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
  });

  it("autorisation refusée : le geste à faire est dit, la veille est fermée, et la saisie directe n'est pas proposée", async () => {
    poserPack();
    await rendre();
    await act(async () => { echec?.({ code: 1, message: "refus" } as GeolocationPositionError); });
    expect(screen.getByText(/Autorisation de localisation refusée/)).toBeInTheDocument();
    expect(veillesOuvertes).toBe(0);
    expect(screen.queryByRole("group", { name: "Saisie directe" })).not.toBeInTheDocument();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
  });

  it("appareil sans géolocalisation : dit, sans saisie directe", async () => {
    poserPack();
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
    await rendre();
    expect(screen.getByText(/ne donne pas sa position/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Saisie directe" })).not.toBeInTheDocument();
  });

  it("tant que le stockage local n'a pas répondu, le bandeau ne dit PAS « pack absent » : il dit qu'il lit, puis désigne le tronçon", async () => {
    poserPack();
    let liberer: () => void = () => undefined;
    h.attentePack = new Promise<void>((r) => { liberer = r; });
    await rendre();
    await position(9.50002, -13.505);
    expect(screen.getByText("Lecture du pack des tronçons sur ce téléphone…")).toBeInTheDocument();
    expect(screen.queryByText(/n'est pas sur ce téléphone/)).not.toBeInTheDocument();
    expect(screen.queryByText(/absent de ce téléphone/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Télécharger le pack/ })).not.toBeInTheDocument();
    await act(async () => { liberer(); await Promise.resolve(); await Promise.resolve(); });
    expect(await screen.findByTestId("troncon-en-direct-nom")).toHaveTextContent("GN A · Route A");
    expect(screen.queryByText("Lecture du pack des tronçons sur ce téléphone…")).not.toBeInTheDocument();
  });

  it("pack absent : dit, panneau du pack ouvert avec son bouton, et le téléchargement demande les régions du compte", async () => {
    h.issueTelechargement = { ok: true, resume: { ...RESUME } };
    await rendre();
    await position(9.50002, -13.505);
    expect(screen.getByText(/Le pack des tronçons n'est pas sur ce téléphone/)).toBeInTheDocument();
    expect(screen.getByText("Pack des tronçons : absent de ce téléphone.")).toBeInTheDocument();
    const bouton = screen.getByRole("button", { name: "Télécharger le pack des tronçons" });
    expect(bouton).toBeVisible();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
    fireEvent.click(bouton);
    await waitFor(() => expect(h.telechargements).toEqual([{}]));
    expect(await screen.findByText(/Pack enregistré sur ce téléphone : 3 tronçon\(s\), 36 ko\. Le navigateur s'engage à le conserver\./)).toBeInTheDocument();
  });

  it("téléchargement : la région choisie, la voirie et la mission de l'écran partent dans la demande ; un refus est dit en français", async () => {
    h.issueTelechargement = { ok: false, code: "PERIMETRE_REQUIS", message: "Votre compte couvre tout le pays : choisissez une région ou une mission, le pack ne télécharge jamais tout le réseau.", resume: { ...RESUME, etat: "ABSENT" } };
    await rendre({ missionId: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11" });
    // Au repos, aucun choix à faire et aucune requête : les options ne viennent que sur demande.
    expect(screen.queryByLabelText("Région")).not.toBeInTheDocument();
    const { api } = await import("../../lib/api");
    expect(api.get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Choisir une région ou ajouter la voirie" }));
    await screen.findByRole("option", { name: "Boké" });
    fireEvent.change(screen.getByLabelText("Région"), { target: { value: "4" } });
    fireEvent.click(screen.getByLabelText(/Avec la voirie locale/));
    fireEvent.click(screen.getByRole("button", { name: "Télécharger le pack des tronçons" }));
    await waitFor(() => expect(h.telechargements).toEqual([{ regionId: 4, missionId: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11", reseau: "tout" }]));
    expect(await screen.findByText(/choisissez une région ou une mission/)).toBeInTheDocument();
  });

  it("pack incomplet ou périmé : l'état est écrit dans le résumé, avec son avertissement", async () => {
    poserPack([A], { etat: "INCOMPLET", troncons: 1, tronconsAttendus: 3 });
    const r = await rendre();
    expect(screen.getByText(/Pack des tronçons : INCOMPLET, 1 tronçon\(s\) sur 3/)).toBeInTheDocument();
    r.unmount();
    poserPack([A, C, E], { etat: "PERIME", motifPerime: "SERVEUR" });
    await rendre();
    expect(screen.getByText(/Pack des tronçons : à mettre à jour, 3 tronçon\(s\), 1 ouvrage\(s\), 36 ko, du .* \(Kindia\)\./)).toBeInTheDocument();
  });

  it("hors réseau : « route non référencée », avec la distance du plus proche ; avec un pack incomplet, le doute est dit", async () => {
    poserPack([A], { etat: "INCOMPLET", troncons: 1, tronconsAttendus: 3 });
    await rendre();
    await position(9.5007, -13.505);
    expect(screen.getByText(/Route non référencée : aucun tronçon du pack à moins de 50 m \(le plus proche est à 78 m\)/)).toBeInTheDocument();
    expect(screen.getByText(/Le pack est incomplet : cette route est peut-être référencée/)).toBeInTheDocument();
    expect(screen.queryByText(/GN A/)).not.toBeInTheDocument();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
  });

  it("précision de 80 m : aucun tronçon désigné, « État » indisponible ; le dernier tronçon identifié est rappelé, pas affirmé", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    await position(9.50002, -13.5048, { precision: 80 });
    expect(screen.getByText(/Précision GPS insuffisante \(± 80 m ; il faut 50 m ou mieux\) : aucun tronçon n'est désigné/)).toBeInTheDocument();
    expect(screen.getByText(/Dernier tronçon identifié :/)).toHaveTextContent("GN A");
    expect(screen.getByRole("button", { name: "État" })).toBeDisabled();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
  });
});

describe("tronçon trouvé", () => {
  it("affiche code, nom, classe, revêtement, état OFFICIEL, abscisse, distance, précision et le prochain ouvrage", async () => {
    poserPack();
    await rendre();
    // 0,00500 degré à l'est du début de A : 548 m. 0,00002 degré au nord : 2 m.
    await position(9.50002, -13.505);
    const b = bandeau();
    expect(nomAffiche()).toBe("GN A · Route A");
    expect(within(b).getByText("Route nationale")).toBeInTheDocument();
    expect(within(b).getByText("Bitume")).toBeInTheDocument();
    expect(within(b).getByText("État officiel").nextElementSibling).toHaveTextContent("Bon");
    expect(within(b).getByText(/évalué le 02\/10\/2026/)).toBeInTheDocument();
    expect(within(b).getByText(/À 548 m du début, à 2 m du tracé\. GPS ± 8 m\./)).toBeInTheDocument();
    // Premier point : le sens de parcours n'est pas connu, l'ouvrage n'est pas dit « devant ».
    expect(within(b).getByText(/Pont de la Fatala/).closest("li")).toHaveTextContent("Pont de la Fatala (pont, état officiel mauvais) : à 1,10 km (sens de parcours pas encore connu)");
    expect(within(b).getByText(/Identification provisoire/)).toBeInTheDocument();
    // Aucune mention de constat : il n'y en a pas.
    expect(within(b).queryByText(/Constaté, non validé/)).not.toBeInTheDocument();
    expect(within(b).queryByText(/Déclaré, non vérifié/)).not.toBeInTheDocument();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
  });

  it("après 22 m de parcours, le sens est connu : l'ouvrage est annoncé « devant », à la distance le long du tronçon", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    await position(9.50002, -13.5048);
    expect(screen.getByText(/Pont de la Fatala/).closest("li")).toHaveTextContent(/devant, à 1,07 km/);
  });

  it("état DÉCLARÉ : dit à côté de l'état officiel, et jamais comme un constat", async () => {
    poserPack([C]);
    await rendre();
    await position(9.50027, -13.505);
    const b = bandeau();
    expect(within(b).getByText("Route régionale")).toBeInTheDocument();
    expect(within(b).getByText("Latérite")).toBeInTheDocument();
    expect(within(b).getByText("État officiel").nextElementSibling).toHaveTextContent("Moyen");
    expect(within(b).getByText("Déclaré, non vérifié")).toBeInTheDocument();
    expect(within(b).queryByText(/Constaté, non validé/)).not.toBeInTheDocument();
  });

  it("proposition en file sur CE tronçon : « constaté, non validé » s'affiche à part, l'état officiel reste affiché tel quel", async () => {
    poserPack();
    h.enFile = [{ localId: "m1", ownerUserId: "agent-1", status: "pending", createdAt: "2026-11-30T08:50:00.000Z", payload: { cible: { type: "TRONCON", id: "A" }, champ: "etat", valeur: "CRITIQUE", releve: { type: "OBSERVATION", id: "o" } } } as PendingMiseAJour,
      { localId: "m2", ownerUserId: "agent-1", status: "pending", createdAt: "2026-11-30T08:55:00.000Z", payload: { cible: { type: "TRONCON", id: "C" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: "o2" } } } as PendingMiseAJour];
    await rendre();
    await position(9.50002, -13.505);
    const b = bandeau();
    expect(await within(b).findByText("Constaté, non validé")).toBeInTheDocument();
    expect(within(b).getByText(/sur cet appareil :/)).toHaveTextContent("Critique");
    // La proposition faite sur C ne déteint pas sur A.
    expect(within(b).queryByText(/sur cet appareil :.*Mauvais/)).not.toBeInTheDocument();
    expect(within(b).getByText("État officiel").nextElementSibling).toHaveTextContent("Bon");
    expect(within(b).getByText(/L'état officiel ne change qu'à la validation/)).toBeInTheDocument();
  });

  it("en ligne : le dernier relevé et le constat connus du serveur sont montrés ; l'état officiel n'est pas remplacé", async () => {
    poserPack();
    h.dernierReleve = {
      dernierReleve: { nature: "OBSERVATION", id: "r1", constateLe: "2026-11-03T08:12:00.000Z", validation: "A_VALIDER" },
      constats: { etat: { valeurConstatee: "MAUVAIS" }, revetement: null },
    };
    await rendre();
    await position(9.50002, -13.505);
    const b = bandeau();
    expect(await within(b).findByText(/Dernier relevé connu du serveur : observation du 03\/11\/2026/)).toBeInTheDocument();
    expect(within(b).getByText(/sur le serveur :/)).toHaveTextContent("Mauvais");
    expect(within(b).getByText("État officiel").nextElementSibling).toHaveTextContent("Bon");
  });

  it("hors ligne : rien n'est demandé au serveur, et le bandeau fonctionne quand même", async () => {
    poserPack();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const { chargerDernierReleve } = await import("../../lib/terrainApi");
    vi.mocked(chargerDernierReleve).mockClear();
    await rendre();
    await position(9.50002, -13.505);
    expect(nomAffiche()).toBe("GN A · Route A");
    expect(chargerDernierReleve).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "État" })).toBeEnabled();
  });
});

describe("le long du parcours", () => {
  it("changement de tronçon : annoncé dans la zone aria-live, vibration, et la liste des tronçons parcourus garde l'heure d'entrée", async () => {
    poserPack();
    await rendre();
    // De 33 m avant la jonction de A et E à 55 m après, par pas de 11 m.
    for (let i = 0; i < 9; i += 1) await position(9.50002, -13.4903 + i * 0.0001);
    expect(nomAffiche()).toBe("GN E · Route E");
    const annonce = screen.getByText(/Changement de tronçon : vous entrez sur GN E, Route E\./);
    expect(annonce).toHaveAttribute("aria-live", "polite");
    expect(navigator.vibrate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(/Tronçons parcourus depuis l'ouverture de cet écran \(2\)/));
    const lignes = screen.getAllByRole("listitem").filter((li) => /GN (A|E), Route/.test(li.textContent ?? ""));
    expect(lignes.map((li) => li.textContent)).toEqual([expect.stringMatching(/^\d{2}:\d{2} : GN A, Route A$/), expect.stringMatching(/^\d{2}:\d{2} : GN E, Route E$/)]);
    expect(await violationsAccessibilite(document.body)).toEqual([]);
  });

  it("la première identification est annoncée sans vibration ; une oscillation du GPS à l'arrêt ne recalcule rien", async () => {
    poserPack();
    const { chargerDernierReleve } = await import("../../lib/terrainApi");
    await rendre();
    await position(9.50002, -13.505);
    expect(screen.getByText("Vous êtes sur GN A, Route A.")).toBeInTheDocument();
    expect(navigator.vibrate).not.toHaveBeenCalled();
    vi.mocked(chargerDernierReleve).mockClear();
    // 2 m plus loin, 2 s plus tard : sous le déplacement minimal de 5 m. L'abscisse affichée ne bouge pas.
    await position(9.50002, -13.50498);
    expect(screen.getByText(/À 548 m du début/)).toBeInTheDocument();
    // 11 m plus loin : recalcul.
    await position(9.50002, -13.5049);
    expect(screen.getByText(/À 559 m du début/)).toBeInTheDocument();
  });

  it("ambigu entre deux routes parallèles : l'agent choisit parmi les candidats, son choix est dit comme tel et peut être annulé", async () => {
    poserPack();
    await rendre();
    // À mi-chemin de A et de C (14,5 m et 15,6 m), précision 10 m.
    await position(9.50013, -13.505, { precision: 10 });
    expect(screen.getByText("Plusieurs tronçons sont possibles ici. Choisissez celui où vous êtes :")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "État" })).toBeDisabled();
    expect(await violationsAccessibilite(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "GN C, Route C à 16 m du tracé" }));
    const b = bandeau();
    expect(nomAffiche()).toBe("GN C · Route C");
    expect(within(b).getByText(/Tronçon choisi par vous\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "État" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Annuler mon choix" }));
    expect(screen.getByText("Plusieurs tronçons sont possibles ici. Choisissez celui où vous êtes :")).toBeInTheDocument();
  });

  it("position fournie par l'écran hôte : le bandeau n'ouvre AUCUNE veille GPS de son côté", async () => {
    poserPack();
    await rendre({ positionExterne: { lat: 9.50002, lon: -13.505, precisionM: 8, capDeg: 90, vitesseKmH: 40, tMs: horloge }, gpsExterne: "ACTIF" });
    expect(veillesOuvertes).toBe(0);
    expect(nomAffiche()).toBe("GN A · Route A");
  });

  it("signal GPS perdu après un tronçon trouvé : le tronçon reste affiché comme DERNIÈRE position, mais « État » attend le retour du signal", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    expect(screen.getByRole("button", { name: "État" })).toBeEnabled();
    // Code 2 : position indisponible (pas un refus). La veille reste ouverte, le signal peut revenir.
    await act(async () => { echec?.({ code: 2, message: "indisponible" } as GeolocationPositionError); });
    expect(veillesOuvertes).toBe(1);
    expect(screen.getByText(/Signal GPS perdu : cette position n'est plus à jour, et « État » attend le retour du signal\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "État" })).toBeDisabled();
    // Une photo peut encore porter la dernière position connue, sans tronçon affirmé.
    fireEvent.change(screen.getByLabelText("Photo"), { target: { files: [new File([new Uint8Array([1, 2])], "p.png", { type: "image/png" })] } });
    await waitFor(() => expect(h.observations).toHaveLength(1));
    expect((h.observations[0] as PendingObservation).payload.rattachement).toBeUndefined();
    expect((h.observations[0] as PendingObservation).payload.tronconId).toBeUndefined();
    // Le signal revient : tout reprend.
    await position(9.50002, -13.5048);
    expect(screen.getByRole("button", { name: "État" })).toBeEnabled();
    expect(screen.queryByText(/Signal GPS perdu/)).not.toBeInTheDocument();
  });

  it("au démontage, la veille GPS est fermée", async () => {
    poserPack();
    const r = await rendre();
    expect(veillesOuvertes).toBe(1);
    r.unmount();
    expect(veillesOuvertes).toBe(0);
  });
});

describe("saisie directe", () => {
  it("rappelle que le passager saisit, et offre quatre gros boutons", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    expect(screen.getByText(/Saisie par un passager : le conducteur ne touche jamais le téléphone en roulant\./)).toBeInTheDocument();
    const groupe = screen.getByRole("group", { name: "Saisie directe" });
    expect(within(groupe).getAllByRole("button").map((b) => b.textContent)).toEqual(["État", "Constat", "Défaut"]);
    expect(within(groupe).getByLabelText("Photo")).toBeInTheDocument();
    // Cibles tactiles : la classe de hauteur minimale (48 px) est posée sur chaque bouton.
    for (const b of within(groupe).getAllByRole("button")) expect(b.className).toMatch(/min-h-\[48px\]/);
  });

  it("État : aucune valeur présélectionnée, deux appuis ; crée le constat PUIS la proposition, avec le tronçon, la position et l'origine du rattachement", async () => {
    poserPack();
    await rendre({ missionId: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11" });
    await position(9.50002, -13.505);
    await position(9.50002, -13.5048);
    fireEvent.click(await screen.findByRole("button", { name: "État" }));
    const choix = ["Bon", "Moyen", "Mauvais", "Critique"].map((n) => screen.getByRole("button", { name: n }));
    for (const c of choix) expect(c).toHaveAttribute("aria-pressed", "false");
    const confirmer = screen.getByRole("button", { name: "Choisissez un état" });
    expect(confirmer).toBeDisabled();
    expect(await violationsAccessibilite(document.body)).toEqual([]);

    fireEvent.click(choix[2]);
    expect(h.observations).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer « Mauvais » pour GN A" }));
    await waitFor(() => expect(h.propositions).toHaveLength(1));

    const obs = h.observations[0] as PendingObservation;
    expect(obs.ownerUserId).toBe("agent-1");
    expect(obs.payload).toMatchObject({
      type: "CHAUSSEE", tronconId: "A", lat: 9.50002, lon: -13.5048, precisionM: 8, missionId: "8f14e45f-ceea-467f-a8f1-7f0d3a2b9c11",
      rattachement: { origine: "LOCAL_PROVISOIRE", tronconId: "A", capDeg: 90, tronconPrecedentId: "A", pack: { version: 1, empreinte: "e1" } },
    });
    // Aucune gravité n'est déduite de l'état constaté.
    expect(obs.payload.gravite).toBeUndefined();
    expect(obs.payload.description).toMatch(/^Constat d'état en direct : Mauvais \(GN A, à 570 m du début du tronçon\)$/);
    expect(obs.payload.rattachement?.abscisseM).toBeCloseTo(570.3, 0);
    expect(obs.payload.rattachement?.vitesseKmH).toBeCloseTo(39.6, 1);

    const prop = h.propositions[0] as PendingMiseAJour;
    expect(prop.payload).toEqual({
      cible: { type: "TRONCON", id: "A" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: obs.localId },
      commentaire: "Constat en direct depuis le bandeau « Vous êtes sur »",
    });
    // Idempotence : deux identifiants distincts, générés une fois, au format attendu par le serveur.
    expect(prop.localId).not.toBe(obs.localId);
    for (const id of [obs.localId, prop.localId]) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    // Un seul envoi, après les deux écritures.
    expect(h.synchronisations).toBe(1);
    expect(await screen.findByText(/État « Mauvais » constaté sur GN A : conservé sur ce téléphone.*C'est une proposition : un responsable la valide, l'état officiel ne change pas avant\./)).toBeInTheDocument();
    // Et le bandeau montre aussitôt le constat, à part de l'état officiel.
    expect(await within(bandeau()).findByText(/sur cet appareil :/)).toHaveTextContent("Mauvais");
    expect(within(bandeau()).getByText("État officiel").nextElementSibling).toHaveTextContent("Bon");
  });

  it("État sur un tronçon CHOISI par l'agent : l'origine du rattachement le dit", async () => {
    poserPack();
    await rendre();
    await position(9.50013, -13.505, { precision: 10 });
    fireEvent.click(screen.getByRole("button", { name: /GN A, Route A/ }));
    fireEvent.click(await screen.findByRole("button", { name: "État" }));
    fireEvent.click(screen.getByRole("button", { name: "Critique" }));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer « Critique » pour GN A" }));
    await waitFor(() => expect(h.propositions).toHaveLength(1));
    expect((h.observations[0] as PendingObservation).payload.rattachement).toMatchObject({ origine: "CHOISI_PAR_L_AGENT", tronconId: "A" });
  });

  it("« Annuler » n'enregistre rien", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    fireEvent.click(await screen.findByRole("button", { name: "État" }));
    fireEvent.click(screen.getByRole("button", { name: "Bon" }));
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(h.observations).toHaveLength(0);
    expect(h.propositions).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /Enregistrer «/ })).not.toBeInTheDocument();
  });

  it("session verrouillée : rien n'est annoncé enregistré, le geste à faire est dit et reste à l'écran", async () => {
    poserPack();
    h.echecObservation = new ErreurStockageLocal("COFFRE_VERROUILLE");
    await rendre();
    await position(9.50002, -13.505);
    fireEvent.click(await screen.findByRole("button", { name: "État" }));
    fireEvent.click(screen.getByRole("button", { name: "Moyen" }));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer « Moyen » pour GN A" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Déverrouillez avec votre PIN pour enregistrer.");
    expect(h.propositions).toHaveLength(0);
    expect(screen.queryByText(/conservé sur ce téléphone/)).not.toBeInTheDocument();
  });

  it("Photo : une observation qui porte la photo, le tronçon, la position et l'origine", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    const fichier = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "nid.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Photo"), { target: { files: [fichier] } });
    await waitFor(() => expect(h.observations).toHaveLength(1));
    const obs = h.observations[0] as PendingObservation;
    expect(obs.payload).toMatchObject({ type: "AUTRE", tronconId: "A", lat: 9.50002, lon: -13.505, rattachement: { origine: "LOCAL_PROVISOIRE", tronconId: "A" } });
    expect(obs.photos).toHaveLength(1);
    expect(obs.photos?.[0]).toMatchObject({ name: "nid.jpg", lat: 9.50002, lon: -13.505, precisionM: 8 });
    expect(h.propositions).toHaveLength(0);
    expect(await screen.findByText(/Photo conservée sur ce téléphone, rattachée à GN A\./)).toBeInTheDocument();
  });

  it("Photo d'un format refusé : dite tout de suite, rien n'est enregistré", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    fireEvent.change(screen.getByLabelText("Photo"), { target: { files: [new File(["x"], "note.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText(/seuls les formats JPG, PNG et WebP sont acceptés/)).toBeInTheDocument();
    expect(h.observations).toHaveLength(0);
  });

  it("hors réseau routier : Photo enregistre la POSITION SEULE, sans tronçon ni rattachement inventés", async () => {
    poserPack();
    await rendre();
    await position(9.502, -13.505);
    expect(screen.getByText(/Aucun tronçon n'est désigné : « État » est indisponible/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Photo"), { target: { files: [new File([new Uint8Array([1, 2])], "p.png", { type: "image/png" })] } });
    await waitFor(() => expect(h.observations).toHaveLength(1));
    const obs = h.observations[0] as PendingObservation;
    expect(obs.payload).toMatchObject({ type: "AUTRE", lat: 9.502, lon: -13.505 });
    expect(obs.payload.tronconId).toBeUndefined();
    expect(obs.payload.rattachement).toBeUndefined();
    expect(obs.payload.description).toBe("Photo prise en direct, hors de tout tronçon identifié");
  });

  it("Constat : l'observation rapide existante, rattachée au tronçon désigné", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    fireEvent.click(await screen.findByRole("button", { name: "Constat" }));
    expect(screen.getByText(/Rattachée à GN A \(provisoire : le serveur confirme à l'envoi\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Assainissement" }));
    fireEvent.click(screen.getByRole("button", { name: "Forte" }));
    await waitFor(() => expect(h.observations).toHaveLength(1));
    expect((h.observations[0] as PendingObservation).payload).toMatchObject({
      type: "ASSAINISSEMENT", gravite: "FORTE", tronconId: "A", lat: 9.50002, lon: -13.505, description: "Constat en direct",
      rattachement: { origine: "LOCAL_PROVISOIRE", tronconId: "A" },
    });
  });

  it("Défaut : ouvre l'écran des défauts, pré-rempli par l'état de navigation ; rien du tronçon ni de la position dans l'URL", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    fireEvent.click(await screen.findByRole("button", { name: "Défaut" }));
    const d = screen.getByTestId("destination");
    expect(d.textContent).toMatch(/^\/inspections\/terrain\/defauts /);
    const etat = JSON.parse((d.textContent ?? "").replace(/^\S+ /, ""));
    expect(etat[CLE_PRE_REMPLISSAGE_DEFAUT]).toEqual({ tronconId: "A", tronconLibelle: "GN A Route A", lat: 9.50002, lon: -13.505, precisionM: 8 });
  });

  it("les boutons que l'écran hôte porte déjà ne sont pas répétés", async () => {
    poserPack();
    await rendre({ sansConstat: true, sansDefaut: true });
    await position(9.50002, -13.505);
    expect(within(screen.getByRole("group", { name: "Saisie directe" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["État"]);
  });
});

describe("le serveur fait foi", () => {
  it("un écart de rattachement rendu par la synchronisation est montré, et l'agent peut l'acquitter", async () => {
    poserPack();
    await rendre();
    await position(9.50002, -13.505);
    act(() => { noterArbitrage({ localId: "obs-1", tronconLocalId: "A", observeA: "2026-11-30T09:02:00.000Z" }, { decision: "SERVEUR", tronconId: "C", ecart: true }); });
    const alerte = screen.getByRole("alert");
    expect(alerte).toHaveTextContent("Le serveur n'a pas retenu le tronçon de 1 saisie(s)");
    expect(alerte).toHaveTextContent("rattaché par le serveur à un autre tronçon que celui affiché ici");
    expect(await violationsAccessibilite(document.body)).toEqual([]);
    act(() => { noterArbitrage({ localId: "obs-2", tronconLocalId: "A", observeA: "2026-11-30T09:03:00.000Z" }, { decision: "NON_RATTACHE", tronconId: null, ecart: true }); });
    expect(screen.getByRole("alert")).toHaveTextContent("enregistré sans tronçon");
    // Sans écart, rien n'est noté.
    act(() => { noterArbitrage({ localId: "obs-3", tronconLocalId: "A", observeA: "2026-11-30T09:04:00.000Z" }, { decision: "SERVEUR", tronconId: "A", ecart: false }); });
    expect(screen.getByRole("alert")).toHaveTextContent("2 saisie(s)");
    fireEvent.click(screen.getByRole("button", { name: "J'ai lu" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
