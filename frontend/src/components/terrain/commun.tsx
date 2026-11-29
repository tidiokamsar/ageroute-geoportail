import { useEffect, useState } from "react";
import { Camera, CircleDashed, Loader2 } from "lucide-react";
import { api } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { SYMBOLES } from "../../features/geoportail/map/symbology";
import {
  LIBELLE_SOURCE, LIBELLE_VALIDATION_RELEVE, jour, libelleGravite, libelleValeur,
  type ChampMiseAJour, type ReleveResume,
} from "../../lib/terrain";
import type { EtatPatrimoine } from "../../types";

/**
 * Éléments d'affichage partagés du dernier relevé : pastille « constaté, non validé », valeur d'état avec sa forme, miniature
 * de photo, lignes d'un relevé. Aucun appel de données hors la lecture d'une photo.
 */

/**
 * La marque du CONSTATÉ. Texte ET icône ET bordure en pointillé : jamais la couleur seule (daltonisme, impression en noir et blanc).
 * Distincte du pointillé de l'état DÉCLARÉ (`etatDeclare`), qui est un autre drapeau et une autre légende.
 */
export function PastilleConstate({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border border-dashed border-violet-500 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-900 ${className}`}>
      <CircleDashed className="h-3 w-3" aria-hidden="true" />
      Constaté, non validé
    </span>
  );
}

const SYMBOLE_FORME: Record<string, string> = { cercle: "●", losange: "◆", triangle: "▲", carre: "■" };

/** Une valeur d'état avec sa couleur ET sa forme ET son libellé. Une valeur de revêtement est écrite en toutes lettres. */
export function ValeurChamp({ champ, valeur }: { champ: ChampMiseAJour; valeur: string | null | undefined }) {
  if (champ === "etat" && valeur && valeur in SYMBOLES) {
    const s = SYMBOLES[valeur as EtatPatrimoine];
    return (
      <span className="inline-flex items-center gap-1 font-medium">
        <span aria-hidden="true" style={{ color: s.trait }} className="text-[11px] leading-none">{SYMBOLE_FORME[s.forme]}</span>
        {libelleValeur(champ, valeur)}
      </span>
    );
  }
  return <span className="font-medium">{libelleValeur(champ, valeur)}</span>;
}

export function BadgeValidation({ validation }: { validation: ReleveResume["validation"] }) {
  if (validation === null) return <span className="text-xs text-gray-600">Sans circuit de validation</span>;
  const a = validation === "A_VALIDER" || validation === "A_CORRIGER";
  return (
    <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${a ? "border-amber-300 bg-amber-50 text-amber-900" : validation === "REJETE" ? "border-red-300 bg-red-50 text-red-900" : "border-green-300 bg-green-50 text-green-900"}`}>
      {LIBELLE_VALIDATION_RELEVE[validation] ?? validation}
    </span>
  );
}

/**
 * Photo d'un relevé, lue par l'URL EXISTANTE des médias (`GET /api/photos/:fichier`, qui applique ses propres contrôles d'accès).
 * Le fichier est lu avec le jeton, affiché depuis une URL `blob:` en MÉMOIRE et libérée au démontage : ce code ne l'écrit ni en
 * localStorage, ni en IndexedDB, ni dans le cache du service worker (qui ne retient jamais `/api/`). Le cache HTTP du navigateur, lui,
 * dépend des en-têtes du serveur, que ce code ne maîtrise pas : la route des photos ne pose pas `Cache-Control: no-store`.
 */
export function usePhotoBlob(fichier: string | null): { src: string | null; etat: "chargement" | "ok" | "erreur" } {
  const [etat, setEtat] = useState<{ fichier: string | null; src: string | null; erreur: boolean }>({ fichier, src: null, erreur: false });
  useEffect(() => {
    if (!fichier) return undefined;
    let actif = true;
    let url: string | null = null;
    api.get(`/photos/${encodeURIComponent(fichier)}`, { responseType: "blob" })
      .then(({ data }) => {
        if (!actif) return;
        url = URL.createObjectURL(data as Blob);
        setEtat({ fichier, src: url, erreur: false });
      })
      .catch(() => { if (actif) setEtat({ fichier, src: null, erreur: true }); });
    return () => { actif = false; if (url) URL.revokeObjectURL(url); };
  }, [fichier]);
  if (!fichier) return { src: null, etat: "erreur" };
  if (etat.fichier !== fichier) return { src: null, etat: "chargement" };
  return { src: etat.src, etat: etat.erreur ? "erreur" : etat.src ? "ok" : "chargement" };
}

