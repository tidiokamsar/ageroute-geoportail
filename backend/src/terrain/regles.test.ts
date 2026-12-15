import { describe, expect, it } from "vitest";
import {
  CHAMPS_PAR_CIBLE, VALEURS_PAR_CHAMP, champAutorise, choisirConstatAffiche, decoderCurseurDate, encoderCurseurDate, estDansLeFutur,
  rangDeClassement, lireDepuis, lireEmprise, plusRecent, releveAffichable, releveProposable, schemaProposition, validationDuReleve,
  valeurAutorisee, verdictDecision, verdictFraicheur, STATUT_HTTP, ErreurTerrain, diagnosticReleve, officielHorsReleve, texteLibre,
  type ReleveEtat, confirmationCouvre } from "./regles";

const D = (s: string) => new Date(s);
const MAINTENANT = D("2026-11-05T12:00:00.000Z");

const base = {
  cible: { type: "TRONCON" as const, id: "t-1" },
  champ: "etat" as const,
  valeur: "MAUVAIS",
  releve: { type: "OBSERVATION" as const, id: "o-1" },
};

describe("liste blanche : ce qu'un releve peut modifier", () => {
  it("l'etat des troncons et des ouvrages, le revetement des troncons : rien d'autre", () => {
    expect(CHAMPS_PAR_CIBLE.TRONCON).toEqual(["etat", "revetement"]);
    expect(CHAMPS_PAR_CIBLE.OUVRAGE).toEqual(["etat"]);
    expect(champAutorise("OUVRAGE", "revetement")).toBe(false);
    for (const interdit of ["geom", "id", "code", "regionId", "nom", "longueurKm", "classe", "statutValidation", "deletedAt"]) {
      expect(champAutorise("TRONCON", interdit), interdit).toBe(false);
      expect(champAutorise("OUVRAGE", interdit), interdit).toBe(false);
    }
  });

  it("NON_EVALUE et NON_RENSEIGNE ne sont pas des constats : refuses", () => {
    expect(valeurAutorisee("etat", "NON_EVALUE")).toBe(false);
    expect(valeurAutorisee("revetement", "NON_RENSEIGNE")).toBe(false);
    expect(VALEURS_PAR_CHAMP.etat).toEqual(["BON", "MOYEN", "MAUVAIS", "CRITIQUE"]);
    expect(valeurAutorisee("etat", "MAUVAIS")).toBe(true);
    expect(valeurAutorisee("etat", "mauvais")).toBe(false);
    // Une gravite n'est pas un etat : la conversion n'existe pas.
    for (const gravite of ["FAIBLE", "MOYENNE", "FORTE", "3"]) expect(valeurAutorisee("etat", gravite), gravite).toBe(false);
  });
});

