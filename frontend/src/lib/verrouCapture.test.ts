import { describe, expect, it, vi } from "vitest";
import { rendreApresEcritures } from "./verrouCapture";

/** Revue du lot (MOYEN 1) : le verrou de capture n'est rendu qu'après la dernière écriture en cours, y compris celles ajoutées au même rendu. */
describe("rendreApresEcritures", () => {
  it("ne rend pas le verrou tant que la chaîne d'écritures n'est pas finie, y compris une fermeture ajoutée après la demande", async () => {
    let finirPhoto: () => void = () => undefined;
    let chaine: Promise<unknown> = new Promise<void>((r) => { finirPhoto = r; });
    const liberer = vi.fn();
    const rendu = rendreApresEcritures(() => chaine, liberer);
    // Le même rendu ajoute la fermeture du lot APRÈS la demande de libération (effets de React, même passe).
    let finirFermeture: () => void = () => undefined;
    chaine = chaine.then(() => new Promise<void>((r) => { finirFermeture = r; }));
    await Promise.resolve(); await Promise.resolve();
    expect(liberer).not.toHaveBeenCalled();
    finirPhoto();
    await new Promise((r) => setTimeout(r, 0));
    expect(liberer).not.toHaveBeenCalled();
    finirFermeture();
    await rendu;
    expect(liberer).toHaveBeenCalledTimes(1);
  });
  it("une écriture échouée rend aussi le verrou", async () => {
    const liberer = vi.fn();
    await rendreApresEcritures(() => Promise.reject(new Error("stockage plein")), liberer);
    expect(liberer).toHaveBeenCalledTimes(1);
  });
});
