import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import { ChevronDown, ChevronsLeft, ChevronsRight, MoreHorizontal } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { GlobalSearch } from "./GlobalSearch";
import {
  ESPACES, entreeEspace, espacePourChemin, espacesDuMenu, espacesVisibles, modeTerrainDisponible, type Espace,
} from "../../lib/navigation";

/**
 * Menu lateral : les 7 espaces de travail, le bouton du mode terrain en tete, l'administration epinglee en bas.
 *
 * Chantier « Simplification de la navigation » (docs/ux/PROMPT_MAITRE_SIMPLIFICATION_NAVIGATION.md, section 7.1). Tout vient de
 * `lib/navigation.ts` : ce composant n'a AUCUNE liste de liens ni aucune regle de droit a lui.
 *
 *   - L'entree active est l'ESPACE de la page courante (`espacePourChemin`), jamais deux a la fois : la sous-page est
 *     designee par la barre d'onglets de l'espace, pas par le menu.
 *   - Repliable en barre d'icones (64 px) sur grand ecran ; la preference est memorisee (localStorage, sous try/catch : en
 *     navigation privee ou stockage bloque, le menu s'ouvre deplie et rien ne casse). Replie, chaque entree garde son libelle
 *     pour les lecteurs d'ecran (texte masque visuellement + aria-label) et une infobulle (`title`).
 *   - Sur telephone, le tiroir est conserve tel quel : fond cliquable, Echap, recherche globale embarquee.
 *   - Changer de page ou replier le menu ne demonte jamais le contenu (le menu est un frere de la page, pas son parent) :
 *     un releve de roulage en cours continue.
 */

const CLE_REPLIE = "bdri.menu.replie";

function lireReplie(): boolean {
  try { return window.localStorage.getItem(CLE_REPLIE) === "1"; } catch { return false; }
}
function ecrireReplie(v: boolean): void {
  try { window.localStorage.setItem(CLE_REPLIE, v ? "1" : "0"); } catch { /* stockage indisponible : preference non memorisee */ }
}

/** Compteur facultatif affiche a cote d'un espace (« À valider »). Fourni par l'appelant, jamais invente ici. */
export type CompteurEspace = { texte: string; description: string } | null;

function EntreeMenu({
  to, libelle, titre, icone: Icone, actif, replie, compteur, variante = "normale",
}: {
  to: string; libelle: string; titre: string; icone: Espace["icone"]; actif: boolean; replie: boolean;
  compteur?: CompteurEspace; variante?: "normale" | "terrain";
}) {
  const nomAccessible = compteur ? `${libelle}, ${compteur.description}` : libelle;
  return (
    <Link
      to={to}
      aria-current={actif ? "page" : undefined}
      title={replie ? `${libelle} : ${titre}` : titre}
      aria-label={replie ? nomAccessible : undefined}
      className={clsx(
        "relative flex min-h-[44px] items-center gap-3 border-l-2 px-5 py-2 text-sm transition",
        replie && "md:justify-center md:px-0",
        variante === "terrain"
          ? clsx("mx-3 rounded-md border-l-0 font-semibold", replie && "md:mx-2", actif ? "bg-gold text-navy ring-2 ring-white" : "bg-gold text-navy hover:bg-gold/90")
          : actif
            ? "bg-navy2 border-gold text-white font-medium"
            : "border-transparent text-white/70 hover:bg-navy2/60 hover:text-white",
      )}
    >
      <Icone className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className={clsx("min-w-0 flex-1", replie && "md:sr-only")}>{libelle}</span>
      {compteur && (
        <span className={clsx("rounded-full bg-gold px-2 py-0.5 text-xs font-bold text-navy", replie && "md:absolute md:ml-6 md:-mt-6")}>
          {compteur.texte}
          <span className="sr-only"> {compteur.description}</span>
        </span>
      )}
    </Link>
  );
}

