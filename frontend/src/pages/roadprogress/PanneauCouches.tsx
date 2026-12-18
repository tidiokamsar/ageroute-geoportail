import { useId } from "react";
import { legendeVoirie } from "../geoportail/VoirieLocaleLayer";
import {
  CLASSES_ROUTE, COUCHES, LIBELLES_CLASSE, CLEFS_COUCHES,
  type ClasseRoute, type CleCouche, type EtatCouches, type FiltresExplorer, type Opacites,
  type ReponseOuvragesReferentiel, type ReponseReferentiel,
} from "../../lib/roadprogressCarte";

/**
 * Panneau des COUCHES de la carte (Lot 1 : unification, RP-F-004 et RP-F-005).
 *
 * Chaque couche s'active, se desactive et regle sa transparence ; l'etat vit dans l'ADRESSE (`couches=`, `opacite=`),
 * comme les filtres. La provenance et la date de reference sont AFFICHEES pour chaque couche (RP-F-005) ; quand le depot
 * ne porte pas de date pour une couche, le panneau dit « date de reference non disponible » au lieu d'en inventer une.
 *
 * L'ORDRE DE DESSIN est fixe (voirie, referentiel, travaux, ouvrages) : il est affiche, il ne se regle pas. Les couches
 * de reseaux concessionnaires et de conflits d'emprise du module Projets de voirie ne figurent PAS ici : aucune regle
 * d'affichage sure n'existe pour dire quel projet de voirie montrer sur quel chantier (rapport du Lot 1).
 */

export interface EtatVoirieLocale {
  zoomSuffisant: boolean;
  chargement: boolean;
  voies: number;
  promues: number;
  tronque: boolean;
  erreur: string | null;
}

