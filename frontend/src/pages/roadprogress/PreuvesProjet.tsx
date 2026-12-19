import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { lirePreuvesProjet, type FiltresPreuves, type PreuveRp } from "../../lib/roadprogressApi";

/**
 * INDEX DES PREUVES d'un projet (Lot 3 IQ, cahier v1.1 §8) : une seule lecture serveur
 * (/projets/:id/medias), filtres de capture, de dépôt, de type, d'état de validation et
 * par ouvrage (clé métier réelle), métadonnées complètes par média, règle de prudence
 * affichée près des médias.
 *
 * CE QUE CET INDEX N'EST PAS
 *
 * Ni un second écran d'archives, ni un éditeur : la chronologie documentée, la comparaison
 * côte à côte et le film restent dans GalerieChronologie (l'onglet le dit). Le fichier ne
 * s'ouvre JAMAIS par une URL en dur : chaque aperçu passe par /api/photos/:fichier, qui
 * refait propriétaire -> module -> permission ; les pièces passent par la route Documents.
 *
 * LES « NON DISPONIBLES » SONT DITS, PAS COMBLÉS
 *
 * Vidéo : aucune source dans les modules (la raison est servie par l'API). Vignettes :
 * dérivation légère tentée avant l'original, les deux par la chaîne de droits, le
 * mécanisme est servi par l'API. Liens « proposés » : la table n'existe pas, tout lien
 * servi est confirmé ; une galerie par section ou par activité n'existe pas non plus
 * (aucun lien média-section ou média-activité en base) : l'écran le dit au lieu d'en
 * fabriquer une par proximité.
 */

const NON_RENSEIGNE = "Non renseigné";

function dateLisible(date: string | null | undefined) {
  return date && Number.isFinite(Date.parse(date))
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date))
    : NON_RENSEIGNE;
}

