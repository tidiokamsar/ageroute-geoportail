import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("catalogue local des localités", () => {
  it("charge les localités OSM, accepte les variantes et conserve leur attribution", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        manifeste: { source: "OpenStreetMap", sourceUrl: "https://example.test/source", dateExtrait: "2026-12-16" },
        localites: [
          { id: "osm:node:1", nom: "Kamsar", lat: 10.65, lon: -14.62, region: "Boké", niveau: "Ville (OSM)", prefecture: "Boké", aliases: [] },
          { id: "osm:node:2", nom: "Tanéné", lat: 10.25, lon: -13.2, region: "Boké", niveau: "Village (OSM)", prefecture: "Boffa", aliases: [] },
          { id: "osm:node:3", nom: "Yembering", lat: 11.81, lon: -12.35, region: "Labé", niveau: "Bourg (OSM)", prefecture: "Labé", aliases: ["Yimbéring"] },
          { id: "osm:node:4", nom: "Tougué", lat: 11.3, lon: -11.67, region: "Labé", niveau: "Préfecture (OSM)", prefecture: null, aliases: [] },
        ],
      }),
    }));

    const { chargerCatalogueVilles, chercherVilles, libelleVille } = await import("./villes");
    const catalogue = await chargerCatalogueVilles();

    expect(chercherVilles("Kamsar", 8, catalogue.localites)[0].nom).toBe("Kamsar");
    expect(chercherVilles("tanene", 8, catalogue.localites)[0].nom).toBe("Tanéné");
    expect(chercherVilles("yimbering", 8, catalogue.localites)[0].nom).toBe("Yembering");
    expect(libelleVille(catalogue.localites.find((v) => v.nom === "Yembering")!)).toContain("Labé");
    expect(catalogue.manifeste?.dateExtrait).toBe("2026-12-16");
  });
});