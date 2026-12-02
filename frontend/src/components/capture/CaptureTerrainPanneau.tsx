import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Camera, Landmark, Mic, Square, X } from "lucide-react";
import { PAS_PROPOSES, bornerPas, type PositionCapture } from "../../capture/declenchement";
import { APPROCHE_INITIALE, libelleEtatOfficiel, suivreApproche, type Alerte, type EtatApproche, type OuvrageProche } from "../../capture/approcheOuvrage";
import { verdictNote, extensionNote } from "../../capture/plafonds";
import { AVERTISSEMENT_SECOUSSES, SEUILS_SECOUSSES, type SectionSecousses } from "../../roulage/indices";
import { usePhotosAuto, useSecousses, useNoteVocale, type NoteEnregistree } from "../../hooks/useCaptureTerrain";
import { classePrecision, LIBELLE_PRECISION, LIBELLE_PROFIL } from "../../capture/parametres";
import { useParametresCollecte } from "../../lib/parametresCollecte";
import { ReglageEnvoiPhotos } from "./ReglageEnvoiPhotos";
import { enregistrerObservation, LIBELLES_GRAVITE } from "../../lib/observationsTerrain";
import { GRAVITES_OBSERVATION, type RattachementLocal } from "../../lib/offlineDb";
import { toast } from "../../lib/toast";
import { messageStockageLocal } from "../AlerteStockageLocal";

/**
 * CAPTURE SUR LE TÉLÉPHONE (lot G2), sur l'écran « Enregistrer en roulant ». Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md.
 *
 * Quatre fonctions, et ce qu'elles NE font PAS :
 *   - photos automatiques tous les N mètres : des photos, jamais un constat (aucune dégradation n'en est déduite) ;
 *   - secousses par section de 100 m : indicatif, jamais un IRI ni un état de la route, jamais envoyé ;
 *   - note vocale à un point : l'audio est conservé et envoyé, aucune transcription ;
 *   - ouvrage à l'approche : l'état OFFICIEL du pack, jamais un constat non validé.
 * Le mode route (gros boutons) est porté par l'écran hôte. Toutes les positions sont celles RETENUES par l'enregistreur.
 */

/**
 * Rôles qui capturent. DÉCISION D-C1-6 DE L'UTILISATEUR (01/12/2026) : le LECTEUR doté du module `inspections` capture aussi (photos
 * automatiques, note vocale, constat d'ouvrage) ; tout part comme proposition, validée par un tiers. Le serveur refait le contrôle.
 */
export const ROLES_CAPTURE = ["ADMIN", "GESTIONNAIRE", "INSPECTEUR", "LECTEUR"] as const;

interface Props {
  userId: string | undefined;
  role: string | undefined;
  /** Session de roulage EN COURS (ni pause ni arrêt) et non en attente de reprise. */
  sessionEnCours: boolean;
  sessionId: string | null;
  missionId: string | null;
  position: PositionCapture | null;
  tronconId: string | null;
  tronconCode: string | null;
  rattachement: RattachementLocal | null;
  ouvrages: readonly OuvrageProche[];
  /** Date du téléchargement du pack (l'état officiel des ouvrages est celui de ce jour-là). */
  packLe: string | null;
  /** Expose « Photo maintenant » et « Note vocale » à la barre du pouce de l'écran hôte (mode route). */
  surActions?: (actions: ActionsCapture) => void;
}

export interface ActionsCapture {
  photoMaintenant: (() => void) | null;
  basculerNote: (() => void) | null;
  noteEnCours: boolean;
}

const LIBELLE_CLASSE: Record<string, string> = { FAIBLES: "faibles", MODEREES: "modérées", FORTES: "fortes" };
const LIBELLE_NON_MESUREE: Record<string, string> = {
  VITESSE_FAIBLE: "non mesurée (moins de 15 km/h)",
  TROP_PEU_D_ECHANTILLONS: "non mesurée (trop peu de mesures du capteur)",
  PRECISION: "non mesurée (précision GPS au-delà de 50 m)",
  TROU: "non mesurée (trou de position)",
};

function libelleSection(s: SectionSecousses): string {
  return s.classe ? `secousses ${LIBELLE_CLASSE[s.classe]} (${s.eqmMs2?.toFixed(2)} m/s², ${s.vitesseMoyenneKmH ?? "?"} km/h)` : LIBELLE_NON_MESUREE[s.nonMesuree ?? "TROU"];
}

const mo = (o: number) => (o / (1024 * 1024)).toFixed(1);
const jour = (iso: string) => new Date(iso).toLocaleDateString("fr-FR");

