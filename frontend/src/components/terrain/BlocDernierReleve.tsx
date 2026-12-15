import { useState } from "react";
import { History, Loader2, TriangleAlert, WifiOff } from "lucide-react";
import { Button } from "../ui/Button";
import { useAuth } from "../../lib/auth";
import { useActifs, useDernierReleve, useMisesAJour } from "../../lib/terrainHooks";
import {
  LIBELLE_ACTIF, erreurTerrain, jour, libelleMotifAbsence, mentionProvenance, peutProposerMiseAJour, peutVoirReleves, phraseConstate,
  type ActifReleve, type ChampMiseAJour, type CibleType, type ConstatAffiche, type ReleveResume, type TypeActif,
} from "../../lib/terrain";
import { LignesReleve, PastilleConstate, PhotoModal, ValeurChamp } from "./commun";
import { LigneMiseAJour } from "./MisesAJourListe";
import { ProposerMiseAJourDialog, type CibleProposable } from "./ProposerMiseAJourDialog";
import type { EtatPatrimoine } from "../../types";

/**
 * Bloc « Dernier relevé » de la fiche d'un tronçon : le relevé le plus récent du tronçon, puis de chacun de ses actifs, l'état
 * officiel et l'état constaté côte à côte quand ils diffèrent, et l'historique des mises à jour.
 *
 * Trois choses que le bloc dit toujours : la date est celle du CONSTAT (pas de l'écriture) ; un constat est « non validé » tant qu'un
 * autre responsable n'a pas tranché ; un tronçon sans relevé n'est pas un tronçon en bon état. Les actifs ne sont lus qu'à l'ouverture
 * de leur rubrique (une requête par type, paginée). Aucune donnée de terrain n'est écrite dans le stockage local ni dans l'adresse.
 */

const TYPES_ACTIFS: TypeActif[] = ["OUVRAGE", "POINT_NOIR", "POSTE", "CHANTIER", "PORTION"];

function Squelette() {
  return (
    <div role="status" aria-live="polite" className="space-y-2" aria-label="Chargement du dernier relevé">
      <span className="sr-only">Chargement du dernier relevé…</span>
      {[0, 1, 2].map((i) => <div key={i} className="h-4 animate-pulse rounded bg-gray-100" style={{ width: `${90 - i * 20}%` }} />)}
    </div>
  );
}

/** D'où vient l'état officiel, quand aucun tiers ne l'a validé : visible, en texte, avec une icône. */
function Provenance({ mention }: { mention: string }) {
  return (
    <p role="note" className="mt-1 flex items-start gap-1 rounded border border-amber-300 bg-amber-50 p-1.5 text-xs font-semibold text-amber-900">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{mention}</span>
    </p>
  );
}

