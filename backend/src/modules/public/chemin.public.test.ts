import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calculer = vi.hoisted(() => vi.fn());
vi.mock("../../lib/prisma", () => ({ prisma: {} }));
vi.mock("../../geo/chemin.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../geo/chemin.service")>(),
  cheminEntrePoints: calculer,
}));

import { RefusChemin } from "../../geo/chemin.service";
import { cheminPublicHandler } from "./chemin.public";

const app = express();
app.get("/api/public/carte/chemin", cheminPublicHandler);
const url = "/api/public/carte/chemin";
const coords = { deLat: "11.32", deLon: "-12.28", versLat: "11.42", versLon: "-9.17" };
const troncon = {
  ordre: 1, id: "route-1", code: "RN5-1", nom: "RN5", classe: "RN", etat: "BON",
  longueurM: 11_000, parcourM: 9_000, partiel: true,
  trace: [[-12.28, 11.32], [-12.27, 11.30]], traceEntiere: [[-12.28, 11.32], [-12.265, 11.29]],
};
const trajet = {
  longueurM: 410_000,
  troncons: [{ ...troncon, sourceReference: "source interne" }],
  avertissements: ["Vérifier le détour.", "Un troncon n'est parcouru qu'en partie : changer son etat change l'etat du troncon ENTIER."],
  depart: { tronconId: "interne" },
};

beforeEach(() => { calculer.mockReset(); });

describe("itinéraire public", () => {
  it("utilise le calcul commun et ne rend que les champs publics", async () => {
    calculer.mockResolvedValue(trajet);
    const reponse = await request(app).get(url).query(coords);
    expect(reponse.status).toBe(200);
    expect(calculer).toHaveBeenCalledWith({}, { lat: 11.32, lon: -12.28 }, { lat: 11.42, lon: -9.17 });
    expect(reponse.body).toEqual({ longueurM: 410_000, troncons: [troncon], avertissements: ["Vérifier le détour."] });
  });

  it.each([
    { deLat: "" },
    { deLon: "Infinity" },
    { versLat: "91" },
    { versLon: ["-9.17", "-9.18"] },
    { tolerance: "500" },
  ])("refuse les coordonnées et paramètres invalides (%o)", async (surcharge) => {
    const reponse = await request(app).get(url).query({ ...coords, ...surcharge });
    expect(reponse.status).toBe(400);
    expect(reponse.body.code).toBe("PARAMETRES_INVALIDES");
    expect(calculer).not.toHaveBeenCalled();
  });

  it("renvoie le refus du graphe et aucun tronçon si le réseau est interrompu", async () => {
    calculer.mockRejectedValue(new RefusChemin("AUCUN_CHEMIN", "Aucun chemin continu."));
    const reponse = await request(app).get(url).query(coords);
    expect(reponse.status).toBe(422);
    expect(reponse.body).toEqual({ code: "AUCUN_CHEMIN", error: "Aucun chemin continu." });
  });

  it("borne les calculs simultanés et libère les places à la fin", async () => {
    let terminer!: () => void;
    const attente = new Promise<typeof trajet>((resolve) => { terminer = () => resolve(trajet); });
    calculer.mockReturnValue(attente);
    const actifs = [1, 2].map(() => request(app).get(url).query(coords).then((r) => r));
    try {
      await vi.waitFor(() => expect(calculer).toHaveBeenCalledTimes(2));
      const refus = await request(app).get(url).query(coords);
      expect(refus.status).toBe(503);
      expect(refus.headers["retry-after"]).toBe("5");
      expect(refus.body.code).toBe("CALCUL_OCCUPE");
      expect(calculer).toHaveBeenCalledTimes(2);
    } finally {
      terminer();
      await Promise.all(actifs);
    }
    expect((await request(app).get(url).query(coords)).status).toBe(200);
  });
});
