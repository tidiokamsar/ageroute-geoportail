/**
 * Hooks de la capture sur le téléphone (lot G2, contrat docs/terrain/CONTRAT-CAPTURE-TERRAIN.md).
 *
 * Ils branchent les noyaux purs (`src/capture/`, `roulage/indices.ts`) sur le navigateur : caméra, capteur de mouvement, micro. AUCUNE
 * veille GPS ici : les positions sont celles que l'enregistreur de roulage a RETENUES, passées par l'écran (contrat G1, 7.1).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { avancer, bornerPas, DECLENCHEUR_INITIAL, PRECISION_MAX_M, type EtatDeclencheur, type PositionCapture } from "../capture/declenchement";
import {
  choisirFormatNote, dimensionsReduites, imageUniforme, lieuCapturable, motifFermetureLot, NOTE_DEBIT_BPS, NOTE_DUREE_MAX_MS, verdictPlafond,
  type EtatFileCapture, type VerdictPlafond,
} from "../capture/plafonds";
import {
  ajouterMouvement, ajouterPositionSecousses, nouvelEtatSecousses, type EtatSecousses, type SectionSecousses,
} from "../roulage/indices";
import { ajouterPhotoAuLot, compterFileCapture, espaceRestant, fermerLot, fermerLotsOuverts } from "../lib/captureTerrain";
import type { RattachementLocal } from "../lib/offlineDb";
import { messageStockageLocal } from "../components/AlerteStockageLocal";

// ---------------------------------------------------------------------------------------------------
// Photos automatiques
// ---------------------------------------------------------------------------------------------------

export type EtatCamera = "INACTIVE" | "DEMANDE" | "ACTIVE" | "REFUSEE" | "ABSENTE" | "ERREUR";

export interface ParamsPhotosAuto {
  /** Capture demandée par l'agent ET session en cours (ni pause, ni arrêt, ni reprise en attente). */
  actif: boolean;
  userId: string | undefined;
  sessionId: string | null;
  missionId: string | null;
  tronconId: string | null;
  rattachement: RattachementLocal | null;
  position: PositionCapture | null;
  pasM: number;
  envoiDiffere: boolean;
}

export interface PhotosAuto {
  camera: EtatCamera;
  /** Pourquoi la capture n'a pas lieu en ce moment, en mots ; `null` quand elle tourne. */
  suspension: string | null;
  photosSession: number;
  ecartees: number;
  lot: { id: string; nbPhotos: number } | null;
  plafond: VerdictPlafond;
  file: EtatFileCapture | null;
  erreur: string | null;
  /** Le flux de la caméra (aperçu). */
  flux: MediaStream | null;
  /**
   * L'élément `<video>` de l'écran (aperçu visible). La capture lit ses images : certains navigateurs mobiles ne décodent pas une vidéo
   * hors du document. Sans élément attaché, une vidéo détachée sert de repli.
   */
  attacherVideo: (el: HTMLVideoElement | null) => void;
  /** Une photo tout de suite, aux mêmes règles (lieu, plafond), dans le lot courant. */
  prendreMaintenant: () => void;
  /** Après un plafond atteint, un geste de l'agent relit la file et relance la capture si elle est redescendue. */
  reessayer: () => void;
}

const PLAFOND_OK: VerdictPlafond = { ok: true };

async function lireFile(userId: string): Promise<EtatFileCapture> {
  const [compte, espace] = await Promise.all([compterFileCapture(userId), espaceRestant()]);
  return { ...compte, espaceRestantOctets: espace };
}

/** Une image de la vidéo, réduite à 1 280 px au plus, en JPEG 0,7. `null` : image uniforme (caméra pas prête, objectif masqué). */
async function saisirImage(video: HTMLVideoElement): Promise<Blob | null | "ECHEC"> {
  const { largeur, hauteur } = dimensionsReduites(video.videoWidth, video.videoHeight);
  if (largeur === 0 || hauteur === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = largeur; canvas.height = hauteur;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "ECHEC";
  ctx.drawImage(video, 0, 0, largeur, hauteur);
  // Échantillon de 16 x 16 pixels répartis : assez pour reconnaître une image uniforme sans lire toute l'image.
  const echantillon = document.createElement("canvas");
  echantillon.width = 16; echantillon.height = 16;
  const ce = echantillon.getContext("2d");
  if (ce) {
    ce.drawImage(canvas, 0, 0, 16, 16);
    if (imageUniforme(ce.getImageData(0, 0, 16, 16).data)) return null;
  }
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b && b.size > 0 ? b : "ECHEC"), "image/jpeg", 0.7));
}