function EtatCoteACote({ officiel, constat, libelle, champ = "etat", mention }: { officiel: string | null | undefined; constat: ConstatAffiche | null; libelle: string; champ?: ChampMiseAJour; mention?: string | null }) {
  const different = constat && constat.valeurConstatee !== officiel;
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <div className="rounded-md border border-gray-200 p-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">{libelle} officiel</p>
        <p className="text-sm"><ValeurChamp champ={champ} valeur={officiel} /></p>
        {mention && <Provenance mention={mention} />}
      </div>
      {constat && (
        <div className={`rounded-md border p-2 ${different ? "border-dashed border-violet-500 bg-violet-50" : "border-gray-200"}`}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-600">{libelle} constaté</p>
          <p className="text-sm"><ValeurChamp champ={champ} valeur={constat.valeurConstatee} /></p>
          <div className="mt-1"><PastilleConstate /></div>
          <p className="mt-1 text-[11px] text-gray-700">{phraseConstate(constat)}</p>
          {!different && <p className="mt-1 text-[11px] text-gray-700">Identique à la valeur officielle : en attente de validation.</p>}
          {constat.autresPropositions > 0 && (
            <p className="mt-1 text-[11px] text-gray-700">{constat.autresPropositions} autre{constat.autresPropositions > 1 ? "s" : ""} proposition{constat.autresPropositions > 1 ? "s" : ""} à valider.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Un relevé rejeté ou renvoyé en correction ne peut fonder aucune proposition : le serveur la refuserait. */
const relevePrenable = (validation: string | null) => validation !== "REJETE" && validation !== "A_CORRIGER";

function RubriqueActifs({ tronconId, type, peutProposer, onPhoto, onProposer }: {
  tronconId: string; type: TypeActif; peutProposer: (auteurId?: string | null) => boolean;
  onPhoto: (f: string) => void; onProposer: (a: ActifReleve) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const q = useActifs(tronconId, type, ouvert);
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <details onToggle={(e) => setOuvert((e.currentTarget as HTMLDetailsElement).open)} className="rounded-md border border-gray-200">
      <summary className="cursor-pointer px-2 py-1.5 text-xs font-semibold text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-navy">{LIBELLE_ACTIF[type]}</summary>
      <div className="space-y-2 px-2 pb-2">
        {ouvert && q.isLoading && <Squelette />}
        {ouvert && q.isError && (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-900">
            {erreurTerrain(q.error).message} <button type="button" className="underline" onClick={() => void q.refetch()}>Réessayer</button>
          </p>
        )}
        {ouvert && q.isSuccess && items.length === 0 && <p className="text-xs text-gray-700">Aucun actif de ce type sur ce tronçon.</p>}
        {items.map((a) => (
          <article key={a.id} aria-label={`${LIBELLE_ACTIF[type]} : ${a.libelle ?? a.code ?? a.id}`} className="border-t border-gray-100 pt-2 first:border-0 first:pt-0">
            <h4 className="text-xs font-semibold text-navy">{a.libelle ?? a.code ?? "Sans nom"}{a.code && a.libelle ? <span className="font-normal text-gray-600"> · {a.code}</span> : null}</h4>
            {a.etatOfficiel && !a.constat && <p className="text-xs text-gray-700">État officiel : <ValeurChamp champ="etat" valeur={a.etatOfficiel} /></p>}
            {!a.constat && mentionProvenance(a.etatProvenance) && <Provenance mention={mentionProvenance(a.etatProvenance)!} />}
            {a.constat && <EtatCoteACote officiel={a.etatOfficiel} constat={a.constat} libelle="État" mention={mentionProvenance(a.etatProvenance)} />}
            {a.dernierReleve ? (
              <>
                <div className="mt-1"><LignesReleve r={a.dernierReleve} onPhoto={onPhoto} /></div>
                {type === "OUVRAGE" && peutProposer(a.dernierReleve.auteur?.id) && relevePrenable(a.dernierReleve.validation) && (
                  <Button variant="outline" size="sm" className="mt-1" onClick={() => onProposer(a)}>Proposer une mise à jour de l'ouvrage</Button>
                )}
              </>
            ) : (
              <p className="text-xs text-gray-700">{libelleMotifAbsence(a.motifAbsence)}</p>
            )}
            {a.aConfirmer.length > 0 && (
              <p className="mt-1 text-xs text-amber-900">{a.aConfirmer.length} relevé{a.aConfirmer.length > 1 ? "s" : ""} proche{a.aConfirmer.length > 1 ? "s" : ""} à confirmer (pas encore comptés comme relevé de cet actif).</p>
            )}
          </article>
        ))}
        {q.hasNextPage && (
          <Button variant="ghost" size="sm" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
            {q.isFetchingNextPage ? "Chargement…" : "Voir la suite"}
          </Button>
        )}
      </div>
    </details>
  );
}

function Historique({ tronconId }: { tronconId: string }) {
  const [ouvert, setOuvert] = useState(false);
  const q = useMisesAJour({ cibleType: "TRONCON", cibleId: tronconId, actif: ouvert });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <details onToggle={(e) => setOuvert((e.currentTarget as HTMLDetailsElement).open)} className="rounded-md border border-gray-200">
      <summary className="flex cursor-pointer items-center gap-1 px-2 py-1.5 text-xs font-semibold text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"><History className="h-3.5 w-3.5" aria-hidden="true" />Historique des mises à jour</summary>
      <div className="px-2 pb-2">
        {ouvert && q.isLoading && <Squelette />}
        {ouvert && q.isError && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-900">{erreurTerrain(q.error).message}</p>}
        {ouvert && q.isSuccess && items.length === 0 && <p className="text-xs text-gray-700">Aucune mise à jour proposée pour ce tronçon.</p>}
        {items.length > 0 && <ul className="divide-y divide-gray-100">{items.map((m) => <LigneMiseAJour key={m.id} m={m} />)}</ul>}
        {q.hasNextPage && <Button variant="ghost" size="sm" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>Voir la suite</Button>}
      </div>
    </details>
  );
}

export function BlocDernierReleve({ tronconId, libelleTroncon }: { tronconId: string; libelleTroncon?: string }) {
  const { user } = useAuth();
  const autorise = peutVoirReleves(user);
  const q = useDernierReleve(tronconId, autorise);
  const [photo, setPhoto] = useState<string | null>(null);
  const [proposition, setProposition] = useState<{ releve: ReleveResume; cible: CibleProposable } | null>(null);
  if (!autorise) return null;
  const peutProposer = (auteurId?: string | null) => peutProposerMiseAJour(user, auteurId);
  const horsLigne = typeof navigator !== "undefined" && navigator.onLine === false;

  function proposerPourTroncon(r: ReleveResume) {
    const t = q.data!.troncon;
    setProposition({ releve: r, cible: { type: "TRONCON", id: t.id, libelle: libelleTroncon ?? [t.code, t.nom].filter(Boolean).join(" "), etatOfficiel: t.etatOfficiel, revetementOfficiel: t.revetementOfficiel } });
  }
  function proposerPourActif(a: ActifReleve) {
    if (!a.dernierReleve) return;
    setProposition({ releve: a.dernierReleve, cible: { type: "OUVRAGE" as CibleType, id: a.id, libelle: a.libelle ?? a.code ?? "cet ouvrage", etatOfficiel: a.etatOfficiel as EtatPatrimoine | null } });
  }

  return (
    <section aria-labelledby={`dernier-releve-${tronconId}`} className="mb-4 space-y-3 rounded-lg border border-gray-200 bg-white p-3 print:hidden">
      <h3 id={`dernier-releve-${tronconId}`} className="text-sm font-semibold text-navy">Dernier relevé de terrain</h3>

      {q.isLoading && <Squelette />}
      {q.isError && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-900">
          {horsLigne && <p className="mb-1 inline-flex items-center gap-1 font-semibold"><WifiOff className="h-3.5 w-3.5" aria-hidden="true" />Hors ligne.</p>}
          <p>{erreurTerrain(q.error).message}</p>
          <button type="button" className="mt-1 underline" onClick={() => void q.refetch()}>Réessayer</button>
        </div>
      )}

      {q.data && !(q.data.troncon && q.data.constats) && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-900">Réponse inattendue du serveur : le dernier relevé n'a pas pu être lu.</p>
      )}
      {q.data?.troncon && q.data.constats && (
        <>
          <EtatCoteACote officiel={q.data.troncon.etatOfficiel} constat={q.data.constats.etat} libelle="État" mention={mentionProvenance(q.data.troncon.etatProvenance)} />
          {(q.data.constats.revetement || q.data.troncon.revetementOfficiel) && (
            <EtatCoteACote officiel={q.data.troncon.revetementOfficiel} constat={q.data.constats.revetement} libelle="Revêtement" champ="revetement" />
          )}
          {q.data.propositionsEnAttente > 0 && (
            <p className="text-xs text-gray-800">{q.data.propositionsEnAttente} proposition{q.data.propositionsEnAttente > 1 ? "s" : ""} de mise à jour en attente de validation.</p>
          )}

          <div>
            <h4 className="mb-1 text-xs font-semibold text-gray-800">Relevé le plus récent du tronçon</h4>
            {q.data.dernierReleve ? (
              <>
                <LignesReleve r={q.data.dernierReleve} onPhoto={setPhoto} />
                {peutProposer(q.data.dernierReleve.auteur?.id) && relevePrenable(q.data.dernierReleve.validation) && (
                  <Button variant="outline" size="sm" className="mt-2" onClick={() => proposerPourTroncon(q.data!.dernierReleve!)}>Proposer une mise à jour du tronçon</Button>
                )}
              </>
            ) : (
              <p className="text-xs text-gray-700">Aucun relevé de terrain rattaché à ce tronçon. Cela ne veut pas dire que la route est en bon état : personne ne l'a relevée, ou ses relevés ne sont pas rattachés.</p>
            )}
          </div>

          {q.data.aConfirmer.length > 0 && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              {q.data.aConfirmer.length} relevé{q.data.aConfirmer.length > 1 ? "s" : ""} à moins de {q.data.limites.rayonAConfirmerM} m du tracé, sans tronçon rattaché : un responsable doit confirmer le rattachement. {q.data.limites.tronque ? "D'autres existent. " : ""}Ils ne comptent pas comme dernier relevé.
            </p>
          )}

          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold text-gray-800">Dernier relevé de chaque actif</h4>
            {TYPES_ACTIFS.map((t) => (
              <RubriqueActifs key={t} tronconId={tronconId} type={t} peutProposer={peutProposer} onPhoto={setPhoto} onProposer={proposerPourActif} />
            ))}
          </div>

          <Historique tronconId={tronconId} />
          <p className="text-[11px] text-gray-600">Généré le {jour(q.data.genereLe)}. {q.isFetching && <Loader2 className="inline h-3 w-3 animate-spin" aria-label="Actualisation" />}</p>
        </>
      )}

      <PhotoModal fichier={photo} alt="Photo du relevé, grand format" onClose={() => setPhoto(null)} />
      {proposition && (
        <ProposerMiseAJourDialog
          open onClose={() => setProposition(null)}
          releve={{ type: proposition.releve.nature, id: proposition.releve.id, constateLe: proposition.releve.constateLe }}
          cibles={[proposition.cible]}
        />
      )}
    </section>
  );
}
