import { describe, expect, it } from "vitest";
import {
  ETATS_VISUELS, STATUTS_CHANTIER_VISUELS, STATUTS_VALIDATION, bornesSection, ecrireFiltres, etatVisuel, lignesLatLng, lireFiltres, limites,
  parametresApi, periodeActivite, phraseEtats, rechercherPk, type OuvrageProjet,
} from "./roadprogressCarte";

const ouvrage = (id: string, pk: number | null): OuvrageProjet => ({
  id, nom: id, type: "PONT", etat: "BON", pk, code: null, tronconId: "t", tronconCode: "T", lat: 9, lon: -13, ligne: null, repris: false,
  derniereInspectionDate: null, localise: true,
});

describe("etats visuels : jamais la couleur seule", () => {
  it("chaque etat a un symbole et un libelle distincts, et un motif de trait distinct", () => {
    const symboles = STATUTS_VALIDATION.map((s) => ETATS_VISUELS[s].symbole);
    const traits = STATUTS_VALIDATION.map((s) => String(ETATS_VISUELS[s].trait));
    expect(new Set(symboles).size).toBe(4);
    expect(new Set(traits).size).toBe(4);
    expect(new Set(Object.values(STATUTS_CHANTIER_VISUELS).map((v) => String(v.trait))).size).toBe(4);
  });
  it("un statut inconnu est dit tel quel, pas range dans un autre", () => {
    expect(etatVisuel("BIZARRE").libelle).toContain("BIZARRE");
  });
  it("phrase par etat, sans fusion", () => {
    expect(phraseEtats({ A_VALIDER: 1, VALIDE: 2, A_CORRIGER: 0, REJETE: 0 })).toBe("1 déclarée, à valider, 2 validée");
    expect(phraseEtats({ A_VALIDER: 0, VALIDE: 0, A_CORRIGER: 0, REJETE: 0 })).toBe("Aucune activité documentée");
  });
});

describe("dates et bornes : rien d'invente", () => {
  it("une activite sans date le dit ; une seule date n'est pas etiree", () => {
    expect(periodeActivite({ debutLe: null, finLe: null })).toBe("Dates non renseignées");
    expect(periodeActivite({ debutLe: "2026-03-05T00:00:00Z", finLe: null })).toBe("début le 05/03/2026 (fin non renseignée)");
  });
  it("les bornes d'une section sont des abscisses en metres, jamais des PK", () => {
    const t = bornesSection({ methode: "INTERVALLE", debutM: 200, finM: 1800 });
    expect(t).toBe("de 200 m à 1,8 km depuis l'origine du tracé");
    expect(t).not.toMatch(/PK/);
  });
});

describe("recherche sur les PK declares", () => {
  it("dans ou hors de l'intervalle declare, et ouvrages au PK declare le plus proche", () => {
    const r = rechercherPk(12, { pkDebut: 10, pkFin: 25 }, [ouvrage("a", 11), ouvrage("b", 13), ouvrage("c", null), ouvrage("d", 30)]);
    expect(r.dansIntervalle).toBe(true);
    expect(r.ouvragesProches.map((o) => o.id)).toEqual(["a", "b"]);
    expect(rechercherPk(40, { pkDebut: 10, pkFin: 25 }, []).dansIntervalle).toBe(false);
  });
  it("sans intervalle declare : on ne conclut pas", () => {
    const r = rechercherPk(12, { pkDebut: null, pkFin: 25 }, []);
    expect(r.dansIntervalle).toBeNull();
    expect(r.message).toMatch(/n'est pas renseigné/);
  });
});

describe("filtres dans l'adresse", () => {
  it("aller-retour et valeurs invalides ignorees", () => {
    const p = ecrireFiltres(new URLSearchParams("projet=c1"), { regionId: 3, statut: ["EN_COURS"], activite: ["TERRASSEMENT"], statutValidation: ["VALIDE"], du: "2026-01-01" });
    expect(p.get("projet")).toBe("c1");
    expect(lireFiltres(p)).toEqual({ regionId: 3, statut: ["EN_COURS"], activite: ["TERRASSEMENT"], statutValidation: ["VALIDE"], du: "2026-01-01", au: undefined });
    expect(lireFiltres(new URLSearchParams("etat=FAUX&statut=X&du=hier&region=-1"))).toEqual({ regionId: undefined, statut: [], activite: undefined, statutValidation: [], du: undefined, au: undefined });
  });
  it("noms du serveur ; region et statut du chantier seulement pour la carte nationale", () => {
    expect(parametresApi({ regionId: 3, statut: ["EN_COURS"], statutValidation: ["VALIDE"] })).toEqual({ regionId: "3", statut: "EN_COURS", statutValidation: "VALIDE" });
    expect(parametresApi({ regionId: 3, statut: ["EN_COURS"], statutValidation: ["VALIDE"] }, false)).toEqual({ statutValidation: "VALIDE" });
  });
});

describe("lecture defensive des geometries", () => {
  it("LineString, MultiLineString, GeometryCollection ; l'illisible est ignore", () => {
    expect(lignesLatLng({ type: "LineString", coordinates: [[-13.6, 9.6], [-13.5, 9.7]] })).toEqual([[[9.6, -13.6], [9.7, -13.5]]]);
    expect(lignesLatLng({ type: "MultiLineString", coordinates: [[[-13.6, 9.6], [-13.5, 9.7]], [[1, 2]]] })).toHaveLength(1);
    expect(lignesLatLng({ type: "GeometryCollection", geometries: [{ type: "LineString", coordinates: [[0, 0], [1, 1]] }, { type: "Point", coordinates: [0, 0] }] } as never)).toHaveLength(1);
    expect(lignesLatLng(null)).toEqual([]);
    expect(limites([[[9.6, -13.6], [9.7, -13.5]]])).toEqual([[9.6, -13.6], [9.7, -13.5]]);
  });
});