export function usePhotosAuto(p: ParamsPhotosAuto): PhotosAuto {
  const [camera, setCamera] = useState<EtatCamera>("INACTIVE");
  const [flux, setFlux] = useState<MediaStream | null>(null);
  const [photosSession, setPhotosSession] = useState(0);
  const [ecartees, setEcartees] = useState(0);
  const [lot, setLot] = useState<{ id: string; nbPhotos: number; tronconId: string | null } | null>(null);
  const [file, setFile] = useState<EtatFileCapture | null>(null);
  const [plafond, setPlafond] = useState<VerdictPlafond>(PLAFOND_OK);
  const [erreur, setErreur] = useState<string | null>(null);
  const [cachee, setCachee] = useState(() => typeof document !== "undefined" && document.visibilityState === "hidden");

  const declencheur = useRef<EtatDeclencheur>(DECLENCHEUR_INITIAL);
  const chaine = useRef<Promise<void>>(Promise.resolve());
  const lotRef = useRef<{ id: string; nbPhotos: number; tronconId: string | null } | null>(null);
  const fileRef = useRef<EtatFileCapture | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const params = useRef(p);
  params.current = p;

  const actifReel = p.actif && !cachee && !!p.userId && !!p.sessionId;

  // Page cachée : la caméra s'arrête et le lot se ferme (le navigateur suspendrait de toute façon la vidéo).
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const surVisibilite = () => setCachee(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", surVisibilite);
    return () => document.removeEventListener("visibilitychange", surVisibilite);
  }, []);

  // Ouverture de l'écran : un lot resté ouvert d'une page précédente est fermé (personne d'autre ne le fermerait).
  useEffect(() => {
    if (!p.userId) return;
    const userId = p.userId;
    chaine.current = chaine.current.then(async () => {
      try { await fermerLotsOuverts(userId); } catch { /* coffre verrouillé : refait à la prochaine ouverture */ }
      try { const f = await lireFile(userId); fileRef.current = f; setFile(f); setPlafond(verdictPlafond(f)); } catch { /* idem */ }
    });
  }, [p.userId]);

  const fermerLotCourant = useCallback(() => {
    const courant = lotRef.current;
    if (!courant) return;
    lotRef.current = null;
    setLot(null);
    chaine.current = chaine.current.then(async () => {
      try { await fermerLot(courant.id); } catch { /* le lot reste ouvert : il sera fermé à la prochaine ouverture de l'écran */ }
    });
  }, []);

  // Capture arrêtée (pause, arrêt, désactivation, page cachée) : le lot se ferme et la distance repart de zéro.
  useEffect(() => {
    if (actifReel) return;
    fermerLotCourant();
    declencheur.current = DECLENCHEUR_INITIAL;
  }, [actifReel, fermerLotCourant]);
  useEffect(() => () => { fermerLotCourant(); }, [fermerLotCourant]);

  // Changement (ou perte) du tronçon désigné : un lot ne porte qu'un tronçon.
  useEffect(() => {
    const courant = lotRef.current;
    if (courant && motifFermetureLot(courant, { tronconId: p.tronconId })) fermerLotCourant();
  }, [p.tronconId, fermerLotCourant]);

  // Caméra : ouverte seulement pendant la capture.
  useEffect(() => {
    if (!actifReel) { setCamera("INACTIVE"); return undefined; }
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md || typeof md.getUserMedia !== "function") { setCamera("ABSENTE"); return undefined; }
    let vivant = true;
    let ouvert: MediaStream | null = null;
    setCamera("DEMANDE");
    md.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (!vivant) { s.getTracks().forEach((t) => t.stop()); return; }
        ouvert = s;
        const video = videoRef.current ?? document.createElement("video");
        video.muted = true; video.playsInline = true;
        video.srcObject = s;
        videoRef.current = video;
        void video.play?.()?.catch?.(() => undefined);
        setFlux(s);
        setCamera("ACTIVE");
      })
      .catch((e: unknown) => {
        if (!vivant) return;
        const nom = (e as { name?: string })?.name;
        setCamera(nom === "NotAllowedError" || nom === "SecurityError" ? "REFUSEE" : nom === "NotFoundError" || nom === "OverconstrainedError" ? "ABSENTE" : "ERREUR");
      });
    return () => {
      vivant = false;
      ouvert?.getTracks().forEach((t) => t.stop());
      setFlux(null);
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [actifReel]);

  const capturer = useCallback((position: PositionCapture) => {
    const q = params.current;
    const video = videoRef.current;
    if (!q.userId || !q.sessionId || !video) return;
    if (!lieuCapturable({ tronconId: q.tronconId, missionId: q.missionId })) return;
    const userId = q.userId, sessionId = q.sessionId;
    chaine.current = chaine.current.then(async () => {
      // Le plafond est relu avec la photo de plus comptée AVANT la prise.
      const f = fileRef.current ?? await lireFile(userId);
      const verdict = verdictPlafond(f);
      setPlafond(verdict);
      if (!verdict.ok) return;
      const image = await saisirImage(video);
      if (image === null) { setEcartees((n) => n + 1); return; }
      if (image === "ECHEC") { setErreur("L'image de la caméra n'a pas pu être enregistrée."); return; }
      const ctx = params.current;
      const courant = lotRef.current;
      if (courant && motifFermetureLot(courant, { tronconId: ctx.tronconId })) {
        lotRef.current = null;
        try { await fermerLot(courant.id); } catch { /* fermé à la prochaine ouverture */ }
      }
      try {
        const r = await ajouterPhotoAuLot(lotRef.current?.id ?? null, {
          blob: image, capturedA: new Date(position.tMs).toISOString(), lat: position.lat, lon: position.lon,
          precisionM: position.precisionM, capDeg: position.capDeg,
        }, {
          userId, sessionId, missionId: ctx.missionId, rattachement: ctx.tronconId ? ctx.rattachement : null,
          pasM: bornerPas(ctx.pasM), envoiDiffere: ctx.envoiDiffere,
        });
        const suivant = { id: r.lotId, nbPhotos: r.nbPhotos, tronconId: r.nouveauLot ? ctx.tronconId : (lotRef.current?.tronconId ?? ctx.tronconId) };
        lotRef.current = suivant;
        setLot(suivant);
        setPhotosSession((n) => n + 1);
        setErreur(null);
        const apres: EtatFileCapture = { ...f, photosEnFile: f.photosEnFile + 1, octetsEnFile: f.octetsEnFile + image.size };
        fileRef.current = apres;
        setFile(apres);
        if (motifFermetureLot(suivant, { tronconId: ctx.tronconId }) === "PLEIN") {
          lotRef.current = null;
          setLot(null);
          await fermerLot(suivant.id);
          // Relecture complète à chaque lot fermé : la file a pu se vider (envoi) ou l'espace changer.
          const relue = await lireFile(userId);
          fileRef.current = relue;
          setFile(relue);
        }
      } catch (e) {
        setErreur(messageStockageLocal(e, "enregistrer") ?? "La photo automatique n'a pas pu être conservée sur ce téléphone. La capture continue ; vérifier la place disponible.");
      }
    }).catch(() => undefined);
  }, []);

  // Une position retenue de plus : le noyau dit s'il faut une photo maintenant.
  const tMs = p.position?.tMs ?? null;
  useEffect(() => {
    const position = params.current.position;
    if (!actifReel || !position || camera !== "ACTIVE") return;
    const issue = avancer(declencheur.current, position, params.current.pasM);
    declencheur.current = issue.etat;
    if (issue.declenche) capturer(issue.position);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une position se reconnaît à son heure.
  }, [tMs, actifReel, camera, capturer]);

  const attacherVideo = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    el.muted = true; el.playsInline = true;
    const s = videoRef.current?.srcObject ?? null;
    if (s && el.srcObject !== s) { el.srcObject = s; void el.play?.()?.catch?.(() => undefined); }
    videoRef.current = el;
  }, []);

  const prendreMaintenant = useCallback(() => {
    const position = params.current.position;
    if (!position || camera !== "ACTIVE") return;
    if (position.precisionM !== null && position.precisionM > PRECISION_MAX_M) return;
    capturer(position);
  }, [camera, capturer]);

  const reessayer = useCallback(() => {
    const userId = params.current.userId;
    if (!userId) return;
    chaine.current = chaine.current.then(async () => {
      const f = await lireFile(userId);
      fileRef.current = f; setFile(f); setPlafond(verdictPlafond(f));
    }).catch(() => undefined);
  }, []);

  let suspension: string | null = null;
  if (!p.actif) suspension = null;
  else if (!p.sessionId) suspension = "La capture démarre avec l'enregistrement.";
  else if (cachee) suspension = "Page cachée : la caméra est arrêtée. Revenez sur cet écran pour reprendre.";
  else if (camera === "REFUSEE") suspension = "La caméra est refusée pour ce site. L'autoriser dans les réglages du navigateur.";
  else if (camera === "ABSENTE") suspension = "Aucune caméra utilisable sur cet appareil.";
  else if (camera === "ERREUR") suspension = "La caméra n'a pas pu être ouverte.";
  else if (!plafond.ok) suspension = plafond.message;
  else if (!lieuCapturable({ tronconId: p.tronconId, missionId: p.missionId })) {
    suspension = "En attente d'un tronçon désigné (bandeau « Vous êtes sur ») ou d'une mission liée à la session : sans l'un ou l'autre, le serveur ne saurait pas ranger les photos.";
  } else if (p.position && p.position.precisionM !== null && p.position.precisionM > PRECISION_MAX_M) {
    suspension = "Précision GPS insuffisante (au-delà de 50 m) : aucune photo n'est prise.";
  }

  return {
    camera, suspension, photosSession, ecartees, lot: lot ? { id: lot.id, nbPhotos: lot.nbPhotos } : null, plafond, file, erreur, flux,
    attacherVideo, prendreMaintenant, reessayer,
  };
}

