import { MemoryRouter } from "react-router-dom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { MapContainer } from "react-leaflet";
import { elementSuperposition, epingle } from "../../components/terrain/terrain.testutil";
import type { OuvrageGeoPoint, TronconGeoFeature } from "./types";

/**
 * Revue F2, M3 : les épingles et les pastilles s'activent au CLAVIER (Entrée et Espace), vérifié avec le VRAI Leaflet.
 *
 * Leaflet 1.9 donne à un marqueur `tabindex` et `role="button"` mais ne produit PAS de `click` sur Entrée : un double de
 * `react-leaflet` qui vérifie seulement `keyboard: true` passe alors que la règle est cassée. Ici la carte est la vraie ; seule la
 * taille du conteneur, nulle sous jsdom, est fournie.
 */

// jsdom n'offre pas `createSVGRect` : Leaflet conclurait que le navigateur ne dessine pas en SVG et les traces (liseré, trait, anneau)
// n'auraient pas de moteur de rendu. Seule cette détection est complétée, AVANT le chargement de Leaflet ; tout le reste est réel.
vi.hoisted(() => {
  (globalThis.SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});

vi.mock("../../lib/api", () => ({
  api: { get: vi.fn(async () => ({ data: { epingles: [epingle({ lat: 9.5, lon: -13.65, vignette: null })], suivant: null, traces: [], tracesTronquees: false } })) },
}));

import { ReleveTerrainLayer } from "./ReleveTerrainLayer";
import { SuperpositionConstateLayer } from "./SuperpositionConstateLayer";

const taille = { clientWidth: 800, clientHeight: 600 };
const origines: Record<string, PropertyDescriptor | undefined> = {};
beforeAll(() => {
  for (const [nom, valeur] of Object.entries(taille)) {
    origines[nom] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, nom);
    Object.defineProperty(HTMLElement.prototype, nom, { configurable: true, get: () => valeur });
  }
});
afterAll(() => {
  for (const [nom, d] of Object.entries(origines)) {
    if (d) Object.defineProperty(HTMLElement.prototype, nom, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[nom];
  }
});

const carte = (enfants: React.ReactNode) => render(<MemoryRouter><MapContainer center={[9.5, -13.65]} zoom={12} style={{ width: 800, height: 600 }}>{enfants}</MapContainer></MemoryRouter>);
const entree = { key: "Enter", code: "Enter", keyCode: 13, which: 13 };
const espace = { key: " ", code: "Space", keyCode: 32, which: 32 };
/** Ce qu'un navigateur envoie pour une touche sur un élément focalisé : keydown, puis keypress. */
function taper(el: Element, t: typeof entree) {
  fireEvent.keyDown(el, t);
  fireEvent.keyPress(el, { ...t, charCode: t.keyCode });
  fireEvent.keyUp(el, t);
}

describe("Épingles de relevé (vrai Leaflet)", () => {
  it("l'épingle est un bouton focalisable ; Entrée l'active une seule fois, Espace aussi, le clic toujours", async () => {
    const onSelectionner = vi.fn();
    const { container } = carte(<ReleveTerrainLayer fenetreJours={30} onSelectionner={onSelectionner} />);
    const marqueur = await waitFor(() => {
      const m = container.querySelector<HTMLElement>(".leaflet-marker-icon.bdri-releve-epingle");
      expect(m).not.toBeNull();
      return m!;
    });
    expect(marqueur).toHaveAttribute("role", "button");
    expect(marqueur.tabIndex).toBe(0);
    taper(marqueur, entree);
    expect(onSelectionner).toHaveBeenCalledTimes(1);
    taper(marqueur, espace);
    expect(onSelectionner).toHaveBeenCalledTimes(2);
    fireEvent.click(marqueur);
    expect(onSelectionner).toHaveBeenCalledTimes(3);
    taper(marqueur, { key: "a", code: "KeyA", keyCode: 65, which: 65 });
    expect(onSelectionner).toHaveBeenCalledTimes(3);
  });
});

describe("Pastilles « constaté » (vrai Leaflet)", () => {
  const TRONCON = { id: "t-1", code: "GN N0001", nom: "RN1", etat: "BON", geometry: JSON.stringify({ type: "LineString", coordinates: [[-13.66, 9.5], [-13.65, 9.5], [-13.64, 9.5]] }) } as unknown as TronconGeoFeature;
  const OUVRAGE = { id: "o-1", nom: "Pont exemple", type: "PONT", etat: "MOYEN", lat: 9.51, lon: -13.65 } as unknown as OuvrageGeoPoint;

  it("celle d'un tronçon et celle d'un ouvrage s'activent à Entrée et à Espace", async () => {
    const onT = vi.fn();
    const onO = vi.fn();
    const { container } = carte(
      <SuperpositionConstateLayer
        elements={[elementSuperposition(), elementSuperposition({ entite: "OUVRAGE", id: "o-1", code: null, nom: "Pont exemple" })]}
        troncons={new Map([["t-1", TRONCON]])} ouvrages={new Map([["o-1", OUVRAGE]])} substituer onSelectTroncon={onT} onSelectOuvrage={onO}
      />,
    );
    const pastilles = await waitFor(() => {
      const p = container.querySelectorAll<HTMLElement>(".leaflet-marker-icon.bdri-pastille-constate");
      expect(p).toHaveLength(2);
      return p;
    });
    taper(pastilles[0], entree);
    expect(onT).toHaveBeenCalledTimes(1);
    taper(pastilles[0], espace);
    expect(onT).toHaveBeenCalledTimes(2);
    taper(pastilles[1], entree);
    expect(onO).toHaveBeenCalledTimes(1);
  });
});
