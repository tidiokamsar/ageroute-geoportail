/**
 * Verrou de la capture automatique, par compte (revue du lot G2, mineurs 2 et 4 ; contrat G2, 14.6). Web Locks (`navigator.locks`).
 *
 * - Une capture qui tourne TIENT le verrou : un second onglet ne peut pas capturer en même temps (il le dit), et deux écrivains ne
 *   réécrivent jamais le même lot ouvert.
 * - Un lot resté « ouvert » alors que le verrou est LIBRE n'a plus personne pour le fermer (onglet tué, plantage) : la synchronisation et
 *   l'ouverture de l'écran le ferment, sous le verrou, puis il part comme toute saisie.
 * - Sans Web Locks (navigateur ancien) : aucun verrou ; seule l'ouverture de l'écran de roulage ferme un lot resté ouvert (comportement G2).
 */
type Verrous = { request: (nom: string, options: { ifAvailable: boolean }, fn: (verrou: unknown) => Promise<unknown>) => Promise<unknown> };

function verrous(): Verrous | null {
  const l = typeof navigator !== "undefined" ? (navigator as unknown as { locks?: Verrous }).locks : undefined;
  return l && typeof l.request === "function" ? l : null;
}

export const nomVerrouCapture = (userId: string) => `bdri-capture-${userId}`;

export function verrouxDisponibles(): boolean {
  return verrous() !== null;
}

/**
 * Exécute `fn` SEULEMENT si aucune capture ne tient le verrou (et le tient pendant `fn`). Rend `"OCCUPE"` si une capture tourne,
 * `"SANS_VERROU"` si le navigateur n'a pas de Web Locks (rien n'est exécuté : l'appelant décide).
 */
export async function siAucuneCapture<T>(userId: string, fn: () => Promise<T>): Promise<T | "OCCUPE" | "SANS_VERROU"> {
  const l = verrous();
  if (!l) return "SANS_VERROU";
  let resultat: T | "OCCUPE" = "OCCUPE";
  await l.request(nomVerrouCapture(userId), { ifAvailable: true }, async (verrou) => {
    if (!verrou) return;
    resultat = await fn();
  });
  return resultat;
}

/**
 * Rend le verrou SEULEMENT APRÈS la fin de la chaîne d'écritures de la capture (revue du lot, MOYEN 1). La chaîne est lue APRÈS les effets
 * du même rendu (micro-tâche) : la fermeture du lot qu'un arrêt y ajoute est donc comprise. Une écriture échouée rend aussi le verrou.
 */
export function rendreApresEcritures(chaine: () => Promise<unknown>, liberer: (() => void) | null): Promise<void> {
  return Promise.resolve().then(chaine).then(() => liberer?.(), () => liberer?.());
}

/**
 * Prend le verrou pour la durée d'une capture. Rend une fonction de libération, ou `null` si une autre capture le tient. Sans Web Locks,
 * rend une libération vide (la capture n'est pas empêchée).
 */
export async function prendreVerrouCapture(userId: string): Promise<(() => void) | null> {
  const l = verrous();
  if (!l) return () => undefined;
  let liberer: () => void = () => undefined;
  const tenu = new Promise<void>((r) => { liberer = r; });
  const obtenu = await new Promise<boolean>((repondre) => {
    void l.request(nomVerrouCapture(userId), { ifAvailable: true }, async (verrou) => {
      if (!verrou) { repondre(false); return; }
      repondre(true);
      await tenu;
    });
  });
  return obtenu ? liberer : null;
}
