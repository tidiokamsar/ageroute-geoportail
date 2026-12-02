import { useEffect, useState } from "react";
import { Button } from "../components/ui/Button";
import { api } from "../lib/api";
import { LIBELLE_PROFIL, lireValeurs, type ParametresCollecte, type ValeursCollecte } from "../capture/parametres";

/**
 * PARAMÈTRES DE COLLECTE (ADMIN). Décision D-C1-4 « collecte » de l'utilisateur, 01/12/2026 ; contrat CONTRAT-CAPTURE-TERRAIN.md, 14.2.
 *
 * Un jeu NATIONAL, servi aux téléphones (gardé hors ligne). Seuils PROVISOIRES : toute modification est une nouvelle version, justifiée,
 * historisée et auditée par le serveur. Deux gestes : appliquer un profil (DEFAUT, EXPÉRIMENTATION RN1), ou poser un jeu personnalisé.
 */
interface Reponse {
  parametres: ParametresCollecte & { approuvePar: { nomComplet: string } | null; approuveLe: string | null; justification: string | null; lisible: boolean };
  profils: { code: "DEFAUT" | "EXPERIMENTATION_RN1"; libelle: string; valeurs: ValeursCollecte }[];
}
interface Version { version: number; profil: string; apres: ValeursCollecte; acteur: { nomComplet: string } | null; justification: string | null; le: string }

const CHAMPS: { libelle: string; lire: (v: ValeursCollecte) => number; ecrire: (v: ValeursCollecte, n: number) => ValeursCollecte; unite: string }[] = [
  { libelle: "Espacement des photos automatiques", unite: "m", lire: (v) => v.espacementPhotoM, ecrire: (v, n) => ({ ...v, espacementPhotoM: n }) },
  { libelle: "Précision GPS souhaitée (au plus)", unite: "m", lire: (v) => v.precisionGps.souhaiteeM, ecrire: (v, n) => ({ ...v, precisionGps: { ...v.precisionGps, souhaiteeM: n } }) },
  { libelle: "Précision GPS acceptable (au plus)", unite: "m", lire: (v) => v.precisionGps.acceptableM, ecrire: (v, n) => ({ ...v, precisionGps: { ...v.precisionGps, acceptableM: n } }) },
  { libelle: "Précision GPS dégradée (au plus ; au-delà : non fiable)", unite: "m", lire: (v) => v.precisionGps.degradeeMaxM, ecrire: (v, n) => ({ ...v, precisionGps: { ...v.precisionGps, degradeeMaxM: n } }) },
  { libelle: "Alerte de stockage", unite: "%", lire: (v) => v.stockage.alertePct, ecrire: (v, n) => ({ ...v, stockage: { ...v.stockage, alertePct: n } }) },
  { libelle: "Stockage critique (arrêt de la capture automatique)", unite: "%", lire: (v) => v.stockage.critiquePct, ecrire: (v, n) => ({ ...v, stockage: { ...v.stockage, critiquePct: n } }) },
  { libelle: "Capacité indicative (stockage inconnu) : photos", unite: "photos", lire: (v) => v.capaciteIndicative.photos, ecrire: (v, n) => ({ ...v, capaciteIndicative: { ...v.capaciteIndicative, photos: n } }) },
  { libelle: "Capacité indicative (stockage inconnu) : mégaoctets", unite: "Mo", lire: (v) => v.capaciteIndicative.mo, ecrire: (v, n) => ({ ...v, capaciteIndicative: { ...v.capaciteIndicative, mo: n } }) },
  { libelle: "Borne absolue de la capture locale (même si le navigateur dit son quota)", unite: "Mo", lire: (v) => v.capaciteMaxMo, ecrire: (v, n) => ({ ...v, capaciteMaxMo: n }) },
];

function messageErreur(e: unknown): string {
  const d = (e as { response?: { data?: { error?: string; code?: string } } })?.response?.data;
  return d?.error ? `${d.error}${d.code ? ` (${d.code})` : ""}` : "Le serveur n'a pas répondu.";
}