function tailleLisible(octets: number | null) {
  if (octets === null || !Number.isFinite(octets) || octets < 0) return NON_RENSEIGNE;
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${(octets / 1024).toFixed(0)} Ko`;
  return `${(octets / (1024 * 1024)).toFixed(1)} Mo`;
}

const LIBELLES_TYPE: Record<PreuveRp["type"], string> = {
  PHOTO: "Photo d'observation",
  AUDIO: "Note vocale",
  PHOTO_OT: "Photo d'ordre de travaux",
  DEFAUT: "Photo de défaut",
  PIECE: "Pièce de tronçon lié",
  OUVRAGE: "Photo d'ouvrage",
};

const LIBELLES_SOURCE: Record<PreuveRp["source"], string> = {
  OBSERVATION: "Observation (module Inspections)",
  DEFAUT: "Défaut (module Inspections)",
  ORDRE_TRAVAUX: "Ordre de travaux (module Ordres de travaux)",
  DOCUMENT: "Référentiel documentaire (module Documents)",
  OUVRAGE: "Référentiel patrimonial (module Ouvrages)",
};

const TYPES_FILTRE: { cle: string; libelle: string }[] = [
  { cle: "PHOTO", libelle: "Photos d'observations" },
  { cle: "AUDIO", libelle: "Notes vocales" },
  { cle: "PHOTO_OT", libelle: "Photos d'ordres de travaux" },
  { cle: "DEFAUT", libelle: "Photos de défauts" },
  { cle: "PIECE", libelle: "Pièces de tronçons liés" },
  { cle: "OUVRAGE", libelle: "Photos d'ouvrages" },
];

/** Statuts du constat porteur, dans le VOCABULAIRE DE CHAQUE SOURCE (jamais réinterprétés). */
const STATUTS_FILTRE: { groupe: string; valeurs: { cle: string; libelle: string }[] }[] = [
  {
    groupe: "Observations",
    valeurs: [
      { cle: "BROUILLON", libelle: "Brouillon" },
      { cle: "PROPOSEE", libelle: "Proposée" },
      { cle: "VALIDEE", libelle: "Validée" },
      { cle: "REJETEE", libelle: "Rejetée" },
      { cle: "CONVERTIE", libelle: "Convertie" },
    ],
  },
  {
    groupe: "Défauts",
    valeurs: [
      { cle: "A_VALIDER", libelle: "À valider" },
      { cle: "VALIDE", libelle: "Validé" },
      { cle: "A_CORRIGER", libelle: "À corriger" },
      { cle: "REJETE", libelle: "Rejeté" },
    ],
  },
];

const PREUVES_PAR_PAGE = 12;

/** Un aperçu servi par la chaîne authentifiée : blob local révoqué à la fermeture, JAMAIS d'URL en dur.
 * Vignette d'abord (dérivation légère du même module), original ensuite si la dérivation manque :
 * les deux chemins passent par les routes du serveur qui refont les droits. */
function ApercuPreuve({ fichier, alt, vignettesDisponibles }: { fichier: string; alt: string; vignettesDisponibles: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    const controle = new AbortController();
    let actif = true;
    let blobUrl: string | null = null;
    setErreur(false);
    setUrl(null);
    const charger = (chemin: string): Promise<void> =>
      api.get(chemin, { responseType: "blob", signal: controle.signal }).then(({ data }) => {
        if (!actif) return;
        blobUrl = URL.createObjectURL(data as Blob);
        setUrl(blobUrl);
      });
    const tache = vignettesDisponibles
      ? charger(`/photos/vignettes/${encodeURIComponent(fichier)}`).catch(() => charger(`/photos/${encodeURIComponent(fichier)}`))
      : charger(`/photos/${encodeURIComponent(fichier)}`);
    tache.catch(() => { if (actif) setErreur(true); });
    return () => { actif = false; controle.abort(); if (blobUrl) URL.revokeObjectURL(blobUrl); setUrl(null); };
  }, [fichier, vignettesDisponibles]);
  if (erreur) return <div className="flex aspect-video items-center justify-center bg-gray-100 text-sm text-gray-700">Aperçu indisponible ou accès retiré.</div>;
  return url ? <img src={url} alt={alt} className="aspect-video w-full rounded object-cover" loading="lazy" /> : <div className="flex aspect-video items-center justify-center bg-gray-100 text-sm text-gray-700">Chargement de l'aperçu protégé…</div>;
}

/** Note vocale chargée seulement à la demande, comme dans les archives du projet. */
function LectureAudio({ preuve }: { preuve: PreuveRp }) {
  const [demande, setDemande] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    if (!demande) return;
    const controle = new AbortController();
    let actif = true;
    let blobUrl: string | null = null;
    api.get(`/photos/${encodeURIComponent(preuve.fichier)}`, { responseType: "blob", signal: controle.signal })
      .then(({ data }) => { if (actif) { blobUrl = URL.createObjectURL(data as Blob); setUrl(blobUrl); } })
      .catch(() => { if (actif) setErreur(true); });
    return () => { actif = false; controle.abort(); if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [demande, preuve.fichier]);
  if (!demande) return <button type="button" className="min-h-10 rounded border border-gray-300 px-2 text-sm" onClick={() => setDemande(true)}>Charger la note vocale</button>;
  if (erreur) return <p role="alert" className="text-xs text-red-700">Note vocale inaccessible ou droit retiré.</p>;
  if (!url) return <p className="text-xs text-gray-700">Chargement de la note vocale protégée…</p>;
  return (
    // eslint-disable-next-line jsx-a11y/media-has-caption -- La source ne fournit aucune transcription ; cette limite est annoncée au lecteur par la carte.
    <audio controls preload="none" src={url} aria-label={`Note vocale du ${dateLisible(preuve.temps.captureLe)}`} className="w-full">Votre navigateur ne peut pas lire cette note vocale.</audio>
  );
}

/** Téléchargement d'une pièce par la route du module Documents, qui refait ses gardes. */
function TelechargerPiece({ preuve }: { preuve: PreuveRp }) {
  const [message, setMessage] = useState("");
  const [chargement, setChargement] = useState(false);
  async function telecharger() {
    if (!preuve.rattachement.documentId) return;
    setChargement(true);
    setMessage("");
    try {
      const { data } = await api.get(`/documents/${encodeURIComponent(preuve.rattachement.documentId)}/download`, { responseType: "blob" });
      const url = URL.createObjectURL(data as Blob);
      const lien = document.createElement("a");
      lien.href = url;
      lien.download = preuve.fichier.replace(/[\\/:*?"<>|]/g, "_");
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch { setMessage("Document indisponible ou accès retiré."); }
    finally { setChargement(false); }
  }
  return <div>
    <button type="button" disabled={chargement} onClick={telecharger} className="min-h-10 rounded border border-navy px-3 text-sm">{chargement ? "Téléchargement…" : "Télécharger la pièce"}</button>
    {message && <p role="alert" className="text-xs text-red-700">{message}</p>}
  </div>;
}

/** Table des métadonnées d'un média : toute valeur absente est dite, jamais comblée. */
function MetadonneesPreuve({ preuve }: { preuve: PreuveRp }) {
  const p = preuve.position;
  return (
    <dl className="mt-1 grid grid-cols-[10rem_1fr] gap-x-2 gap-y-0.5 text-xs text-gray-800">
      <dt className="text-gray-700">Identifiant</dt><dd>{preuve.id}</dd>
      <dt className="text-gray-700">Empreinte SHA-256</dt><dd className="break-all">{preuve.identite.sha256 ?? NON_RENSEIGNE}</dd>
      <dt className="text-gray-700">Type MIME</dt><dd>{preuve.identite.mimeType ?? NON_RENSEIGNE}</dd>
      <dt className="text-gray-700">Taille</dt><dd>{tailleLisible(preuve.identite.tailleOctets)}</dd>
      <dt className="text-gray-700">Format</dt><dd>{preuve.identite.format ?? NON_RENSEIGNE}</dd>
      <dt className="text-gray-700">Capture</dt><dd>{dateLisible(preuve.temps.captureLe)} (date de capture)</dd>
      <dt className="text-gray-700">Dépôt</dt><dd>{dateLisible(preuve.temps.deposeLe)} (date de dépôt, distincte de la capture)</dd>
      <dt className="text-gray-700">Validation du constat porteur</dt>
      <dd>
        {preuve.etatConstat
          ? `${dateLisible(preuve.etatConstat.date)}${preuve.etatConstat.decidePar ? ` -- par ${preuve.etatConstat.decidePar}` : ""} (état déclaré : ${preuve.etatConstat.statut.replaceAll("_", " ").toLowerCase()})`
          : NON_RENSEIGNE}
      </dd>
      <dt className="text-gray-700">Position</dt>
      <dd>
        {p.lat != null && p.lon != null
          ? `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${p.precisionM != null ? ` -- précision déclarée ${p.precisionM} m` : ""}${p.cap != null ? ` -- cap ${p.cap}°` : ""}`
          : NON_RENSEIGNE}
        {p.source ? ` -- ${p.source}` : ""}
      </dd>
      <dt className="text-gray-700">Auteur</dt>
      <dd>{preuve.auteur ?? NON_RENSEIGNE}{preuve.source === "ORDRE_TRAVAUX" && " (le module source n'expose pas l'auteur des photos d'ordres de travaux)"}</dd>
      <dt className="text-gray-700">Rattachement</dt>
      <dd>Lien confirmé -- {preuve.rattachement.detail} ({LIBELLES_SOURCE[preuve.source]})</dd>
    </dl>
  );
}

function CartePreuve({ preuve, vignettesDisponibles }: { preuve: PreuveRp; vignettesDisponibles: boolean }) {
  const estImage = preuve.type === "PHOTO" || preuve.type === "PHOTO_OT" || preuve.type === "DEFAUT" || preuve.type === "OUVRAGE";
  return (
    <figure className="min-w-0 rounded border border-gray-200 p-2">
      {estImage && <ApercuPreuve fichier={preuve.fichier} alt={`${LIBELLES_TYPE[preuve.type]}, ${dateLisible(preuve.temps.captureLe)}`} vignettesDisponibles={vignettesDisponibles} />}
      {preuve.type === "AUDIO" && <div><LectureAudio preuve={preuve} /><p className="mt-1 text-xs text-gray-700">La source ne fournit pas de transcription de cette note vocale.</p></div>}
      {preuve.type === "PIECE" && <TelechargerPiece preuve={preuve} />}
      <figcaption className="mt-2 text-xs text-gray-800">
        <p className="font-medium">{LIBELLES_TYPE[preuve.type]} · capture : {dateLisible(preuve.temps.captureLe)} · dépôt : {dateLisible(preuve.temps.deposeLe)}</p>
        <p>
          Position : {preuve.position.lat != null && preuve.position.lon != null ? `${preuve.position.lat.toFixed(5)}, ${preuve.position.lon.toFixed(5)}` : NON_RENSEIGNE}
          {" "}- Lien confirmé ({preuve.rattachement.detail})
        </p>
        <details className="mt-1 rounded border border-gray-100 px-1">
          <summary className="cursor-pointer py-1">Toutes les métadonnées</summary>
          <MetadonneesPreuve preuve={preuve} />
        </details>
      </figcaption>
    </figure>
  );
}

export function PreuvesProjet({ projetId, ouvrages }: { projetId: string; ouvrages: { id: string; nom: string }[] }) {
  const [filtres, setFiltres] = useState<FiltresPreuves>({});
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["roadprogress", "preuves", projetId, filtres],
    queryFn: () => lirePreuvesProjet(projetId, filtres),
  });
  const medias = q.data?.medias ?? [];
  const nombrePages = Math.max(1, Math.ceil(medias.length / PREUVES_PAR_PAGE));
  const pageCourante = Math.min(page, nombrePages - 1);
  const visibles = medias.slice(pageCourante * PREUVES_PAR_PAGE, (pageCourante + 1) * PREUVES_PAR_PAGE);
  const maj = (cle: keyof FiltresPreuves, valeur: string) => {
    setPage(0);
    setFiltres((f) => {
      const n = { ...f };
      if (valeur) n[cle] = valeur; else delete n[cle];
      return n;
    });
  };
  const c = q.data;
  return (
    <section aria-labelledby="rp-preuves-titre" className="mb-4">
      <h2 id="rp-preuves-titre" className="text-base font-semibold text-navy">Index des preuves</h2>
      <p className="mt-1 text-xs text-gray-700">
        Métadonnées de tous les médias du projet que votre compte peut consulter, une seule lecture serveur.
        Le fichier lui-même est servi par la chaîne authentifiée du module source, à chaque demande.
      </p>
      <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900" role="note">
        Règle de prudence : une photo géolocalisée est une preuve visuelle de contexte. Elle ne certifie ni quantité
        exécutée, ni conformité technique, ni réception, ni paiement.
      </p>

      <div className="mt-2 grid gap-2 sm:grid-cols-3" aria-label="Filtres des preuves">
        <label className="text-xs">Type
          <select value={filtres.type ?? ""} onChange={(e) => maj("type", e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2">
            <option value="">Tous les types</option>
            {TYPES_FILTRE.map((t) => <option key={t.cle} value={t.cle}>{t.libelle}</option>)}
          </select>
        </label>
        <label className="text-xs">État du constat porteur
          <select value={filtres.statut ?? ""} onChange={(e) => maj("statut", e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2">
            <option value="">Tous les états</option>
            {STATUTS_FILTRE.map((g) => (
              <optgroup key={g.groupe} label={g.groupe}>
                {g.valeurs.map((v) => <option key={v.cle} value={v.cle}>{v.libelle}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="text-xs">Ouvrage (lien métier confirmé)
          <select value={filtres.ouvrage ?? ""} onChange={(e) => maj("ouvrage", e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2">
            <option value="">Tous les objets du projet</option>
            {ouvrages.map((o) => <option key={o.id} value={o.id}>{o.nom}</option>)}
          </select>
        </label>
        <label className="text-xs">Capture -- du
          <input type="date" value={filtres.captureDu ?? ""} onChange={(e) => maj("captureDu", e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2" />
        </label>
        <label className="text-xs">Capture -- au
          <input type="date" value={filtres.captureAu ?? ""} onChange={(e) => maj("captureAu", e.target.value)} className="mt-1 block min-h-10 w-full rounded border border-gray-300 px-2" />
        </label>
        <label className="text-xs">Dépôt -- du / au
          <div className="mt-1 flex gap-1">
            <input type="date" value={filtres.deposeDu ?? ""} onChange={(e) => maj("deposeDu", e.target.value)} aria-label="Dépôt du" className="block min-h-10 w-full rounded border border-gray-300 px-2" />
            <input type="date" value={filtres.deposeAu ?? ""} onChange={(e) => maj("deposeAu", e.target.value)} aria-label="Dépôt au" className="block min-h-10 w-full rounded border border-gray-300 px-2" />
          </div>
        </label>
      </div>
      <button type="button" className="mt-1 min-h-9 rounded border border-gray-300 px-2 text-xs" onClick={() => { setFiltres({}); setPage(0); }}>Effacer les filtres</button>

      {q.isLoading && <p role="status" className="mt-2 text-sm">Chargement de l'index des preuves…</p>}
      {q.isError && <p role="alert" className="mt-2 text-sm text-red-700">{q.error instanceof Error ? q.error.message : "L'index des preuves est momentanément indisponible."}</p>}

      {c && <>
        <p role="status" className="mt-2 text-xs text-gray-700">
          {c.comptes.total} média(s) accessible(s) : {c.comptes.observations} photo(s) ou note(s) d'observations,
          {" "}{c.comptes.defauts} photo(s) de défauts, {c.comptes.ordresTravaux} photo(s) d'ordres de travaux,
          {" "}{c.comptes.documents} pièce(s) de tronçons liés, {c.comptes.ouvrages} photo(s) d'ouvrages.
          {(Object.values(c.tronque) as boolean[]).some(Boolean) && " Certaines listes sources sont tronquées : affinez les filtres."}
          {c.modules.inspections === false || c.modules["ordres-travaux"] === false || c.modules.documents === false || c.modules.ouvrages === false
            ? " Les sources dont votre compte n'a pas le module ne sont ni listées ni comptées."
            : ""}
        </p>
        {visibles.length === 0
          ? <p className="mt-2 text-sm text-gray-700">Aucun média accessible avec ces filtres.</p>
          : <>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">{visibles.map((preuve) => <CartePreuve key={preuve.id} preuve={preuve} vignettesDisponibles={c.capacites.vignettes.disponible} />)}</div>
            {nombrePages > 1 && (
              <nav aria-label="Pages de l'index des preuves" className="mt-2 flex items-center gap-2 text-xs">
                <button type="button" className="min-h-10 rounded border px-2" disabled={pageCourante === 0} onClick={() => setPage(pageCourante - 1)}>Preuves précédentes</button>
                <span aria-live="polite">Page {pageCourante + 1} sur {nombrePages}</span>
                <button type="button" className="min-h-10 rounded border px-2" disabled={pageCourante === nombrePages - 1} onClick={() => setPage(pageCourante + 1)}>Preuves suivantes</button>
              </nav>
            )}
          </>}

        <details className="mt-3 rounded border border-gray-200 p-2 text-xs text-gray-700">
          <summary className="cursor-pointer">Capacités non disponibles et règles de rattachement</summary>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>Lecture vidéo : {c.capacites.video.raison}</li>
            <li>Vignettes : {c.capacites.vignettes.raison} Les aperçus de cet index tentent la vignette puis retombent sur
              l'original, tous deux paginés et chargés par la même chaîne de droits.</li>
            <li>Liens « proposés » : {c.capacites.liensProposes.raison}</li>
            <li>Galerie par section et par activité : non disponible -- aucun lien média-section ni média-activité n'existe en base ;
              les médias d'ouvrages se filtrent par leur clé métier ci-dessus. Une association par proximité ne serait qu'indicative,
              et aucune n'est calculée ici.</li>
            <li>Photos des inspections : non listées ici -- leur accès est porté par inspecteur dans le module Inspections.</li>
          </ul>
          <p className="mt-1">{c.note}</p>
        </details>
      </>}
    </section>
  );
}
