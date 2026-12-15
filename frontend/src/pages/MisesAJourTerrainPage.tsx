import { estSuperAdmin, NOTE_AUTO_VALIDATION_ADMIN } from "../lib/superAdmin";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, WifiOff, XCircle } from "lucide-react";
import { Button } from "../components/ui/Button";
import { cn } from "@/lib/utils";
import { useAuth } from "../lib/auth";
import { toast } from "../lib/toast";
import { useMisesAJour, useReleveSource, useRejeterMiseAJour, useValiderMiseAJour, useEnLigne } from "../lib/terrainHooks";
import {
  LIBELLE_NATURE, aLeModuleDeLaCible, estAuteurDeLaProposition, erreurTerrain, explicationReleveEcarte, jour, libelleChamp, libelleValeur,
  moduleDeLaCible, peutValiderMiseAJour, releveEcarte, type ErreurTerrain, type MiseAJour, type StatutMiseAJour,
} from "../lib/terrain";
import { BadgeStatutMaj } from "../components/terrain/MisesAJourListe";
import { MiniaturePhoto, PastilleConstate, PhotoModal, ValeurChamp } from "../components/terrain/commun";

/**
 * Validation des mises à jour proposées depuis un relevé de terrain (lot F2), sur le modèle des écrans de validation des portions
 * et des défauts.
 *
 * CE QUE L'ÉCRAN DIT AVANT LE CLIC
 *
 *   - La valeur officielle D'AUJOURD'HUI, à côté de celle du moment de la proposition et de la valeur proposée : le serveur n'oppose pas
 *     toujours un refus quand elle a changé (écart « expliqué » par une trace plus ancienne), et le responsable doit voir ce qu'il remplace.
 *   - Valider change la valeur OFFICIELLE (tronçon ou ouvrage), de façon définitive : une valeur validée ne revient jamais en arrière.
 *     Rejeter retire le constat de l'écran et rétablit l'affichage précédent ; rien n'est effacé, la proposition reste avec son motif.
 *   - Nul ne tranche ce qu'il a proposé, ni ce qu'il a relevé, SAUF un ADMIN (décision du 15/12/2026, lib/superAdmin.ts : il tranche, une
 *     note le lui dit et le serveur trace l'auto-validation). Pour l'auteur de la proposition le bouton n'est PAS proposé et
 *     l'explication est affichée. L'auteur du RELEVÉ d'origine est lu avec le relevé (à l'ouverture de la décision ou du relevé) :
 *     tant qu'il n'est pas connu, ni « Valider » ni « Rejeter » ; si c'est l'utilisateur, ni l'un ni l'autre, avec l'explication. Quand il
 *     ne peut pas être connu (portion de roulage, relevé illisible), le serveur reste la référence et son refus est expliqué.
 *   - Un motif est OBLIGATOIRE pour rejeter.
 *   - Une proposition PÉRIMÉE (valeur plus récente, ou relevé d'origine plus retenu) ne peut plus être validée : elle ne peut qu'être
 *     rejetée, et l'écran dit pourquoi.
 *   - La validation exige en plus le module de la cible (Tronçons routiers ou Ouvrages d'art) : sans lui, « Valider » n'est pas proposé
 *     (le rejet, lui, reste permis).
 *   - Si la valeur officielle a changé sans trace qui l'explique, le serveur refuse : les deux valeurs sont montrées et il faut une
 *     confirmation EXPLICITE avant de renvoyer avec `confirmerEcart`. Jamais automatique.
 *   - Les photos et le texte du relevé d'origine se voient avant de trancher.
 *
 * Après une décision, les lectures OFFICIELLES de la carte et des fiches sont invalidées : l'état officiel se rafraîchit à l'écran.
 */

const ONGLETS: { statut: StatutMiseAJour; libelle: string }[] = [
  { statut: "A_VALIDER", libelle: "À valider" },
  { statut: "VALIDE", libelle: "Validées" },
  { statut: "REJETE", libelle: "Rejetées" },
];

