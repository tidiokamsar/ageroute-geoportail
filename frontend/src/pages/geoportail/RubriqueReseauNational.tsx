import { useEffect, useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Checkbox } from "../../components/ui/checkbox";
import {
  MENTION_NON_VERIFIE, SITUATIONS, STYLE_SITUATION, lireSynthese, normaliserRoute,
  type EtatCoucheReseau, type SectionReseau, type Situation,
} from "../../lib/reseauNational";
import type { Region } from "../../types";

/**
 * Rubrique « Situation des routes et travaux » du panneau lateral du Geoportail (contenu seul : la page l'enveloppe dans sa
 * section repliable, comme les autres rubriques).
 *
 * - une case par situation, avec le nombre de sections de l'import actif (synthese serveur, non filtree : c'est un total) et, si
 *   des filtres sont poses, le nombre qui y repond ;
 * - recherche par numero de route (« 1 », « RN 1 » donnent RN1), par origine ou extremite (2 caracteres au moins), filtre par
 *   revetement et par region ;
 * - le lineaire n'est donne que lorsqu'il est fiable (correspondance exacte ou forte), et la rubrique le dit.
 */

const DELAI_SAISIE_MS = 400;
const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

export function TraitSituation({ situation }: { situation: Situation }) {
  const st = STYLE_SITUATION[situation];
  return (
    <svg width="22" height="8" viewBox="0 0 22 8" aria-hidden="true" className="shrink-0">
      <line x1="1" y1="4" x2="21" y2="4" stroke={st.couleur} strokeWidth="4" strokeDasharray={st.tirets} strokeLinecap="butt" />
    </svg>
  );
}

