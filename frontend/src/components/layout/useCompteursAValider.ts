import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../lib/auth";
import { ongletAutorise, type Onglet } from "../../lib/navigation";
import { hasModuleAccess, type ModuleKey } from "../../lib/modules";
import type { Role } from "../../types";
import { useEnLigne, useMisesAJour } from "../../lib/terrainHooks";
import {
  additionner, requeteConflits, requeteDefautsAValider, requeteObservationsAValider, requetePortionsAValider, texteCompte, type Compte,
} from "../../lib/requetesNavigation";
import type { ReponseConflits } from "../../lib/conflitsSync";
import type { CompteurEspace } from "./Sidebar";
import type { CompteursOnglets } from "./EspaceOnglets";

/**
 * Compteurs de l'espace « À valider » (chantier « Simplification de la navigation », sections 4 et 8).
 *
 * REGLES
 *  - Chaque compteur reprend la requete de SON ecran (meme cle, meme fonction : `requetesNavigation.ts`, ou le meme crochet pour
 *    les mises a jour) : le cache est partage, le chiffre du menu est celui de la page.
 *  - Une requete n'est lancee que si la route de l'onglet est ouverte a ce compte (role et module, `ongletAutorise`) ET si la
 *    route SERVEUR qu'elle appelle l'est aussi (`GARDES_SERVEUR` : module et role exiges par le backend), et en ligne :
 *    jamais de 403 provoque par le menu, rien hors ligne. Les deux gardes different : `/portions/validation` est ouverte a tout
 *    compte cote frontend, mais `GET /v2/portions` exige le module geoportail (revue M1).
 *  - Aucun total n'est invente. Les listes rendent au plus 100 elements (25 pour les mises a jour) et un curseur : au-dela, « 100+ ».
 *    « Imports de données » (liste paginee sans total « a traiter ») et « Tronçons à vérifier » (un classement d'aide au controle,
 *    pas une file de decisions) n'ont pas de compteur.
 *  - Le compteur de l'espace n'apparait que quand TOUTES ses sources ont repondu : une somme partielle serait un chiffre faux.
 */
/** Garde d'une route SERVEUR : module exige (`requireModuleAccess`) et roles admis (`requireRole` ou controle equivalent). */
interface GardeServeur { module: ModuleKey; roles?: readonly Role[] }

/**
 * Gardes des routes serveur lues par le compteur, relevees dans le backend (a tenir a jour si le serveur change) :
 *   - GET /v2/defauts          : requireModuleAccess("inspections")                       (api-v2/defauts.routes.ts)
 *   - GET /v2/observations     : requireModuleAccess("inspections")                       (api-v2/observations.routes.ts)
 *   - GET /v2/portions         : requireModuleAccess("geoportail")                        (api-v2/portions.routes.ts)
 *   - GET /v2/sync/conflits    : requireModuleAccess("inspections") + peutArbitrer (ADMIN, GESTIONNAIRE) (api-v2/sync.routes.ts)
 *   - GET /v2/terrain/mises-a-jour : requireModuleAccess("inspections") + requireRole(ADMIN, GESTIONNAIRE, INSPECTEUR) (api-v2/terrain.routes.ts)
 */
export const GARDES_SERVEUR = {
  defauts: { module: "inspections" },
  observations: { module: "inspections" },
  portions: { module: "geoportail" },
  conflits: { module: "inspections", roles: ["ADMIN", "GESTIONNAIRE"] },
  misesAJour: { module: "inspections", roles: ["ADMIN", "GESTIONNAIRE", "INSPECTEUR"] },
} as const satisfies Record<string, GardeServeur>;

export function useCompteursAValider(): { espace: CompteurEspace; onglets: CompteursOnglets } {
  const { user } = useAuth();
  const enLigne = useEnLigne();
  const peut = (onglet: Onglet, serveur: GardeServeur) =>
    enLigne && !!user && ongletAutorise(onglet, user)
    && hasModuleAccess(user.modulesAutorises, user.role, serveur.module)
    && (!serveur.roles || serveur.roles.includes(user.role));
  const AG = ["ADMIN", "GESTIONNAIRE"] as const;

  const releves = peut({ to: "/inspections/defauts/validation", roles: AG }, GARDES_SERVEUR.defauts)
    && peut({ to: "/inspections/defauts/validation", roles: AG }, GARDES_SERVEUR.observations);
  const defauts = useQuery({ ...requeteDefautsAValider(), enabled: releves, staleTime: 60_000 });
  const observations = useQuery({ ...requeteObservationsAValider(), enabled: releves, staleTime: 60_000 });
  const portionsActif = peut({ to: "/portions/validation" }, GARDES_SERVEUR.portions);
  const portions = useQuery({ ...requetePortionsAValider(), enabled: portionsActif, staleTime: 60_000 });
  const conflitsActif = peut({ to: "/inspections/conflits", roles: AG }, GARDES_SERVEUR.conflits);
  const conflits = useQuery({ ...requeteConflits<ReponseConflits>(), enabled: conflitsActif, staleTime: 60_000 });
  const majActif = peut({ to: "/inspections/mises-a-jour", roles: AG }, GARDES_SERVEUR.misesAJour);
  const maj = useMisesAJour({ statut: "A_VALIDER", actif: majActif });

  const onglets: CompteursOnglets = {};
  const sources: (Compte | undefined)[] = [];
  const poser = (to: string, c: Compte | undefined, actif: boolean) => {
    if (!actif) return;
    sources.push(c);
    if (c && c.n > 0) onglets[to] = { texte: texteCompte(c), description: `${texteCompte(c)} en attente` };
  };

  poser("/inspections/defauts/validation",
    defauts.data && observations.data
      ? additionner([
        { n: defauts.data.defauts.length, plus: defauts.data.curseurSuivant !== null },
        { n: observations.data.observations.length, plus: observations.data.curseurSuivant !== null },
      ])
      : undefined,
    releves);
  const pageMaj = maj.data?.pages[0];
  poser("/inspections/mises-a-jour", pageMaj ? { n: pageMaj.items.length, plus: pageMaj.suivant !== null } : undefined, majActif);
  poser("/portions/validation", portions.data ? { n: portions.data.portions.length, plus: portions.data.curseurSuivant !== null } : undefined, portionsActif);
  poser("/inspections/conflits", conflits.data ? { n: conflits.data.total, plus: false } : undefined, conflitsActif);

  const complet = sources.length > 0 && sources.every((c): c is Compte => c !== undefined);
  const total = complet ? additionner(sources as Compte[]) : null;
  const espace: CompteurEspace = total && total.n > 0
    ? { texte: texteCompte(total), description: `${texteCompte(total)} élément${total.n > 1 || total.plus ? "s" : ""} en attente de décision` }
    : null;
  return { espace, onglets };
}