describe("schema de la proposition (route et synchronisation)", () => {
  it("accepte une proposition bien formee", () => {
    expect(schemaProposition.safeParse(base).success).toBe(true);
    expect(schemaProposition.safeParse({ ...base, commentaire: "  Affaissement  " })).toMatchObject({ success: true, data: { commentaire: "Affaissement" } });
  });

  it("refuse un champ hors liste blanche, un ouvrage avec un revetement, une portion sur un ouvrage", () => {
    expect(schemaProposition.safeParse({ ...base, champ: "geom" }).success).toBe(false);
    expect(schemaProposition.safeParse({ ...base, cible: { type: "OUVRAGE", id: "x" }, champ: "revetement", valeur: "BITUME" }).success).toBe(false);
    expect(schemaProposition.safeParse({ ...base, cible: { type: "OUVRAGE", id: "x" }, releve: { type: "PORTION", id: "p" } }).success).toBe(false);
  });

  it("refuse tout champ inconnu (statut, auteur, date de constat fournis par le telephone ne sont jamais ignores)", () => {
    for (const extra of [{ statut: "VALIDE" }, { auteurId: "u" }, { constateLe: "2026-01-01T00:00:00Z" }, { decideParId: "u" }]) {
      expect(schemaProposition.safeParse({ ...base, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    expect(schemaProposition.safeParse({ ...base, cible: { ...base.cible, geom: "x" } }).success).toBe(false);
  });

  it("refuse un commentaire trop long et un type de releve inconnu", () => {
    expect(schemaProposition.safeParse({ ...base, commentaire: "x".repeat(1001) }).success).toBe(false);
    expect(schemaProposition.safeParse({ ...base, releve: { type: "PHOTO", id: "p" } }).success).toBe(false);
  });
});

describe("releves : ce qui compte comme dernier releve", () => {
  it("un releve rejete, un brouillon, un releve supprime, une portion remplacee ne sont jamais affichables", () => {
    expect(releveAffichable({ type: "OBSERVATION", statutBrut: "REJETEE", supprime: false })).toBe(false);
    expect(releveAffichable({ type: "OBSERVATION", statutBrut: "BROUILLON", supprime: false })).toBe(false);
    expect(releveAffichable({ type: "DEFAUT", statutBrut: "REJETE", supprime: false })).toBe(false);
    expect(releveAffichable({ type: "OBSERVATION", statutBrut: "PROPOSEE", supprime: true })).toBe(false);
    expect(releveAffichable({ type: "PORTION", statutBrut: "A_VALIDER", supprime: false, remplace: true })).toBe(false);
  });

  it("une observation proposee, validee ou convertie est affichable ; une inspection sans circuit aussi", () => {
    expect(releveAffichable({ type: "OBSERVATION", statutBrut: "PROPOSEE", supprime: false })).toBe(true);
    expect(releveAffichable({ type: "OBSERVATION", statutBrut: "VALIDEE", supprime: false })).toBe(true);
    expect(releveAffichable({ type: "OBSERVATION", statutBrut: "CONVERTIE", supprime: false })).toBe(true);
    expect(releveAffichable({ type: "INSPECTION", statutBrut: null, supprime: false })).toBe(true);
  });

  it("un releve A_CORRIGER reste visible mais ne peut pas fonder une proposition", () => {
    const r = { type: "DEFAUT" as const, statutBrut: "A_CORRIGER", supprime: false };
    expect(releveAffichable(r)).toBe(true);
    expect(releveProposable(r)).toBe(false);
    expect(releveProposable({ type: "DEFAUT", statutBrut: "A_VALIDER", supprime: false })).toBe(true);
  });

  it("le statut de validation est dit dans le vocabulaire commun", () => {
    expect(validationDuReleve("OBSERVATION", "PROPOSEE")).toBe("A_VALIDER");
    expect(validationDuReleve("OBSERVATION", "VALIDEE")).toBe("VALIDE");
    expect(validationDuReleve("OBSERVATION", "CONVERTIE")).toBe("VALIDE");
    expect(validationDuReleve("OBSERVATION", "REJETEE")).toBe("REJETE");
    expect(validationDuReleve("OBSERVATION", "BROUILLON")).toBeNull();
    expect(validationDuReleve("DEFAUT", "A_VALIDER")).toBe("A_VALIDER");
    expect(validationDuReleve("INSPECTION", null)).toBeNull();
  });
});

describe("dates : constat et non ecriture, horloge fausse", () => {
  it("le plus recent par DATE DE CONSTAT gagne, pas le dernier ecrit", () => {
    const l = [
      { id: "a", constateLe: D("2026-11-01T08:00:00Z") },
      { id: "b", constateLe: D("2026-11-03T08:00:00Z") },
      { id: "c", constateLe: D("2026-10-20T08:00:00Z") },
    ];
    expect(plusRecent(l, MAINTENANT)?.id).toBe("b");
    expect(plusRecent([], MAINTENANT)).toBeNull();
  });

  it("revue m1 : une date de 2030 ne prend jamais le rang d'un releve reellement passe, meme ancien", () => {
    const futur = D("2030-01-01T00:00:00Z");
    expect(estDansLeFutur(futur, MAINTENANT)).toBe(true);
    expect(estDansLeFutur(D("2026-11-06T11:00:00Z"), MAINTENANT)).toBe(false); // moins d'un jour : tolerance
    const hier = { id: "a-hier", constateLe: D("2026-11-04T08:00:00Z") };
    const ancien = { id: "b-ancien", constateLe: D("2025-01-01T00:00:00Z") };
    const horlogeFausse = { id: "z-horloge-fausse", constateLe: futur };
    expect(plusRecent([horlogeFausse, hier], MAINTENANT)?.id).toBe("a-hier");
    expect(plusRecent([hier, horlogeFausse], MAINTENANT)?.id).toBe("a-hier"); // l'ordre d'entree n'y change rien
    expect(plusRecent([horlogeFausse, ancien], MAINTENANT)?.id).toBe("b-ancien");
    // S'il n'y a que des dates futures, la plus recente d'entre elles est rendue (avec son drapeau dateFuture cote lecture).
    expect(plusRecent([horlogeFausse, { id: "y", constateLe: D("2028-01-01T00:00:00Z") }], MAINTENANT)?.id).toBe("z-horloge-fausse");
    expect(rangDeClassement(futur, MAINTENANT)).toMatchObject({ futur: true });
  });
});

describe("fraicheur : jamais d'ecrasement muet", () => {
  const p = { constateLe: D("2026-11-01T00:00:00Z") };

  it("rien de plus recent : passe", () => {
    expect(verdictFraicheur(p, null, null)).toEqual({ ok: true });
    expect(verdictFraicheur(p, { miseAJourId: "m", constateLe: D("2026-10-30T00:00:00Z") }, { observedAt: D("2026-10-31T00:00:00Z"), source: "x" })).toEqual({ ok: true });
  });

  it("une mise a jour validee plus recente refuse, avec explication et identifiant", () => {
    const v = verdictFraicheur(p, { miseAJourId: "m-recente", constateLe: D("2026-11-02T00:00:00Z") }, null);
    expect(v).toMatchObject({ ok: false, code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE", miseAJourId: "m-recente" });
    expect(v.ok === false && v.explication.length).toBeGreaterThan(40);
  });

  it("l'egalite de date refuse aussi : trancher entre deux constats simultanes serait deviner", () => {
    expect(verdictFraicheur(p, { miseAJourId: "m", constateLe: p.constateLe }, null)).toMatchObject({ ok: false, code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE" });
    expect(verdictFraicheur(p, null, { observedAt: p.constateLe, source: "INSPECTION_TERRAIN" })).toMatchObject({ ok: false, code: "OFFICIEL_PLUS_RECENT" });
  });

  it("une valeur officielle constatee par une inspection plus recente refuse (l'inspection ecrit la colonne tout de suite)", () => {
    expect(verdictFraicheur(p, null, { observedAt: D("2026-11-04T00:00:00Z"), source: "INSPECTION_TERRAIN" })).toMatchObject({ ok: false, code: "OFFICIEL_PLUS_RECENT" });
  });

  it("le motif le plus specifique passe d'abord", () => {
    const v = verdictFraicheur(p, { miseAJourId: "m", constateLe: D("2026-11-02T00:00:00Z") }, { observedAt: D("2026-11-04T00:00:00Z"), source: "x" });
    expect(v).toMatchObject({ ok: false, code: "MISE_A_JOUR_PLUS_RECENTE_VALIDEE" });
  });
});

describe("superposition : quel constat s'affiche", () => {
  const P = (id: string, constate: string, cree = "2026-11-05T00:00:00Z", valeur = "MAUVAIS", releve: "OBSERVATION" | "INSPECTION" = "OBSERVATION") => ({ id, valeur, constateLe: D(constate), creeLe: D(cree), releve });
  const aucune = { valideeRecente: null, officielObserve: null };

  it("aucune proposition : rien ne s'affiche", () => {
    expect(choisirConstatAffiche([], aucune)).toEqual({ affiche: null, autres: 0, perimees: 0 });
  });

  it("plusieurs propositions : la plus recente par date de constat s'affiche, les autres restent comptees", () => {
    const r = choisirConstatAffiche([P("a", "2026-11-01T00:00:00Z"), P("b", "2026-11-03T00:00:00Z"), P("c", "2026-10-28T00:00:00Z")], aucune);
    expect(r.affiche?.id).toBe("b");
    expect(r.autres).toBe(2);
  });

  it("a date de constat egale : la plus recemment creee, puis l'identifiant (ordre total)", () => {
    expect(choisirConstatAffiche([P("a", "2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z"), P("b", "2026-11-01T00:00:00Z", "2026-11-03T00:00:00Z")], aucune).affiche?.id).toBe("b");
    expect(choisirConstatAffiche([P("a", "2026-11-01T00:00:00Z"), P("b", "2026-11-01T00:00:00Z")], aucune).affiche?.id).toBe("b");
  });

  it("une proposition fondee sur l'inspection qui a elle-meme ecrit l'officiel s'affiche : sa propre trace ne la perime pas", () => {
    const trace = { valideeRecente: null, officielObserve: { observedAt: D("2026-11-03T00:00:00Z"), source: "INSPECTION_TERRAIN" } };
    const r = choisirConstatAffiche([P("insp", "2026-11-03T00:00:00Z", undefined, "MAUVAIS", "INSPECTION")], trace);
    expect(r.affiche?.id).toBe("insp");
    expect(r.perimees).toBe(0);
    // Meme date mais releve d'une autre nature, ou inspection plus ancienne que la trace : toujours perimees.
    expect(choisirConstatAffiche([P("obs", "2026-11-03T00:00:00Z")], trace).perimees).toBe(1);
    expect(choisirConstatAffiche([P("vieille", "2026-11-01T00:00:00Z", undefined, "MAUVAIS", "INSPECTION")], trace).perimees).toBe(1);
    // Une mise a jour validee de meme date perime aussi la proposition issue d'une inspection.
    expect(choisirConstatAffiche([P("insp", "2026-11-03T00:00:00Z", undefined, "MAUVAIS", "INSPECTION")], { ...trace, valideeRecente: { miseAJourId: "m", constateLe: D("2026-11-03T00:00:00Z") } }).affiche).toBeNull();
  });

  it("une proposition perimee ne s'affiche jamais par-dessus une valeur plus recente", () => {
    const r = choisirConstatAffiche([P("vieille", "2026-10-01T00:00:00Z")], { valideeRecente: { miseAJourId: "m", constateLe: D("2026-11-01T00:00:00Z") }, officielObserve: null });
    expect(r.affiche).toBeNull();
    expect(r.perimees).toBe(1);
    const r2 = choisirConstatAffiche([P("vieille", "2026-10-01T00:00:00Z"), P("neuve", "2026-11-04T00:00:00Z")], { valideeRecente: null, officielObserve: { observedAt: D("2026-11-01T00:00:00Z"), source: "INSPECTION_TERRAIN" } });
    expect(r2.affiche?.id).toBe("neuve");
    expect(r2.autres).toBe(0);
    expect(r2.perimees).toBe(1);
  });
});

describe("decision : la regle de gouvernance, plus l'auteur du releve", () => {
  const demande = {
    cible: "TRONCON" as const, statutActuel: "A_VALIDER", auteurId: "agent", releveAuteurId: "agent",
    decideurId: "chef", decideurRole: "GESTIONNAIRE", decision: "VALIDE" as const,
  };

  it("un gestionnaire different de l'auteur peut valider", () => {
    expect(verdictDecision(demande)).toEqual({ permis: true });
    expect(verdictDecision({ ...demande, cible: "OUVRAGE" })).toEqual({ permis: true });
  });

  it("l'auteur de la proposition ne valide pas s'il est GESTIONNAIRE (inchange)", () => {
    expect(verdictDecision({ ...demande, decideurId: "agent", decideurRole: "GESTIONNAIRE" })).toMatchObject({ permis: false, motif: "AUTO_VALIDATION" });
    expect(verdictDecision({ ...demande, decideurId: "agent", decideurRole: "GESTIONNAIRE", decision: "REJETE", commentaire: "non" })).toMatchObject({ permis: false, motif: "AUTO_VALIDATION" });
  });

  it("ADMIN super-utilisateur (decision du 15/12/2026) : il tranche sa propre proposition et ce qui repose sur son releve, marque autoValidationAdmin", () => {
    // Jusqu'au 15/12/2026 : « l'auteur de la proposition ne valide pas, ADMIN compris ». C'est le cas rencontre par l'utilisateur.
    expect(verdictDecision({ ...demande, decideurId: "agent", decideurRole: "ADMIN" })).toEqual({ permis: true, autoValidationAdmin: true });
    expect(verdictDecision({ ...demande, auteurId: "collegue", releveAuteurId: "chef", decideurRole: "ADMIN" })).toEqual({ permis: true, autoValidationAdmin: true });
    expect(verdictDecision({ ...demande, decideurId: "agent", decideurRole: "ADMIN", decision: "REJETE", commentaire: "non" })).toEqual({ permis: true, autoValidationAdmin: true });
    // Les controles de coherence restent : un rejet sans motif, une decision deja prise.
    expect(verdictDecision({ ...demande, decideurId: "agent", decideurRole: "ADMIN", decision: "REJETE" })).toMatchObject({ permis: false, motif: "COMMENTAIRE_REQUIS" });
    expect(verdictDecision({ ...demande, decideurId: "agent", decideurRole: "ADMIN", statutActuel: "VALIDE" })).toMatchObject({ permis: false, motif: "TRANSITION_INTERDITE" });
    // Un ADMIN qui n'est ni l'auteur ni le releveur : aucun marqueur.
    expect(verdictDecision({ ...demande, decideurRole: "ADMIN" })).toEqual({ permis: true });
  });

  it("l'auteur du releve d'origine ne valide pas non plus, meme quand un collegue a fait la proposition", () => {
    const v = verdictDecision({ ...demande, auteurId: "collegue", releveAuteurId: "chef" });
    expect(v).toMatchObject({ permis: false, motif: "AUTO_VALIDATION" });
    expect(v.permis === false && v.explication).toContain("relevé");
  });

  it("un inspecteur ne tranche pas ; un rejet sans motif est refuse ; une decision tranchee est definitive", () => {
    expect(verdictDecision({ ...demande, decideurRole: "INSPECTEUR" })).toMatchObject({ permis: false, motif: "ROLE_INSUFFISANT" });
    expect(verdictDecision({ ...demande, decision: "REJETE" })).toMatchObject({ permis: false, motif: "COMMENTAIRE_REQUIS" });
    expect(verdictDecision({ ...demande, decision: "REJETE", commentaire: "   " })).toMatchObject({ permis: false, motif: "COMMENTAIRE_REQUIS" });
    expect(verdictDecision({ ...demande, decision: "REJETE", commentaire: "Mesure non reproductible" })).toEqual({ permis: true });
    expect(verdictDecision({ ...demande, statutActuel: "VALIDE" })).toMatchObject({ permis: false, motif: "TRANSITION_INTERDITE" });
    expect(verdictDecision({ ...demande, statutActuel: "REJETE", decision: "VALIDE" })).toMatchObject({ permis: false, motif: "TRANSITION_INTERDITE" });
  });

  it("la delegation est consultee : un validateur designe ailleurs est refuse, apres l'auto-validation", () => {
    expect(verdictDecision({ ...demande, delegation: { permis: false } })).toMatchObject({ permis: false, motif: "HORS_DELEGATION" });
    expect(verdictDecision({ ...demande, decideurId: "agent", decideurRole: "GESTIONNAIRE", delegation: { permis: false } })).toMatchObject({ motif: "AUTO_VALIDATION" });
  });

  it("les statuts HTTP : 403 un droit, 409 un etat, 422 un contenu", () => {
    expect(STATUT_HTTP.AUTO_VALIDATION).toBe(403);
    expect(STATUT_HTTP.HORS_DELEGATION).toBe(403);
    expect(STATUT_HTTP.ROLE_INSUFFISANT).toBe(403);
    expect(STATUT_HTTP.TRANSITION_INTERDITE).toBe(409);
    expect(STATUT_HTTP.MISE_A_JOUR_PLUS_RECENTE_VALIDEE).toBe(409);
    expect(STATUT_HTTP.OFFICIEL_PLUS_RECENT).toBe(409);
    expect(STATUT_HTTP.COMMENTAIRE_REQUIS).toBe(422);
    expect(STATUT_HTTP.RELEVE_NON_RATTACHE).toBe(422);
    expect(new ErreurTerrain("INTROUVABLE", "x").status).toBe(404);
  });
});

describe("curseurs, emprise, fenetre", () => {
  it("un curseur se decode a l'identique ; un curseur forge est refuse", () => {
    const c = { t: "2026-11-03T08:12:00.000Z", id: "abc" };
    expect(decoderCurseurDate(encoderCurseurDate(c))).toEqual(c);
    expect(decoderCurseurDate("pas-un-curseur")).toBeNull();
    expect(decoderCurseurDate(Buffer.from(JSON.stringify({ t: "demain", id: "a" })).toString("base64url"))).toBeNull();
    expect(decoderCurseurDate(Buffer.from(JSON.stringify({ t: "2026-11-03T08:12:00.000Z'; DROP TABLE x;--", id: "a" })).toString("base64url"))).toBeNull();
    expect(decoderCurseurDate(Buffer.from(JSON.stringify({ t: "2026-11-03T08:12:00.000Z", id: "" })).toString("base64url"))).toBeNull();
    expect(decoderCurseurDate("x".repeat(300))).toBeNull();
  });

  it("emprise : quatre nombres ordonnes, dans le monde, d'etendue bornee", () => {
    expect(lireEmprise("-13.8,9.4,-13.5,9.8")).toEqual({ ouest: -13.8, sud: 9.4, est: -13.5, nord: 9.8 });
    expect(lireEmprise("-13.8,9.4,-13.5")).toBeNull();
    expect(lireEmprise("a,b,c,d")).toBeNull();
    expect(lireEmprise(",,,")).toBeNull();
    expect(lireEmprise("-13.5,9.4,-13.8,9.8")).toBeNull(); // ouest > est
    expect(lireEmprise("-13.8,9.8,-13.5,9.4")).toBeNull(); // sud > nord
    expect(lireEmprise("-200,0,0,1")).toBeNull();
    expect(lireEmprise("-20,0,0,1")).toBeNull(); // plus de 12 degrés de large
    expect(lireEmprise("-13,9,-12,22")).toBeNull(); // plus de 12 degres de haut
  });

  it("fenetre : 30 jours par defaut, plafonnee a 366 jours, jamais dans le futur", () => {
    expect(lireDepuis(undefined, MAINTENANT)?.toISOString()).toBe("2026-10-06T12:00:00.000Z");
    expect(lireDepuis("2026-11-01T00:00:00Z", MAINTENANT)?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(lireDepuis("2020-01-01T00:00:00Z", MAINTENANT)?.toISOString()).toBe("2025-11-04T12:00:00.000Z");
    expect(lireDepuis("2027-01-01T00:00:00Z", MAINTENANT)).toBeNull();
    expect(lireDepuis("hier", MAINTENANT)).toBeNull();
  });
});

describe("le releve d'origine est relu a la decision (revue F1, M1)", () => {
  const ok: ReleveEtat = { type: "OBSERVATION", statutBrut: "PROPOSEE", supprime: false, remplace: false, tronconId: "t-1", ouvrageId: null, chantierId: null, deTerrain: true };

  it("un releve intact et rattache fonde encore la mise a jour", () => {
    expect(diagnosticReleve(ok, "TRONCON", "t-1")).toEqual({ retenu: true });
    expect(diagnosticReleve({ ...ok, tronconId: null, ouvrageId: "o-1" }, "OUVRAGE", "o-1")).toEqual({ retenu: true });
  });

  it("rejete, supprime, remplace, brouillon, a corriger, importe, rattache ailleurs : plus retenu, avec son motif et une explication", () => {
    const cas: Array<[Partial<ReleveEtat>, string]> = [
      [{ statutBrut: "REJETEE" }, "RELEVE_REJETE"],
      [{ supprime: true }, "RELEVE_SUPPRIME"],
      [{ type: "PORTION", statutBrut: "A_VALIDER", remplace: true }, "PORTION_REMPLACEE"],
      [{ statutBrut: "BROUILLON" }, "RELEVE_BROUILLON"],
      [{ type: "DEFAUT", statutBrut: "A_CORRIGER" }, "RELEVE_A_CORRIGER"],
      [{ type: "PORTION", statutBrut: "A_VALIDER", deTerrain: false }, "NON_ISSU_DU_TERRAIN"],
      [{ tronconId: "t-2" }, "RELEVE_RATTACHE_AILLEURS"],
      [{ ouvrageId: "o-1" }, "RELEVE_RATTACHE_AILLEURS"],
      [{ chantierId: "c-1" }, "RELEVE_RATTACHE_AILLEURS"],
    ];
    for (const [delta, motif] of cas) {
      const d = diagnosticReleve({ ...ok, ...delta } as never, "TRONCON", "t-1");
      expect(d, motif).toMatchObject({ retenu: false, motif });
      expect(d.retenu === false && d.explication.length, motif).toBeGreaterThan(20);
    }
    expect(diagnosticReleve(null, "TRONCON", "t-1")).toMatchObject({ retenu: false, motif: "RELEVE_INTROUVABLE" });
  });

  it("les nouveaux refus de validation sont des 409 (un etat), jamais des 422 ni des 404", () => {
    expect(STATUT_HTTP.RELEVE_PLUS_RETENU).toBe(409);
    expect(STATUT_HTTP.CIBLE_SUPPRIMEE).toBe(409);
    expect(STATUT_HTTP.OFFICIEL_MODIFIE_DEPUIS_LA_PROPOSITION).toBe(409);
  });
});

describe("une inspection fonde une proposition d'etat (revue F1, m5)", () => {
  const trace = { observedAt: D("2026-11-03T00:00:00Z"), source: "INSPECTION_TERRAIN" };

  it("la trace laissee par la MEME inspection (meme date) n'est pas une valeur plus recente que sa proposition", () => {
    expect(officielHorsReleve(trace, "INSPECTION", D("2026-11-03T00:00:00Z"))).toBeNull();
    expect(verdictFraicheur({ constateLe: D("2026-11-03T00:00:00Z") }, null, officielHorsReleve(trace, "INSPECTION", D("2026-11-03T00:00:00Z")))).toEqual({ ok: true });
  });

  it("mais une inspection PLUS RECENTE, ou une autre source, ou un autre type de releve, garde sa force", () => {
    expect(officielHorsReleve(trace, "INSPECTION", D("2026-11-01T00:00:00Z"))).toBe(trace);
    expect(officielHorsReleve(trace, "OBSERVATION", D("2026-11-03T00:00:00Z"))).toBe(trace);
    const bulk = { observedAt: D("2026-11-03T00:00:00Z"), source: "BULK_ETAT_CORRIDOR" };
    expect(officielHorsReleve(bulk, "INSPECTION", D("2026-11-03T00:00:00Z"))).toBe(bulk);
    expect(officielHorsReleve(null, "INSPECTION", D("2026-11-03T00:00:00Z"))).toBeNull();
  });
});

describe("texte libre : l'octet NUL est refuse (revue F1, m6)", () => {
  const nul = "a" + String.fromCharCode(0) + "b";
  it("commentaire de proposition et motifs", () => {
    expect(schemaProposition.safeParse({ ...base, commentaire: nul }).success).toBe(false);
    expect(texteLibre(10).safeParse(nul).success).toBe(false);
    expect(texteLibre(10).safeParse("sain").success).toBe(true);
  });
});

describe("confirmation d'un ecart : seulement la valeur vue", () => {
  it("sans confirmation, ou sans la valeur vue, rien n'est couvert", () => {
    expect(confirmationCouvre({}, "MOYEN")).toBe(false);
    expect(confirmationCouvre({ confirmerEcart: true }, "MOYEN")).toBe(false);
    expect(confirmationCouvre({ confirmerEcart: false, valeurCouranteConfirmee: "MOYEN" }, "MOYEN")).toBe(false);
  });
  it("la valeur a change entre le refus et le renvoi : la confirmation est perimee", () => {
    expect(confirmationCouvre({ confirmerEcart: true, valeurCouranteConfirmee: "MOYEN" }, "CRITIQUE")).toBe(false);
    expect(confirmationCouvre({ confirmerEcart: true, valeurCouranteConfirmee: null }, "BON")).toBe(false);
  });
  it("la valeur confirmee est la valeur courante : couvert (y compris vide)", () => {
    expect(confirmationCouvre({ confirmerEcart: true, valeurCouranteConfirmee: "MOYEN" }, "MOYEN")).toBe(true);
    expect(confirmationCouvre({ confirmerEcart: true, valeurCouranteConfirmee: null }, null)).toBe(true);
  });
});
