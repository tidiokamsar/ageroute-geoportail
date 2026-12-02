import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";

/** Rend un element de navigation (menu, onglets) a une adresse, avec un client de requetes (la recherche globale en a besoin). */
export function rendreA(element: ReactElement, chemin = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[chemin]}>{element}</MemoryRouter></QueryClientProvider>);
}

/** Libelles des liens marques comme page courante (aria-current="page"). */
export const liensActifs = () =>
  screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page").map((l) => l.getAttribute("aria-label") ?? l.textContent);

/** Adresses de tous les liens rendus. */
export const adresses = () => screen.queryAllByRole("link").map((l) => l.getAttribute("href"));
