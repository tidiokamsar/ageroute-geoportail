import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { constat, elementSuperposition } from "../../components/terrain/terrain.testutil";
import { SYMBOLES } from "../../features/geoportail/map/symbology";
import { COULEUR_CONSTATE } from "./symbolesReleves";
import type { OuvrageGeoPoint, TronconGeoFeature } from "./types";

/**
 * La superposition « constaté » : ce que ces tests défendent.
 *
 *   - la marque ne repose pas sur la couleur seule : liseré LARGE sous le trait, pastille « Constaté, non validé » (texte), anneau piqué pour un ouvrage ;
 *   - elle est visible que l'on affiche l'état officiel ou l'état constaté ;
 *   - l'interrupteur « à la place de l'état officiel » pose un trait de la couleur ET du motif de l'état constaté ; sans lui, le trait reste invisible ;
 *   - l'infobulle dit les DEUX valeurs : « État officiel : X ; constaté le jj/mm par NOM : Y (non validé) » ;
 *   - un élément que la carte ne porte pas est compté, jamais ignoré en silence.
 */

const h = vi.hoisted(() => ({
  lignes: [] as { cle: string; positions: [number, number][]; options: Record<string, unknown>; interactive?: boolean; click?: () => void }[],
  marqueurs: [] as { title: string; alt: string; keyboard: boolean; click: () => void }[],
  cercles: [] as { center: [number, number]; options: Record<string, unknown> }[],
  panes: [] as { name: string; zIndex: unknown }[],
}));

vi.mock("react-leaflet", () => ({
  Pane: ({ name, style, children }: { name: string; style: { zIndex: unknown }; children: React.ReactNode }) => { h.panes.push({ name, zIndex: style.zIndex }); return <div data-pane={name}>{children}</div>; },
  Polyline: ({ positions, pathOptions, interactive, eventHandlers, children }: { positions: [number, number][]; pathOptions: Record<string, unknown>; interactive?: boolean; eventHandlers?: { click: () => void }; children?: React.ReactNode }) => {
    h.lignes.push({ cle: "", positions, options: pathOptions, interactive, click: eventHandlers?.click });
    return <div data-testid="ligne">{children}</div>;
  },
  CircleMarker: ({ center, pathOptions, children }: { center: [number, number]; pathOptions: Record<string, unknown>; children?: React.ReactNode }) => { h.cercles.push({ center, options: pathOptions }); return <div data-testid="anneau">{children}</div>; },
  Marker: ({ title, alt, keyboard, eventHandlers, children }: { title: string; alt: string; keyboard: boolean; eventHandlers: { click: () => void }; children?: React.ReactNode }) => {
    h.marqueurs.push({ title, alt, keyboard, click: eventHandlers.click });
    return <div data-testid="pastille">{children}</div>;
  },
  Tooltip: ({ children }: { children: React.ReactNode }) => <span data-testid="infobulle">{children}</span>,
}));

import { SuperpositionConstateLayer, elementsAffichables } from "./SuperpositionConstateLayer";

const TRONCON = { id: "t-1", code: "GN N0001", nom: "RN1", etat: "BON", geometry: JSON.stringify({ type: "LineString", coordinates: [[-13.7, 9.5], [-13.65, 9.55], [-13.6, 9.6]] }) } as unknown as TronconGeoFeature;
const OUVRAGE = { id: "o-1", nom: "Pont exemple", type: "PONT", etat: "MOYEN", lat: 9.52, lon: -13.66 } as unknown as OuvrageGeoPoint;
const EL_TRONCON = elementSuperposition();
const EL_OUVRAGE = elementSuperposition({
  entite: "OUVRAGE", id: "o-1", code: null, nom: "Pont exemple", etatOfficiel: "MOYEN", etatConstate: "CRITIQUE",
  champs: { etat: constat({ valeurOfficielle: "MOYEN", valeurConstatee: "CRITIQUE" }) },
});

function monter(substituer: boolean, elements = [EL_TRONCON, EL_OUVRAGE]) {
  const onT = vi.fn(); const onO = vi.fn();
  render(
    <SuperpositionConstateLayer
      elements={elements} troncons={new Map([["t-1", TRONCON]])} ouvrages={new Map([["o-1", OUVRAGE]])}
      substituer={substituer} onSelectTroncon={onT} onSelectOuvrage={onO}
    />,
  );
  return { onT, onO };
}

beforeEach(() => { h.lignes.length = 0; h.marqueurs.length = 0; h.cercles.length = 0; h.panes.length = 0; });

describe("Rapprochement avec les couches de référence", () => {
  it("un tronçon se dessine avec son tracé, un ouvrage avec sa position ; ce que la carte ne porte pas est compté", () => {
    const orphelin = elementSuperposition({ id: "t-voirie" });
    const a = elementsAffichables([EL_TRONCON, EL_OUVRAGE, orphelin, elementSuperposition({ entite: "OUVRAGE", id: "o-inconnu" })], new Map([["t-1", TRONCON]]), new Map([["o-1", OUVRAGE]]));
    expect(a.troncons.map((t) => t.element.id)).toEqual(["t-1"]);
    expect(a.ouvrages.map((o) => o.element.id)).toEqual(["o-1"]);
    expect(a.horsCarte).toBe(2);
  });
  it("un tracé illisible ou dégénéré compte comme absent de la carte", () => {
    const casse = { ...TRONCON, geometry: "{pas json" } as TronconGeoFeature;
    expect(elementsAffichables([EL_TRONCON], new Map([["t-1", casse]]), new Map()).horsCarte).toBe(1);
  });
});

