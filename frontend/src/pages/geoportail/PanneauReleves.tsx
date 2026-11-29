import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, WifiOff } from "lucide-react";
import { Checkbox } from "../../components/ui/checkbox";
import { cn } from "@/lib/utils";
import { PanneauRefusDroits } from "../../components/session/PanneauRefusDroits";
import { PropositionsLocales } from "../../components/terrain/PropositionsLocales";
import { useEnLigne } from "../../lib/terrainHooks";
import {
  FENETRES_JOURS, LIBELLE_NATURE, ZOOM_MINIMUM_RELEVES, jour, libelleEpingle, nomElement, phrasesSuperposition,
  type ElementSuperposition, type Epingle, type FenetreJours,
} from "../../lib/terrain";
import type { EtatCoucheReleves } from "./ReleveTerrainLayer";
import { COULEUR_NATURE, LETTRE_NATURE } from "./symbolesReleves";

/**
 * Contenu de la rubrique « Relevés terrain » du panneau des couches.
 *
 * Tout ce que la couche ne peut pas dire sur la carte est dit ICI, en texte : zoom insuffisant, chargement, erreur (avec reprise),
 * vue trop chargée, hors ligne, vide. Et deux listes sont l'ÉQUIVALENT CLAVIER de ce que la carte dessine : les relevés de la vue
 * (les épingles) et les constats non validés (la superposition). Chaque ligne est un bouton, atteignable sans la souris, qui ouvre le
 * même volet ou la même fiche ; les listes se paginent, aucun élément chargé n'en est exclu.
 */

export interface EtatSuperposition {
  chargement: boolean;
  erreur: string | null;
  nbTroncons: number;
  nbOuvrages: number;
  /** Éléments constatés que la carte ne peut pas dessiner (tronçon sans tracé chargé, ouvrage inconnu de la couche). */
  horsCarte: number;
  /** Le serveur a encore des éléments au-delà des pages suivies. */
  partiel: boolean;
}

const TAILLE_PAGE = 25;

const CLASSE_LIGNE = "flex w-full items-start gap-2 px-2 py-1.5 text-left text-[11px] hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-navy";

/** Liste repliable, paginée sans limite : « Voir la suite » ajoute une page et porte le focus sur sa première ligne. */
function ListePaginee<T>({ titre, nom, quoi, elements, cle, ligne }: {
  titre: string;
  nom: string;
  /** « relevés », « constats » : nomme le bouton de la suite. */
  quoi: string;
  elements: T[];
  cle: (e: T) => string;
  ligne: (e: T) => React.ReactNode;
}) {
  const [nb, setNb] = useState(TAILLE_PAGE);
  const liste = useRef<HTMLUListElement>(null);
  const aFocaliser = useRef<number | null>(null);
  useEffect(() => {
    if (aFocaliser.current === null) return;
    liste.current?.children[aFocaliser.current]?.querySelector("button")?.focus();
    aFocaliser.current = null;
  }, [nb]);

  return (
    <details className="rounded-md border border-gray-200">
      <summary className="cursor-pointer px-2 py-1 text-[11px] font-semibold text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-navy">{titre} ({elements.length})</summary>
      <ul ref={liste} aria-label={nom} className="max-h-56 divide-y divide-gray-100 overflow-y-auto">
        {elements.slice(0, nb).map((e) => <li key={cle(e)}>{ligne(e)}</li>)}
      </ul>
      {elements.length > nb && (
        <div className="flex flex-wrap items-center justify-between gap-1 border-t border-gray-100 px-2 py-1 text-[11px] text-gray-700">
          <span>{nb} affichés sur {elements.length}</span>
          <button
            type="button"
            aria-label={`Voir la suite des ${quoi}`}
            onClick={() => { aFocaliser.current = nb; setNb(nb + TAILLE_PAGE); }}
            className="font-semibold text-navy underline focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
          >
            Voir la suite
          </button>
        </div>
      )}
    </details>
  );
}

function Case({ coche, onChange, children, aide }: { coche: boolean; onChange: (v: boolean) => void; children: React.ReactNode; aide?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-gray-800">
      <Checkbox checked={coche} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <span>
        {children}
        {aide && <span className="block text-[11px] leading-snug text-gray-600">{aide}</span>}
      </span>
    </label>
  );
}

