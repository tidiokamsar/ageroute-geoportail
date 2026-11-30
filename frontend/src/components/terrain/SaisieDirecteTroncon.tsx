import { useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, ClipboardList, Gauge, TriangleAlert } from "lucide-react";
import { ObservationRapideRoulage } from "../ObservationRapideRoulage";
import { AlerteStockageLocal, messageStockageLocal } from "../AlerteStockageLocal";
import { motifRefusPhoto, type PhotoSaisie } from "../../lib/observationsTerrain";
import { enregistrerEtatDirect, enregistrerPhotoDirecte, LIBELLE_ETAT_DIRECT, type LieuDirect } from "../../lib/saisieDirecte";
import { ETATS_PROPOSABLES, type EtatProposable } from "../../lib/terrain";
import { ValeurChamp } from "./commun";

/**
 * Saisie directe depuis le bandeau « Vous êtes sur... » (lot G1, contrat section 5) : État, Photo, Constat, Défaut.
 *
 * À GROS BOUTONS, POUR UN PASSAGER. Chaque cible fait au moins 44 px, et l'écran le dit : le conducteur ne saisit jamais.
 *
 * RIEN N'EST PRÉSÉLECTIONNÉ. L'état est choisi par l'agent parmi Bon, Moyen, Mauvais, Critique, puis confirmé par un second appui qui
 * redit la valeur et le tronçon : un appui malheureux dans un véhicule en mouvement n'enregistre rien.
 *
 * TOUT PART PAR LES FILES EXISTANTES (voir `lib/saisieDirecte.ts`). L'état constaté est une PROPOSITION : il s'affiche comme
 * « constaté, non validé » et ne devient officiel qu'après validation par un responsable.
 */

/** État de navigation passé à l'écran « Défauts terrain » : jamais dans l'URL. */
export interface PreRemplissageDefaut {
  tronconId: string | null;
  tronconLibelle: string | null;
  lat: number;
  lon: number;
  precisionM: number | null;
}
export const CLE_PRE_REMPLISSAGE_DEFAUT = "tronconEnDirect";

interface Props {
  lieu: LieuDirect;
  userId: string;
  missionId?: string | null;
  /** L'écran hôte montre déjà l'observation rapide (enregistreur de roulage) : le bouton « Constat » n'est pas répété. */
  sansConstat?: boolean;
  /** L'écran hôte EST l'écran des défauts : le bouton « Défaut » n'y mène nulle part. */
  sansDefaut?: boolean;
}

const BOUTON = "inline-flex min-h-[48px] flex-1 basis-32 items-center justify-center gap-2 rounded-lg border-2 border-navy bg-white px-3 py-2 text-base font-semibold text-navy hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:border-gray-300 disabled:text-gray-500";

// Deux apparences d'un bouton d'état, chacune avec SON fond et SA couleur de texte (blanc sur bleu nuit, gris foncé sur blanc).
const CHOIX_RETENU = "border-navy bg-navy text-white";
const CHOIX_LIBRE = "border-gray-400 bg-white text-gray-900 hover:bg-gray-50";