export function ParametresCollectePage() {
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [historique, setHistorique] = useState<Version[]>([]);
  const [brouillon, setBrouillon] = useState<ValeursCollecte | null>(null);
  const [justification, setJustification] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  async function charger() {
    try {
      const [p, h] = await Promise.all([api.get<Reponse>("/v2/parametres-collecte"), api.get<{ historique: Version[] }>("/v2/parametres-collecte/historique")]);
      setDonnees(p.data);
      setBrouillon(p.data.parametres.valeurs);
      setHistorique(h.data.historique);
    } catch (e) {
      setErreur(messageErreur(e));
    }
  }
  useEffect(() => { void charger(); }, []);

  async function envoyer(corps: { profil: string } | { valeurs: ValeursCollecte }) {
    setErreur(null); setSucces(null); setEnCours(true);
    try {
      await api.put("/v2/parametres-collecte", { ...corps, justification });
      setSucces("Nouvelle version enregistrée. Les téléphones la liront à la prochaine ouverture d'un écran de collecte en ligne.");
      setJustification("");
      await charger();
    } catch (e) {
      setErreur(messageErreur(e));
    } finally {
      setEnCours(false);
    }
  }

  if (!donnees || !brouillon) {
    return <div className="space-y-2">{erreur ? <p role="alert" className="text-sm text-red-900">{erreur}</p> : <p role="status" className="text-sm">Chargement…</p>}</div>;
  }
  const p = donnees.parametres;
  const valide = lireValeurs(brouillon) !== null;
  const justifiee = justification.trim().length >= 10;

  return (
    <div className="max-w-4xl space-y-4">
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
        Seuils <strong>provisoires</strong> (décision du 01/12/2026), à réviser après l'expérimentation RN1. Chaque modification est une nouvelle
        version, justifiée et tracée ; rien n'est effacé.
      </div>
      <section aria-labelledby="pc-courant" className="rounded-lg border bg-white p-4">
        <h2 id="pc-courant" className="text-base font-semibold text-navy">En vigueur</h2>
        <p className="mt-1 text-sm">
          Profil <strong>{LIBELLE_PROFIL[p.profil]}</strong>, version {p.version}
          {p.version === 0 ? " (aucune version posée : valeurs par défaut du serveur)" : `, posée par ${p.approuvePar?.nomComplet ?? "?"} le ${p.approuveLe ? new Date(p.approuveLe).toLocaleString("fr-FR") : "?"}`}.
          {p.justification ? ` Justification : « ${p.justification} ».` : ""}
        </p>
        {!p.lisible && <p role="alert" className="mt-1 text-sm text-red-900">La version en base est illisible : les valeurs par défaut sont servies. Posez une nouvelle version.</p>}
      </section>

      <section aria-labelledby="pc-modifier" className="space-y-3 rounded-lg border bg-white p-4">
        <h2 id="pc-modifier" className="text-base font-semibold text-navy">Nouvelle version</h2>
        <label className="block text-sm">
          Justification (10 caractères au moins, obligatoire)
          <textarea value={justification} onChange={(e) => setJustification(e.target.value)} rows={2} maxLength={2000} className="mt-1 w-full rounded-md border border-gray-300 p-2" />
        </label>
        <div className="flex flex-wrap gap-2">
          {donnees.profils.map((pr) => (
            <Button key={pr.code} type="button" variant="outline" disabled={enCours || !justifiee} onClick={() => void envoyer({ profil: pr.code })}>
              Appliquer le profil « {LIBELLE_PROFIL[pr.code]} »
            </Button>
          ))}
        </div>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="text-sm font-medium">Ou un jeu personnalisé</legend>
          {CHAMPS.map((c) => (
            <label key={c.libelle} className="text-sm">
              {c.libelle} ({c.unite})
              <input type="number" value={c.lire(brouillon)} onChange={(e) => setBrouillon(c.ecrire(brouillon, Number(e.target.value)))} className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1" />
            </label>
          ))}
        </fieldset>
        {!valide && <p role="alert" className="text-sm text-red-900">Jeu incohérent : souhaitée ≤ acceptable ≤ dégradée, alerte &lt; critique, espacement de 25 à 500 m.</p>}
        <Button type="button" disabled={enCours || !justifiee || !valide} onClick={() => void envoyer({ valeurs: brouillon })}>Enregistrer ce jeu personnalisé</Button>
        {erreur && <p role="alert" className="text-sm text-red-900">{erreur}</p>}
        {succes && <p role="status" className="text-sm text-green-900">{succes}</p>}
      </section>

      <section aria-labelledby="pc-historique" className="rounded-lg border bg-white p-4">
        <h2 id="pc-historique" className="text-base font-semibold text-navy">Historique</h2>
        {historique.length === 0 ? <p className="text-sm">Aucune version posée.</p> : (
          <ol className="mt-2 space-y-1 text-sm">
            {historique.map((v) => (
              <li key={v.version}>
                Version {v.version} ({LIBELLE_PROFIL[v.profil as ParametresCollecte["profil"]] ?? v.profil}), {new Date(v.le).toLocaleString("fr-FR")}, par {v.acteur?.nomComplet ?? "?"} :
                {" "}photo tous les {v.apres.espacementPhotoM} m, GPS {v.apres.precisionGps.souhaiteeM}/{v.apres.precisionGps.acceptableM}/{v.apres.precisionGps.degradeeMaxM} m,
                stockage {v.apres.stockage.alertePct}/{v.apres.stockage.critiquePct} %. « {v.justification} »
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
