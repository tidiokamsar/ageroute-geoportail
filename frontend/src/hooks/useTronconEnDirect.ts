import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SUIVI_INITIAL, choisirTroncon, doitRecalculer, identifier, noterPassage, prochainsOuvrages, retirerChoix,
  type EtatSuivi, type Identification, type OuvrageAVenir, type Passage, type PositionCalculee,
} from "../terrainDirect/identification";
import type { OuvragePack, PositionDirecte } from "../terrainDirect/types";
import { RESUME_ABSENT, chargerIndexPack, etatPack, surChangementPack, verifierFraicheurPack, type PackCharge, type ResumePack } from "../lib/packTroncons";

/**
 * Le « troncon en direct » d'un ecran de terrain : la position, le pack, l'identification locale et son suivi.
 *
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md. Le raisonnement vit dans le noyau pur (`terrainDirect/`) ; ce hook ne fait que
 * le brancher sur le navigateur.
 *
 * DEUX SOURCES DE POSITION
 *   - `positionExterne` fournie par l'ecran hote (l'enregistreur de roulage, ou un ecran qui suit deja le GPS) : le bandeau n'ouvre
 *     PAS une seconde veille GPS. Deux veilles sur le meme telephone useraient la batterie pour la meme position.
 *   - sinon le hook suit le GPS lui-meme (`watchPosition`, haute precision), des le montage : l'agent voit son troncon en ouvrant
 *     l'ecran, sans geste. La veille est SUSPENDUE quand la page est cachee (le navigateur ne rend plus de position de toute facon) et
 *     reprise a son retour ; elle est fermee au demontage.
 *
 * SOBRIETE : une position ne declenche un recalcul que si elle en vaut la peine (`doitRecalculer` : 5 m de deplacement, une seconde
 * au moins, ou 10 s sans rien). Un telephone pose sur le tableau de bord a l'arret ne recalcule pas a chaque oscillation.
 *
 * LE RESULTAT EST PROVISOIRE. Le serveur fait foi a l'envoi.
 */

/** `ARRETE` : l'ecran hote a arrete son suivi (geste de l'agent) ; le bandeau le dit au lieu d'annoncer une recherche sans fin. */
export type EtatGpsDirect = "RECHERCHE" | "ACTIF" | "REFUSE" | "INDISPONIBLE" | "SIGNAL_PERDU" | "ARRETE";

export interface OptionsTronconEnDirect {
  /** `undefined` : le hook suit le GPS lui-meme. Sinon la position de l'ecran hote (`null` : pas encore de position). */
  positionExterne?: PositionDirecte | null;
  /** Etat du GPS de l'ecran hote, quand il fournit la position. */
  gpsExterne?: EtatGpsDirect;
}

export interface TronconEnDirect {
  gps: EtatGpsDirect;
  /** Derniere position recue (meme si elle n'a pas declenche de recalcul). */
  position: PositionDirecte | null;
  identification: Identification | null;
  pack: ResumePack;
  /** Faux tant que le stockage local n'a pas repondu : avant, on ne sait pas si le pack est absent, et on ne le dit pas. */
  packLu: boolean;
  /** Version et empreinte du pack charge, pour les joindre a une saisie. */
  packCharge: { version: number; empreinte: string } | null;
  ouvrages: OuvrageAVenir[];
  passages: readonly Passage[];
  /** Phrase du dernier changement de troncon, pour la zone `aria-live`. */
  annonce: string;
  choisir: (tronconId: string) => void;
  retirerChoix: () => void;
  /** Trace (simplifie) d'un troncon du pack, en `[lat, lon]`, pour la carte embarquee. */
  traceDe: (tronconId: string) => [number, number][] | null;
  /** Position des ouvrages a venir, pour la carte embarquee. */
  positionOuvrage: (ouvrageId: string) => [number, number] | null;
  /** Lot G2 : tous les ouvrages positionnes du pack (etat OFFICIEL), pour l'alerte d'ouvrage a l'approche. Vide sans pack. */
  ouvragesPack: readonly OuvragePack[];
}

