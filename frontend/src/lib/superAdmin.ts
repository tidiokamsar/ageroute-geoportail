/**
 * ADMIN SUPER-UTILISATEUR, cote interface (decision de l'utilisateur du 15/12/2026 ; serveur : backend/src/governance/super-admin.ts).
 *
 * Un ADMIN valide, approuve et tranche aussi ce qu'il a lui-meme produit : l'interface ne lui masque plus ces actions et ne lui affiche
 * plus « vous ne pouvez pas trancher ce que vous avez propose ». La regle reste entiere pour GESTIONNAIRE, INSPECTEUR et LECTEUR.
 * Masquer ou montrer un bouton n'est jamais une protection : le serveur reste seul juge.
 */
export function estSuperAdmin(role: string | null | undefined): boolean {
  return role === "ADMIN";
}

/** Note affichee a un ADMIN qui tranche sa propre production : l'action lui est ouverte, et elle est tracee comme telle. */
export const NOTE_AUTO_VALIDATION_ADMIN =
  "Vous êtes administrateur : vous pouvez trancher ce que vous avez vous-même produit. La décision est tracée comme une auto-validation d'administrateur.";