function ReleveSourceVue({ m, q, ouvert, onBasculer }: { m: MiseAJour; q: ReturnType<typeof useReleveSource>; ouvert: boolean; onBasculer: () => void }) {
  const [photo, setPhoto] = useState<string | null>(null);
  return (
    <div className="mt-2">
      <button
        type="button" aria-expanded={ouvert} onClick={onBasculer}
        className="text-xs font-semibold text-navy underline focus:outline-none focus-visible:ring-2 focus-visible:ring-navy"
      >
        {ouvert ? "Masquer le relevé d'origine" : "Voir le relevé d'origine et ses photos"}
      </button>
      {ouvert && (
        <div className="mt-2 rounded-md border border-gray-200 bg-gray-50 p-3 text-xs text-gray-900">
          {m.releve.type === "PORTION" && <p>Relevé de portion de roulage : pas de photo ni de texte propres. Voir la page des portions.</p>}
          {q.isLoading && <p role="status" className="flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />Chargement du relevé…</p>}
          {q.isError && <p role="alert" className="text-red-900">{erreurTerrain(q.error).message}</p>}
          {q.data && (
            <div className="space-y-1">
              <p><strong>{LIBELLE_NATURE[q.data.nature]}</strong>{q.data.libelle ? ` : ${q.data.libelle}` : ""}{q.data.graviteTexte ? ` (${q.data.graviteTexte}, telle qu'écrite)` : ""}</p>
              <p>Constaté le {q.data.constateLe ? jour(q.data.constateLe) : jour(m.constateLe)}</p>
              {q.data.description && <p>{q.data.description}</p>}
              {q.data.fichiers.length > 0 ? (
                <ul aria-label="Photos du relevé d'origine" className="flex flex-wrap gap-2 pt-1">
                  {q.data.fichiers.map((f, i) => <li key={f}><MiniaturePhoto fichier={f} alt={`Photo ${i + 1} du relevé d'origine`} onOuvrir={setPhoto} /></li>)}
                </ul>
              ) : <p className="text-gray-700">Aucune photo.</p>}
            </div>
          )}
        </div>
      )}
      <PhotoModal fichier={photo} alt="Photo du relevé d'origine, grand format" onClose={() => setPhoto(null)} />
    </div>
  );
}

function Carte({ m, userId, peutTrancher, aLeModule, superAdmin = false }: { m: MiseAJour; userId: string | undefined; peutTrancher: boolean; aLeModule: boolean; superAdmin?: boolean }) {
  const valider = useValiderMiseAJour();
  const rejeter = useRejeterMiseAJour();
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [manqueMotif, setManqueMotif] = useState(false);
  // 409 « valeur officielle modifiée » : les deux valeurs, et la case que la personne coche elle-même.
  const [ecart, setEcart] = useState<ErreurTerrain["ecart"] | null>(null);
  const [ecartConfirme, setEcartConfirme] = useState(false);
  const auteur = estAuteurDeLaProposition(m, userId);
  // Le relevé d'origine n'est lu qu'à la demande : à l'ouverture de sa vue ou de la zone de décision.
  const [releveOuvert, setReleveOuvert] = useState(false);
  const releve = useReleveSource(m.releve.type, m.releve.id, releveOuvert || ouvert);
  const auteurDuReleve = !!userId && releve.data?.auteurId === userId;
  // ADMIN super-utilisateur (decision du 15/12/2026) : il tranche aussi sa propre proposition ou ce qui repose sur son releve.
  const bloqueAuteur = auteur && !superAdmin;
  const bloqueReleve = !auteur && auteurDuReleve && !superAdmin;
  const autoAdmin = superAdmin && (auteur || auteurDuReleve);
  const verification = releve.isLoading;
  const occupe = valider.isPending || rejeter.isPending;
  const aTrancher = m.statut === "A_VALIDER";
  // Le relevé d'origine a pu être rejeté, supprimé ou rattaché ailleurs depuis la proposition.
  const ecarte = releveEcarte(m);
  const nonValidable = m.perimee || ecarte;
  const courante = m.valeurOfficielleCourante;
  const officielChange = aTrancher && courante !== undefined && courante !== m.valeurOfficielleAvant;

  async function decider(decision: "VALIDE" | "REJETE", confirmerEcart = false) {
    setErreur(null);
    if (decision === "REJETE" && texte.trim() === "") { setManqueMotif(true); return; }
    setManqueMotif(false);
    try {
      if (decision === "VALIDE") await valider.mutateAsync({ id: m.id, commentaire: texte.trim() || undefined, ...(confirmerEcart && ecart ? { ecartVu: { courante: ecart.courante } } : {}) });
      else await rejeter.mutateAsync({ id: m.id, motif: texte.trim() });
      toast.success(decision === "VALIDE" ? "Mise à jour validée : la valeur officielle est changée." : "Mise à jour rejetée : l'affichage précédent est rétabli, rien n'est effacé.");
      setOuvert(false);
      setTexte("");
      setEcart(null);
    } catch (e) {
      // Le serveur est la référence : son refus (auto-validation, délégation, valeur plus récente...) est dit en français, la carte reste là.
      const refus = erreurTerrain(e);
      // Un nouvel écart redemande une nouvelle confirmation : la case n'est jamais reprise d'un refus précédent.
      setEcartConfirme(false);
      setEcart(refus.ecart ?? null);
      setErreur(refus.ecart ? null : refus.message);
    }
  }

  function fermer() {
    setOuvert(false);
    setTexte("");
    setErreur(null);
    setEcart(null);
    setEcartConfirme(false);
  }

  return (
    <li className="rounded-lg border bg-white p-4" aria-label={`Mise à jour ${libelleChamp(m.champ, m.cible.type)} de ${m.cible.code ?? "la cible"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-sm">{m.cible.code ?? (m.cible.type === "OUVRAGE" ? "ouvrage" : "tronçon")}</p>
          <p className="text-sm text-gray-700">{libelleChamp(m.champ, m.cible.type)}</p>
        </div>
        <div className="text-right text-xs text-gray-700">
          <p>Proposée par {m.auteur.nom}</p>
          <p>Constat du {jour(m.constateLe)} · enregistrée le {jour(m.creeLe)}</p>
          <div className="mt-1 flex justify-end"><BadgeStatutMaj statut={m.statut} perimee={m.perimee} /></div>
        </div>
      </div>

      <dl className={cn("mt-3 grid grid-cols-1 gap-2 text-sm", aTrancher ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        <div className="rounded-md border border-gray-200 p-2">
          <dt className="text-xs text-gray-700">Valeur officielle (lors de la proposition)</dt>
          <dd><ValeurChamp champ={m.champ} valeur={m.valeurOfficielleAvant} /></dd>
        </div>
        {aTrancher && (
          <div className={cn("rounded-md border p-2", officielChange ? "border-amber-400 bg-amber-50" : "border-gray-200")}>
            <dt className="text-xs text-gray-700">Valeur officielle aujourd'hui</dt>
            <dd>{courante === undefined ? <span className="text-gray-700">non communiquée</span> : <ValeurChamp champ={m.champ} valeur={courante} />}</dd>
          </div>
        )}
        <div className="rounded-md border border-dashed border-violet-500 bg-violet-50 p-2">
          <dt className="text-xs text-gray-700">Valeur proposée, choisie par l'auteur</dt>
          <dd>
            <ValeurChamp champ={m.champ} valeur={m.valeurProposee} />
            {aTrancher && !nonValidable && <div className="mt-1"><PastilleConstate /></div>}
            {aTrancher && nonValidable && <div className="mt-1 text-[11px] font-semibold text-gray-800">Non affichée sur la carte</div>}
          </dd>
        </div>
      </dl>
      {m.commentaire && <p className="mt-2 text-sm text-gray-900">Justification : {m.commentaire}</p>}
      {m.decision && (
        <p className="mt-2 text-sm text-gray-900">
          {m.statut === "VALIDE" ? "Validée" : "Rejetée"} par {m.decision.par.nom} le {jour(m.decision.le)}{m.decision.motif ? ` : ${m.decision.motif}` : "."}
        </p>
      )}

      {officielChange && (
        <p role="note" className="mt-2 flex items-start gap-2 rounded border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            La valeur officielle a changé depuis la proposition : {libelleValeur(m.champ, m.valeurOfficielleAvant)} au moment de la proposition, {libelleValeur(m.champ, courante)} aujourd'hui.
          </span>
        </p>
      )}

      <ReleveSourceVue m={m} q={releve} ouvert={releveOuvert} onBasculer={() => setReleveOuvert((o) => !o)} />

      {aTrancher && ecarte && (
        <p role="note" className="mt-3 flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{explicationReleveEcarte(m)} Elle ne peut plus être validée. Vous pouvez la rejeter avec un motif ; rien n'est effacé.</span>
        </p>
      )}

      {aTrancher && m.perimee && !ecarte && (
        <p role="note" className="mt-3 flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Une valeur plus récente existe pour ce champ : cette proposition ne peut plus être validée. Vous pouvez la rejeter avec un motif ; rien n'est effacé.</span>
        </p>
      )}

      {aTrancher && peutTrancher && bloqueAuteur && (
        <p role="note" className="mt-3 rounded border border-gray-300 bg-gray-50 p-2 text-sm text-gray-900">
          Vous avez proposé cette mise à jour : vous ne pouvez pas la trancher. Un autre responsable doit la valider ou la rejeter.
        </p>
      )}

      {aTrancher && peutTrancher && bloqueReleve && (
        <p role="note" className="mt-3 rounded border border-gray-300 bg-gray-50 p-2 text-sm text-gray-900">
          Vous avez fait le relevé d'origine : vous ne pouvez pas trancher cette mise à jour. Un autre responsable doit la valider ou la rejeter.
        </p>
      )}

      {aTrancher && peutTrancher && autoAdmin && (
        <p role="note" className="mt-3 rounded border border-gray-300 bg-gray-50 p-2 text-sm text-gray-900">{NOTE_AUTO_VALIDATION_ADMIN}</p>
      )}

      {aTrancher && peutTrancher && !bloqueAuteur && !bloqueReleve && !ouvert && (
        <Button variant="outline" className="mt-3" onClick={() => setOuvert(true)}>Trancher</Button>
      )}

      {aTrancher && peutTrancher && !bloqueAuteur && !bloqueReleve && ouvert && (
        <div className="mt-3 space-y-3 border-t pt-3">
          <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            <strong>Valider change la valeur officielle</strong>, définitivement. <strong>Rejeter</strong> retire le constat de l'écran et rétablit l'affichage précédent, sans rien effacer.
          </p>
          {!nonValidable && courante !== undefined && (
            <p className="text-sm font-semibold text-gray-900">
              Valider remplacera « {libelleValeur(m.champ, courante)} » par « {libelleValeur(m.champ, m.valeurProposee)} ».
            </p>
          )}
          <label className="block text-sm" htmlFor={`decision-${m.id}`}>
            <span className="text-gray-800">Commentaire, <strong>obligatoire pour rejeter</strong></span>
          </label>
          <textarea
            id={`decision-${m.id}`} value={texte} onChange={(e) => { setTexte(e.target.value); setManqueMotif(false); }} rows={2}
            aria-invalid={manqueMotif} aria-describedby={manqueMotif ? `motif-${m.id}` : undefined}
            className="w-full rounded border px-2 py-1 text-sm" placeholder="Ce que l'auteur doit savoir."
          />
          {manqueMotif && <p id={`motif-${m.id}`} role="alert" className="text-xs text-red-900">Le motif est obligatoire pour rejeter une mise à jour.</p>}
          {erreur && <p role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">{erreur}</p>}
          {!nonValidable && !aLeModule && (
            <p role="note" className="rounded border border-gray-300 bg-gray-50 p-2 text-sm text-gray-900">
              La validation exige le module « {moduleDeLaCible(m.cible.type).libelle} » sur votre compte : « Valider » ne vous est pas proposé. Vous pouvez rejeter.
            </p>
          )}
          {ecart && (
            <div role="alert" className="space-y-2 rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">La valeur officielle a changé depuis la proposition, sans trace qui l'explique.</p>
              <dl className="grid grid-cols-2 gap-2">
                <div><dt className="text-xs">Au moment de la proposition</dt><dd className="font-semibold">{libelleValeur(m.champ, ecart.auMomentDeLaProposition)}</dd></div>
                <div><dt className="text-xs">Valeur officielle courante</dt><dd className="font-semibold">{libelleValeur(m.champ, ecart.courante)}</dd></div>
              </dl>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={ecartConfirme} onChange={(e) => setEcartConfirme(e.target.checked)} className="mt-1" />
                <span>
                  Je confirme remplacer « {libelleValeur(m.champ, ecart.courante)} » par « {libelleValeur(m.champ, m.valeurProposee)} », en connaissance de cause (l'écart est consigné).
                </span>
              </label>
              <Button onClick={() => void decider("VALIDE", true)} disabled={occupe || !ecartConfirme}>Valider en remplaçant la valeur courante</Button>
            </div>
          )}
          {verification && <p role="status" className="flex items-center gap-1 text-sm text-gray-700"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />Vérification de l'auteur du relevé…</p>}
          <div className="flex flex-wrap gap-2">
            {!verification && !nonValidable && aLeModule && !ecart && (
              <Button onClick={() => void decider("VALIDE")} disabled={occupe}><CheckCircle2 className="mr-1 h-4 w-4" aria-hidden="true" />Valider</Button>
            )}
            {!verification && <Button variant="outline" onClick={() => void decider("REJETE")} disabled={occupe}><XCircle className="mr-1 h-4 w-4" aria-hidden="true" />Rejeter</Button>}
            <Button variant="outline" onClick={fermer}>Annuler</Button>
          </div>
        </div>
      )}
      {!ouvert && erreur && <p role="alert" className="mt-2 text-sm text-red-900">{erreur}</p>}
    </li>
  );
}

export function MisesAJourTerrainPage() {
  const { user } = useAuth();
  const enLigne = useEnLigne();
  const [statut, setStatut] = useState<StatutMiseAJour>("A_VALIDER");
  const peutTrancher = peutValiderMiseAJour(user);
  const q = useMisesAJour({ statut });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        <strong>Une mise à jour proposée depuis un relevé n'est pas officielle.</strong> Elle s'affiche sur la carte comme « constatée, non validée »
        jusqu'à votre décision. <strong>Valider</strong> change la valeur officielle ; <strong>rejeter</strong> retire le constat et rétablit l'affichage
        précédent. {estSuperAdmin(user?.role) ? "Administrateur, vous pouvez aussi trancher ce que vous avez proposé : la décision est tracée." : "Vous ne pouvez pas trancher ce que vous avez proposé."}
      </div>

      {!enLigne && (
        <p role="status" className="flex items-center gap-2 rounded-md bg-gray-100 p-2 text-sm text-gray-900"><WifiOff className="h-4 w-4" aria-hidden="true" />Hors ligne : la liste affichée peut être ancienne, et aucune décision ne peut être prise.</p>
      )}

      <div role="group" aria-label="Statut des mises à jour" className="flex gap-1">
        {ONGLETS.map((o) => (
          <button
            key={o.statut} type="button" aria-pressed={statut === o.statut} onClick={() => setStatut(o.statut)}
            className={cn("rounded-md border px-3 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-navy", statut === o.statut ? "border-navy bg-navy text-white" : "border-gray-300 text-gray-900 hover:bg-gray-50")}
          >
            {o.libelle}
          </button>
        ))}
      </div>

      {!peutTrancher && (
        <p role="note" className="rounded-md border border-gray-300 bg-gray-50 p-3 text-sm text-gray-900">Seuls les responsables (administrateur, gestionnaire) de votre périmètre peuvent trancher. Cette liste est en lecture seule pour votre compte.</p>
      )}

      {q.isLoading && <p role="status" className="text-sm text-gray-700">Chargement…</p>}
      {q.isError && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <p>{erreurTerrain(q.error).message}</p>
          <button type="button" className="mt-1 underline" onClick={() => void q.refetch()}>Réessayer</button>
        </div>
      )}
      {q.isSuccess && items.length === 0 && (
        <p className="rounded-lg border bg-white p-6 text-center text-sm text-gray-700">
          {statut === "A_VALIDER" ? "Aucune mise à jour en attente de validation." : statut === "VALIDE" ? "Aucune mise à jour validée." : "Aucune mise à jour rejetée."}
        </p>
      )}

      <ul className="space-y-3">
        {items.map((m) => <Carte key={m.id} m={m} userId={user?.id} peutTrancher={peutTrancher && enLigne} aLeModule={aLeModuleDeLaCible(user, m.cible.type)} superAdmin={estSuperAdmin(user?.role)} />)}
      </ul>

      {q.hasNextPage && (
        <Button variant="outline" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>{q.isFetchingNextPage ? "Chargement…" : "Voir la suite"}</Button>
      )}
    </div>
  );
}
