import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Filtre « route entre deux villes » de la liste des troncons : le corridor doit ARRIVER au service.
 *
 * Defaut corrige : le controleur lisait `req.query["corridor[latA]"]`, alors que l'analyseur de requete d'Express 4
 * (`qs`, mode « extended ») transforme `corridor[latA]=..` en objet `req.query.corridor.latA`. Le corridor n'etait donc
 * jamais transmis : la page affichait « Corridor 2 villes » sur une liste non filtree. Ces tests passent par une vraie
 * application Express et par l'URL qu'axios fabrique (crochets encodes), pas par un objet `query` construit a la main.
 */

const recu: { params: Record<string, unknown> | null } = { params: null };

vi.mock("./troncons.service", () => ({
  tronconsService: {
    list: vi.fn(async (p: Record<string, unknown>) => { recu.params = p; return { data: [], total: 0 }; }),
  },
}));

import { listHandler, lireCorridor } from "./troncons.controller";

function app() {
  const a = express();
  a.get("/api/troncons", listHandler);
  return a;
}

beforeEach(() => { recu.params = null; });

describe("le corridor de la liste des troncons arrive au service", () => {
  it("URL d'axios, crochets encodes : les quatre nombres arrivent au service", async () => {
    const r = await request(app()).get("/api/troncons?page=1&corridor%5BlatA%5D=11.29&corridor%5BlonA%5D=-13.49&corridor%5BlatB%5D=11.11&corridor%5BlonB%5D=-13.18");
    expect(r.status).toBe(200);
    expect(recu.params?.corridor).toEqual({ latA: 11.29, lonA: -13.49, latB: 11.11, lonB: -13.18 });
  });

  it("crochets non encodes : meme resultat", async () => {
    await request(app()).get("/api/troncons?corridor[latA]=11.29&corridor[lonA]=-13.49&corridor[latB]=11.11&corridor[lonB]=-13.18");
    expect(recu.params?.corridor).toEqual({ latA: 11.29, lonA: -13.49, latB: 11.11, lonB: -13.18 });
  });

  it("une seule ville (A seul) : autour de cette ville, B = A", async () => {
    await request(app()).get("/api/troncons?corridor%5BlatA%5D=11.29&corridor%5BlonA%5D=-13.49");
    expect(recu.params?.corridor).toEqual({ latA: 11.29, lonA: -13.49, latB: 11.29, lonB: -13.49 });
  });

  it("B a moitie defini : ignore, la liste n'est pas filtree", async () => {
    await request(app()).get("/api/troncons?corridor%5BlatA%5D=11.29&corridor%5BlonA%5D=-13.49&corridor%5BlatB%5D=11.11");
    expect(recu.params?.corridor).toBeUndefined();
  });

  it("A absent : ignore", async () => {
    await request(app()).get("/api/troncons?corridor%5BlatB%5D=11.11&corridor%5BlonB%5D=-13.18");
    expect(recu.params?.corridor).toBeUndefined();
  });

  it("sans corridor : aucun filtre", async () => {
    await request(app()).get("/api/troncons?page=1");
    expect(recu.params?.corridor).toBeUndefined();
  });
});

describe("lireCorridor", () => {
  const plein = { latA: "9.5", lonA: "-13.6", latB: "10.1", lonB: "-12.9" };

  it("lit l'objet que rend l'analyseur d'Express", () => {
    expect(lireCorridor({ corridor: plein })).toEqual({ latA: 9.5, lonA: -13.6, latB: 10.1, lonB: -12.9 });
  });

  it("lit aussi les cles plates (analyseur « simple »)", () => {
    expect(lireCorridor({ "corridor[latA]": "9.5", "corridor[lonA]": "-13.6", "corridor[latB]": "10.1", "corridor[lonB]": "-12.9" }))
      .toEqual({ latA: 9.5, lonA: -13.6, latB: 10.1, lonB: -12.9 });
  });

  it("refuse une coordonnee hors bornes, vide ou non numerique", () => {
    expect(lireCorridor({ corridor: { ...plein, latA: "95" } })).toBeUndefined();
    expect(lireCorridor({ corridor: { ...plein, lonB: "-181" } })).toBeUndefined();
    expect(lireCorridor({ corridor: { ...plein, latB: "" } })).toBeUndefined();
    expect(lireCorridor({ corridor: { ...plein, lonA: "abc" } })).toBeUndefined();
  });

  it("une valeur repetee : la premiere compte", () => {
    expect(lireCorridor({ corridor: { ...plein, latA: ["9.5", "1"] } })?.latA).toBe(9.5);
  });
});