export function Sidebar({
  open = false, onClose, compteurs = {},
}: {
  open?: boolean;
  onClose?: () => void;
  /** Compteurs par espace (cle : id d'espace). */
  compteurs?: Partial<Record<Espace["id"], CompteurEspace>>;
}) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [replie, setReplie] = useState(lireReplie);
  const [autresOuverts, setAutresOuverts] = useState(false);
  const idAutres = useId();
  const idNav = useId();

  // Le tiroir mobile se fermait a la souris seulement (clic sur le fond). Echap le ferme aussi :
  // c'est l'equivalent clavier qu'exige le paragraphe 7.11 (WCAG 2.1.1, clavier).
  useEffect(() => {
    if (!open || !onClose) return;
    const surTouche = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [open, onClose]);

  const basculerRepli = () => setReplie((v) => { ecrireReplie(!v); return !v; });

  const actif = espacePourChemin(pathname)?.id;
  const { principaux, autres } = espacesDuMenu(user);
  // L'espace de la page courante est toujours visible : s'il est parmi les « autres », le groupe s'ouvre.
  const autresAffiches = autresOuverts || autres.some((e) => e.id === actif);
  const administration = espacesVisibles(user, "bas");
  const terrain = ESPACES.find((e) => e.id === "terrain");
  const terrainDisponible = modeTerrainDisponible(user) && terrain;

  const entree = (e: Espace): ReactNode => {
    const to = entreeEspace(e, user);
    if (!to) return null;
    return (
      <EntreeMenu key={e.id} to={to} libelle={e.libelle} titre={e.question} icone={e.icone} actif={actif === e.id} replie={replie} compteur={compteurs[e.id]} />
    );
  };

  return (
    <>
      {/* Fond cliquable pour fermer le tiroir sur mobile. Raccourci souris : l'equivalent
          clavier est Echap (effet ci-dessus). Le fond est masque aux lecteurs d'ecran. */}
      {open && <div aria-hidden="true" className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={onClose} />}
      <aside
        className={clsx(
          "no-print fixed md:static inset-y-0 left-0 z-40 w-64 bg-navy text-white flex flex-col h-screen transform transition-[transform,width] md:translate-x-0",
          replie && "md:w-16",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <Link to="/" className={clsx("px-5 py-5 border-b border-white/10 flex items-center gap-2.5", replie && "md:px-2 md:justify-center")} title="Accueil : vue d'ensemble">
          <img src="/icons/ageroute-logo.png" alt="AGEROUTE" className="h-9 w-auto bg-white rounded p-0.5" />
          <div className={clsx(replie && "md:sr-only")}>
            <h1 className="text-base font-bold leading-tight">BDRI</h1>
            <p className="text-xs text-white/70 mt-0.5">AGEROUTE Guinée</p>
          </div>
        </Link>
        {/* Sur telephone, la recherche globale de l'en-tete est masquee (md:) : le tiroir
            est le seul endroit ou elle existe. Sans lui, chercher exigerait un ordinateur. */}
        <div className="md:hidden px-4 pt-3">
          <GlobalSearch />
        </div>
        <nav id={idNav} aria-label="Menu principal" className="flex-1 overflow-y-auto py-3">
          {terrainDisponible && (
            <div className="mb-3">
              <EntreeMenu
                to="/terrain" libelle="Passer en mode terrain" titre={terrain.question} icone={terrain.icone}
                actif={actif === "terrain"} replie={replie} variante="terrain"
              />
            </div>
          )}
          <ul className="space-y-0.5">
            {principaux.map((e) => <li key={e.id}>{entree(e)}</li>)}
          </ul>
          {autres.length > 0 && (
            <div className="mt-3">
              <button
                type="button"
                aria-expanded={autresAffiches}
                aria-controls={idAutres}
                onClick={() => setAutresOuverts((v) => !v)}
                title="Les autres espaces auxquels vous avez accès"
                aria-label={replie ? `Autres espaces (${autres.length})` : undefined}
                className={clsx(
                  "flex min-h-[44px] w-full items-center gap-3 px-5 py-2 text-left text-xs font-semibold tracking-wide text-white/70 hover:bg-navy2/60 hover:text-white",
                  replie && "md:justify-center md:px-0",
                )}
              >
                <MoreHorizontal className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className={clsx("flex-1", replie && "md:sr-only")}>Autres espaces ({autres.length})</span>
                <ChevronDown className={clsx("h-4 w-4 shrink-0 transition-transform", autresAffiches && "rotate-180", replie && "md:hidden")} aria-hidden="true" />
              </button>
              {autresAffiches && (
                <ul id={idAutres} className="space-y-0.5">
                  {autres.map((e) => <li key={e.id}>{entree(e)}</li>)}
                </ul>
              )}
            </div>
          )}
        </nav>
        {administration.length > 0 && (
          <div className="border-t border-white/10 py-2">
            <ul>{administration.map((e) => <li key={e.id}>{entree(e)}</li>)}</ul>
          </div>
        )}
        <div className="hidden md:block border-t border-white/10">
          <button
            type="button"
            onClick={basculerRepli}
            aria-controls={idNav}
            aria-expanded={!replie}
            aria-label={replie ? "Déplier le menu" : "Réduire le menu"}
            title={replie ? "Déplier le menu" : "Réduire le menu en barre d'icônes"}
            className={clsx("flex min-h-[44px] w-full items-center gap-3 px-5 py-2 text-xs text-white/70 hover:bg-navy2/60 hover:text-white", replie && "justify-center px-0")}
          >
            {replie ? <ChevronsRight className="h-5 w-5" aria-hidden="true" /> : <ChevronsLeft className="h-5 w-5" aria-hidden="true" />}
            {!replie && <span>Réduire le menu</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
