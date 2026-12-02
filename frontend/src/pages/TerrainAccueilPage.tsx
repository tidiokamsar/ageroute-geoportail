import { Link } from "react-router-dom";
import { Car, ClipboardCheck, Route as IconeRoute, Send, type LucideIcon } from "lucide-react";
import { useAuth } from "../lib/auth";
import { description, titre } from "../lib/glossaire";
import { PageEspace } from "../components/layout/PageEspace";
import { hasModuleAccess } from "../lib/modules";
import { tuilesTerrainVisibles, type TuileTerrain } from "../lib/navigation";
import { SyncStatusBadge } from "../components/layout/SyncStatusBadge";
import { routeDisponibleHorsLigne } from "../session/useSessionLocale";

/** Mention portee par un lien dont l'ecran exige le reseau (revue m2 : ne pas promettre plus que ce que la page tient hors ligne). */
const EN_LIGNE_SEULEMENT = "En ligne seulement";

/**
 * Accueil du mode terrain (`/terrain`, route AJOUTEE par le chantier « Simplification de la navigation », section 4).
 *
 * Quatre gros boutons pour les quatre gestes du terrain, plutot que sept liens dans un menu. Chaque tuile est un lien vers une
 * route EXISTANTE (aucune page n'est fusionnee) ; les tuiles suivent les droits de leur route (`tuilesTerrainVisibles`).
 *
 * HORS LIGNE : la page ne demande RIEN au serveur (aucune requete). Elle est declaree disponible hors ligne
 * (`routeDisponibleHorsLigne`) sans etre une route de la file locale : l'ouvrir n'exige donc ni code PIN ni deverrouillage, ce
 * sont les ecrans de saisie vers lesquels elle mene qui l'exigent, comme avant. L'etat de la file du telephone est celui de
 * la pastille de synchronisation (`SyncStatusBadge`), lue localement.
 *
 * Cibles : 96 px de haut au moins (gants, soleil, vehicule ; plancher WCAG 44 px largement depasse), texte blanc sur navy
 * (14,6:1).
 */

const ICONES: Record<TuileTerrain["id"], LucideIcon> = {
  inspecter: ClipboardCheck,
  roulant: Car,
  portion: IconeRoute,
  envois: Send,
};

export function TerrainAccueilPage() {
  const { user } = useAuth();
  const tuiles = tuilesTerrainVisibles(user);
  const voitAccueil = !!user && hasModuleAccess(user.modulesAutorises, user.role, "dashboard");

  return (
    <div className="mx-auto max-w-3xl">
    <PageEspace titre={titre("/terrain")} description={description("/terrain")}>

      {tuiles.length === 0 ? (
        <p role="status" className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-700">
          Votre compte n'a pas accès aux écrans de terrain (module Inspections). Contactez un administrateur si vous en avez besoin.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {tuiles.map((t) => {
            const Icone = ICONES[t.id];
            return (
              <li key={t.id} className="flex flex-col gap-2">
                <Link
                  to={t.to}
                  className="flex min-h-[96px] items-center gap-4 rounded-xl bg-navy p-5 text-white shadow-[var(--ombre-2)] transition hover:bg-navy2"
                >
                  <Icone className="h-10 w-10 shrink-0 text-gold" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-xl font-bold leading-tight">{t.libelle}</span>
                    <span className="mt-1 block text-sm text-white/80">{t.description}</span>
                    {!routeDisponibleHorsLigne(t.to) && <span className="mt-1 block text-xs font-semibold text-gold">{EN_LIGNE_SEULEMENT}</span>}
                  </span>
                </Link>
                {t.id === "envois" && (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
                    <span>File de ce téléphone :</span>
                    <SyncStatusBadge />
                  </div>
                )}
                {t.secondaires.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {t.secondaires.map((s) => (
                      <Link
                        key={s.to}
                        to={s.to}
                        className="inline-flex min-h-[48px] items-center rounded-lg border border-navy bg-white px-4 text-sm font-semibold text-navy hover:bg-gray-50"
                      >
                        {s.libelle}
                        {!routeDisponibleHorsLigne(s.to) && <span className="ml-2 text-xs font-normal text-gray-700">· {EN_LIGNE_SEULEMENT}</span>}
                      </Link>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {voitAccueil && (
        <p className="text-sm">
          <Link to="/" className="text-navy underline">Ouvrir la vue d'ensemble du réseau</Link>
        </p>
      )}
    </PageEspace>
    </div>
  );
}
