import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PreuveRp, ReponsePreuvesRp } from "../../lib/roadprogressApi";
import { PreuvesProjet } from "./PreuvesProjet";

/**
 * Index des preuves (Lot 3 IQ, §8) : ce que ces tests défendent.
 *   - la règle de prudence est affichée PRÈS des médias, pas dans un hors-texte ;
 *   - les métadonnées manquantes s'affichent « Non renseigné », jamais comblées ;
 *   - les trois temps (capture, dépôt, validation) restent distincts et libellés ;
 *   - chaque média porte « Lien confirmé », jamais une proximité ;
 *   - la vidéo est dite « non disponible » avec SA raison, servie par l'API ;
 *   - les notes vocales ne se chargent qu'à la demande, jamais par URL en dur ;
 *   - les filtres sont transmis à l'unique lecture serveur.
 */

const { lire, get } = vi.hoisted(() => ({ lire: vi.fn(), get: vi.fn() }));
vi.mock("../../lib/roadprogressApi", () => ({ lirePreuvesProjet: lire }));
vi.mock("../../lib/api", () => ({ api: { get } }));

const photo: PreuveRp = {
  id: "m1", source: "OBSERVATION", type: "PHOTO", fichier: "abc.jpg", moduleSource: "inspections", vignette: null,
  identite: { mimeType: "image/jpeg", tailleOctets: 1048576, sha256: "fa11e...1", format: "jpg" },
  temps: { captureLe: "2026-05-01T08:00:00.000Z", deposeLe: "2026-05-02T09:00:00.000Z", valideLe: "2026-05-03T10:00:00.000Z" },
  position: { lat: 9.64, lon: -13.59, precisionM: 5, cap: 45, source: "Coordonnées déclarées à la capture par l'appareil de terrain (aucune vérification du serveur)" },
  auteur: "Agent synthétique",
  rattachement: { typeLien: "CONFIRME", detail: "Photo d'une observation du chantier", observationId: "o1", ouvrageId: null },
  etatConstat: { statut: "VALIDEE", date: "2026-05-03T10:00:00.000Z", decidePar: "Validateur synthétique" },
};

const photoOt: PreuveRp = {
  ...photo, id: "m2", source: "ORDRE_TRAVAUX", type: "PHOTO_OT", fichier: "ot.jpg", moduleSource: "ordres-travaux",
  identite: { mimeType: null, tailleOctets: null, sha256: null, format: "jpg" },
  temps: { captureLe: "2026-03-01T06:00:00.000Z", deposeLe: null, valideLe: null },
  position: { lat: 9.66, lon: -13.57, precisionM: null, cap: null, source: "Coordonnées déclarées au dépôt de la photo d'ordre de travaux (aucune vérification du serveur)" },
  auteur: null, etatConstat: null,
  rattachement: { typeLien: "CONFIRME", detail: "Photo d'un ordre de travaux du chantier", otId: "ot1", ouvrageId: "oa1" },
};

const note: PreuveRp = {
  ...photo, id: "m3", type: "AUDIO", fichier: "note.weba",
  identite: { mimeType: "audio/webm", tailleOctets: 48000, sha256: "fa11e...2", format: "weba" },
  temps: { captureLe: "2026-05-01T08:30:00.000Z", deposeLe: "2026-05-02T09:00:00.000Z", valideLe: null },
  rattachement: { typeLien: "CONFIRME", detail: "Note vocale d'une observation du chantier", observationId: "o1" },
};

const reponse = (medias: PreuveRp[]): ReponsePreuvesRp => ({
  medias,
  comptes: { observations: medias.filter((m) => m.source === "OBSERVATION").length, defauts: 0, ordresTravaux: medias.filter((m) => m.source === "ORDRE_TRAVAUX").length, documents: 0, ouvrages: 0, total: medias.length },
  tronque: { observations: false, defauts: false, ordresTravaux: false, documents: false, ouvrages: false },
  modules: { inspections: true, "ordres-travaux": true, documents: true, ouvrages: true },
  capacites: {
    vignettes: { disponible: true, raison: "Vignettes 480 px dérivées des originaux dans uploads/photos/vignettes." },
    video: { disponible: false, raison: "Aucune source vidéo n'existe dans les modules." },
    liensProposes: { disponible: false, raison: "La table des liens « proposés » n'existe pas dans le dépôt." },
  },
  note: "Métadonnées seulement : chaque fichier passe par la chaîne authentifiée du module source.",
});

function montrer(medias: PreuveRp[]) {
  lire.mockResolvedValue(reponse(medias));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PreuvesProjet projetId="c1" ouvrages={[{ id: "oa1", nom: "Pont de Kolente" }]} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  lire.mockReset();
  get.mockReset().mockRejectedValue(new Error("Fichier absent de la fixture"));
});