export function SaisieDirecteTroncon({ lieu, userId, missionId, sansConstat, sansDefaut }: Props) {
  const navigate = useNavigate();
  const idPhoto = useId();
  const champPhoto = useRef<HTMLInputElement>(null);
  const [volet, setVolet] = useState<"aucun" | "etat" | "constat">("aucun");
  const [choix, setChoix] = useState<EtatProposable | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [retour, setRetour] = useState<{ ok: boolean; texte: string } | null>(null);
  const [erreurStockage, setErreurStockage] = useState<string | null>(null);

  const troncon = lieu.troncon;
  const position = lieu.position;
  const ou = troncon ? troncon.code : "la position actuelle";

  function ouvrir(v: "etat" | "constat") {
    setRetour(null); setErreurStockage(null); setChoix(null);
    setVolet((courant) => (courant === v ? "aucun" : v));
  }

  async function confirmerEtat() {
    if (!choix) return;
    setEnCours(true); setRetour(null); setErreurStockage(null);
    try {
      const r = await enregistrerEtatDirect(choix, lieu, { userId, missionId });
      if (r.ok) {
        setRetour({ ok: true, texte: `État « ${LIBELLE_ETAT_DIRECT[choix]} » constaté sur ${ou} : conservé sur ce téléphone, son envoi sera tenté dès que le réseau le permet. C'est une proposition : un responsable la valide, l'état officiel ne change pas avant.` });
        setVolet("aucun"); setChoix(null);
      } else {
        setRetour({ ok: false, texte: r.erreurs.join(" ") });
      }
    } catch (e) {
      setErreurStockage(messageStockageLocal(e, "enregistrer") ?? "Le constat n'a pas pu être conservé sur ce téléphone. Rien n'est enregistré : notez-le autrement.");
    } finally {
      setEnCours(false);
    }
  }

  async function prendrePhoto(fichiers: FileList | null) {
    const f = fichiers?.[0];
    if (champPhoto.current) champPhoto.current.value = "";
    if (!f) return;
    const photo: PhotoSaisie = { name: f.name || "photo.jpg", blob: f, capturedA: new Date().toISOString() };
    const motif = motifRefusPhoto(photo);
    if (motif) { setRetour({ ok: false, texte: motif }); return; }
    setEnCours(true); setRetour(null); setErreurStockage(null);
    try {
      const r = await enregistrerPhotoDirecte(photo, lieu, { userId, missionId });
      setRetour(r.ok
        ? { ok: true, texte: `Photo conservée sur ce téléphone, rattachée à ${ou}. Son envoi sera tenté dès que le réseau le permet.` }
        : { ok: false, texte: r.erreurs.join(" ") });
    } catch (e) {
      setErreurStockage(messageStockageLocal(e, "enregistrer") ?? "La photo n'a pas pu être conservée sur ce téléphone. Rien n'est enregistré.");
    } finally {
      setEnCours(false);
    }
  }

  function ouvrirDefaut() {
    if (!position) return;
    const etat: PreRemplissageDefaut = {
      tronconId: troncon?.tronconId ?? null, tronconLibelle: troncon ? `${troncon.code}${troncon.nom ? ` ${troncon.nom}` : ""}` : null,
      lat: position.lat, lon: position.lon, precisionM: position.precisionM,
    };
    navigate("/inspections/terrain/defauts", { state: { [CLE_PRE_REMPLISSAGE_DEFAUT]: etat } });
  }

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 rounded-md border border-amber-400 bg-amber-50 p-2 text-sm font-medium text-amber-950">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        Saisie par un passager : le conducteur ne touche jamais le téléphone en roulant.
      </p>
      {!position && <p className="text-sm text-gray-800">Pas encore de position GPS : rien ne peut être enregistré sans elle.</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Saisie directe">
        <button type="button" className={BOUTON} disabled={!troncon || !position || enCours} aria-expanded={volet === "etat"} onClick={() => ouvrir("etat")}>
          <Gauge className="h-5 w-5" aria-hidden="true" />État
        </button>
        {/* Le champ est DANS son libellé : il reste atteignable au clavier, et l'anneau de focus se dessine sur le bouton visible. */}
        <label htmlFor={idPhoto} className={`${BOUTON} ${!position || enCours ? "pointer-events-none border-gray-300 text-gray-500" : "cursor-pointer"} focus-within:ring-2 focus-within:ring-gold`}>
          <input ref={champPhoto} id={idPhoto} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" disabled={!position || enCours} onChange={(e) => void prendrePhoto(e.target.files)} />
          <Camera className="h-5 w-5" aria-hidden="true" />Photo
        </label>
        {!sansConstat && (
          <button type="button" className={BOUTON} disabled={!position || enCours} aria-expanded={volet === "constat"} onClick={() => ouvrir("constat")}>
            <ClipboardList className="h-5 w-5" aria-hidden="true" />Constat
          </button>
        )}
        {!sansDefaut && (
          <button type="button" className={BOUTON} disabled={!position || enCours} onClick={ouvrirDefaut}>
            <TriangleAlert className="h-5 w-5" aria-hidden="true" />Défaut
          </button>
        )}
      </div>
      {!troncon && position && (
        <p className="text-sm text-gray-800">Aucun tronçon n'est désigné : « État » est indisponible. Photo, constat et défaut enregistrent la position seule.</p>
      )}

      {volet === "etat" && troncon && (
        <fieldset className="rounded-lg border border-gray-400 bg-white p-3" disabled={enCours}>
          <legend className="px-1 text-sm font-semibold">État constaté de {troncon.code}</legend>
          <p className="text-sm text-gray-800">Choisissez ce que vous voyez. Aucune valeur n'est proposée d'avance, et l'état officiel ne change pas avant validation.</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ETATS_PROPOSABLES.map((e) => (
              <button
                key={e} type="button" aria-pressed={choix === e} onClick={() => setChoix(e)}
                className={`min-h-[56px] rounded-lg border-2 px-2 text-base font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold ${choix === e ? CHOIX_RETENU : CHOIX_LIBRE}`}
              >
                {choix === e ? LIBELLE_ETAT_DIRECT[e] : <ValeurChamp champ="etat" valeur={e} />}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button" disabled={!choix} onClick={() => void confirmerEtat()}
              className="min-h-[48px] flex-1 rounded-lg bg-navy px-4 text-base font-semibold text-white hover:bg-navy/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:bg-gray-300 disabled:text-gray-700"
            >
              {choix ? `Enregistrer « ${LIBELLE_ETAT_DIRECT[choix]} » pour ${troncon.code}` : "Choisissez un état"}
            </button>
            <button type="button" onClick={() => { setVolet("aucun"); setChoix(null); }} className="min-h-[48px] rounded-lg border border-gray-400 bg-white px-4 text-base text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">
              Annuler
            </button>
          </div>
        </fieldset>
      )}

      {volet === "constat" && !sansConstat && (
        <ObservationRapideRoulage
          position={position ? { lat: position.lat, lon: position.lon, precisionM: position.precisionM, ageMs: Math.max(0, Date.now() - position.tMs) } : null}
          userId={userId} missionId={missionId ?? null}
          rattachement={lieu.rattachement} tronconLibelle={troncon?.code ?? null}
        />
      )}

      <AlerteStockageLocal message={erreurStockage} />
      <p aria-live="polite" className={`text-sm ${retour ? (retour.ok ? "text-green-900" : "text-red-900") : ""}`}>{retour?.texte ?? ""}</p>
    </div>
  );
}
