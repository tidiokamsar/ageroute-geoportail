import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { useAuth } from "../../lib/auth";
import { useFichiersPhotos, useMisesAJour } from "../../lib/terrainHooks";
import { LignesReleve, MiniaturePhoto, PastilleConstate, PhotoModal, ValeurChamp } from "../../components/terrain/commun";
import { ProposerMiseAJourDialog, type CibleProposable } from "../../components/terrain/ProposerMiseAJourDialog";
import {
  LIBELLE_NATURE, LIBELLE_STATUT_MAJ, libelleChamp, peutProposerMiseAJour, releveEcarte, type Epingle, type ReleveResume,
} from "../../lib/terrain";
import { echapDansAutreDialogue } from "./echap";
import { sourceDeNature } from "./symbolesReleves";

/**
 * Volet détail d'un relevé de la carte (clic sur une épingle, ou sur sa ligne de la liste).
 *
 * Bureau : panneau à droite. Téléphone : feuille en bas, qui laisse voir la carte. Le volet prend le focus à l'ouverture, se ferme à
 * Échap et rend le focus à l'élément qui l'a ouvert.
 *
 * Il dit : l'auteur, la date de CONSTAT, la source, le statut de validation, les photos (miniature, puis grand format par la même URL
 * des médias), le rattachement (confirmé ou « à confirmer ») et « Voir le tronçon ». Un relevé sans tronçon rattaché s'affiche quand
 * même, avec « tronçon à confirmer » : il n'est ni caché ni rattaché par défaut. L'action « Proposer une mise à jour » n'existe que pour
 * un compte qui a le droit d'écrire ET pour un relevé rattaché.
 */

function enResume(e: Epingle): ReleveResume {
  const futur = new Date(e.constateLe).getTime() > Date.now() + 86_400_000;
  return {
    nature: e.nature, id: e.id, constateLe: e.constateLe, auteur: e.auteur, source: sourceDeNature(e.nature), libelle: e.libelle, gravite: e.gravite,
    validation: e.validation, nbPhotos: e.nbPhotos, vignette: e.vignette, rattachement: e.rattachement, dateFuture: futur, misesAJour: [],
  };
}

