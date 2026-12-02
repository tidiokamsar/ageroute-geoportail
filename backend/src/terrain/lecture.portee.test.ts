import { describe, expect, it, vi } from "vitest";

vi.mock("../territoire/territoire.lecture", () => ({ regionsVisibles: vi.fn(async () => [3]) }));
vi.mock("../lib/prisma", () => ({ prisma: {} }));

import { porteeDeReleves, visibiliteReleve } from "./lecture";
import { Prisma } from "@prisma/client";

/**
 * D-C1-6 (01/12/2026) : le LECTEUR lit les releves comme un INSPECTEUR, c'est-a-dire SEULEMENT les siens et ceux de ses missions. La
 * portee est decidee ici, une fois, pour toutes les lectures `/v2/terrain` ; la preuve en base est dans le banc `mises-a-jour-terrain`.
 */
describe("porteeDeReleves : le LECTEUR n'est pas un responsable", () => {
  it.each(["LECTEUR", "INSPECTEUR"])("%s : portee restreinte a l'auteur et a ses missions", async (role) => {
    const p = await porteeDeReleves({ id: "l-1", role });
    expect(p).toEqual({ gestion: false, userId: "l-1", regions: [3] });
    const sql = visibiliteReleve(p, Prisma.sql`o."agentId"`, Prisma.sql`o."missionId"`);
    expect(sql.sql).toContain(`o."agentId" = ?`);
    expect(sql.values).toContain("l-1");
  });
  it.each(["ADMIN", "GESTIONNAIRE"])("%s : tous les releves du perimetre", async (role) => {
    expect((await porteeDeReleves({ id: "c-1", role })).gestion).toBe(true);
  });
});