export function CaptureTerrainPanneau(p: Props) {
  const peutEcrire = !!p.role && (ROLES_CAPTURE as readonly string[]).includes(p.role);

  // --- Paramètres de collecte administrés (D-C1-4 « collecte ») : le pas proposé est l'espacement en vigueur ; l'agent peut le changer
  // pour la session (son choix n'est plus gardé : une révision des seuils s'applique à la session suivante).
  const parametres = useParametresCollecte(p.userId);
  const [photosDemandees, setPhotosDemandees] = useState(false);
  const [pasChoisi, setPasChoisi] = useState<number | null>(null);
  const pasM = bornerPas(pasChoisi ?? parametres.valeurs.espacementPhotoM);
  const pasProposes = [...new Set([...PAS_PROPOSES, bornerPas(parametres.valeurs.espacementPhotoM)])].sort((a, b) => a - b);
  const changerPas = (v: number) => setPasChoisi(bornerPas(v));

  const photos = usePhotosAuto({
    actif: peutEcrire && photosDemandees && p.sessionEnCours, userId: p.userId, sessionId: p.sessionId, missionId: p.missionId,
    tronconId: p.tronconId, rattachement: p.rattachement, position: p.position, pasM, valeurs: parametres.valeurs,
  });
  const classeGps = classePrecision(p.position?.precisionM ?? null, parametres.valeurs.precisionGps);
  const secousses = useSecousses(p.position ? { tMs: p.position.tMs, lat: p.position.lat, lon: p.position.lon, precisionM: p.position.precisionM, vitesseKmH: p.position.vitesseKmH } : null);

  // --- Note vocale à un point. Les props sont lues par une référence : l'écran hôte reconstruit la position à chaque rendu, et une
  // fonction qui en dépendrait changerait d'identité à chaque fois (boucle de rendus avec l'écran hôte via `surActions`).
  const [erreurNote, setErreurNote] = useState<string | null>(null);
  const propsRef = useRef(p);
  propsRef.current = p;
  const enregistrerNote = useCallback(async (note: NoteEnregistree) => {
    const p = propsRef.current;
    setErreurNote(null);
    const v = verdictNote({ octets: note.blob.size, dureeMs: note.dureeMs });
    if (!v.ok) { setErreurNote(v.message); return; }
    if (!p.userId || !p.position) { setErreurNote("Pas de position valide : la note vocale n'est pas posée (rien n'est posé sans position)."); return; }
    const capturedA = new Date().toISOString();
    try {
      const r = await enregistrerObservation({
        type: "AUTRE", description: "Note vocale (à écouter)", lat: p.position.lat, lon: p.position.lon, precisionM: p.position.precisionM,
        missionId: p.missionId ?? undefined,
        ...(p.tronconId && p.rattachement ? { rattachement: p.rattachement } : {}),
        photos: [{ name: `note-${capturedA.replace(/[:.]/g, "-")}.${extensionNote(note.type)}`, blob: note.blob, capturedA, nature: "AUDIO", dureeMs: note.dureeMs, lat: p.position.lat, lon: p.position.lon, ...(p.position.precisionM !== null ? { precisionM: p.position.precisionM } : {}) }],
      }, p.userId);
      if (!r.ok) { setErreurNote(r.erreurs.join(" ")); return; }
      toast.success(`Note vocale de ${Math.round(note.dureeMs / 1000)} s conservée sur ce téléphone ; son envoi sera tenté dès que le réseau le permet.`);
    } catch (e) {
      setErreurNote(messageStockageLocal(e, "enregistrer") ?? "La note vocale n'a pas pu être conservée sur ce téléphone.");
    }
  }, []);
  const note = useNoteVocale((n) => { void enregistrerNote(n); });
  const { etat: etatNote, arreter: arreterNote, demarrer: demarrerNote } = note;
  const basculerNote = useCallback(() => {
    if (etatNote === "ENREGISTRE") void arreterNote().then((n) => { if (n) void enregistrerNote(n); });
    else if (etatNote === "PRET" || etatNote === "REFUSE") void demarrerNote();
  }, [etatNote, arreterNote, demarrerNote, enregistrerNote]);

  // --- Ouvrage à l'approche (pack G1 seulement : état OFFICIEL).
  const approche = useRef<EtatApproche>(APPROCHE_INITIALE);
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const [annonce, setAnnonce] = useState("");
  const tMs = p.position?.tMs ?? null;
  const positionRef = useRef(p.position);
  positionRef.current = p.position;
  useEffect(() => {
    const pos = positionRef.current;
    if (!pos || p.ouvrages.length === 0) return;
    const r = suivreApproche(approche.current, pos, p.ouvrages);
    approche.current = r.etat;
    if (r.alertes.length > 0) {
      setAlertes((avant) => [...avant.filter((a) => !r.alertes.some((n) => n.ouvrage.id === a.ouvrage.id)), ...r.alertes].sort((a, b) => a.distanceM - b.distanceM));
      const o = r.alertes[0];
      setAnnonce(`Ouvrage à ${o.distanceM} mètres : ${o.ouvrage.nom}, état officiel ${libelleEtatOfficiel(o.ouvrage.etat).toLowerCase()}.`);
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") { try { navigator.vibrate([150, 80, 150]); } catch { /* refusé */ } }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une position se reconnaît à son heure.
  }, [tMs, p.ouvrages]);
  const alerte = alertes[0] ?? null;
  const [constatEnCours, setConstatEnCours] = useState(false);
  const fermerAlerte = (id: string) => setAlertes((l) => l.filter((a) => a.ouvrage.id !== id));
  async function constaterOuvrage(a: Alerte, gravite: string | undefined) {
    if (!p.userId || !p.position) { toast.error("Pas de position valide : le constat n'est pas posé."); return; }
    setConstatEnCours(true);
    try {
      const r = await enregistrerObservation({
        // L'ouvrage est le lien de cette observation : le constat porte sur lui, pas sur le tronçon du bandeau.
        type: "OUVRAGE", gravite, description: `Constat à l'approche de l'ouvrage ${a.ouvrage.nom}`, ouvrageId: a.ouvrage.id,
        lat: p.position.lat, lon: p.position.lon, precisionM: p.position.precisionM, missionId: p.missionId ?? undefined,
      }, p.userId);
      if (!r.ok) { toast.error(r.erreurs.join(" ")); return; }
      toast.success("Constat d'ouvrage conservé sur ce téléphone. C'est une proposition : un responsable la valide.");
      fermerAlerte(a.ouvrage.id);
    } catch (e) {
      toast.error(messageStockageLocal(e, "enregistrer") ?? "Le constat n'a pas pu être conservé sur ce téléphone.");
    } finally {
      setConstatEnCours(false);
    }
  }

  // --- Actions exposées à la barre du pouce (mode route).
  const surActions = p.surActions;
  const photoMaintenant = peutEcrire && photosDemandees && photos.camera === "ACTIVE" ? photos.prendreMaintenant : null;
  const noteDispo = peutEcrire && note.etat !== "INDISPONIBLE";
  const actions = useMemo<ActionsCapture>(() => ({ photoMaintenant, basculerNote: noteDispo ? basculerNote : null, noteEnCours: note.etat === "ENREGISTRE" }), [photoMaintenant, noteDispo, basculerNote, note.etat]);
  useEffect(() => { surActions?.(actions); }, [surActions, actions]);

  const derniere = secousses.sections[secousses.sections.length - 1] ?? null;

  return (
    <section aria-labelledby="capture-titre" className="space-y-4 rounded-lg border border-gray-300 bg-white p-3 sm:p-4">
      <h2 id="capture-titre" className="text-base font-semibold text-navy">Capture sur le téléphone</h2>
      {!peutEcrire && (
        <p role="status" className="rounded-md border border-gray-300 bg-gray-50 p-2 text-sm text-gray-900">
          Votre rôle ne permet pas la capture : les secousses et les alertes d'ouvrage restent disponibles.
        </p>
      )}
      <p className="text-xs text-gray-700">
        Seuils {parametres.source === "SERVEUR" ? `du profil ${LIBELLE_PROFIL[parametres.profil]} (version ${parametres.version})` : "par défaut (jamais lus sur cet appareil)"} :
        photo tous les {parametres.valeurs.espacementPhotoM} m ; précision GPS souhaitée ≤ {parametres.valeurs.precisionGps.souhaiteeM} m, acceptable ≤ {parametres.valeurs.precisionGps.acceptableM} m,
        non fiable au-delà de {parametres.valeurs.precisionGps.degradeeMaxM} m. Seuils provisoires.
      </p>
      {p.position && (
        <p role="status" className="text-sm">Précision GPS actuelle : {p.position.precisionM !== null ? `${Math.round(p.position.precisionM)} m, ` : ""}{LIBELLE_PRECISION[classeGps]}.</p>
      )}

      {/* ------------------------------------------------------------ Ouvrage à l'approche */}
      <p className="sr-only" aria-live="assertive" aria-atomic="true">{annonce}</p>
      {alerte && (
        <div role="alert" className="rounded-md border-2 border-navy bg-amber-50 p-3 text-gray-950">
          <p className="flex items-center gap-2 font-semibold"><Landmark className="h-5 w-5" aria-hidden="true" />Ouvrage à {alerte.distanceM} m : {alerte.ouvrage.nom}</p>
          <p className="mt-1 text-sm">
            {alerte.ouvrage.type.toLowerCase()} · état officiel : <strong>{libelleEtatOfficiel(alerte.ouvrage.etat)}</strong>
            {p.packLe ? ` (connu au ${jour(p.packLe)}, date du pack)` : ""}. Ce n'est pas un constat récent : c'est la valeur officielle.
          </p>
          {peutEcrire && (
            <fieldset className="mt-2" disabled={constatEnCours}>
              <legend className="text-sm font-medium">Faire un constat sur cet ouvrage (gravité choisie par vous, rien n'est déduit)</legend>
              <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {GRAVITES_OBSERVATION.map((g) => (
                  <button key={g} type="button" onClick={() => void constaterOuvrage(alerte, g)} className="min-h-12 rounded-md border border-gray-400 bg-white px-2 text-sm font-semibold">
                    {LIBELLES_GRAVITE[g]}
                  </button>
                ))}
                <button type="button" onClick={() => void constaterOuvrage(alerte, undefined)} className="min-h-12 rounded-md border border-gray-400 bg-white px-2 text-sm">Sans gravité</button>
              </div>
            </fieldset>
          )}
          <button type="button" onClick={() => fermerAlerte(alerte.ouvrage.id)} className="mt-2 inline-flex min-h-12 items-center gap-1 rounded-md border border-gray-400 bg-white px-3 text-sm">
            <X className="h-4 w-4" aria-hidden="true" />Plus tard
          </button>
        </div>
      )}
      {p.ouvrages.length === 0 && (
        <p className="text-xs text-gray-700">Alerte d'ouvrage à l'approche : aucun ouvrage positionné dans le pack de ce téléphone (télécharger le pack de mission).</p>
      )}

      {/* ------------------------------------------------------------ Photos automatiques */}
      <fieldset className="space-y-2 rounded-md border border-gray-200 p-3" disabled={!peutEcrire}>
        <legend className="flex items-center gap-1 px-1 text-sm font-semibold"><Camera className="h-4 w-4" aria-hidden="true" />Photos automatiques</legend>
        <label className="flex min-h-12 items-center gap-2 text-sm">
          <input type="checkbox" checked={photosDemandees} onChange={(e) => setPhotosDemandees(e.target.checked)} />
          Prendre une photo tous les
          <select aria-label="Pas des photos automatiques" value={pasM} onChange={(e) => changerPas(Number(e.target.value))} className="rounded-md border border-gray-300 px-2 py-1">
            {pasProposes.map((v) => <option key={v} value={v}>{v} m</option>)}
          </select>
        </label>
        <ReglageEnvoiPhotos compteId={p.userId} />
        <p className="text-xs text-gray-700">
          Ce sont des photos, jamais un constat : aucune dégradation n'en est déduite. Volume estimé (non mesuré) : 1 à 3 Mo par km au pas de 100 m.
        </p>
        {photosDemandees && (
          <>
            <video ref={photos.attacherVideo} aria-label="Aperçu de la caméra" className="h-28 w-48 rounded bg-black object-cover" muted playsInline />
            <p role="status" className="text-sm">
              {photos.suspension ?? (photos.camera === "ACTIVE" ? `Capture en cours${p.tronconCode ? ` sur ${p.tronconCode}` : ""}.` : "Ouverture de la caméra…")}
              {" "}{photos.photosSession} photo(s) pendant cette session{photos.lot ? `, lot en cours : ${photos.lot.nbPhotos}/10` : ""}.
              {photos.file ? ` En attente d'envoi sur ce téléphone : ${photos.file.photosEnFile} photo(s), ${mo(photos.file.octetsEnFile)} Mo.` : ""}
              {photos.ecartees > 0 ? ` ${photos.ecartees} image(s) uniforme(s) écartée(s) (caméra pas prête ou masquée).` : ""}
            </p>
            {photos.plafond.ok && photos.plafond.alerte && <p role="status" className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-950">{photos.plafond.alerte}</p>}
            {photos.stockagePersistant === false && (
              <p role="status" className="text-xs text-gray-800">Le navigateur n'a pas accordé le stockage persistant : s'il manque de place, il pourrait purger les données de ce site. Envoyez les photos dès que le Wi-Fi le permet.</p>
            )}
            {!photos.plafond.ok && (
              <div role="alert" className="rounded-md border border-red-400 bg-red-50 p-2 text-sm text-red-950">
                {photos.plafond.message}
                <button type="button" onClick={photos.reessayer} className="ml-2 min-h-12 rounded-md border border-red-700 bg-white px-3 font-medium">Relire la file</button>
              </div>
            )}
            {photos.erreur && <p role="alert" className="text-sm text-red-900">{photos.erreur}</p>}
          </>
        )}
      </fieldset>

      {/* ------------------------------------------------------------ Note vocale */}
      <fieldset className="space-y-2 rounded-md border border-gray-200 p-3" disabled={!peutEcrire}>
        <legend className="flex items-center gap-1 px-1 text-sm font-semibold"><Mic className="h-4 w-4" aria-hidden="true" />Note vocale ici</legend>
        {note.etat === "INDISPONIBLE" ? (
          <p className="text-sm text-gray-700">Ce navigateur n'enregistre pas le son : la note vocale n'est pas possible sur cet appareil.</p>
        ) : (
          <>
            <button type="button" onClick={basculerNote} disabled={note.etat === "DEMANDE"} className="inline-flex min-h-12 items-center gap-2 rounded-md border border-gray-400 bg-white px-3 text-sm font-semibold">
              {note.etat === "ENREGISTRE" ? <><Square className="h-4 w-4" aria-hidden="true" />Arrêter et garder la note ({Math.round(note.dureeMs / 1000)} s)</> : <><Mic className="h-4 w-4" aria-hidden="true" />Enregistrer une note vocale</>}
            </button>
            {note.etat === "ENREGISTRE" && <button type="button" onClick={note.annuler} className="ml-2 min-h-12 rounded-md border border-gray-400 bg-white px-3 text-sm">Annuler</button>}
            {note.etat === "REFUSE" && <p role="alert" className="text-sm text-red-900">Le micro est refusé pour ce site. L'autoriser dans les réglages du navigateur.</p>}
            {note.arretAuto && <p role="status" className="text-sm">Arrêt automatique à 120 s : la note est gardée.</p>}
            <p className="text-xs text-gray-700">120 s au plus. Posée à votre position, avec le tronçon du bandeau ou la mission. L'audio est conservé et envoyé ; il n'est pas transcrit.</p>
          </>
        )}
        {erreurNote && <p role="alert" className="text-sm text-red-900">{erreurNote}</p>}
      </fieldset>

      {/* ------------------------------------------------------------ Secousses */}
      <fieldset className="space-y-2 rounded-md border border-gray-200 p-3">
        <legend className="flex items-center gap-1 px-1 text-sm font-semibold"><Activity className="h-4 w-4" aria-hidden="true" />Secousses (indicatif)</legend>
        <label className="flex min-h-12 items-center gap-2 text-sm">
          <input
            type="checkbox" checked={secousses.capteur === "ACTIF" || secousses.capteur === "DEMANDE"}
            onChange={(e) => { if (e.target.checked) void secousses.activer(); else secousses.desactiver(); }}
          />
          Mesurer les secousses par section de 100 m
        </label>
        {secousses.capteur === "ABSENT" && <p role="status" className="text-sm">Capteur de mouvement absent sur cet appareil : rien n'est mesuré, la collecte reste complète sans lui.</p>}
        {secousses.capteur === "REFUSE" && <p role="alert" className="text-sm text-red-900">L'accès au capteur de mouvement est refusé. L'autoriser dans les réglages du navigateur (sur iPhone : Réglages, Safari).</p>}
        {secousses.capteur === "MUET" && <p role="status" className="text-sm">Aucun signal du capteur de mouvement depuis 3 s : rien n'est mesuré sur cet appareil.</p>}
        {secousses.capteur === "ACTIF" && (
          <>
            <p role="status" className="text-sm">{derniere ? `Dernière section (${derniere.longueurM} m) : ${libelleSection(derniere)}.` : "En attente de la première section de 100 m parcourue."}</p>
            {secousses.sections.length > 1 && (
              <ol className="max-h-40 list-decimal overflow-auto pl-5 text-xs" aria-label="Dernières sections parcourues">
                {secousses.sections.slice(-10).reverse().map((s) => <li key={s.indice}>{libelleSection(s)}</li>)}
              </ol>
            )}
          </>
        )}
        <p className="text-xs text-gray-700">
          {AVERTISSEMENT_SECOUSSES} Seuils provisoires non calibrés : modérées dès {SEUILS_SECOUSSES.modereesMs2} m/s², fortes dès {SEUILS_SECOUSSES.fortesMs2} m/s².
          Rien n'est envoyé au serveur ; la liste disparaît à la fermeture de cet écran.
        </p>
      </fieldset>
    </section>
  );
}
