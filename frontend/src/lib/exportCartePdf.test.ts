import { describe, expect, it } from "vitest";
import {
  EMPRISE_GUINEE, KM_PAR_DEGRE, metresParPixel, composerPage, creerProjection, echelleGraphique, empriseDepuisVue, legendeSituations, nomFichierCarte,
  rendrePdf, resoudreCarte, type EntreePage,
} from "./exportCartePdf";
import type { SectionReseau } from "./reseauNational";

/**
 * Fonctions pures de la carte PDF : projection, echelle graphique, legende limitee aux situations presentes, resolution du mode et
 * du modele ; et un essai de bout en bout du rendu jsPDF (le seul endroit ou le vrai `rendrePdf` tourne).
 */

const section = (id: string, situation: SectionReseau["situation"], coords: number[][][] | null): SectionReseau => ({
  id, route: "RN1", rang: 1, origine: "A", extremite: "B", revetementSource: "RB", distanceKm: 10, mention: null, situation, situationMotif: null,
  correspondance: "EXACTE", confiance: 1, longueurTronconsKm: 10, criteres: {}, ligneSource: 2, tronconIds: [], regions: [], source: "x",
  dateReference: "2026-12-14", geometrie: coords ? { type: "MultiLineString", coordinates: coords } : null,
});

describe("Projection", () => {
  const cadre = { x: 10, y: 20, largeur: 200, hauteur: 100 };
  const e = { ouest: -14, sud: 9, est: -12, nord: 11 };
  const proj = creerProjection(e, cadre);

  it("le centre de l'emprise tombe au centre du cadre ; le nord est en haut", () => {
    const [x, y] = proj.projeter([-13, 10]);
    expect(x).toBeCloseTo(110, 6);
    expect(y).toBeCloseTo(70, 6);
    expect(proj.projeter([-13, 10.5])[1]).toBeLessThan(y);
    expect(proj.projeter([-12.5, 10])[0]).toBeGreaterThan(x);
  });

  it("l'emprise est inscrite sans déformation : la hauteur limite ici, la largeur visible est élargie", () => {
    const [, yHaut] = proj.projeter([-13, 11]);
    const [, yBas] = proj.projeter([-13, 9]);
    expect(yBas - yHaut).toBeCloseTo(100, 6);
    expect(proj.visible.sud).toBeCloseTo(9, 6);
    expect(proj.visible.nord).toBeCloseTo(11, 6);
    expect(proj.visible.est - proj.visible.ouest).toBeGreaterThan(2);
  });

  it("mmParKm : 1 degré de latitude vaut KM_PAR_DEGRE kilomètres", () => {
    expect(proj.mmParKm * KM_PAR_DEGRE).toBeCloseTo(50, 6); // 100 mm pour 2 degres
  });

  it("une vue Leaflet donne une emprise centrée sur son centre, plus large à petit zoom", () => {
    const v9 = empriseDepuisVue([9.5, -13.7], 9, 800, 600);
    const v12 = empriseDepuisVue([9.5, -13.7], 12, 800, 600);
    expect((v9.ouest + v9.est) / 2).toBeCloseTo(-13.7, 6);
    expect(v9.est - v9.ouest).toBeCloseTo(8 * (v12.est - v12.ouest), 6);
    expect(v9.nord).toBeGreaterThan(9.5);
    expect(v9.sud).toBeLessThan(9.5);
  });
});

describe("Échelle graphique", () => {
  it.each([
    [1, 60, 50],
    [0.5, 60, 100],
    [0.2, 60, 200],
    [0.02, 60, 2000],
    [3, 60, 20],
  ])("à %s mm/km dans %s mm : %s km (1, 2 ou 5 fois une puissance de dix)", (mmParKm, max, km) => {
    const ech = echelleGraphique(mmParKm, max);
    expect(ech.km).toBe(km);
    expect(ech.longueurMm).toBeLessThanOrEqual(max + 1e-9);
    expect(ech.longueurMm).toBeCloseTo(km * mmParKm, 9);
  });

  it("les graduations vont de 0 à la longueur, en parts égales", () => {
    expect(echelleGraphique(1, 60).graduations).toEqual([0, 10, 20, 30, 40, 50]);
    expect(echelleGraphique(0.5, 60).graduations).toEqual([0, 25, 50, 75, 100]);
  });
});

