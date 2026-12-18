import { describe, expect, it, vi } from "vitest";
import type { Activite, OuvrageProjet, ReponseCarteProjet, SectionCarte } from "../../lib/roadprogressCarte";
import { rapportPdf } from "./ExportProjet";

const rendu = vi.hoisted(() => ({
  textes: [] as { valeur: string; y: number; page: number }[],
  cercles: [] as [number, number, number][],
}));

vi.mock("jspdf", async (original) => {
  const { jsPDF } = await original<typeof import("jspdf")>();
  return {
    jsPDF: class {
      constructor(options: ConstructorParameters<typeof jsPDF>[0]) {
        const pdf = new jsPDF(options);
        const text = pdf.text.bind(pdf);
        const cercle = pdf.circle.bind(pdf);
        pdf.text = (valeur, x, y, opts, transform) => {
          rendu.textes.push({ valeur: String(valeur), y, page: pdf.getCurrentPageInfo().pageNumber });
          return text(valeur, x, y, opts, transform);
        };
        pdf.circle = (x, y, r, style) => { rendu.cercles.push([x, y, r]); return cercle(x, y, r, style); };
        return pdf;
      }
    },
  };
});

const activite: Activite = {
  id: "act", sectionId: null, code: "TRAVAUX", libelle: "Terrassement", ordre: 0, debutLe: null, finLe: null,
  statutValidation: "VALIDE", source: "Chantiers", notes: null, auteur: null, documenteeLe: "2026-01-14",
};
const section = {
  id: "test", troncon: { id: "route", code: "RN-5", nom: "Route de visite" },
  geometrie: { type: "LineString", coordinates: [[-12.4, 10.1], [-12.38, 10.8], [-12.36, 11.2]] },
  longueurM: 120_000, debutM: 0, finM: 120_000, methodeLibelle: "Tronçon entier",
} as SectionCarte;
const projet = {
  projet: { id: "projet", intitule: "Sécurisation de la route".repeat(30), regionId: 4, statut: "EN_COURS", region: null },
  emprise: null,
  provenance: { systeme: "BDRI", inventaire: null },
  comptes: { sectionsSansGeometrie: 0, activitesDocumentees: 250 },
  tronque: { sections: false, activites: false },
  sections: [{ ...section, activites: Array.from({ length: 250 }, (_, i) => ({ ...activite, libelle: `Activité de terrassement ${i}` })) }],
  activitesHorsSection: [{ ...activite, libelle: "Signalisation autonome" }],
} as ReponseCarteProjet;
const ouvrage: OuvrageProjet = {
  id: "pont", nom: "Pont de test", type: "PONT", etat: "BON", pk: 89, code: null, tronconId: "route", tronconCode: "RN-5",
  lat: 10.8, lon: -12.38, ligne: null, repris: false, derniereInspectionDate: null, localise: true,
};

describe("rapport illustré RoadProgress", () => {
  it("pagine les fiches longues, imprime le dernier événement et place les ouvrages sur la carte", async () => {
    rendu.textes.length = 0;
    rendu.cercles.length = 0;
    const pdf = await rapportPdf(projet, [ouvrage, { ...ouvrage, id: "absent", localise: false }], []);
    expect(new TextDecoder().decode(pdf.slice(0, 8))).toMatch(/^%PDF-/);
    expect(rendu.textes.some(({ valeur, page }) => valeur.includes("terrassement 249") && page > 2)).toBe(true);
    expect(rendu.textes.some(({ valeur }) => valeur.includes("Signalisation autonome"))).toBe(true);
    expect(rendu.textes.every(({ y }) => y > 0 && y <= 208)).toBe(true);
    expect(rendu.textes.some(({ valeur, page }) => /^~\d+ km$/.test(valeur) && page === 1)).toBe(true);
    expect(rendu.cercles).toHaveLength(1);
    const [[x, y]] = rendu.cercles;
    expect(x).toBeGreaterThan(10);
    expect(x).toBeLessThan(194);
    expect(y).toBeGreaterThan(40);
    expect(y).toBeLessThan(186);
  });
});
