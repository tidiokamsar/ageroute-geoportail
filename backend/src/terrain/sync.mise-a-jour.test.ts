import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/prisma", () => ({ prisma: {} }));
vi.mock("../utils/audit", () => ({ logAuditTransactionnelle: vi.fn() }));

import { OPERATIONS_ACCEPTEES, TYPES_ACCEPTES, rejetRetentable } from "../field/sync.service";
import { decider } from "../field/sync";
import { schemaProposition } from "./regles";

/**
 * Le type d'entite `MiseAJourTerrain` dans le protocole de synchronisation existant (lot F1). Ce que ces tests defendent : le type
 * est accepte avec CREATE SEUL, les types existants ne changent pas, un conflit de version se traite comme pour les autres CREATE,
 * et seul un releve que le responsable peut encore rattacher est reessaye. L'effet sur la base (idempotence, ordre du lot, refus,
 * perimetre) est prouve par `tests-integration/mises-a-jour-terrain.integration.mts`, section L.
 */
describe("MiseAJourTerrain dans le protocole de synchronisation", () => {
  it("est un type accepte, avec CREATE seul (valider et rejeter sont des decisions en ligne)", () => {
    expect(TYPES_ACCEPTES.has("MiseAJourTerrain")).toBe(true);
    expect(OPERATIONS_ACCEPTEES.MiseAJourTerrain).toEqual(["CREATE"]);
  });

  it("n'a rien change pour les types existants", () => {
    expect([...TYPES_ACCEPTES].sort()).toEqual(["Defaut", "MiseAJourTerrain", "Observation", "Portion", "SessionRoulage"]);
    expect(OPERATIONS_ACCEPTEES.Observation).toEqual(["CREATE", "UPDATE", "DELETE"]);
    expect(OPERATIONS_ACCEPTEES.Defaut).toEqual(["CREATE"]);
    expect(OPERATIONS_ACCEPTEES.Portion).toEqual(["CREATE"]);
    expect(OPERATIONS_ACCEPTEES.SessionRoulage).toEqual(["CREATE"]);
  });

  it("un CREATE sur un identifiant libre est accepte ; sur un identifiant deja pris, sous une operation neuve, c'est un conflit (deux versions conservees)", () => {
    const op = { operationId: "op-1", entityType: "MiseAJourTerrain", entityId: "m-1", operation: "CREATE" as const, payload: {} };
    expect(decider(op, { versionActuelle: null })).toEqual({ action: "CREER" });
    expect(decider(op, { versionActuelle: 1 })).toEqual({ action: "CONFLIT", motif: "DEJA_EXISTANTE" });
    // La meme operation deja traitee n'est jamais reexaminee : aucun conflit avec soi-meme.
    expect(decider(op, { versionActuelle: 1, dejaTraitee: { entityId: "m-1", statut: "SYNCHRONISE" } })).toEqual({ action: "REJOUEE", entityId: "m-1" });
  });

  it("un refus est reessaye seulement quand un humain peut le lever : releve a rattacher (et reference inconnue)", () => {
    expect(rejetRetentable("MiseAJourTerrain", "MISE_A_JOUR_REFUSEE:RELEVE_NON_RATTACHE")).toBe(true);
    expect(rejetRetentable("MiseAJourTerrain", "REFERENCE_INCONNUE:releve")).toBe(true);
    for (const definitif of ["MISE_A_JOUR_REFUSEE:OFFICIEL_PLUS_RECENT", "MISE_A_JOUR_REFUSEE:DEJA_PROPOSEE", "MISE_A_JOUR_REFUSEE:VALEUR_NON_AUTORISEE", "MISE_A_JOUR_REFUSEE:DATE_DE_CONSTAT_FUTURE", "MISE_A_JOUR_REFUSEE:RELEVE_NON_RETENU", "MISE_A_JOUR_REFUSEE:ROLE_INSUFFISANT", "PAYLOAD_INVALIDE:MiseAJourTerrain"]) {
      expect(rejetRetentable("MiseAJourTerrain", definitif), definitif).toBe(false);
    }
    // Les autres types gardent leur regle.
    expect(rejetRetentable("Observation", "MISE_A_JOUR_REFUSEE:RELEVE_NON_RATTACHE")).toBe(false);
  });

  it("la charge d'une proposition refuse tout champ que le telephone ne doit pas fournir (statut, auteur, date de constat)", () => {
    const ok = { cible: { type: "TRONCON", id: "t" }, champ: "etat", valeur: "MAUVAIS", releve: { type: "OBSERVATION", id: "o" } };
    expect(schemaProposition.safeParse(ok).success).toBe(true);
    for (const intrus of [{ statut: "VALIDE" }, { auteurId: "x" }, { constateLe: "2026-01-01T00:00:00Z" }, { clientOperationId: "x" }, { decideParId: "x" }]) {
      expect(schemaProposition.safeParse({ ...ok, ...intrus }).success, JSON.stringify(intrus)).toBe(false);
    }
  });
});
