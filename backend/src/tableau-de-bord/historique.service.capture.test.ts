import { describe, expect, it } from "vitest";
import { aControler, voletConstats, type DepotHistorique } from "./historique.service";

/**
 * Revue du lot G2, MAJEUR 1 : un lot de photos automatiques (`natureCapture = PHOTOS_AUTO`) n'est PAS un constat. Rattache a un
 * troncon par l'arbitrage G1, il ne doit changer ni l'historique de la section (total, proposes, dates) ni le classement « a controler ».
 *
 * Le depot simule applique le filtre `natureCapture` comme la base : une clause `where` qui ne l'exclut pas laisse passer les lots.
 */
interface Obs { id: string; tronconId: string; type: string; gravite: string | null; statut: string; observeA: Date; natureCapture: string | null }

function depot(observations: Obs[]): DepotHistorique {
  const troncons = [{ id: "T", code: "RN1-T", nom: "Troncon T", regionId: 1, region: { nom: "Conakry" } }];
  return {
    troncon: {
      findFirst: async ({ where }: { where: { id: string } }) => troncons.find((t) => t.id === where.id) ?? null,
      findMany: async () => troncons,
      count: async () => troncons.length,
    },
    defaut: { findMany: async () => [] },
    observation: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => observations
        .filter((o) => !("natureCapture" in where) || o.natureCapture === where.natureCapture)
        .filter((o) => typeof where.tronconId !== "string" || o.tronconId === where.tronconId),
    },
  } as unknown as DepotHistorique;
}

const lot = (i: number, jour: string): Obs => ({
  id: `lot-${i}`, tronconId: "T", type: "AUTRE", gravite: null, statut: "PROPOSEE", observeA: new Date(`${jour}T08:00:00Z`), natureCapture: "PHOTOS_AUTO",
});

describe("historique de section et classement « a controler » : un lot de photos automatiques n'est pas un constat (revue G2, MAJEUR 1)", () => {
  const lots = [...Array.from({ length: 10 }, (_, i) => lot(i, "2026-11-20")), ...Array.from({ length: 10 }, (_, i) => lot(10 + i, "2026-11-25"))];

  it("l'historique d'un troncon qui ne porte que des lots est vide (total, proposes, dates)", async () => {
    const v = await voletConstats(depot(lots), "T");
    expect(v?.historique.total).toBe(0);
    expect(v?.liste).toEqual([]);
    expect(v?.historique.dernierConstat ?? null).toBeNull();
  });

  it("un troncon qui ne porte que des lots n'est pas classe et reste compte « sans constat »", async () => {
    const r = await aControler(depot(lots), { regionIds: null, limite: 50, maintenant: new Date("2026-12-01T00:00:00Z") });
    expect(r.lignes).toEqual([]);
    expect(r.totalClasses).toBe(0);
    expect(r.sansConstatSurLeReseau).toBe(1);
    expect(r.constatsLus).toBe(0);
  });

  it("une observation ordinaire du meme troncon reste comptee (contre-epreuve)", async () => {
    const ordinaire: Obs = { id: "o-1", tronconId: "T", type: "DEGRADATION", gravite: "FORTE", statut: "PROPOSEE", observeA: new Date("2026-11-26T08:00:00Z"), natureCapture: null };
    const v = await voletConstats(depot([...lots, ordinaire]), "T");
    expect(v?.historique.total).toBe(1);
    expect(v?.liste.map((c) => c.id)).toEqual(["o-1"]);
    const r = await aControler(depot([...lots, ordinaire]), { regionIds: null, limite: 50, maintenant: new Date("2026-12-01T00:00:00Z") });
    expect(r.constatsLus).toBe(1);
    expect(r.lignes.map((l) => l.tronconId)).toEqual(["T"]);
  });
});
