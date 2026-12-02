import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/prisma", () => ({ prisma: {} }));
import { releveVisible } from "./mises-a-jour.service";

/** D-C1-6 (contrat G2, 14.1) : un LECTEUR propose depuis SON releve seulement ; l'INSPECTEUR aussi depuis ceux de ses missions. */
describe("releveVisible : qui peut fonder une proposition sur un releve", () => {
  const client = { mission: { findFirst: vi.fn(async () => ({ id: "m-1" })) } } as never;
  const releveCollegue = { auteurId: "collegue", missionId: "m-1" };

  it("un LECTEUR : son releve oui, celui d'un collegue de sa mission non (la mission n'est meme pas lue)", async () => {
    expect(await releveVisible(client, { auteurId: "l-1", missionId: null }, { id: "l-1", role: "LECTEUR" })).toBe(true);
    expect(await releveVisible(client, releveCollegue, { id: "l-1", role: "LECTEUR" })).toBe(false);
  });
  it("un INSPECTEUR : aussi le releve d'un collegue de sa mission ; un responsable : tous", async () => {
    expect(await releveVisible(client, releveCollegue, { id: "i-1", role: "INSPECTEUR" })).toBe(true);
    expect(await releveVisible(client, releveCollegue, { id: "g-1", role: "GESTIONNAIRE" })).toBe(true);
  });
});