describe("index des preuves d'un projet", () => {
  it("affiche la règle de prudence et les comptes dans le périmètre, jamais présentés comme un avancement", async () => {
    montrer([photo]);
    expect(await screen.findByRole("note")).toHaveTextContent(/ne certifie ni quantité exécutée/);
    const comptes = await screen.findByText(/média\(s\) accessible\(s\)/);
    expect(comptes).toHaveTextContent(/1 média\(s\) accessible\(s\)/);
    expect(comptes.textContent).not.toMatch(/avancement/);
  });

  it("affiche les trois temps distincts, l'empreinte, et « Non renseigné » quand la source ne porte pas la valeur", async () => {
    montrer([photo, photoOt]);
    expect(await screen.findByText(/capture : 1 mai 2026/)).toBeVisible();
    const resumes = screen.getAllByText("Toutes les métadonnées");
    fireEvent.click(resumes[0]);
    const details = resumes[0].closest("details")!;
    const dans = within(details as HTMLElement);
    expect(dans.getByText("fa11e...1")).toBeVisible();
    expect(dans.getByText(/Capture/)).toBeVisible();
    expect(dans.getByText(/date de dépôt, distincte de la capture/)).toBeVisible();
    expect(dans.getByText(/par Validateur synthétique/)).toBeVisible();
    fireEvent.click(resumes[1]);
    const detailsOt = resumes[1].closest("details")!;
    expect(detailsOt.textContent).toContain("Non renseigné");
    expect(detailsOt.textContent).toContain("le module source n'expose pas l'auteur des photos d'ordres de travaux");
  });

  it("porte le type de lien de chaque média : confirmé, jamais une proximité dans les cartes", async () => {
    montrer([photo, photoOt]);
    expect(await screen.findAllByText(/Lien confirmé \(/)).toHaveLength(2);
    // Les capacités repliées parlent de l'absence de proximité ; aucune CARTE de média n'en porte.
    for (const f of await screen.findAllByRole("figure")) expect(f.textContent).not.toMatch(/proximité/i);
  });

  it("dit la vidéo non disponible avec sa raison servie par l'API", async () => {
    montrer([photo]);
    fireEvent.click(await screen.findByText(/Capacités non disponibles/));
    expect(screen.getByText(/Lecture vidéo : Aucune source vidéo n'existe dans les modules\./)).toBeVisible();
    expect(screen.getByText(/La table des liens « proposés » n'existe pas dans le dépôt\./)).toBeVisible();
  });

  it("ne charge une note vocale qu'à la demande, par la chaîne authentifiée", async () => {
    montrer([note]);
    await screen.findByText(/1 média\(s\) accessible\(s\)/);
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Charger la note vocale" }));
    await waitFor(() => expect(get).toHaveBeenCalledWith("/photos/note.weba", expect.objectContaining({ responseType: "blob" })));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Note vocale inaccessible/);
  });

  it("transmet les filtres à l'unique lecture serveur et propose l'ouvrage par sa clé métier", async () => {
    montrer([photo]);
    await screen.findByText(/média\(s\) accessible\(s\)/);
    fireEvent.change(screen.getByRole("combobox", { name: "Type" }), { target: { value: "PHOTO" } });
    await waitFor(() => expect(lire).toHaveBeenLastCalledWith("c1", expect.objectContaining({ type: "PHOTO" })));
    fireEvent.change(screen.getByRole("combobox", { name: "Ouvrage (lien métier confirmé)" }), { target: { value: "oa1" } });
    await waitFor(() => expect(lire).toHaveBeenLastCalledWith("c1", expect.objectContaining({ ouvrage: "oa1" })));
    fireEvent.click(screen.getByRole("button", { name: "Effacer les filtres" }));
    await waitFor(() => expect(lire).toHaveBeenLastCalledWith("c1", {}));
  });

  it("pagine l'index, tente la vignette puis retombe sur l'original, les deux par la chaîne authentifiée", async () => {
    lire.mockResolvedValue(reponse(Array.from({ length: 14 }, (_, i) => ({ ...photo, id: `m${i}`, fichier: `p${i}.jpg` }))));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PreuvesProjet projetId="c1" ouvrages={[]} />
      </QueryClientProvider>,
    );
    await screen.findByText(/14 média\(s\) accessible\(s\)/);
    const appelsVignettes = () => get.mock.calls.filter(([u]) => String(u).includes("/photos/vignettes/")).length;
    const appelsOriginaux = () => get.mock.calls.filter(([u]) => String(u).includes("/photos/vignettes/") === false && String(u).startsWith("/photos/")).length;
    expect(appelsVignettes()).toBe(12); // 12 aperçus par page, chaque aperçu tente la dérivation d'abord
    expect(appelsOriginaux()).toBe(12); // la fixture refuse tout : chaque aperçu retombe sur l'original
    expect(get).toHaveBeenCalledWith("/photos/vignettes/p0.jpg", expect.objectContaining({ responseType: "blob" }));
    expect(get).toHaveBeenCalledWith("/photos/p0.jpg", expect.objectContaining({ responseType: "blob" }));
    fireEvent.click(screen.getByRole("button", { name: "Preuves suivantes" }));
    expect(screen.getByText("Page 2 sur 2")).toBeVisible();
    expect(appelsVignettes()).toBe(14);
    // Le repli de chaque aperçu suit le refus de sa vignette : on attend les deux dernières.
    await waitFor(() => expect(appelsOriginaux()).toBe(14));
  });
});