describe("La marque, quel que soit l'interrupteur", () => {
  it.each([true, false])("interrupteur %s : liseré violet LARGE sous le trait, dans un volet sous les tracés, non interactif", (substituer) => {
    monter(substituer);
    expect(h.panes).toContainEqual({ name: "constate-lisere", zIndex: 390 });
    const lisere = h.lignes.find((l) => l.interactive === false)!;
    expect(lisere.options).toMatchObject({ color: COULEUR_CONSTATE, weight: 12 });
    expect(lisere.positions).toHaveLength(3);
  });
  it.each([true, false])("interrupteur %s : une pastille « Constaté, non validé » au clavier sur le tronçon ET sur l'ouvrage, nommée par la valeur constatée", (substituer) => {
    monter(substituer);
    expect(h.marqueurs).toHaveLength(2);
    for (const m of h.marqueurs) {
      expect(m.keyboard).toBe(true);
      expect(m.alt).toContain("Constaté, non validé");
      expect(m.title).toContain("(non validé)");
    }
    expect(h.marqueurs[0].title).toContain("État officiel : Bon ; constaté le 03/11 par Agent Exemple : Mauvais");
    expect(h.marqueurs[1].title).toContain("État officiel : Moyen ; constaté le 03/11 par Agent Exemple : Critique");
  });
  it("un ouvrage porte un anneau piqué violet (une forme, pas seulement une couleur)", () => {
    monter(false);
    expect(h.cercles).toHaveLength(1);
    expect(h.cercles[0].options).toMatchObject({ color: COULEUR_CONSTATE, dashArray: "5 4" });
    expect(h.cercles[0].center).toEqual([9.52, -13.66]);
  });
});

describe("Ordre d'empilement", () => {
  it("le trait constaté et l'anneau ont leur volet AU-DESSUS de la couche réseau (400) et sous les marqueurs (600)", () => {
    const { container } = render(
      <SuperpositionConstateLayer elements={[EL_TRONCON, EL_OUVRAGE]} troncons={new Map([["t-1", TRONCON]])} ouvrages={new Map([["o-1", OUVRAGE]])} substituer onSelectTroncon={vi.fn()} onSelectOuvrage={vi.fn()} />,
    );
    expect(h.panes).toContainEqual({ name: "constate-trait", zIndex: 450 });
    const volet = container.querySelector('[data-pane="constate-trait"]')!;
    expect(volet.querySelectorAll('[data-testid="ligne"]')).toHaveLength(1);
    expect(volet.querySelectorAll('[data-testid="anneau"]')).toHaveLength(1);
  });
});

describe("L'interrupteur « état constaté à la place de l'état officiel »", () => {
  it("actif : un trait de la couleur ET du motif de l'état constaté est posé par-dessus le trait officiel", () => {
    monter(true);
    const trait = h.lignes.find((l) => l.interactive !== false)!;
    expect(trait.options).toMatchObject({ color: SYMBOLES.MAUVAIS.trait, dashArray: SYMBOLES.MAUVAIS.tirets, opacity: 1 });
  });
  it("inactif : un trait invisible ne porte que le survol et le clic ; la couleur officielle reste celle de la couche réseau", () => {
    monter(false);
    const trait = h.lignes.find((l) => l.interactive !== false)!;
    expect(trait.options).toMatchObject({ opacity: 0 });
    expect(trait.options.color).not.toBe(SYMBOLES.MAUVAIS.trait);
  });
  it("actif mais seul le revêtement est proposé (état constaté nul) : aucun trait de substitution", () => {
    const seulRevetement = elementSuperposition({ etatConstate: null, champs: { etat: null, revetement: constat({ champ: "revetement", valeurOfficielle: "BITUME", valeurConstatee: "LATERITE" }) } });
    monter(true, [seulRevetement]);
    expect(h.lignes.find((l) => l.interactive !== false)!.options).toMatchObject({ opacity: 0 });
  });
});

describe("Survol et clic", () => {
  it("l'infobulle dit l'état officiel, le constaté, la date, l'auteur et « non validé »", () => {
    monter(true);
    expect(screen.getAllByTestId("infobulle")[0]).toHaveTextContent("État officiel : Bon ; constaté le 03/11 par Agent Exemple : Mauvais (non validé)");
  });
  it("un clic sur le tracé, la pastille ou l'anneau ouvre l'élément correspondant", () => {
    const { onT, onO } = monter(true);
    h.lignes.find((l) => l.interactive !== false)!.click!();
    h.marqueurs[0].click();
    expect(onT).toHaveBeenCalledTimes(2);
    expect(onT).toHaveBeenCalledWith(TRONCON);
    h.marqueurs[1].click();
    expect(onO).toHaveBeenCalledWith(OUVRAGE);
  });
});