// ---------------------------------------------------------------------------------------------------
// Secousses
// ---------------------------------------------------------------------------------------------------

export type EtatCapteur = "INACTIF" | "DEMANDE" | "ACTIF" | "REFUSE" | "ABSENT" | "MUET";

export interface PositionSecoussesHote { tMs: number; lat: number; lon: number; precisionM: number | null; vitesseKmH: number | null }

export interface Secousses {
  capteur: EtatCapteur;
  sections: SectionSecousses[];
  /** À appeler DANS le geste de l'agent : iOS n'accorde le capteur que sur un geste. */
  activer: () => Promise<void>;
  desactiver: () => void;
}

/** Délai sans aucun évènement après l'activation au-delà duquel le capteur est dit « muet ». */
export const DELAI_CAPTEUR_MUET_MS = 3_000;

export function useSecousses(position: PositionSecoussesHote | null): Secousses {
  const [capteur, setCapteur] = useState<EtatCapteur>("INACTIF");
  const [sections, setSections] = useState<SectionSecousses[]>([]);
  const etat = useRef<EtatSecousses>(nouvelEtatSecousses());

  const activer = useCallback(async () => {
    const DM = typeof window !== "undefined" ? (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent : undefined;
    if (!DM) { setCapteur("ABSENT"); return; }
    if (typeof DM.requestPermission === "function") {
      setCapteur("DEMANDE");
      try {
        const r = await DM.requestPermission();
        if (r !== "granted") { setCapteur("REFUSE"); return; }
      } catch {
        setCapteur("REFUSE");
        return;
      }
    }
    etat.current = nouvelEtatSecousses();
    setSections([]);
    setCapteur("ACTIF");
  }, []);

  const desactiver = useCallback(() => setCapteur("INACTIF"), []);

  useEffect(() => {
    if (capteur !== "ACTIF") return undefined;
    const ecouter = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      ajouterMouvement(etat.current, { tMs: Date.now(), ax: a.x, ay: a.y, az: a.z });
    };
    window.addEventListener("devicemotion", ecouter);
    const t = window.setTimeout(() => { if (etat.current.recus === 0) setCapteur("MUET"); }, DELAI_CAPTEUR_MUET_MS);
    return () => { window.removeEventListener("devicemotion", ecouter); window.clearTimeout(t); };
  }, [capteur]);

  const tMs = position?.tMs ?? null;
  const positionRef = useRef(position);
  positionRef.current = position;
  useEffect(() => {
    const pos = positionRef.current;
    if (capteur !== "ACTIF" || !pos) return;
    const close = ajouterPositionSecousses(etat.current, pos);
    if (close) setSections(etat.current.sections.slice(-20));
  }, [tMs, capteur]);

  return { capteur, sections, activer, desactiver };
}

