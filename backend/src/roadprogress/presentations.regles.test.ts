import { describe, expect, it } from "vitest";
import {
  EXPLICATIONS,
  peutCreerPresentation,
  peutModifierPresentation,
  perimetrePresentations,
} from "./presentations.regles";

/**
 * Ce que ces tests defendent : projeter n'est pas modifier. Un LECTEUR doit pouvoir
 * ouvrir n'importe LA SIENNE en plein ecran sans jamais pouvoir toucher a une scene ;
 * un INSPECTEUR corrige ses preparations, pas celles des autres ; un responsable arrete
 * tout. Si ce perimetre cassait, une presentation modifierait la memoire d'autrui.
 */

describe("perimetrePresentations", () => {
  it("un responsable voit tout, un autre ne voit que ses presentations", () => {
    expect(perimetrePresentations({ id: "u1", role: "GESTIONNAIRE" })).toEqual({ deletedAt: null });
    expect(perimetrePresentations({ id: "u1", role: "ADMIN" })).toEqual({ deletedAt: null });
    expect(perimetrePresentations({ id: "u1", role: "INSPECTEUR" })).toEqual({
      deletedAt: null,
      createurId: "u1",
    });
    expect(perimetrePresentations({ id: "u1", role: "LECTEUR" })).toEqual({
      deletedAt: null,
      createurId: "u1",
    });
  });
});

describe("peutCreerPresentation", () => {
  it("le LECTEUR ne prepare pas de scenes : il consulte et il projette", () => {
    expect(peutCreerPresentation("LECTEUR")).toBe(false);
    expect(peutCreerPresentation("INSPECTEUR")).toBe(true);
    expect(peutCreerPresentation("GESTIONNAIRE")).toBe(true);
    expect(peutCreerPresentation("ADMIN")).toBe(true);
  });
});

describe("peutModifierPresentation", () => {
  const sienne = { createurId: "u1" };
  const dAutrui = { createurId: "u2" };

  it("le createur corrige sa presentation ; un responsable arrete tout", () => {
    expect(peutModifierPresentation({ id: "u1", role: "INSPECTEUR" }, sienne)).toEqual({ permis: true });
    expect(peutModifierPresentation({ id: "u1", role: "GESTIONNAIRE" }, dAutrui)).toEqual({ permis: true });
    expect(peutModifierPresentation({ id: "u1", role: "ADMIN" }, dAutrui)).toEqual({ permis: true });
  });

  it("un INSPECTEUR ne touche pas aux presentations d'autrui", () => {
    const v = peutModifierPresentation({ id: "u1", role: "INSPECTEUR" }, dAutrui);
    expect(v).toEqual({ permis: false, motif: "PAS_LE_CREATEUR" });
    if (!v.permis) expect(EXPLICATIONS[v.motif]).toContain("créateur");
  });

  it("un LECTEUR ne modifie rien, pas meme les siennes", () => {
    const v = peutModifierPresentation({ id: "u1", role: "LECTEUR" }, sienne);
    expect(v).toEqual({ permis: false, motif: "ROLE_INSUFFISANT" });
  });
});
