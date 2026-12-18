import { describe, expect, it, vi } from "vitest";
import { cheminEntrePoints, type DepotChemin } from "./chemin.service";

const a = { lat: 11.319, lon: -12.29 };
const b = { lat: 10.387, lon: -9.305 };
const jonction: [number, number] = [-11, 10.45];
const lignes = [
  { id: "rn-ouest", coords: [[a.lon, a.lat], jonction], longueurM: 170_000 },
  { id: "rn-est", coords: [jonction, [b.lon, b.lat]], longueurM: 185_000 },
].map((t) => ({
  ...t, code: t.id, nom: t.id, classe: "RN", sourceReference: null, etat: "BON", region: "Guinée",
  geojson: JSON.stringify({ type: "LineString", coordinates: t.coords }),
}));

describe("calcul interurbain par réseau national", () => {
  it("essaie le corridor borné quand la boîte du réseau complémentaire dépasse le plafond", async () => {
    const charges: (number | null)[] = [];
    const query = vi.fn(async (sql: TemplateStringsArray, ...args: unknown[]) => {
      const requete = sql.join("?");
      if (requete.includes("ST_LineLocatePoint")) {
        const depart = args[0] === a.lon;
        const ligne = depart ? lignes[0] : lignes[1];
        return [{ ...ligne, distanceM: 0, abscisseM: depart ? 0 : ligne.longueurM }];
      }
      if (requete.includes("ST_MakeEnvelope")) {
        const perimetre = args[4] as string;
        const largeur = args.find((x) => x === 40_000 || x === 90_000) as number | undefined;
        charges.push(largeur ?? null);
        if (perimetre === "national") return [lignes[0]];
        if (!largeur) return Array.from({ length: 20_001 }, () => lignes[0]);
      }
      return lignes;
    });
    const trajet = await cheminEntrePoints({ $queryRaw: query as unknown as DepotChemin["$queryRaw"] }, a, b);
    expect(trajet.troncons.map((t) => t.id)).toEqual(["rn-ouest", "rn-est"]);
    expect(charges).toContain(40_000);
    expect(charges).not.toContain(90_000);
    expect(trajet.avertissements.join(" ")).toContain("corridor de 40 km");
  });
  it("relie les deux villes sans charger les voies locales de toute l’emprise", async () => {
    const query = vi.fn(async (sql: TemplateStringsArray, ...args: unknown[]) => {
      const requete = sql.join("?");
      if (requete.includes("ST_LineLocatePoint")) {
        expect(args[2]).toBe("national");
        const depart = args[0] === a.lon;
        const ligne = depart ? lignes[0] : lignes[1];
        return [{ ...ligne, distanceM: 0, abscisseM: depart ? 0 : ligne.longueurM }];
      }
      if (requete.includes("ST_MakeEnvelope")) {
        expect(args[4]).toBe("national");
        expect(requete).toContain('t."classe" = \'RN\'');
        expect(args[11]).toMatchObject({ sql: expect.stringContaining('ir."categorie" = \'COUPURE\'') });
      }
      return lignes;
    });
    const trajet = await cheminEntrePoints({ $queryRaw: query as unknown as DepotChemin["$queryRaw"] }, a, b);
    expect(trajet.troncons.map((t) => t.trace)).toEqual(lignes.map((t) => t.coords));
    expect(trajet.longueurM).toBe(355_000);
    expect(query).toHaveBeenCalledTimes(4);
  });

  it("préfère une route raccordée à la voie isolée la plus proche de l’arrivée", async () => {
    const isolee = { ...lignes[1], id: "isolee", geojson: JSON.stringify({
      type: "LineString", coordinates: [[b.lon, b.lat + 0.002], [b.lon, b.lat + 0.004]],
    }) };
    const query = vi.fn(async (sql: TemplateStringsArray, ...args: unknown[]) => {
      const requete = sql.join("?");
      if (requete.includes("ST_LineLocatePoint")) {
        if (args[0] === a.lon) return [{ ...lignes[0], distanceM: 0, abscisseM: 0 }];
        return [
          { ...isolee, distanceM: 10, abscisseM: 0 },
          { ...lignes[1], distanceM: 250, abscisseM: lignes[1].longueurM },
        ];
      }
      return requete.includes("ST_MakeEnvelope") ? [...lignes, isolee] : lignes;
    });
    const trajet = await cheminEntrePoints({ $queryRaw: query as unknown as DepotChemin["$queryRaw"] }, a, b);
    expect(trajet.arrivee).toMatchObject({ tronconId: "rn-est", accrochageM: 250 });
    expect(trajet.troncons.map((t) => t.id)).toEqual(["rn-ouest", "rn-est"]);
  });
});
