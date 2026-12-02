import { describe, expect, it } from "vitest";
import { parseApiError } from "./errors";

const reponse = (data: unknown) => ({ response: { data } });

describe("parseApiError", () => {
  it("lit `error` (routes historiques)", () => {
    expect(parseApiError(reponse({ error: "Tronçon introuvable" })).message).toBe("Tronçon introuvable");
  });

  it("lit `message` (routes /api/v2) : un refus 403 n'est plus « Une erreur est survenue »", () => {
    expect(parseApiError(reponse({ message: "Un objet ne peut pas être validé par la personne qui l'a produit.", motif: "AUTO_VALIDATION" })).message)
      .toBe("Un objet ne peut pas être validé par la personne qui l'a produit.");
  });

  it("`error` l'emporte sur `message` ; puis l'erreur de formulaire ; puis le message generique", () => {
    expect(parseApiError(reponse({ error: "A", message: "B" })).message).toBe("A");
    expect(parseApiError(reponse({ details: { formErrors: ["Formulaire invalide"] } })).message).toBe("Formulaire invalide");
    expect(parseApiError(reponse({})).message).toBe("Une erreur est survenue");
    expect(parseApiError(new Error("reseau")).message).toBe("Une erreur est survenue");
  });

  it("un `message` vide ou non textuel est ignore", () => {
    expect(parseApiError(reponse({ message: "   " })).message).toBe("Une erreur est survenue");
    expect(parseApiError(reponse({ message: { x: 1 } })).message).toBe("Une erreur est survenue");
  });

  it("garde les erreurs par champ", () => {
    expect(parseApiError(reponse({ error: "Validation", details: { fieldErrors: { nom: ["Requis"] } } })).fieldErrors).toEqual({ nom: ["Requis"] });
  });
});
