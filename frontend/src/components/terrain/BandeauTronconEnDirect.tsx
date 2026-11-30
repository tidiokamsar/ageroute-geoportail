import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { MapPin, Navigation } from "lucide-react";
import { useTronconEnDirect, type EtatGpsDirect, type TronconEnDirect } from "../../hooks/useTronconEnDirect";
import { useOfflineSync } from "../../hooks/useOfflineSync";
import { getAllPendingMisesAJour } from "../../lib/offlineDb";
import { ecartsRattachement, surEcartsRattachement, viderEcartsRattachement } from "../../lib/ecartsRattachement";
import { lieuDepuis, type LieuDirect } from "../../lib/saisieDirecte";
import { chargerDernierReleve } from "../../lib/terrainApi";
import { LIBELLE_NATURE, LIBELLE_REVETEMENT, LIBELLE_VALIDATION_RELEVE, jour, libelleValeur, type DernierReleveTroncon } from "../../lib/terrain";
import type { Identification, TronconIdentifie } from "../../terrainDirect/identification";
import type { PositionDirecte } from "../../terrainDirect/types";
import { PastilleConstate, ValeurChamp } from "./commun";
import { PackTronconsPanneau } from "./PackTronconsPanneau";
import { SaisieDirecteTroncon } from "./SaisieDirecteTroncon";

/**
 * Bandeau « Vous êtes sur... » des écrans de terrain (lot G1, contrat section 7).
 *
 * CE QU'IL AFFIRME, ET CE QU'IL REFUSE D'AFFIRMER
 *
 * Il désigne un tronçon seulement quand l'identification locale le TROUVE. Sinon il dit pourquoi : recherche du GPS, autorisation
 * refusée, pack absent, route non référencée, précision insuffisante, ou plusieurs tronçons possibles (l'agent choisit alors, et son
 * choix est dit comme tel). Un tronçon n'est jamais inventé.
 *
 * TROIS MOTS QUI NE SE CONFONDENT PAS
 *   - l'état OFFICIEL, celui du pack ;
 *   - « déclaré » : l'état officiel vient d'une déclaration importée, non vérifiée (`etatDeclare`) ;
 *   - « constaté, non validé » : une proposition en attente, sur cet appareil ou connue du serveur. Elle s'affiche À PART, avec sa
 *     pastille, et ne remplace jamais l'état officiel.
 *
 * LE RÉSULTAT EST PROVISOIRE, et le bandeau le dit : à l'envoi d'une saisie, le serveur rejoue le rattachement et fait foi.
 */

const LIBELLE_CLASSE: Record<string, string> = { RN: "Route nationale", RR: "Route régionale", RU: "Route urbaine", PISTE: "Piste", NON_CLASSEE: "Voie non classée" };

