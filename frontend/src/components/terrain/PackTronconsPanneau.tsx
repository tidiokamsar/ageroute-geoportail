import { useEffect, useId, useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { api } from "../../lib/api";
import { demanderStockagePersistant } from "../../lib/roulageHote";
import { tailleLisible, telechargerPack, type ResumePack } from "../../lib/packTroncons";

/**
 * État du pack des tronçons sur ce téléphone, et son téléchargement (lot G1, contrat sections 2 et 3).
 *
 * Le pack couvre la RÉGION DU COMPTE plus le CORRIDOR DE LA MISSION, jamais tout le pays (décision de l'utilisateur). Un compte
 * national doit choisir une région ou une mission : le serveur le refuse sinon, et ce panneau le dit.
 *
 * L'état est dit en toutes lettres (absent, incomplet, périmé, complet), avec le nombre de tronçons, la taille et la date. Un pack
 * incomplet ou périmé reste utilisable, mais son défaut est écrit : il peut faire dire « route non référencée » à tort.
 */

const LIBELLE_ETAT: Record<ResumePack["etat"], string> = {
  ABSENT: "absent de ce téléphone",
  INCOMPLET: "INCOMPLET",
  PERIME: "à mettre à jour",
  COMPLET: "complet",
};

function dateLisible(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

/** La phrase d'état du pack, pour le résumé du panneau et pour un lecteur d'écran. */
export function phrasePack(pack: ResumePack): string {
  if (pack.etat === "ABSENT") return "Pack des tronçons : absent de ce téléphone.";
  const compte = pack.etat === "INCOMPLET" && pack.tronconsAttendus !== null
    ? `${pack.troncons} tronçon(s) sur ${pack.tronconsAttendus}`
    : `${pack.troncons} tronçon(s)`;
  const perimetre = [pack.regions.join(", "), pack.mission ? `mission ${pack.mission}` : ""].filter(Boolean).join(" et ");
  return `Pack des tronçons : ${LIBELLE_ETAT[pack.etat]}, ${compte}, ${pack.ouvrages} ouvrage(s), ${tailleLisible(pack.octets)}, du ${dateLisible(pack.telechargeLe)}${perimetre ? ` (${perimetre})` : ""}.`;
}

interface Region { id: number; nom: string }

interface Props {
  pack: ResumePack;
  /** Mission de l'écran hôte : son corridor est ajouté au pack. */
  missionId?: string | null;
  /** Ouvert d'office quand le pack manque : le bouton doit être sous les yeux. */
  ouvert?: boolean;
}

export function PackTronconsPanneau({ pack, missionId, ouvert }: Props) {
  const idRegion = useId();
  const idVoirie = useId();
  const [regions, setRegions] = useState<Region[]>([]);
  const [regionId, setRegionId] = useState("");
  const [voirie, setVoirie] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [progression, setProgression] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [deplie, setDeplie] = useState(ouvert === true);
  // Le cas courant (un agent rattaché à sa région) n'a rien à choisir : les options ne s'affichent que sur demande, ou quand le
  // serveur répond qu'un choix est nécessaire (compte national).
  const [options, setOptions] = useState(false);
  useEffect(() => { if (ouvert) setDeplie(true); }, [ouvert]);

  // Les régions ne servent qu'à CHOISIR : elles ne sont lues que si l'agent va vers la liste (aucune requête à l'ouverture de l'écran),
  // une seule fois, avec du réseau. Sans elles, le choix par défaut (les régions du compte) reste possible.
  const regionsDemandees = useRef(false);
  function chargerRegions() {
    if (regionsDemandees.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    regionsDemandees.current = true;
    api.get<Region[]>("/regions")
      .then((r) => { if (Array.isArray(r.data)) setRegions(r.data.map((x) => ({ id: x.id, nom: x.nom }))); })
      .catch(() => { regionsDemandees.current = false; });
  }

  async function telecharger() {
    setEnCours(true);
    setMessage(null);
    setProgression("Téléchargement…");
    try {
      const issue = await telechargerPack(
        { ...(regionId ? { regionId: Number(regionId) } : {}), ...(missionId ? { missionId } : {}), ...(voirie ? { reseau: "tout" as const } : {}) },
        { surProgression: (recus, total) => setProgression(total !== null ? `${recus} tronçon(s) sur ${total}…` : `${recus} tronçon(s)…`) },
      );
      if (issue.ok) {
        const persistant = await demanderStockagePersistant();
        setMessage({
          ok: true,
          texte: `Pack enregistré sur ce téléphone : ${issue.resume.troncons} tronçon(s), ${tailleLisible(issue.resume.octets)}. ${persistant
            ? "Le navigateur s'engage à le conserver."
            : "Le navigateur peut l'effacer s'il manque de place : vérifiez-le avant de partir hors réseau."}`,
        });
      } else {
        setMessage({ ok: false, texte: issue.resume.etat === "INCOMPLET" ? `${issue.message} Le pack est INCOMPLET : ne partez pas hors réseau avec lui.` : issue.message });
        // Compte national : le choix d'une région est nécessaire, il est mis sous les yeux.
        if (issue.code === "PERIMETRE_REQUIS") { setOptions(true); chargerRegions(); }
      }
    } finally {
      setEnCours(false);
      setProgression(null);
    }
  }

  const horsLigne = typeof navigator !== "undefined" && navigator.onLine === false;

  return (
    <details className="rounded-md border border-gray-300 bg-white text-sm" open={deplie} onToggle={(e) => setDeplie((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="min-h-[44px] cursor-pointer px-3 py-3 font-medium text-gray-900">{phrasePack(pack)}</summary>
      <div className="space-y-3 border-t border-gray-200 p-3">
        {pack.etat === "INCOMPLET" && (
          <p role="alert" className="rounded border border-amber-400 bg-amber-50 p-2 text-amber-950">
            Le téléchargement s'est interrompu : il manque des tronçons. Une route peut être dite « non référencée » alors qu'elle l'est. Relancez le téléchargement avec du réseau.
          </p>
        )}
        {pack.etat === "PERIME" && (
          <p className="rounded border border-amber-400 bg-amber-50 p-2 text-amber-950">
            {pack.motifPerime === "SERVEUR"
              ? "Le réseau routier a changé sur le serveur depuis ce téléchargement : un état ou un tracé affiché ici peut être ancien."
              : "Ce pack a plus de sept jours : un état affiché ici peut être ancien."} Mettez-le à jour avec du réseau.
          </p>
        )}
        <p className="text-gray-700">
          Le pack contient les tronçons de votre région (tracé simplifié, état officiel) et leurs ouvrages. Il permet de dire sur quel tronçon vous êtes, sans réseau. Il ne contient aucun constat non validé.
        </p>
        <button
          type="button" aria-expanded={options} onClick={() => { setOptions((o) => !o); chargerRegions(); }}
          className="min-h-[44px] rounded-md border border-gray-400 bg-white px-3 font-medium text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          Choisir une région ou ajouter la voirie
        </button>
        {options && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={idRegion} className="block font-medium">Région</label>
            <select id={idRegion} value={regionId} onChange={(e) => setRegionId(e.target.value)} disabled={enCours} className="mt-1 min-h-[44px] w-full rounded-md border border-gray-400 bg-white px-3 py-2">
              <option value="">Les régions de mon compte</option>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
            </select>
            <p className="mt-1 text-xs text-gray-700">Un compte qui couvre tout le pays doit choisir une région ou une mission : le pack ne télécharge jamais tout le réseau.</p>
          </div>
          <div className="space-y-2">
            <label htmlFor={idVoirie} className="flex min-h-[44px] items-center gap-2">
              <input id={idVoirie} type="checkbox" checked={voirie} onChange={(e) => setVoirie(e.target.checked)} disabled={enCours} className="h-5 w-5" />
              Avec la voirie locale (pack beaucoup plus lourd)
            </label>
          </div>
        </div>
        )}
        {missionId ? <p className="text-xs text-gray-700">Le corridor de la mission choisie sur cet écran sera ajouté au pack.</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button" onClick={() => void telecharger()} disabled={enCours || horsLigne}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-navy px-4 py-2 font-semibold text-white hover:bg-navy/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-60"
          >
            {pack.etat === "ABSENT" ? <Download className="h-4 w-4" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            {pack.etat === "ABSENT" ? "Télécharger le pack des tronçons" : "Mettre à jour le pack"}
          </button>
          {horsLigne && <span className="text-gray-700">Hors ligne : le téléchargement demande du réseau.</span>}
        </div>
        <p aria-live="polite" className={message ? (message.ok ? "text-green-900" : "text-red-900") : "text-gray-700"}>
          {enCours ? progression : message?.texte ?? ""}
        </p>
      </div>
    </details>
  );
}
