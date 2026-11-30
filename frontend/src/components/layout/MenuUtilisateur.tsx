import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, CircleUser, KeyRound, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { MenuDeroulant, type ElementMenu } from "../ui/MenuDeroulant";
import { useSessionLocaleOptionnelle } from "../../session/useSessionLocale";
import { DialogueDeconnexion } from "../session/DialogueDeconnexion";
import { PanneauSessionLocale } from "../session/PanneauSessionLocale";

/**
 * Menu du compte (chantier « Simplification de la navigation », section 7.1) : regroupe dans un seul menu deroulant les cinq
 * commandes de compte qui occupaient l'en-tete (nom, role, Securite du compte, Session locale, Deconnexion, Deconnecter tous les
 * appareils). Les gestes sont INCHANGES : la deconnexion passe toujours par le dialogue qui dit ce qui reste sur le telephone,
 * le panneau de session locale est le meme.
 *
 * Le role reste VISIBLE dans le bouton (badge) : c'est l'information que l'agent verifie d'un coup d'oeil. Le menu deroulant est
 * `MenuDeroulant` (voir ce composant pour l'ecart avec le DropdownMenu Radix).
 * Cibles tactiles de 44 px sous xl, comme les autres commandes de l'en-tete.
 */
export function MenuUtilisateur() {
  const { user, logout, logoutAll } = useAuth();
  const navigate = useNavigate();
  // Hors fournisseur de session locale (composant isole), la deconnexion part directement, comme avant.
  const sessionLocale = useSessionLocaleOptionnelle();
  const [dialogue, setDialogue] = useState<"DECO" | "TOUS" | "PANNEAU" | null>(null);
  if (!user) return null;

  const elements: ElementMenu[] = [
    { id: "securite", libelle: "Sécurité du compte", icone: ShieldCheck, onSelect: () => navigate("/securite") },
    ...(sessionLocale ? [{ id: "session", libelle: "Session locale", icone: KeyRound, onSelect: () => setDialogue("PANNEAU") }] : []),
    { id: "deco", libelle: "Déconnexion", icone: LogOut, separe: true, onSelect: () => (sessionLocale ? setDialogue("DECO") : void logout()) },
    { id: "tous", libelle: "Déconnecter tous les appareils", icone: MonitorSmartphone, onSelect: () => (sessionLocale ? setDialogue("TOUS") : void logoutAll()) },
  ];

  return (
    <>
      <MenuDeroulant
        classeBouton="inline-flex min-h-[44px] max-w-[16rem] items-center gap-2 rounded-md px-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-navy xl:min-h-9"
        titreBouton="Mon compte : sécurité, session locale, déconnexion"
        contenuBouton={<>
          <CircleUser className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="hidden truncate xl:inline">{user.nomComplet}</span>
          <span className="sr-only">Mon compte</span>
          {/* Le role reste lisible d'un coup d'oeil. */}
          <span className="rounded-md bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">{user.role}</span>
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
        </>}
        entete={<>
          <span className="block truncate font-semibold text-navy">{user.nomComplet}</span>
          <span className="block text-xs text-gray-700">Rôle : {user.role}</span>
        </>}
        elements={elements}
      />
      {sessionLocale && (
        <>
          <DialogueDeconnexion ouvert={dialogue === "DECO"} surFermer={() => setDialogue(null)} />
          <DialogueDeconnexion ouvert={dialogue === "TOUS"} surFermer={() => setDialogue(null)} tous />
          <PanneauSessionLocale ouvert={dialogue === "PANNEAU"} surFermer={() => setDialogue(null)} />
        </>
      )}
    </>
  );
}