const fini = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Une position du navigateur devient une position du noyau. Une valeur absente ou aberrante reste `null` : rien n'est invente. */
export function positionDuNavigateur(p: { timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null; heading: number | null; speed: number | null } }): PositionDirecte {
  const c = p.coords;
  return {
    lat: c.latitude, lon: c.longitude, tMs: p.timestamp,
    precisionM: fini(c.accuracy) && c.accuracy >= 0 ? c.accuracy : null,
    capDeg: fini(c.heading) && c.heading >= 0 && c.heading <= 360 ? c.heading : null,
    vitesseKmH: fini(c.speed) && c.speed >= 0 ? c.speed * 3.6 : null,
  };
}

export function useTronconEnDirect(options: OptionsTronconEnDirect = {}): TronconEnDirect {
  const externe = options.positionExterne !== undefined;
  const [gpsInterne, setGpsInterne] = useState<EtatGpsDirect>("RECHERCHE");
  const [positionInterne, setPositionInterne] = useState<PositionDirecte | null>(null);
  const [charge, setCharge] = useState<PackCharge | null>(null);
  const [resume, setResume] = useState<ResumePack>(RESUME_ABSENT);
  const [packLu, setPackLu] = useState(false);
  const [identification, setIdentification] = useState<Identification | null>(null);
  const [passages, setPassages] = useState<readonly Passage[]>([]);
  const [annonce, setAnnonce] = useState("");

  const suivi = useRef<EtatSuivi>(SUIVI_INITIAL);
  const calculee = useRef<PositionCalculee | null>(null);
  const journal = useRef<readonly Passage[]>([]);
  const index = charge?.index ?? null;

  // --- Pack : charge au montage, recharge quand il change (telechargement, suppression), fraicheur verifiee une fois si le reseau est la.
  useEffect(() => {
    let vivant = true;
    const lire = async () => {
      const c = await chargerIndexPack();
      const r = c ? c.resume : await etatPack();
      if (!vivant) return;
      setCharge(c);
      setResume(r);
      setPackLu(true);
    };
    void lire();
    const retirer = surChangementPack(() => { void lire(); });
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      void verifierFraicheurPack().then((r) => { if (vivant && r.etat !== "ABSENT") setResume(r); }).catch(() => undefined);
    }
    return () => { vivant = false; retirer(); };
  }, []);

  // --- GPS interne : seulement quand l'ecran hote ne fournit pas la position.
  useEffect(() => {
    if (externe) return undefined;
    if (typeof navigator === "undefined" || !navigator.geolocation) { setGpsInterne("INDISPONIBLE"); return undefined; }
    let veille: number | null = null;
    const ouvrir = () => {
      if (veille !== null) return;
      veille = navigator.geolocation.watchPosition(
        (p) => { setPositionInterne(positionDuNavigateur(p)); setGpsInterne("ACTIF"); },
        // Un refus termine la veille (le navigateur n'enverra plus rien) ; un signal absent peut revenir.
        (e) => { if (e.code === 1) { setGpsInterne("REFUSE"); fermer(); } else setGpsInterne((avant) => (avant === "ACTIF" || avant === "SIGNAL_PERDU" ? "SIGNAL_PERDU" : "RECHERCHE")); },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
      );
    };
    const fermer = () => {
      if (veille !== null) { navigator.geolocation.clearWatch(veille); veille = null; }
    };
    const surVisibilite = () => { if (document.visibilityState === "hidden") fermer(); else ouvrir(); };
    if (typeof document === "undefined" || document.visibilityState !== "hidden") ouvrir();
    document.addEventListener("visibilitychange", surVisibilite);
    return () => { document.removeEventListener("visibilitychange", surVisibilite); fermer(); };
  }, [externe]);

  // La position de l'ecran hote est comparee PAR VALEUR : un hote qui reconstruit l'objet a chaque rendu (l'enregistreur de roulage se
  // redessine chaque seconde) ne doit pas faire croire a une nouvelle position, ni reveiller l'ecran en retour.
  const brute = externe ? options.positionExterne ?? null : positionInterne;
  const clePosition = brute ? `${brute.lat}|${brute.lon}|${brute.tMs}|${brute.precisionM}|${brute.capDeg}|${brute.vitesseKmH}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `clePosition` porte toutes les valeurs de `brute`.
  const position = useMemo(() => brute, [clePosition]);
  const gps: EtatGpsDirect = externe ? options.gpsExterne ?? (position ? "ACTIF" : "RECHERCHE") : gpsInterne;

  const calculer = useCallback((p: PositionDirecte, forcer: boolean) => {
    const courante: PositionCalculee = { lat: p.lat, lon: p.lon, precisionM: p.precisionM, tMs: p.tMs };
    if (!forcer && !doitRecalculer(calculee.current, courante)) return;
    calculee.current = courante;
    const r = identifier(index, p, suivi.current);
    suivi.current = r.suivi;
    setIdentification(r.resultat);
    const n = noterPassage(journal.current, r.resultat, p.tMs);
    if (n.change && r.resultat.issue === "TROUVE") {
      const premier = journal.current.length === 0;
      journal.current = n.journal;
      setPassages(n.journal);
      const t = r.resultat.troncon;
      setAnnonce(`${premier ? "Vous êtes sur" : "Changement de tronçon : vous entrez sur"} ${t.code}${t.nom ? `, ${t.nom}` : ""}.`);
      // Vibration breve au CHANGEMENT (pas a la premiere identification) : le passager n'a pas les yeux sur l'ecran en permanence.
      if (!premier && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") { try { navigator.vibrate(200); } catch { /* refuse par le navigateur : sans importance */ } }
    }
  }, [index]);

  // Une nouvelle position : recalcul si elle en vaut la peine. Un nouvel index (pack charge ou change) : recalcul force.
  const indexCalcule = useRef<typeof index | undefined>(undefined);
  useEffect(() => {
    const nouvelIndex = indexCalcule.current !== index;
    indexCalcule.current = index;
    if (nouvelIndex) { suivi.current = SUIVI_INITIAL; }
    // Tant que le stockage local n'a pas repondu, rien n'est calcule : « pack absent » ne s'affiche que s'il l'est vraiment.
    if (!packLu) return;
    if (!position) { if (nouvelIndex) setIdentification(null); return; }
    calculer(position, nouvelIndex || identification === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `identification` n'est lue que pour forcer le PREMIER calcul apres la lecture du pack.
  }, [position, index, calculer, packLu]);

  const choisir = useCallback((tronconId: string) => {
    suivi.current = choisirTroncon(index, suivi.current, tronconId);
    if (position) calculer(position, true);
  }, [index, position, calculer]);

  const retirer = useCallback(() => {
    suivi.current = retirerChoix(suivi.current);
    if (position) calculer(position, true);
  }, [position, calculer]);

  const tronconTrouve = identification?.issue === "TROUVE" ? identification.troncon : null;
  const ouvrages = useMemo(() => prochainsOuvrages(index, tronconTrouve), [index, tronconTrouve]);

  const traceDe = useCallback((tronconId: string): [number, number][] | null => {
    const i = index?.parId.get(tronconId);
    if (index === null || i === undefined) return null;
    const c = index.troncons[i].coords;
    const sortie: [number, number][] = [];
    for (let k = 0; k < c.length; k += 2) sortie.push([c[k], c[k + 1]]);
    return sortie;
  }, [index]);

  const positionOuvrage = useCallback((ouvrageId: string): [number, number] | null => {
    if (!index || !tronconTrouve) return null;
    const o = index.ouvragesParTroncon.get(tronconTrouve.tronconId)?.find((x) => x.id === ouvrageId);
    return o ? [o.lat, o.lon] : null;
  }, [index, tronconTrouve]);

  const packCharge = useMemo(() => (index ? { version: index.version, empreinte: index.empreinte } : null), [index]);
  const ouvragesPack = useMemo<readonly OuvragePack[]>(() => index?.ouvragesPositionnes ?? [], [index]);

  // Objet STABLE tant que rien ne change : un ecran hote qui le recoit (`surChangement`) ne doit pas etre reveille a chaque rendu.
  return useMemo(
    () => ({ gps, position, identification, pack: resume, packLu, packCharge, ouvrages, passages, annonce, choisir, retirerChoix: retirer, traceDe, positionOuvrage, ouvragesPack }),
    [gps, position, identification, resume, packLu, packCharge, ouvrages, passages, annonce, choisir, retirer, traceDe, positionOuvrage, ouvragesPack],
  );
}