export function VoletReleveTerrain({
  releve, cibles, onClose, onVoirTroncon, onVoirOuvrage,
}: {
  releve: Epingle;
  /** Ce que le relevé peut mettre à jour : son tronçon et/ou son ouvrage, avec libellé et valeur officielle. Vide si non rattaché. */
  cibles: CibleProposable[];
  onClose: () => void;
  onVoirTroncon: (tronconId: string) => void;
  onVoirOuvrage?: (ouvrageId: string) => void;
}) {
  const { user } = useAuth();
  const racine = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [toutesLesPhotos, setToutesLesPhotos] = useState(false);
  const [proposition, setProposition] = useState(false);
  const resume = enResume(releve);
  const rattache = releve.rattachement === "CONFIRME" && (!!releve.tronconId || !!releve.ouvrageId);
  const peutProposer = peutProposerMiseAJour(user, releve.auteur?.id) && rattache && cibles.length > 0 && releve.validation !== "REJETE" && releve.validation !== "A_CORRIGER";

  const fichiers = useFichiersPhotos(releve.nature, releve.id, toutesLesPhotos);
  // Ce que ce relevé a déjà proposé : on le dit avant que la personne ne retente (le serveur refuserait un doublon).
  const cibleListe = releve.ouvrageId ? { cibleType: "OUVRAGE" as const, cibleId: releve.ouvrageId } : releve.tronconId ? { cibleType: "TRONCON" as const, cibleId: releve.tronconId } : null;
  const dejaProposees = useMisesAJour({ ...(cibleListe ?? {}), actif: rattache && !!cibleListe });
  const miennes = (dejaProposees.data?.pages.flatMap((p) => p.items) ?? []).filter((m) => m.releve.id === releve.id && m.statut !== "REJETE");

  // Focus à l'ouverture, restitué à la fermeture.
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    racine.current?.focus();
    return () => { if (avant && typeof avant.focus === "function" && document.contains(avant)) avant.focus(); };
  }, [releve.id]);
  useEffect(() => {
    const surTouche = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !echapDansAutreDialogue(ev)) onClose(); };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [onClose]);

  const titre = `${LIBELLE_NATURE[releve.nature]}${releve.libelle ? ` : ${releve.libelle.toLowerCase().replaceAll("_", " ")}` : ""}`;

  return (
    <div
      ref={racine} tabIndex={-1} role="dialog" aria-label={`Relevé de terrain : ${titre}`}
      className="absolute inset-x-0 bottom-0 z-[900] flex max-h-[65vh] flex-col rounded-t-xl border-t border-gray-200 bg-white shadow-2xl focus:outline-none md:inset-x-auto md:bottom-auto md:right-0 md:top-0 md:h-full md:max-h-none md:w-[400px] md:rounded-none md:border-l md:border-t-0"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 bg-navy px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-white/80">Relevé de terrain</p>
          <h2 className="text-base font-semibold leading-tight">{titre}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Fermer le relevé" className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        <LignesReleve r={resume} onPhoto={setPhoto} />

        {/* Sans vignette, la route des photos refuserait ce compte (contrat, section 3.1) : rien n'est proposé à charger. */}
        {releve.nbPhotos > 1 && releve.vignette && (
          <div>
            {!toutesLesPhotos ? (
              <Button variant="outline" size="sm" onClick={() => setToutesLesPhotos(true)}>Voir les {releve.nbPhotos} photos</Button>
            ) : (
              <div>
                {fichiers.isLoading && <p role="status" className="text-xs text-gray-700">Chargement des photos…</p>}
                {fichiers.isError && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-900">Les photos n'ont pas pu être chargées. Vérifiez le réseau.</p>}
                {fichiers.data && (
                  <ul aria-label="Photos du relevé" className="flex flex-wrap gap-2">
                    {fichiers.data.map((f, i) => <li key={f}><MiniaturePhoto fichier={f} alt={`Photo ${i + 1} du relevé`} onOuvrir={setPhoto} /></li>)}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        <section aria-label="Rattachement">
          <h3 className="mb-1 text-xs font-semibold text-gray-800">Rattachement</h3>
          {rattache ? (
            <div className="space-y-1">
              <p className="text-xs text-gray-800">{cibles.length > 0 ? cibles.map((c) => `${c.type === "TRONCON" ? "Tronçon" : "Ouvrage"} ${c.libelle}`).join(" · ") : "Rattaché à un élément du référentiel."}</p>
              <div className="flex flex-wrap gap-2">
                {releve.tronconId && <Button variant="outline" size="sm" onClick={() => onVoirTroncon(releve.tronconId!)}>Voir le tronçon</Button>}
                {releve.ouvrageId && onVoirOuvrage && <Button variant="outline" size="sm" onClick={() => onVoirOuvrage(releve.ouvrageId!)}>Voir l'ouvrage</Button>}
              </div>
            </div>
          ) : (
            <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              Tronçon à confirmer : ce relevé n'est rattaché à aucun tronçon ni ouvrage. Il reste visible ici, mais aucune mise à jour ne peut en être tirée tant qu'un responsable n'a pas confirmé le rattachement.
            </p>
          )}
        </section>

        {miennes.length > 0 && (
          <section aria-label="Mises à jour déjà proposées">
            <h3 className="mb-1 text-xs font-semibold text-gray-800">Déjà proposé depuis ce relevé</h3>
            <ul className="space-y-1">
              {miennes.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2 text-xs text-gray-800">
                  {libelleChamp(m.champ, m.cible.type)} : <ValeurChamp champ={m.champ} valeur={m.valeurProposee} /> ({LIBELLE_STATUT_MAJ[m.statut].toLowerCase()})
                  {m.statut === "A_VALIDER" && !m.perimee && !releveEcarte(m) && <PastilleConstate />}
                  {m.statut === "A_VALIDER" && (m.perimee || releveEcarte(m)) && <span className="text-[11px] font-semibold">non affichée sur la carte</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {peutProposer && (
          <div>
            <Button onClick={() => setProposition(true)}>
              {releve.ouvrageId ? "Proposer une mise à jour de l'ouvrage" : "Proposer une mise à jour du tronçon"}
            </Button>
            <p className="mt-1 text-[11px] text-gray-600">Vous choisissez la valeur ; la valeur officielle ne change qu'après validation par un autre responsable.</p>
          </div>
        )}
        {rattache && releve.validation === "A_CORRIGER" && <p className="text-xs text-gray-700">Ce relevé est à corriger : une mise à jour ne peut en être tirée avant sa correction.</p>}
      </div>

      <PhotoModal fichier={photo} alt="Photo du relevé, grand format" onClose={() => setPhoto(null)} />
      {proposition && (
        <ProposerMiseAJourDialog
          open onClose={() => setProposition(false)}
          releve={{ type: releve.nature, id: releve.id, constateLe: releve.constateLe }}
          cibles={cibles}
        />
      )}
    </div>
  );
}