describe("Légende", () => {
  it("seulement les situations présentes, dans l'ordre de la charte, avec leur nombre", () => {
    const l = legendeSituations([section("a", "EN_PROJET", null), section("b", "CONSTRUCTION_EN_COURS", null), section("c", "EN_PROJET", null)]);
    expect(l.map((e) => [e.situation, e.sections])).toEqual([["CONSTRUCTION_EN_COURS", 1], ["EN_PROJET", 2]]);
    expect(l[0].libelle).toBe("Construction en cours");
  });

  it("les tirets de « à vérifier » passent en millimètres ; aucune section, aucune entrée", () => {
    expect(legendeSituations([section("a", "A_VERIFIER", null)])[0].tirets).toEqual([0.6, 1.2]);
    expect(legendeSituations([])).toEqual([]);
  });

  it("la page n'inscrit à la légende que les situations des sections dessinées", () => {
    const plan = composerPage(entree([section("a", "RECONSTRUCTION_EN_COURS", [[[-13.7, 9.5], [-13.5, 9.6]]])]));
    expect(plan.legende.map((e) => e.situation)).toEqual(["RECONSTRUCTION_EN_COURS"]);
  });
});

describe("Mode et modèle", () => {
  it("carte nationale : filtres de la couche, Guinée entière", () => {
    const r = resoudreCarte({ mode: "NATIONALE", filtresCourants: { route: "RN1" } });
    expect(r.filtres).toEqual({ route: "RN1" });
    expect(r.cadrage).toEqual({ type: "emprise", emprise: EMPRISE_GUINEE });
    expect(r.perimetre).toMatch(/Guinée entière.*route RN1/);
  });

  it("carte actuelle : l'emprise de la vue", () => {
    const vue = { ouest: -14, sud: 9, est: -13, nord: 10 };
    expect(resoudreCarte({ mode: "ACTUELLE", empriseVue: vue }).cadrage).toEqual({ type: "emprise", emprise: vue });
  });

  it("modèle « par région » : la région filtre et cadre sur les sections ; un modèle thématique impose sa situation", () => {
    const r = resoudreCarte({ mode: "PERSONNALISEE", cleModele: "REGION", region: { id: 3, nom: "Kindia" }, filtresCourants: { route: "RN9" } });
    expect(r.filtres).toEqual({ region: 3 });
    expect(r.cadrage).toEqual({ type: "sections" });
    expect(r.titre).toBe("Réseau routier national : région de Kindia");
    expect(resoudreCarte({ mode: "PERSONNALISEE", cleModele: "CONSTRUCTION" }).filtres).toEqual({ situation: ["CONSTRUCTION_EN_COURS"] });
  });

  it("nom de fichier sans accent ni espace", () => {
    expect(nomFichierCarte("Réseau routier national : région de Labé", new Date(2026, 11, 15))).toBe("carte-reseau-routier-national-region-de-labe-20261215.pdf");
  });
});

function entree(sections: SectionReseau[]): EntreePage {
  return {
    format: "A4_PAYSAGE", resolution: "NORMALE", titre: "Essai", sousTitre: "Sous-titre", perimetre: "Cadrage : essai.",
    dateReference: "2026-12-14", genereLe: new Date(2026, 11, 15, 9, 30), coloration: "situation", cadrage: { type: "sections" },
    sections, troncons: [{ classe: "RN", lignes: [[[-13.8, 9.4], [-13.4, 9.8]]] }], logo: null,
  };
}

describe("Rendu PDF (jsPDF réel)", () => {
  it("le plan de page produit un document PDF non vide, d'une page", () => {
    const plan = composerPage(entree([section("a", "CONSTRUCTION_EN_COURS", [[[-13.7, 9.5], [-13.5, 9.6]]]), section("b", "EN_PROJET", null)]));
    expect(plan.sectionsDessinees).toBe(1);
    expect(plan.sectionsSansGeometrie).toBe(1);
    const doc = rendrePdf(plan, { titre: "Essai", format: "A4_PAYSAGE" });
    expect(doc.getNumberOfPages()).toBe(1);
    const sortie = doc.output();
    expect(sortie.startsWith("%PDF-")).toBe(true);
    expect(sortie.length).toBeGreaterThan(1000);
  });
});

