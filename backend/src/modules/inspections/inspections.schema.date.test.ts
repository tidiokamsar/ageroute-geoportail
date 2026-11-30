import { describe, expect, it } from "vitest";
import { inspectionCreateSchema } from "./inspections.schema";

describe("date d'inspection bornee (revue F1, M4)", () => {
  const base = { tronconId: "11111111-1111-4111-8111-111111111111", etatObserve: "BON" };
  const jours = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

  it("refuse une date posterieure a demain (horloge fausse), accepte aujourd'hui, hier et demain a une heure pres", () => {
    expect(inspectionCreateSchema.safeParse({ ...base, dateInspection: "2030-01-01T00:00:00Z" }).success).toBe(false);
    expect(inspectionCreateSchema.safeParse({ ...base, dateInspection: jours(2) }).success).toBe(false);
    expect(inspectionCreateSchema.safeParse({ ...base, dateInspection: jours(0.9) }).success).toBe(true);
    expect(inspectionCreateSchema.safeParse({ ...base, dateInspection: jours(-30) }).success).toBe(true);
  });
});
