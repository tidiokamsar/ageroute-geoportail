import { describe, expect, it } from "vitest";
import {
  ETATS_VISUELS, STATUTS_CHANTIER_VISUELS, STATUTS_VALIDATION, bornesSection, ecrireCouches, ecrireFiltres, ecrireOpacites, etatVisuel,
  lignesLatLng, lireCouches, lireFiltres, lireOpacites, limites, opaciteFeuille, parametresApi, parametresReferentiel, periodeActivite,
  phraseEtats, rechercherPk, styleTroncon, type Opacites, type OuvrageProjet,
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
  it("categorie et troncon partent aux chantiers ; la prefecture ne part qu'au referentiel (Lot 1)", () => {
    const f = { regionId: 3, classe: ["RN", "RR"] as never[], tronconId: "t1", prefecture: "Coyah" };
    expect(parametresApi(f)).toEqual({ regionId: "3", classe: "RN,RR", troncon: "t1" });
    expect(parametresReferentiel(f)).toEqual({ regionId: "3", classe: "RN,RR", prefecture: "Coyah" });
  });
  it("classe inconnue et troncon trop long sont ignores a la lecture", () => {
    const f = lireFiltres(new URLSearchParams("classe=RP,OA,RN&troncon=" + "x".repeat(65)));
    expect(f.classe).toEqual(["RN"]);
    expect(f.tronconId).toBeUndefined();
  });
});

describe("couches et transparence dans l'adresse (Lot 1)", () => {
  it("sans parametre : couches par defaut (voirie desactivee) ; le parametre present remplace tout", () => {
    expect(lireCouches(new URLSearchParams(""))).toEqual({ voirie: false, referentiel: true, travaux: true, ouvrages: true });
    expect(lireCouches(new URLSearchParams("couches=travaux"))).toEqual({ voirie: false, referentiel: false, travaux: true, ouvrages: false });
    // Une cle inconnue ne s'active pas.
    expect(lireCouches(new URLSearchParams("couches=reseaux,travaux"))).toEqual({ voirie: false, referentiel: false, travaux: true, ouvrages: false });
  });
  it("ecrireCouches n'ecrit rien quand l'etat est celui par defaut", () => {
    const p = ecrireCouches(new URLSearchParams("projet=c1"), { voirie: false, referentiel: true, travaux: true, ouvrages: true });
    expect(p.get("couches")).toBeNull();
    expect(p.get("projet")).toBe("c1");
    expect(ecrireCouches(new URLSearchParams(), { voirie: true, referentiel: true, travaux: true, ouvrages: true }).get("couches")).toBe("voirie,referentiel,travaux,ouvrages");
  });
  it("opacites : defaut, valeurs hors bornes ignorees, seules les modifiees s'ecrivent", () => {
    expect(lireOpacites(new URLSearchParams(""))).toEqual({ voirie: 60, referentiel: 60, travaux: 100, ouvrages: 100 });
    expect(lireOpacites(new URLSearchParams("opacite=travaux:4,travaux:30,nimportequoi:20,referentiel:999"))).toEqual({ voirie: 60, referentiel: 60, travaux: 30, ouvrages: 100 });
    const o: Opacites = { voirie: 60, referentiel: 60, travaux: 100, ouvrages: 100 };
    expect(ecrireOpacites(new URLSearchParams(), o).get("opacite")).toBeNull();
    o.travaux = 30;
    expect(ecrireOpacites(new URLSearchParams("couches=travaux"), o).get("opacite")).toBe("travaux:30");
    expect(ecrireOpacites(new URLSearchParams("couches=travaux"), o).get("couches")).toBe("travaux");
  });
  it("l'opacite Leaflet garde un plancher : une couche reste perceptible", () => {
    expect(opaciteFeuille({ voirie: 60, referentiel: 60, travaux: 5, ouvrages: 100 }, "travaux")).toBe(0.05);
    expect(opaciteFeuille({ voirie: 60, referentiel: 60, travaux: 50, ouvrages: 100 }, "travaux")).toBe(0.5);
  });
  it("le style d'un troncon du referentiel distingue les classes par le trait, pas par la couleur seule", () => {
    const styles = ["RN", "RR", "RU", "PISTE", "NON_CLASSEE"].map((c) => JSON.stringify(styleTroncon(c)));
    expect(new Set(styles).size).toBe(5);
    expect(styleTroncon("INCONNU")).toEqual(styleTroncon("NON_CLASSEE"));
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