describe("carte actuelle : la carte affichee, mise en page", () => {
  const vue = {
    dataUrl: "data:image/jpeg;base64,AAAA", largeurPx: 1000, hauteurPx: 600, zoom: 7, latCentre: 10,
    legende: [
      { libelle: "Tronçon : Bon état général", couleur: "#15803d", forme: "ligne" as const },
      { libelle: "Ouvrages d'art", couleur: "#1a2942", forme: "point" as const },
    ],
    attribution: "© Esri, © OpenStreetMap",
  };
  const plan = composerPage({ ...entree([]), vueEcran: vue });
  const textes = plan.primitives.flatMap((q) => (q.t === "texte" ? [q.texte] : []));

  it("pose l'image de la carte, sans deformation, et garde titre, Nord, echelle et pagination", () => {
    const img = plan.primitives.filter((q) => q.t === "image" && q.dataUrl === vue.dataUrl);
    expect(img).toHaveLength(1);
    const i = img[0] as { l: number; h: number };
    expect(i.l / i.h).toBeCloseTo(1000 / 600, 5);
    expect(textes).toContain("N");
    expect(textes).toContain("1/1");
    expect(textes.some((t) => t.includes("Web Mercator"))).toBe(true);
  });

  it("legende des couches affichees (lignes et points), sans les entrees du fond vectoriel", () => {
    expect(textes).toContain("Tronçon : Bon état général");
    expect(textes).toContain("Ouvrages d'art");
    expect(plan.primitives.some((q) => q.t === "cercle")).toBe(true);
    expect(textes.some((t) => t.includes("(fond)"))).toBe(false);
  });

  it("cite le fond de tuiles et l'echelle suit le zoom de l'ecran", () => {
    expect(plan.pied.fond).toContain("Esri");
    const i = plan.primitives.find((q) => q.t === "image" && q.dataUrl === vue.dataUrl) as { l: number };
    const attendu = (i.l / 1000) / (metresParPixel(7, 10) / 1000);
    expect(plan.echelle.longueurMm / plan.echelle.km).toBeCloseTo(attendu, 5);
  });
});

describe("carte a la demande : contenu et region se combinent", () => {
  it("les travaux d'une region : situations de travaux, region filtree, cadrage sur ses sections", () => {
    const r = resoudreCarte({ mode: "PERSONNALISEE", cleModele: "TRAVAUX", region: { id: 4, nom: "Kankan" } });
    expect(r.filtres).toEqual({ situation: ["CONSTRUCTION_EN_COURS", "RECONSTRUCTION_EN_COURS", "MARCHE_ATTRIBUE", "EN_PROJET"], region: 4 });
    expect(r.cadrage).toEqual({ type: "sections" });
    expect(r.titre).toContain("Kankan");
  });
  it("tout le reseau, Guinee entiere : aucun filtre de situation", () => {
    const r = resoudreCarte({ mode: "PERSONNALISEE", cleModele: "GENERALE", region: null });
    expect(r.filtres.situation).toBeUndefined();
    expect(r.cadrage.type).toBe("emprise");
  });
  it("le cartouche signe AGEROUTE Guinee (source, propriete) et le SDMI en toutes lettres, sans mention de la console", () => {
    const plan = composerPage(entree([]));
    const textes = plan.primitives.flatMap((q) => (q.t === "texte" ? [q.texte] : []));
    expect(plan.pied.sources).toContain("AGEROUTE Guinée");
    expect(textes.some((t) => t.includes("Service Digital et Moyens Informatiques"))).toBe(true);
    expect(textes.some((t) => /Console BDRI|référentiel BDRI/i.test(t))).toBe(false);
  });
});

describe("cartouche du pied de page", () => {
  it("trois rubriques : source des donnees, realisation, reference ; propriete et date d'edition", () => {
    const plan = composerPage(entree([]));
    const textes = plan.primitives.flatMap((q) => (q.t === "texte" ? [q.texte] : [])).join(" ");
    for (const t of ["Source des données", "Réalisation", "Référence", "WGS 84", "propriété de l", "Édition du"]) expect(textes).toContain(t);
    expect(textes).not.toContain("Généré par");
  });
});