export function MiniaturePhoto({ fichier, alt, onOuvrir, taille = "h-20 w-20" }: { fichier: string; alt: string; onOuvrir?: (fichier: string) => void; taille?: string }) {
  const { src, etat } = usePhotoBlob(fichier);
  const contenu = etat === "ok" && src
    ? <img src={src} alt={alt} className={`${taille} rounded-md object-cover`} />
    : etat === "chargement"
      ? <span role="status" className={`flex ${taille} items-center justify-center rounded-md bg-gray-100 text-gray-600`}><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /><span className="sr-only">Chargement de la photo</span></span>
      : <span className={`flex ${taille} items-center justify-center rounded-md bg-gray-100 p-1 text-center text-[11px] text-gray-600`}>Photo indisponible</span>;
  if (!onOuvrir || etat !== "ok") return contenu;
  return (
    <button type="button" onClick={() => onOuvrir(fichier)} aria-label={`Agrandir la photo : ${alt}`} className="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-navy">
      {contenu}
    </button>
  );
}

/** Grand format : la même URL, affichée à la taille de l'écran. */
export function PhotoGrandFormat({ fichier, alt }: { fichier: string; alt: string }) {
  const { src, etat } = usePhotoBlob(fichier);
  if (etat === "ok" && src) return <img src={src} alt={alt} className="max-h-[70vh] w-full rounded-md object-contain" />;
  if (etat === "erreur") return <p role="alert" className="rounded-md bg-gray-100 p-6 text-center text-sm text-gray-700">Photo indisponible. Vérifiez le réseau puis rouvrez-la.</p>;
  return <p role="status" className="p-6 text-center text-sm text-gray-700">Chargement de la photo…</p>;
}

function Ligne({ libelle, children }: { libelle: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <dt className="shrink-0 text-xs text-gray-600">{libelle}</dt>
      <dd className="text-right text-xs font-medium text-navy">{children}</dd>
    </div>
  );
}

/**
 * Un relevé en lignes : source, auteur, date de CONSTAT, statut, photos, rattachement. La date est celle du constat, jamais celle de
 * l'écriture ; une date dans le futur (horloge de l'appareil) est signalée.
 */
export function LignesReleve({ r, onPhoto }: { r: ReleveResume; onPhoto?: (fichier: string) => void }) {
  const gravite = libelleGravite(r.gravite);
  return (
    <div>
      <dl className="divide-y divide-gray-100">
        <Ligne libelle="Source">{LIBELLE_SOURCE[r.source] ?? r.source}{r.libelle ? ` · ${r.libelle.toLowerCase().replaceAll("_", " ")}` : ""}</Ligne>
        <Ligne libelle="Auteur">{r.auteur?.nom ?? "auteur non renseigné"}</Ligne>
        <Ligne libelle="Constaté le">{jour(r.constateLe)}</Ligne>
        {gravite && <Ligne libelle="Gravité relevée">{gravite.replace("gravité ", "")}</Ligne>}
        <Ligne libelle="Validation"><BadgeValidation validation={r.validation} /></Ligne>
        <Ligne libelle="Rattachement">{r.rattachement === "CONFIRME" ? "tronçon rattaché" : "tronçon à confirmer"}</Ligne>
      </dl>
      {r.dateFuture && (
        <p role="note" className="mt-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
          La date de constat est dans le futur : l'horloge de l'appareil était sans doute fausse. Cette date n'est pas fiable ; les relevés
          aux dates plausibles passent avant celui-ci.
        </p>
      )}
      {r.vignette ? (
        <div className="mt-2 flex items-center gap-2">
          <MiniaturePhoto fichier={r.vignette.fichier} alt={`Photo du relevé du ${jour(r.constateLe)}`} onOuvrir={onPhoto} taille="h-14 w-14" />
          <span className="inline-flex items-center gap-1 text-xs text-gray-700"><Camera className="h-3.5 w-3.5" aria-hidden="true" />{r.nbPhotos} photo{r.nbPhotos > 1 ? "s" : ""}</span>
        </div>
      ) : r.nbPhotos > 0 ? (
        // Vignette nulle avec des photos : la route des photos les refuserait à ce compte. On le dit, sans inventer d'image.
        <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-gray-700">
          <Camera className="h-3.5 w-3.5" aria-hidden="true" />{r.nbPhotos} photo{r.nbPhotos > 1 ? "s" : ""}, non consultable{r.nbPhotos > 1 ? "s" : ""} avec votre compte
        </p>
      ) : (
        <p className="mt-1.5 text-xs text-gray-600">Aucune photo.</p>
      )}
    </div>
  );
}

/** Photo en grand format dans une fenêtre : mêmes lecture, même URL, mêmes contrôles d'accès que la miniature. */
export function PhotoModal({ fichier, alt, onClose }: { fichier: string | null; alt: string; onClose: () => void }) {
  return (
    <Modal open={fichier !== null} onClose={onClose} title="Photo du relevé" surPanneau>
      {fichier && <PhotoGrandFormat fichier={fichier} alt={alt} />}
    </Modal>
  );
}
