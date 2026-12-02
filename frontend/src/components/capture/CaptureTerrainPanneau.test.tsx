import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { deplacer } from "../../roulage/geodesie";

/**
 * Panneau « Capture sur le téléphone » (lot G2). Les accès au navigateur (caméra, capteur, micro) sont simulés ; l'alerte d'ouvrage
 * passe par le VRAI noyau. Ce que ces tests défendent :
 *   - D-C1-6 (01/12/2026) : un LECTEUR capture comme un INSPECTEUR (photos automatiques, note vocale, geste de constat) ; un rôle hors de la
 *     liste n'a ni photos, ni note, ni geste, mais garde les secousses et l'alerte d'ouvrage ;
 *   - l'alerte d'ouvrage montre l'état OFFICIEL du pack et sa date, et le dit ; jamais une autre valeur ;
 *   - le constat d'ouvrage est une observation OUVRAGE liée à l'ouvrage, avec la gravité CHOISIE (rien n'est déduit) ;
 *   - les secousses se présentent comme indicatives, jamais comme un IRI ni un état.
 */
const h = vi.hoisted(() => ({ enregistrees: [] as Array<Record<string, unknown>> }));
vi.mock("../../hooks/useCaptureTerrain", () => ({
  usePhotosAuto: () => ({ camera: "INACTIVE", suspension: null, photosSession: 0, ecartees: 0, lot: null, plafond: { ok: true }, file: null, erreur: null, flux: null, attacherVideo: () => undefined, prendreMaintenant: () => undefined, reessayer: () => undefined }),
  useSecousses: () => ({ capteur: "INACTIF", sections: [], activer: async () => undefined, desactiver: () => undefined }),
  useNoteVocale: () => ({ etat: "PRET", dureeMs: 0, demarrer: async () => undefined, arreter: async () => null, annuler: () => undefined, arretAuto: false }),
}));
vi.mock("../../lib/observationsTerrain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/observationsTerrain")>()),
  enregistrerObservation: vi.fn(async (saisie: Record<string, unknown>) => { h.enregistrees.push(saisie); return { ok: true, observation: {} }; }),
}));
vi.mock("../../lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { CaptureTerrainPanneau } from "./CaptureTerrainPanneau";

const ORIGINE = { lat: 9.6, lon: -13.6 };
const pont = (() => { const c = deplacer(ORIGINE, 1000, 0); return { id: "pont-1", nom: "Pont de la Sonfonia", type: "PONT", etat: "MOYEN", tronconId: null, lat: c.lat, lon: c.lon }; })();
const position = (estM: number, tMs: number) => { const c = deplacer(ORIGINE, estM, 0); return { lat: c.lat, lon: c.lon, precisionM: 8, capDeg: 90, vitesseKmH: 40, tMs }; };

function monter(role: string, estM = 0, tMs = 1) {
  const props = {
    userId: "u1", role, sessionEnCours: true, sessionId: "s-1", missionId: null, tronconId: null, tronconCode: null, rattachement: null,
    ouvrages: [pont], packLe: "2026-11-30T08:00:00.000Z",
  };
  const r = render(<CaptureTerrainPanneau {...props} position={position(estM, tMs)} />);
  const avancer = (x: number, t: number) => r.rerender(<CaptureTerrainPanneau {...props} position={position(x, t)} />);
  return { ...r, avancer };
}

beforeEach(() => { h.enregistrees = []; });

describe("droits", () => {
  it("D-C1-6 : un LECTEUR a les photos automatiques et la note vocale", () => {
    monter("LECTEUR");
    expect(screen.queryByText(/Votre rôle ne permet pas la capture/)).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Prendre une photo tous les/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Enregistrer une note vocale/ })).toBeEnabled();
  });

  it("rôle hors de la liste : photos automatiques et note vocale désactivées, et l'écran dit pourquoi ; secousses disponibles", () => {
    monter("VISITEUR");
    expect(screen.getByText(/Votre rôle ne permet pas la capture/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Prendre une photo tous les/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Enregistrer une note vocale/ })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Mesurer les secousses/ })).toBeEnabled();
  });

  it("INSPECTEUR : tout est proposé", () => {
    monter("INSPECTEUR");
    expect(screen.queryByText(/Votre rôle ne permet pas la capture/)).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Prendre une photo tous les/ })).toBeEnabled();
  });
});

describe("ouvrage à l'approche", () => {
  it("l'alerte montre l'état OFFICIEL du pack et sa date ; le constat est une observation OUVRAGE liée à l'ouvrage, gravité choisie", async () => {
    const { avancer } = monter("INSPECTEUR", 600, 1000);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    avancer(720, 2000);
    const alerte = await screen.findByRole("alert");
    expect(alerte).toHaveTextContent(/Ouvrage à 280 m : Pont de la Sonfonia/);
    expect(alerte).toHaveTextContent(/état officiel : Moyen/);
    expect(alerte).toHaveTextContent(/30\/11\/2026, date du pack/);
    expect(alerte).toHaveTextContent(/Ce n'est pas un constat récent/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Forte" })); });
    expect(h.enregistrees).toHaveLength(1);
    expect(h.enregistrees[0]).toMatchObject({ type: "OUVRAGE", gravite: "FORTE", ouvrageId: "pont-1" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("D-C1-6 : un LECTEUR a le geste de constat d'ouvrage", async () => {
    const { avancer } = monter("LECTEUR", 600, 1000);
    avancer(720, 2000);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Pont de la Sonfonia/);
    expect(screen.getByRole("button", { name: "Forte" })).toBeInTheDocument();
  });

  it("rôle hors de la liste : l'alerte s'affiche, sans geste de constat ; « Plus tard » la ferme", async () => {
    const { avancer } = monter("VISITEUR", 600, 1000);
    avancer(720, 2000);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Pont de la Sonfonia/);
    expect(screen.queryByRole("button", { name: "Forte" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Plus tard/ }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("une alerte n'est pas répétée tant que l'agent ne s'est pas éloigné de plus de 600 m", async () => {
    const { avancer } = monter("LECTEUR", 600, 1000);
    avancer(720, 2000);
    fireEvent.click(await screen.findByRole("button", { name: /Plus tard/ }));
    avancer(800, 3000);
    avancer(900, 4000);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("secousses", () => {
  it("présentées comme indicatives : ni IRI, ni état de la route, rien d'envoyé", () => {
    monter("INSPECTEUR");
    expect(screen.getByText(/Ce n'est ni un IRI ni un état de la route/)).toBeInTheDocument();
    expect(screen.getByText(/Rien n'est envoyé au serveur/)).toBeInTheDocument();
  });
});