// ---------------------------------------------------------------------------------------------------
// Note vocale
// ---------------------------------------------------------------------------------------------------

export type EtatNote = "PRET" | "DEMANDE" | "ENREGISTRE" | "INDISPONIBLE" | "REFUSE";

export interface NoteEnregistree { blob: Blob; dureeMs: number; type: string }

export interface NoteVocale {
  etat: EtatNote;
  dureeMs: number;
  demarrer: () => Promise<void>;
  /** Arrête et rend la note, ou `null` (annulée, vide). */
  arreter: () => Promise<NoteEnregistree | null>;
  annuler: () => void;
  /** Vrai si l'arrêt a été automatique (120 s atteintes). */
  arretAuto: boolean;
}

export function useNoteVocale(surArretAuto?: (note: NoteEnregistree) => void): NoteVocale {
  const formatDispo = typeof window !== "undefined" && typeof (window as unknown as { MediaRecorder?: unknown }).MediaRecorder === "function"
    && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const [etat, setEtat] = useState<EtatNote>(formatDispo ? "PRET" : "INDISPONIBLE");
  const [dureeMs, setDureeMs] = useState(0);
  const [arretAuto, setArretAuto] = useState(false);
  const rec = useRef<{ recorder: MediaRecorder; flux: MediaStream; morceaux: Blob[]; debut: number; type: string; minuteur: number; horloge: number } | null>(null);
  const surAuto = useRef(surArretAuto);
  surAuto.current = surArretAuto;

  const liberer = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    window.clearTimeout(r.minuteur);
    window.clearInterval(r.horloge);
    r.flux.getTracks().forEach((t) => t.stop());
    rec.current = null;
  }, []);

  const arreter = useCallback((): Promise<NoteEnregistree | null> => {
    const r = rec.current;
    if (!r) return Promise.resolve(null);
    return new Promise((resolve) => {
      const fin = () => {
        const dureeFinale = Date.now() - r.debut;
        const blob = new Blob(r.morceaux, { type: r.type.split(";")[0] });
        liberer();
        setEtat("PRET");
        setDureeMs(0);
        resolve(blob.size > 0 ? { blob, dureeMs: dureeFinale, type: blob.type } : null);
      };
      r.recorder.addEventListener("stop", fin, { once: true });
      try { r.recorder.stop(); } catch { fin(); }
    });
  }, [liberer]);

  const demarrer = useCallback(async () => {
    if (rec.current) return;
    const MR = (window as unknown as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
    if (!MR || !navigator.mediaDevices?.getUserMedia) { setEtat("INDISPONIBLE"); return; }
    const type = choisirFormatNote((t) => (typeof MR.isTypeSupported === "function" ? MR.isTypeSupported(t) : false));
    if (!type) { setEtat("INDISPONIBLE"); return; }
    setEtat("DEMANDE");
    setArretAuto(false);
    let flux: MediaStream;
    try {
      flux = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      setEtat("REFUSE");
      return;
    }
    const recorder = new MR(flux, { mimeType: type, audioBitsPerSecond: NOTE_DEBIT_BPS });
    const morceaux: Blob[] = [];
    recorder.addEventListener("dataavailable", (e: BlobEvent) => { if (e.data && e.data.size > 0) morceaux.push(e.data); });
    const debut = Date.now();
    const minuteur = window.setTimeout(() => {
      // 120 s atteintes : arrêt automatique, la note est gardée et rendue à l'écran.
      setArretAuto(true);
      void arreter().then((n) => { if (n) surAuto.current?.(n); });
    }, NOTE_DUREE_MAX_MS);
    const horloge = window.setInterval(() => setDureeMs(Date.now() - debut), 500);
    rec.current = { recorder, flux, morceaux, debut, type, minuteur, horloge };
    recorder.start(1_000);
    setEtat("ENREGISTRE");
  }, [arreter]);

  const annuler = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    try { r.recorder.stop(); } catch { /* deja arrete */ }
    liberer();
    setEtat("PRET");
    setDureeMs(0);
  }, [liberer]);

  useEffect(() => () => { liberer(); }, [liberer]);

  return { etat, dureeMs, demarrer, arreter, annuler, arretAuto };
}
