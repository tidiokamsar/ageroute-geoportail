import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * Compteur « À valider ». Ce que ces tests defendent :
 *   - le chiffre vient des requetes des ecrans (memes adresses) ; une liste tronquee (curseur suivant) donne « 100+ », jamais un total invente ;
 *   - aucune requete n'est lancee pour un onglet refuse a ce compte (pas de 403 provoque par le menu) ;
 *   - le compteur de l'espace n'apparait que quand toutes ses sources ont repondu.
 */
const h = vi.hoisted(() => ({ user: { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] } as Record<string, unknown> }));
const reponses = vi.hoisted(() => ({ map: new Map<string, unknown>(), appels: [] as string[] }));
vi.mock("../../lib/auth", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      reponses.appels.push(url);
      for (const [cle, data] of reponses.map) if (url.includes(cle)) return { data };
      throw new Error(`inattendu ${url}`);
    }),
  },
}));

import { useCompteursAValider } from "./useCompteursAValider";

function rendre() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const enveloppe = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useCompteursAValider(), { wrapper: enveloppe });
}

beforeEach(() => {
  reponses.appels.length = 0;
  reponses.map = new Map<string, unknown>([
    ["/v2/defauts?statut=A_VALIDER", { defauts: new Array(100).fill({}), curseurSuivant: "c" }],
    ["/v2/observations?statut=PROPOSEE", { observations: [{}, {}], curseurSuivant: null }],
    ["/v2/portions?statut=A_VALIDER", { portions: [{}], curseurSuivant: null }],
    ["/v2/sync/conflits", { conflits: [], total: 3, tronque: false }],
    ["/mises-a-jour", { items: [{}, {}], suivant: null }],
  ]);
});

describe("useCompteursAValider", () => {
  it("GESTIONNAIRE : chaque onglet a son chiffre, « 102+ » quand une liste est tronquee, et le total de l'espace", async () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] };
    const { result } = rendre();
    await waitFor(() => expect(result.current.espace).not.toBeNull());
    expect(result.current.onglets["/inspections/defauts/validation"]?.texte).toBe("102+");
    expect(result.current.onglets["/portions/validation"]?.texte).toBe("1");
    expect(result.current.onglets["/inspections/conflits"]?.texte).toBe("3");
    expect(result.current.onglets["/inspections/mises-a-jour"]?.texte).toBe("2");
    expect(result.current.espace?.texte).toBe("108+");
    expect(result.current.espace?.description).toBe("108+ éléments en attente de décision");
    // Ni imports, ni tronçons à vérifier : pas de total « à traiter » a reprendre.
    expect(reponses.appels.some((u) => u.includes("/imports") || u.includes("a-controler"))).toBe(false);
  });

  it("INSPECTEUR : seule la liste des portions est demandee (les autres routes lui sont refusees)", async () => {
    h.user = { id: "u", role: "INSPECTEUR", modulesAutorises: ["inspections"] };
    const { result } = rendre();
    await waitFor(() => expect(result.current.espace?.texte).toBe("1"));
    expect(reponses.appels.every((u) => u.includes("/v2/portions"))).toBe(true);
  });

  it("une source en erreur : pas de total d'espace (une somme partielle serait fausse)", async () => {
    h.user = { id: "u", role: "GESTIONNAIRE", modulesAutorises: ["inspections"] };
    reponses.map.delete("/v2/sync/conflits");
    const { result } = rendre();
    await waitFor(() => expect(result.current.onglets["/portions/validation"]?.texte).toBe("1"));
    await waitFor(() => expect(reponses.appels.some((u) => u.includes("/v2/sync/conflits"))).toBe(true));
    expect(result.current.espace).toBeNull();
  });
});