export function RubriqueReseauNational({
  etat, onChange, regions, sections, chargement, erreur,
}: {
  etat: EtatCoucheReseau;
  onChange: (e: EtatCoucheReseau) => void;
  regions: Region[] | undefined;
  /** Sections renvoyees par le serveur pour les filtres courants (toutes situations), ou undefined avant chargement. */
  sections: SectionReseau[] | undefined;
  chargement: boolean;
  erreur: boolean;
}) {
  const id = useId();
  const synthese = useQuery({ queryKey: ["reseau-national", "synthese"], queryFn: lireSynthese, staleTime: 5 * 60_000 });
  const parSituation = useMemo(
    () => new Map((synthese.data?.parSituation ?? []).map((p) => [p.situation, p])),
    [synthese.data],
  );

  // Saisies libres : appliquees apres un court delai, pour ne pas interroger le serveur a chaque touche.
  const [saisieRoute, setSaisieRoute] = useState(etat.filtres.route ?? "");
  const [saisieLieu, setSaisieLieu] = useState(etat.filtres.recherche ?? "");
  const routeNormalisee = normaliserRoute(saisieRoute);
  const lieu = saisieLieu.trim();
  useEffect(() => {
    const route = routeNormalisee;
    const recherche = lieu.length >= 2 ? lieu : undefined;
    if (route === etat.filtres.route && recherche === etat.filtres.recherche) return;
    const t = window.setTimeout(() => onChange({ ...etat, filtres: { ...etat.filtres, route, recherche } }), DELAI_SAISIE_MS);
    return () => window.clearTimeout(t);
  }, [routeNormalisee, lieu, etat, onChange]);

  const filtresPoses = Object.values(etat.filtres).some((v) => v !== undefined && v !== "");
  const comptesFiltres = useMemo(() => {
    const m = new Map<Situation, number>();
    for (const s of sections ?? []) m.set(s.situation, (m.get(s.situation) ?? 0) + 1);
    return m;
  }, [sections]);

  const basculer = (s: Situation) => {
    const n = new Set(etat.situations);
    if (n.has(s)) n.delete(s); else n.add(s);
    onChange({ ...etat, situations: SITUATIONS.filter((x) => n.has(x)) });
  };

  const cochees = new Set(etat.situations);
  const lineaire = (synthese.data?.parSituation ?? []).filter((p) => cochees.has(p.situation));
  const lineaireFiableKm = lineaire.reduce((a, p) => a + (p.lineaireFiableKm ?? 0), 0);
  const sectionsNonFiables = lineaire.reduce((a, p) => a + (p.sectionsLineaireNonFiable ?? 0), 0);

  const affichees = (sections ?? []).filter((s) => cochees.has(s.situation));
  const sansTrace = affichees.filter((s) => !s.geometrie).length;
  const importActif = synthese.data?.importActif;

  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer items-center gap-2 font-medium text-navy">
        <Checkbox checked={etat.actif} onCheckedChange={() => onChange({ ...etat, actif: !etat.actif })} />
        Situation des routes (réseau national)
      </label>

      {etat.actif && (
        <div className="space-y-2">
          {synthese.isError && (
            <p role="alert" className="rounded-md bg-red-50 px-2 py-1.5 text-[11px] text-red-700">
              Les nombres de sections n'ont pas pu être chargés.
            </p>
          )}
          {synthese.data && !importActif && (
            <p role="note" className="rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
              Aucun fichier du réseau routier national n'est importé : la couche est vide.
            </p>
          )}

          <fieldset>
            <legend className="mb-1 text-[11px] font-medium text-gray-600">Situation (nombre de sections)</legend>
            <ul className="space-y-1" aria-label="Situations affichées">
              {SITUATIONS.map((s) => {
                const total = parSituation.get(s)?.sections;
                const filtre = comptesFiltres.get(s) ?? 0;
                return (
                  <li key={s}>
                    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-gray-700">
                      <Checkbox checked={cochees.has(s)} onCheckedChange={() => basculer(s)} />
                      <TraitSituation situation={s} />
                      <span className="flex-1">
                        {STYLE_SITUATION[s].libelle}
                        {total !== undefined && <span className="text-gray-500"> · {total}</span>}
                        {filtresPoses && sections && <span className="text-gray-500"> (dont {filtre} selon les filtres)</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
          <p className="text-[11px] leading-snug text-gray-500">
            Situations {MENTION_NON_VERIFIE}. Trait atténué : tracé rapproché de façon partielle ou à vérifier.
          </p>

          <div className="space-y-1.5">
            <div>
              <label htmlFor={`${id}-route`} className="block text-[11px] text-gray-600">Numéro de route</label>
              <input
                id={`${id}-route`} type="search" inputMode="text" value={saisieRoute} placeholder="ex. RN1"
                onChange={(e) => setSaisieRoute(e.target.value)}
                className="w-full rounded-md border border-gray-200 px-2 py-1 text-sm"
              />
              {saisieRoute.trim() !== "" && !routeNormalisee && (
                <p className="text-[11px] text-amber-700">Saisissez un numéro (ex. 1 ou RN1).</p>
              )}
            </div>
            <div>
              <label htmlFor={`${id}-lieu`} className="block text-[11px] text-gray-600">Origine ou extrémité</label>
              <input
                id={`${id}-lieu`} type="search" value={saisieLieu} placeholder="ex. Kindia"
                onChange={(e) => setSaisieLieu(e.target.value)}
                className="w-full rounded-md border border-gray-200 px-2 py-1 text-sm"
              />
              {lieu.length === 1 && <p className="text-[11px] text-amber-700">Deux caractères au moins.</p>}
            </div>
            <div>
              <label htmlFor={`${id}-rev`} className="block text-[11px] text-gray-600">Revêtement (fichier source)</label>
              <select
                id={`${id}-rev`} value={etat.filtres.revetement ?? ""}
                onChange={(e) => onChange({ ...etat, filtres: { ...etat.filtres, revetement: (e.target.value || undefined) as "RB" | "RT" | undefined } })}
                className="w-full rounded-md border border-gray-200 px-2 py-1 text-sm"
              >
                <option value="">Tous les revêtements</option>
                <option value="RB">RB : route bitumée</option>
                <option value="RT">RT : route en terre</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-region`} className="block text-[11px] text-gray-600">Région</label>
              <select
                id={`${id}-region`} value={etat.filtres.region ? String(etat.filtres.region) : ""}
                onChange={(e) => onChange({ ...etat, filtres: { ...etat.filtres, region: e.target.value ? Number(e.target.value) : undefined } })}
                className="w-full rounded-md border border-gray-200 px-2 py-1 text-sm"
              >
                <option value="">Toutes les régions</option>
                {regions?.map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
              </select>
            </div>
          </div>

          <div role="status" className="text-[11px] leading-snug text-gray-600">
            {erreur ? (
              <span className="text-red-700">Les sections n'ont pas pu être chargées.</span>
            ) : chargement ? (
              "Chargement des sections…"
            ) : sections ? (
              <>
                {affichees.length} section{affichees.length > 1 ? "s" : ""} affichée{affichees.length > 1 ? "s" : ""}
                {sansTrace > 0 && `, dont ${sansTrace} sans tracé (aucun tronçon rapproché)`}.
              </>
            ) : null}
          </div>

          {synthese.data && importActif && (
            <p className="text-[11px] leading-snug text-gray-600">
              {lineaireFiableKm > 0
                ? <>Linéaire fiable des situations cochées : <strong className="font-semibold">{nf.format(lineaireFiableKm)} km</strong> (correspondance exacte ou forte, tout le réseau, sans les filtres).</>
                : "Aucun linéaire fiable pour les situations cochées."}
              {sectionsNonFiables > 0 && ` ${sectionsNonFiables} section${sectionsNonFiables > 1 ? "s" : ""} au tracé incertain n'y ${sectionsNonFiables > 1 ? "sont" : "est"} pas comptée${sectionsNonFiables > 1 ? "s" : ""}.`}
              {" "}Le linéaire réellement en travaux n'est pas connu : le fichier ne le localise pas.
            </p>
          )}
          {importActif && (
            <p className="text-[11px] text-gray-500">
              Source : {importActif.source}, au {importActif.dateReference.slice(0, 10).split("-").reverse().join("/")}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