export function PanneauCouches({ etat, opacites, onChangeEtat, onChangeOpacite, onChangeFiltres, filtres, referentiel, ouvrages, etatVoirie }: {
  etat: EtatCouches;
  opacites: Opacites;
  onChangeEtat: (e: EtatCouches) => void;
  onChangeOpacite: (cle: CleCouche, valeur: number) => void;
  onChangeFiltres: (f: FiltresExplorer) => void;
  filtres: FiltresExplorer;
  referentiel: ReponseReferentiel | undefined;
  ouvrages: ReponseOuvragesReferentiel | undefined;
  etatVoirie: EtatVoirieLocale | null;
}) {
  const id = useId();
  const basculerClasse = (c: ClasseRoute) => {
    const l = new Set(filtres.classe ?? []);
    if (l.has(c)) l.delete(c); else l.add(c);
    onChangeFiltres({ ...filtres, classe: l.size ? [...l] : undefined });
  };
  return (
    <section aria-labelledby={`${id}-titre`} className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
      <h2 id={`${id}-titre`} className="mb-1 font-semibold text-navy">Couches</h2>
      <p className="mb-2 text-xs text-gray-700">Ordre de dessin : voirie locale, référentiel, travaux, ouvrages.</p>
      <ul className="space-y-2">
        {CLEFS_COUCHES.map((cle) => {
          const def = COUCHES[cle];
          const active = etat[cle];
          const ligneVoirie = cle === "voirie" && etatVoirie && active
            ? !etatVoirie.zoomSuffisant
              ? "Rapprochez la vue (zoom 12 et plus) : la couche se charge par emprise."
              : `${legendeVoirie(etatVoirie.voies, etatVoirie.promues)}${etatVoirie.tronque ? " (tronquée dans cette vue)" : ""}`
            : null;
          return (
            <li key={cle} className="rounded border border-gray-100 p-2">
              <label className="flex min-h-11 items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => onChangeEtat({ ...etat, [cle]: e.target.checked })}
                />
                {def.libelle}
              </label>
              <p className="text-xs text-gray-700">{def.provenance}</p>
              {(cle === "referentiel" || cle === "ouvrages") && (cle === "referentiel" ? referentiel?.dateReference : ouvrages?.dateReference) && (
                <p className="text-xs text-gray-700">Date de référence : {new Date((cle === "referentiel" ? referentiel : ouvrages)!.dateReference!).toLocaleDateString("fr-FR", { timeZone: "UTC" })} (dernière mise à jour du périmètre).</p>
              )}
              {cle === "referentiel" && !referentiel?.dateReference && (
                <p className="text-xs text-gray-700">Date de référence non disponible.</p>
              )}
              {cle === "ouvrages" && !ouvrages?.dateReference && (
                <p className="text-xs text-gray-700">Date de référence non disponible.</p>
              )}
              {cle === "voirie" && (
                <p className="text-xs text-gray-700">Date de référence : portée par chaque voie (fiche de la voie), pas par la couche.</p>
              )}
              {cle === "travaux" && (
                <p className="text-xs text-gray-700">Date de référence non disponible : les dates documentées sont celles de chaque projet et activité.</p>
              )}
              {ligneVoirie && <p className="mt-1 text-xs text-gray-800">{ligneVoirie}</p>}
              {cle === "referentiel" && referentiel && (
                <p className="mt-1 text-xs text-gray-700">
                  {referentiel.total} tronçon(s) dans votre périmètre{referentiel.tronque ? `, ${referentiel.troncons.length} affichés (tronquée)` : ""}
                  {referentiel.sansTrace > 0 ? ` ; ${referentiel.sansTrace} sans tracé, jamais placés` : ""}.
                </p>
              )}
              {cle === "ouvrages" && ouvrages && (
                <p className="mt-1 text-xs text-gray-700">
                  {ouvrages.total} ouvrage(s) dans votre périmètre{ouvrages.tronque ? `, ${ouvrages.ouvrages.length} affichés (tronquée)` : ""}
                  {ouvrages.sansLocalisation > 0 ? ` ; ${ouvrages.sansLocalisation} sans localisation, jamais placés` : ""}.
                </p>
              )}
              {cle === "referentiel" && (
                <fieldset className="mt-1">
                  <legend className="text-xs font-medium text-gray-900">Catégories de réseau (chantiers et référentiel)</legend>
                  <div className="mt-0.5 flex flex-wrap gap-x-3">
                    {CLASSES_ROUTE.map((c) => (
                      <label key={c} className="inline-flex min-h-11 items-center gap-1 text-xs">
                        <input type="checkbox" checked={filtres.classe?.includes(c) ?? false} onChange={() => basculerClasse(c)} />
                        {c} · {LIBELLES_CLASSE[c]}
                      </label>
                    ))}
                  </div>
                  <p className="mt-0.5 text-[11px] text-gray-700">
                    Aucune classe « RP » n'existe dans le référentiel : les routes préfectorales sont portées par RR.
                  </p>
                </fieldset>
              )}
              {cle === "referentiel" && (
                <div className="mt-1">
                  <label htmlFor={`${id}-prefecture`} className="block text-xs font-medium text-gray-900">Préfecture (référentiel seulement)</label>
                  <select
                    id={`${id}-prefecture`}
                    value={filtres.prefecture ?? ""}
                    onChange={(e) => onChangeFiltres({ ...filtres, prefecture: e.target.value || undefined })}
                    className="mt-0.5 min-h-11 w-full rounded border border-gray-300 px-2"
                  >
                    <option value="">Toutes (ou non renseignées)</option>
                    {(referentiel?.prefectures ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  <p className="mt-0.5 text-[11px] text-gray-700">
                    Les chantiers ne portent pas de préfecture : ce filtre ne s'applique pas à la couche des travaux.
                  </p>
                </div>
              )}
              {active && def.avecTransparence && (
                <label className="mt-1 block text-xs font-medium text-gray-900" htmlFor={`${id}-opacite-${cle}`}>
                  Transparence ({100 - opacites[cle]} %)
                  <input
                    id={`${id}-opacite-${cle}`}
                    type="range" min={5} max={100} step={5}
                    value={opacites[cle]}
                    onChange={(e) => onChangeOpacite(cle, Number(e.target.value))}
                    className="mt-0.5 w-full"
                  />
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