function metres(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(2).replace(".", ",")} km` : `${Math.round(v)} m`;
}

function heure(ms: number): string {
  return new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

const MESSAGE_GPS: Record<Exclude<EtatGpsDirect, "ACTIF">, string> = {
  RECHERCHE: "Recherche du signal GPS…",
  REFUSE: "Autorisation de localisation refusée. Rouvrez-la dans les réglages du navigateur pour ce site, puis rechargez cet écran.",
  INDISPONIBLE: "Cet appareil ne donne pas sa position : le tronçon ne peut pas être identifié.",
  SIGNAL_PERDU: "Signal GPS perdu. Sortez à découvert et attendez quelques secondes.",
  ARRETE: "Suivi GPS arrêté sur cet écran : le tronçon n'est plus identifié. Relancez le suivi pour le retrouver.",
};

export interface InfoTronconEnDirect {
  direct: TronconEnDirect;
  lieu: LieuDirect;
}

interface Props {
  userId: string | undefined;
  missionId?: string | null;
  /** Position de l'écran hôte. `undefined` : le bandeau suit le GPS lui-même. */
  positionExterne?: PositionDirecte | null;
  gpsExterne?: EtatGpsDirect;
  sansConstat?: boolean;
  sansDefaut?: boolean;
  /** Sans saisie directe : l'écran hôte ne fait que consulter. */
  sansSaisie?: boolean;
  /** Remonte l'identification à l'écran hôte (pré-remplissage, carte embarquée). */
  surChangement?: (info: InfoTronconEnDirect) => void;
}

function useEcarts() {
  return useSyncExternalStore(surEcartsRattachement, ecartsRattachement, ecartsRattachement);
}

/** État constaté NON VALIDÉ encore sur cet appareil pour ce tronçon (proposition en file), ou `null`. */
function useConstatLocal(tronconId: string | null, userId: string | undefined): string | null {
  const { pendingCount, syncing } = useOfflineSync();
  const [valeur, setValeur] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    if (!tronconId) { setValeur(null); return undefined; }
    getAllPendingMisesAJour()
      .then((liste) => {
        if (!vivant) return;
        const miennes = liste
          .filter((m) => m.ownerUserId === userId && m.payload.cible.type === "TRONCON" && m.payload.cible.id === tronconId && m.payload.champ === "etat" && (m.status === "pending" || m.status === "error"))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setValeur(miennes[0]?.payload.valeur ?? null);
      })
      // File illisible (session verrouillée, aucun compte) : pas de constat à montrer, et ce n'est pas une erreur du bandeau.
      .catch(() => { if (vivant) setValeur(null); });
    return () => { vivant = false; };
  }, [tronconId, userId, pendingCount, syncing]);
  return valeur;
}

/** Dernier relevé connu du serveur, FACULTATIF : seulement avec du réseau, et silencieux si la lecture échoue. */
function useDernierReleve(tronconId: string | null): DernierReleveTroncon | null {
  const [releve, setReleve] = useState<DernierReleveTroncon | null>(null);
  useEffect(() => {
    setReleve(null);
    if (!tronconId || (typeof navigator !== "undefined" && navigator.onLine === false)) return undefined;
    const annulation = new AbortController();
    chargerDernierReleve(tronconId, annulation.signal).then((r) => setReleve(r)).catch(() => undefined);
    return () => annulation.abort();
  }, [tronconId]);
  return releve;
}

function Attributs({ t, constatLocal, releve }: { t: TronconIdentifie; constatLocal: string | null; releve: DernierReleveTroncon | null }) {
  const constatServeur = releve?.constats.etat?.valeurConstatee ?? null;
  return (
    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm sm:grid-cols-4">
      <div><dt className="text-xs text-gray-700">Classe</dt><dd className="font-medium">{LIBELLE_CLASSE[t.classe] ?? t.classe}</dd></div>
      <div><dt className="text-xs text-gray-700">Revêtement</dt><dd className="font-medium">{LIBELLE_REVETEMENT[t.revetement] ?? t.revetement}</dd></div>
      <div className="col-span-2">
        <dt className="text-xs text-gray-700">État officiel</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <ValeurChamp champ="etat" valeur={t.etat} />
          {t.etatDeclare && <span className="rounded-full border border-dotted border-gray-600 px-2 py-0.5 text-[11px] font-semibold text-gray-900">Déclaré, non vérifié</span>}
          {t.evalueLe && <span className="text-xs text-gray-700">évalué le {jour(t.evalueLe)}</span>}
        </dd>
      </div>
      {(constatLocal || constatServeur) && (
        <div className="col-span-2 sm:col-span-4">
          <dt className="sr-only">État constaté, non validé</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <PastilleConstate />
            {constatLocal && <span>sur cet appareil : <ValeurChamp champ="etat" valeur={constatLocal} /></span>}
            {constatServeur && <span>sur le serveur : <ValeurChamp champ="etat" valeur={constatServeur} /></span>}
            <span className="text-xs text-gray-700">L'état officiel ne change qu'à la validation.</span>
          </dd>
        </div>
      )}
    </dl>
  );
}

function Corps({ direct, constatLocal, releve }: { direct: TronconEnDirect; constatLocal: string | null; releve: DernierReleveTroncon | null }) {
  const { gps, identification: id, position, pack } = direct;
  const precision = position?.precisionM != null ? `± ${Math.round(position.precisionM)} m` : "précision inconnue";
  const dernier = (d: { code: string; nom: string | null; tMs: number } | null) =>
    d ? <p className="mt-1 text-sm text-gray-800">Dernier tronçon identifié : <strong>{d.code}</strong>{d.nom ? `, ${d.nom}` : ""}, à {heure(d.tMs)}.</p> : null;

  // Suivi arrêté par l'agent : plus rien n'est affirmé, même si un tronçon était désigné l'instant d'avant.
  if (gps === "ARRETE") return <p className="text-sm text-gray-900">{MESSAGE_GPS.ARRETE}</p>;
  if (gps !== "ACTIF" && !id) return <p className="text-sm text-gray-900">{MESSAGE_GPS[gps]}</p>;
  if (!id) return <p className="text-sm text-gray-900">Position reçue ({precision}). Identification en cours…</p>;

  switch (id.issue) {
    case "PACK_ABSENT":
      return <p className="text-sm text-gray-900">Le pack des tronçons n'est pas sur ce téléphone : le tronçon ne peut pas être identifié. Téléchargez-le ci-dessous, avec du réseau.</p>;
    case "PRECISION_INSUFFISANTE":
      return (
        <div>
          <p className="text-sm font-medium text-gray-900">Précision GPS insuffisante (± {Math.round(id.precisionM)} m ; il faut 50 m ou mieux) : aucun tronçon n'est désigné.</p>
          {dernier(id.dernier)}
        </div>
      );
    case "HORS_RESEAU":
      return (
        <div>
          <p className="text-sm font-medium text-gray-900">
            Route non référencée : aucun tronçon du pack à moins de 50 m{id.plusProcheM !== null ? ` (le plus proche est à ${metres(id.plusProcheM)})` : ""}. GPS {precision}.
          </p>
          {pack.etat === "INCOMPLET" && <p className="mt-1 text-sm text-amber-950">Le pack est incomplet : cette route est peut-être référencée.</p>}
          {dernier(id.dernier)}
        </div>
      );
    case "AMBIGU":
      return (
        <div>
          <p className="text-sm font-medium text-gray-900">
            {id.candidats.length > 1 ? "Plusieurs tronçons sont possibles ici. Choisissez celui où vous êtes :" : "Un tronçon est proche, sans certitude. Confirmez si c'est le bon :"}
          </p>
          <ul className="mt-2 space-y-2">
            {id.candidats.map((c) => (
              <li key={c.tronconId}>
                <button
                  type="button" onClick={() => direct.choisir(c.tronconId)}
                  className="min-h-[48px] w-full rounded-lg border-2 border-navy bg-white px-3 py-2 text-left text-base text-navy hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                >
                  {/* Un seul texte pour le nom : un lecteur d'écran lit « GN N0001, Conakry - Coyah », sans pause parasite. */}
                  <span className="font-semibold">{`${c.code}${c.nom ? `, ${c.nom}` : ""}`}</span>{" "}
                  <span className="text-sm text-gray-800">à {metres(c.distanceM)} du tracé</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-gray-700">GPS {precision}. Votre choix sera noté comme tel sur vos saisies.</p>
          {dernier(id.dernier)}
        </div>
      );
    case "TROUVE": {
      const t = id.troncon;
      return (
        <div>
          <p className="text-lg font-semibold leading-tight text-navy" data-testid="troncon-en-direct-nom">
            {t.code}{t.nom ? <span className="font-normal"> · {t.nom}</span> : null}
          </p>
          <p className="mt-1 text-sm text-gray-800">
            À {metres(t.abscisseM)} du début{t.pk !== null ? ` (PK ${t.pk.toFixed(3).replace(".", ",")})` : ""}, à {metres(t.distanceM)} du tracé. GPS {precision}.
            {id.motif === "CONTINUITE" && " Tronçon maintenu le long du parcours."}
            {gps === "SIGNAL_PERDU" && " Signal GPS perdu : cette position n'est plus à jour, et « État » attend le retour du signal."}
          </p>
          {id.motif === "CHOISI_PAR_L_AGENT" && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-900">
              Tronçon choisi par vous.
              <button type="button" onClick={direct.retirerChoix} className="min-h-[44px] rounded-md border border-gray-400 bg-white px-3 text-sm font-medium hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                Annuler mon choix
              </button>
            </p>
          )}
          <Attributs t={t} constatLocal={constatLocal} releve={releve} />
          {direct.ouvrages.length > 0 && (
            <div className="mt-2 text-sm">
              <p className="font-medium text-gray-900">Prochains ouvrages sur ce tronçon</p>
              <ul className="mt-1 space-y-0.5">
                {direct.ouvrages.map((o) => (
                  <li key={o.id}>
                    {o.nom} <span className="text-gray-800">({o.type.toLowerCase().replace(/_/g, " ")}, état officiel {libelleValeur("etat", o.etat).toLowerCase()})</span> : {o.position === "DEVANT" ? "devant, à" : "à"} {metres(o.distanceM)}
                    {o.position === "SENS_INCONNU" && <span className="text-gray-800"> (sens de parcours pas encore connu)</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {releve?.dernierReleve && (
            <p className="mt-2 text-sm text-gray-900">
              Dernier relevé connu du serveur : {LIBELLE_NATURE[releve.dernierReleve.nature].toLowerCase()} du {jour(releve.dernierReleve.constateLe)}
              {releve.dernierReleve.validation ? ` (${(LIBELLE_VALIDATION_RELEVE[releve.dernierReleve.validation] ?? releve.dernierReleve.validation).toLowerCase()})` : ""}.
            </p>
          )}
          <p className="mt-2 text-xs text-gray-700">Identification provisoire, faite sur ce téléphone avec un tracé simplifié : à l'envoi d'une saisie, le serveur confirme le tronçon.</p>
        </div>
      );
    }
  }
}

export function BandeauTronconEnDirect({ userId, missionId, positionExterne, gpsExterne, sansConstat, sansDefaut, sansSaisie, surChangement }: Props) {
  const direct = useTronconEnDirect({ positionExterne, gpsExterne });
  const id: Identification | null = direct.identification;
  const tronconId = id?.issue === "TROUVE" && direct.gps !== "ARRETE" ? id.troncon.tronconId : null;
  const constatLocal = useConstatLocal(tronconId, userId);
  const releve = useDernierReleve(tronconId);
  const ecarts = useEcarts();
  // Suivi arrêté : la dernière position n'est plus la position de l'agent, aucune saisie ne s'y rattache.
  // Signal perdu : la dernière position est gardée (une photo ou un constat peuvent encore la porter), mais le tronçon n'est plus
  // affirmé sur une position qui date : « État », qui vise un tronçon, attend le retour du signal.
  const lieu = useMemo(
    () => (direct.gps === "ARRETE" ? lieuDepuis(null, null, null)
      : direct.gps === "SIGNAL_PERDU" ? lieuDepuis(null, direct.position, null)
      : lieuDepuis(id, direct.position, direct.packCharge)),
    [id, direct.position, direct.packCharge, direct.gps],
  );

  useEffect(() => { surChangement?.({ direct, lieu }); }, [direct, lieu, surChangement]);

  return (
    <section aria-labelledby="troncon-en-direct-titre" className="space-y-3 rounded-lg border-2 border-navy bg-white p-3 sm:p-4">
      <h2 id="troncon-en-direct-titre" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-800">
        {id?.issue === "TROUVE" ? <MapPin className="h-4 w-4" aria-hidden="true" /> : <Navigation className="h-4 w-4" aria-hidden="true" />}
        Vous êtes sur
      </h2>

      <Corps direct={direct} constatLocal={constatLocal} releve={releve} />

      {/*
        Annonce du changement de tronçon : lue par un lecteur d'écran sans déplacer le focus. `aria-live` seul, sans role de statut :
        c'est LA zone parlante du bandeau. Les autres textes (abscisse, précision) changent toutes les quelques secondes et ne doivent
        pas être relus à chaque position.
      */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">{direct.annonce}</p>

      {ecarts.length > 0 && (
        <div role="alert" className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-950">
          <p className="font-semibold">Le serveur n'a pas retenu le tronçon de {ecarts.length} saisie(s)</p>
          <ul className="mt-1 list-disc pl-5">
            {ecarts.map((e) => (
              <li key={e.observationId}>
                Constat de {heure(Date.parse(e.observeA))} : {e.tronconServeurId ? "rattaché par le serveur à un autre tronçon que celui affiché ici" : "enregistré sans tronçon (la position ne correspond à aucun tracé du serveur)"}.
              </li>
            ))}
          </ul>
          <p className="mt-1">La saisie est bien enregistrée. Une proposition d'état faite sur ce constat attend qu'un responsable confirme le rattachement.</p>
          <button type="button" onClick={viderEcartsRattachement} className="mt-2 min-h-[44px] rounded-md border border-amber-700 bg-white px-3 font-medium hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">
            J'ai lu
          </button>
        </div>
      )}

      {!sansSaisie && userId && direct.gps !== "REFUSE" && direct.gps !== "INDISPONIBLE" && direct.gps !== "ARRETE" && (
        <SaisieDirecteTroncon lieu={lieu} userId={userId} missionId={missionId} sansConstat={sansConstat} sansDefaut={sansDefaut} />
      )}

      {direct.passages.length > 0 && (
        <details className="rounded-md border border-gray-300 text-sm">
          <summary className="min-h-[44px] cursor-pointer px-3 py-3 font-medium text-gray-900">Tronçons parcourus depuis l'ouverture de cet écran ({direct.passages.length})</summary>
          <ol className="space-y-1 border-t border-gray-200 p-3">
            {direct.passages.map((p, i) => (
              <li key={`${p.tronconId}-${p.entreeMs}-${i}`}>
                <span className="tabular-nums text-gray-800">{heure(p.entreeMs)}</span> : <strong>{p.code}</strong>{p.nom ? `, ${p.nom}` : ""}
                {p.motif === "CHOISI_PAR_L_AGENT" && <span className="text-gray-800"> (choisi par vous)</span>}
              </li>
            ))}
          </ol>
        </details>
      )}

      {direct.packLu
        ? <PackTronconsPanneau pack={direct.pack} missionId={missionId} ouvert={direct.pack.etat === "ABSENT"} />
        : <p className="text-sm text-gray-800">Lecture du pack des tronçons sur ce téléphone…</p>}
    </section>
  );
}