export function PanneauReleves({
  compteId, curseurActif = false, peutVoirReleves, actif, onActif, fenetre, onFenetre, substituer, onSubstituer, etat, superposition, selectionId, onChoisirEpingle, onReessayer,
  constats = [], onChoisirConstat, constatOuvrable,
}: {
  /** Éléments de la superposition, pour la liste (équivalent clavier des pastilles). */
  constats?: ElementSuperposition[];
  onChoisirConstat?: (e: ElementSuperposition) => void;
  /** Faux si la carte chargée ne porte pas la cible et ne peut pas en ouvrir la fiche : la ligne est alors du texte. */
  constatOuvrable?: (e: ElementSuperposition) => boolean;
  /** Compte courant : les propositions mises en quarantaine sur cet appareil (droits modifiés) ne sont montrées qu'à lui. */
  compteId?: string;
  /** Curseur temporel allumé : la superposition d'aujourd'hui n'est pas posée sur une date passée, et le panneau le dit. */
  curseurActif?: boolean;
  peutVoirReleves: boolean;
  actif: boolean;
  onActif: (v: boolean) => void;
  fenetre: FenetreJours;
  onFenetre: (f: FenetreJours) => void;
  substituer: boolean;
  onSubstituer: (v: boolean) => void;
  etat: EtatCoucheReleves | null;
  superposition: EtatSuperposition | null;
  selectionId?: string | null;
  onChoisirEpingle: (e: Epingle) => void;
  onReessayer: () => void;
}) {
  const enLigne = useEnLigne();
  const epingles = etat?.epingles ?? [];

  return (
    <div className="space-y-2">
      <Case coche={actif} onChange={onActif} aide="Relevés de terrain récents et marquage « constaté, non validé ». Une mise à jour proposée ne devient officielle qu'après validation par un autre responsable ; une inspection, elle, écrit directement l'état officiel.">
        <span className="font-medium text-navy">{peutVoirReleves ? "Relevés terrain" : "Constaté, non validé"}</span>
      </Case>

      {!enLigne && (
        <p role="status" className="flex items-start gap-1.5 rounded-md bg-gray-100 px-2 py-1.5 text-[11px] leading-snug text-gray-800">
          <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Hors ligne : les relevés déjà affichés restent visibles, les nouveaux ne se chargent pas.
        </p>
      )}

      {/* Les saisies de CET appareil ne dépendent pas du droit de lire les relevés : un changement de rôle ne doit pas les cacher
          alors qu'elles empêchent d'effacer le compte. Chacun ne se montre que s'il a quelque chose à dire. */}
      <PropositionsLocales compteId={compteId} />
      <PanneauRefusDroits compteId={compteId} files={["misesAJour"]} />

      {actif && (
        <div className="ml-6 space-y-2 border-l border-gray-100 pl-2">
          {peutVoirReleves && (
            <div role="radiogroup" aria-label="Période des relevés affichés" className="flex gap-1">
              {FENETRES_JOURS.map((j) => (
                <button
                  key={j} type="button" role="radio" aria-checked={fenetre === j} onClick={() => onFenetre(j)}
                  className={cn("flex-1 rounded-md border px-1.5 py-1.5 text-[11px] leading-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-navy", fenetre === j ? "border-navy bg-navy text-white" : "border-gray-300 text-gray-800 hover:bg-gray-50")}
                >
                  {j} jours
                </button>
              ))}
            </div>
          )}

          <Case coche={substituer} onChange={onSubstituer} aide="Le trait prend la couleur de l'état constaté. Le liseré et la pastille « constaté » restent toujours visibles.">
            <span className="text-[12px]">Afficher l'état constaté à la place de l'état officiel</span>
          </Case>

          {curseurActif && (
            <p role="status" className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-900">
              Curseur temporel actif : les constats d'aujourd'hui ne sont pas superposés à une date passée.
            </p>
          )}
          {superposition?.chargement && <p role="status" className="flex items-center gap-1 text-[11px] text-gray-700"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />Chargement des constats…</p>}
          {superposition?.erreur && <p role="alert" className="rounded-md bg-red-50 px-2 py-1.5 text-[11px] leading-snug text-red-900">Constats indisponibles : {superposition.erreur}</p>}
          {superposition && !superposition.chargement && !superposition.erreur && (
            <p className="text-[11px] leading-snug text-gray-700">
              {superposition.nbTroncons + superposition.nbOuvrages === 0
                ? "Aucun constat en attente de validation."
                : `${superposition.nbTroncons} tronçon${superposition.nbTroncons > 1 ? "s" : ""} et ${superposition.nbOuvrages} ouvrage${superposition.nbOuvrages > 1 ? "s" : ""} portent un constat non validé.`}
              {superposition.horsCarte > 0 && ` ${superposition.horsCarte} autre${superposition.horsCarte > 1 ? "s" : ""} ne peu${superposition.horsCarte > 1 ? "vent" : "t"} pas être dessiné${superposition.horsCarte > 1 ? "s" : ""} (tracé ou position absents de la carte chargée).`}
              {superposition.partiel && " La liste est incomplète : le serveur en a davantage."}
            </p>
          )}

          {!curseurActif && onChoisirConstat && constats.length > 0 && (
            <ListePaginee
              titre="Liste des constats non validés" nom="Constats non validés" quoi="constats"
              elements={constats} cle={(e) => `${e.entite}-${e.id}`}
              ligne={(e) => {
                const contenu = (
                  <span className="min-w-0">
                    <span className="block font-semibold text-gray-900">{e.entite === "TRONCON" ? "Tronçon" : "Ouvrage"} · {nomElement(e)}</span>
                    {phrasesSuperposition(e).map((p) => <span key={p} className="block text-gray-700">{p}</span>)}
                  </span>
                );
                return constatOuvrable && !constatOuvrable(e) ? (
                  <div className="px-2 py-1.5 text-[11px]">{contenu}<span className="block italic text-gray-700">Fiche indisponible : élément absent de la carte chargée.</span></div>
                ) : (
                  <button type="button" onClick={() => onChoisirConstat(e)} className={CLASSE_LIGNE}>{contenu}</button>
                );
              }}
            />
          )}

          {peutVoirReleves && etat && (
            <div className="space-y-1">
              {!etat.zoomSuffisant && (
                <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-900">
                  Rapprochez la vue pour afficher les épingles et les traces (zoom {ZOOM_MINIMUM_RELEVES} et plus, sur une zone de moins de 12 degrés).
                </p>
              )}
              {etat.zoomSuffisant && etat.chargement && <p role="status" className="flex items-center gap-1 text-[11px] text-gray-700"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />Chargement des relevés…</p>}
              {etat.zoomSuffisant && etat.erreur && (
                <div role="alert" className="rounded-md bg-red-50 px-2 py-1.5 text-[11px] leading-snug text-red-900">
                  <p>{etat.erreur}</p>
                  {epingles.length > 0 && <p className="mt-1">Les épingles affichées viennent de la requête précédente : elles peuvent ne pas correspondre à la vue ou à la période choisie.</p>}
                  <button type="button" onClick={onReessayer} className="mt-1 font-semibold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-navy">Réessayer</button>
                </div>
              )}
              {etat.zoomSuffisant && !etat.chargement && !etat.erreur && (
                <p className="text-[11px] leading-snug text-gray-700">
                  {epingles.length === 0 && etat.traces.length === 0
                    ? `Aucun relevé dans cette vue sur les ${fenetre} derniers jours.`
                    : `${epingles.length} relevé${epingles.length > 1 ? "s" : ""} et ${etat.traces.length} trace${etat.traces.length > 1 ? "s" : ""} de roulage dans la vue.`}
                  {etat.partiel && " D'autres relevés existent : rapprochez la vue pour les voir."}
                  {etat.tracesTronquees && " Des traces manquent : rapprochez la vue."}
                </p>
              )}

              {epingles.length > 0 && (
                <ListePaginee
                  titre="Liste des relevés de la vue" nom="Relevés de la vue" quoi="relevés"
                  elements={epingles} cle={(e) => `${e.nature}-${e.id}`}
                  ligne={(e) => (
                    <button type="button" onClick={() => onChoisirEpingle(e)} aria-current={e.id === selectionId ? "true" : undefined} className={CLASSE_LIGNE}>
                      <span aria-hidden="true" style={{ borderColor: COULEUR_NATURE[e.nature], color: COULEUR_NATURE[e.nature] }} className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-[10px] font-bold">{LETTRE_NATURE[e.nature]}</span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-gray-900">{LIBELLE_NATURE[e.nature]} · {jour(e.constateLe)}</span>
                        <span className="block text-gray-700">{libelleEpingle(e)}</span>
                      </span>
                      {e.nbPhotos > 0 && <Camera className="ml-auto mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-600" aria-hidden="true" />}
                    </button>
                  )}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
