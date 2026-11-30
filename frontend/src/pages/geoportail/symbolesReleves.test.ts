import { describe, expect, it } from "vitest";
import { COULEUR_CONSTATE, FORME_NATURE, LETTRE_NATURE, htmlEpingle, htmlPastilleConstate, iconeEpingle, lignesDeTrace, sourceDeNature, titreEpingle } from "./symbolesReleves";
import { epingle } from "../../components/terrain/terrain.testutil";

/**
 * Symboles des relevés : la NATURE se lit à la forme et à la lettre, « à valider » au contour piqué, les photos au chiffre ;
 * une trace n'est jamais reliée à travers un trou.
 */

describe("Épingle : l'information ne passe pas par la couleur seule", () => {
  it("une forme et une lettre par nature : rond O, losange D, carré I", () => {
    expect(FORME_NATURE).toMatchObject({ OBSERVATION: "rond", DEFAUT: "losange", INSPECTION: "carre" });
    expect(LETTRE_NATURE).toMatchObject({ OBSERVATION: "O", DEFAUT: "D", INSPECTION: "I" });
    expect(htmlEpingle({ nature: "DEFAUT", validation: "VALIDE", nbPhotos: 0 })).toContain('data-forme="losange"');
    expect(htmlEpingle({ nature: "INSPECTION", validation: "VALIDE", nbPhotos: 0 })).toContain('data-forme="carre"');
    expect(htmlEpingle({ nature: "OBSERVATION", validation: "VALIDE", nbPhotos: 0 })).toContain(">O</span>");
  });
  it("à valider : contour piqué et pastille ; validé : contour plein, pas de pastille", () => {
    const aValider = htmlEpingle({ nature: "OBSERVATION", validation: "A_VALIDER", nbPhotos: 0 });
    expect(aValider).toContain("dashed");
    expect(aValider).toContain('data-chip="a-valider"');
    const valide = htmlEpingle({ nature: "OBSERVATION", validation: "VALIDE", nbPhotos: 0 });
    expect(valide).not.toContain("dashed");
    expect(valide).not.toContain('data-chip="a-valider"');
  });
  it("le nombre de photos est écrit (9+ au-delà) et absent sans photo", () => {
    expect(htmlEpingle({ nature: "OBSERVATION", validation: null, nbPhotos: 3 })).toMatch(/data-chip="photos"[^>]*>3</);
    expect(htmlEpingle({ nature: "OBSERVATION", validation: null, nbPhotos: 12 })).toContain(">9+<");
    expect(htmlEpingle({ nature: "OBSERVATION", validation: null, nbPhotos: 0 })).not.toContain('data-chip="photos"');
  });
  it("l'icône est partagée par combinaison (pas d'icône neuve à chaque rendu) et la sélection est plus grande", () => {
    const e = epingle();
    expect(iconeEpingle(e)).toBe(iconeEpingle({ ...e }));
    expect(iconeEpingle(e, true)).not.toBe(iconeEpingle(e));
  });
  it("le titre accessible dit nature, date, statut, photos et auteur", () => {
    const t = titreEpingle(epingle());
    expect(t).toContain("Observation");
    expect(t).toContain("à valider");
    expect(t).toContain("par Agent Exemple");
  });
  it("la pastille constaté dit « Constaté, non validé » en texte, avec un contour piqué violet", () => {
    const h = htmlPastilleConstate();
    expect(h).toContain("Constaté, non validé");
    expect(h).toContain("dashed");
    expect(h).toContain(COULEUR_CONSTATE);
  });
  it("la source d'un relevé se déduit de sa nature", () => {
    expect(sourceDeNature("OBSERVATION")).toBe("OBSERVATION_TERRAIN");
    expect(sourceDeNature("DEFAUT")).toBe("DEFAUT_TERRAIN");
    expect(sourceDeNature("INSPECTION")).toBe("INSPECTION");
  });
});

describe("Traces de roulage : un trou n'est jamais relié", () => {
  const trace = (geometrie: unknown) => ({ geometrie: geometrie as never });
  it("un MultiLineString donne UNE ligne par tronçon continu, en [lat, lon]", () => {
    const l = lignesDeTrace(trace({ type: "MultiLineString", coordinates: [[[-13.7, 9.5], [-13.69, 9.5]], [[-13.5, 9.6], [-13.49, 9.61], [-13.48, 9.62]]] }));
    expect(l).toHaveLength(2);
    expect(l[0]).toEqual([[9.5, -13.7], [9.5, -13.69]]);
    expect(l[1]).toHaveLength(3);
  });
  it("un LineString donne une ligne ; une ligne de moins de deux points ou une coordonnée invalide est ignorée", () => {
    expect(lignesDeTrace(trace({ type: "LineString", coordinates: [[-13.7, 9.5], [-13.6, 9.6]] }))).toHaveLength(1);
    expect(lignesDeTrace(trace({ type: "MultiLineString", coordinates: [[[-13.7, 9.5]], [[-13.7, 9.5], ["x", 1], [-13.6, 9.6]]] }))).toEqual([[[9.5, -13.7], [9.6, -13.6]]]);
  });
  it("une géométrie absente ou mal formée ne casse rien", () => {
    expect(lignesDeTrace(trace(null))).toEqual([]);
    expect(lignesDeTrace(trace({ type: "MultiLineString", coordinates: "x" }))).toEqual([]);
  });
});
