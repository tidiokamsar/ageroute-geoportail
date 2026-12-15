/**
 * Activites de travaux : ce qui a ete documente, quand, par qui -- sans jamais devenir
 * une gestion de travaux.
 *
 * POURQUOI CE FICHIER ET PAS DES REGLES DANS LES ROUTES
 *
 * Meme nature que les extractions precedentes (appariement, synchronisation, missions,
 * observations, defauts) : les regles vivent hors des routes pour rester testables sans
 * .env. Les routes du visualiseur appliquent ces fonctions a leur porte d'entree.
 *
 * LES TROIS AVANCEMENTS NE SE CONFONDENT PAS
 *
 * Une activite documente la COUVERTURE DOCUMENTAIRE : on a vu un terrassement ici, a ces
 * dates. Elle ne dit rien de l'avancement physique (le chantier porte son avancementPct
 * declare) ni de l'avancement financier (les marches portent leurs series). Aucun
 * pourcentage global ne se calcule ici : sans methode approuvee, ce serait une invention
 * chiffree -- la regle du cahier v1.1, section 21.
 *
 * LA COHERENCE SECTION-CHANTIER EST TENUE ICI
 *
 * La base ne peut pas declarer qu'une section d'activite appartient au chantier porte
 * par la meme ligne (aucune cle etrangere composite ne l'exprime avec Prisma, voir la
 * migration). La porte d'entree lit donc le chantier de la section EN BASE et le
 * compare : un client ne peut pas rattacher une activite a la section d'un autre
 * chantier, quel que soit ce qu'il envoie.
 */

export type RefusActivite =
  | "CATALOGUE_RETIRE"
  | "SECTION_FOREIGN"
  | "BORNES_INVERSES"
  | "SOURCE_VIDE";

export interface DemandeActivite {
  /** Le catalogue doit etre ACTIF : une ligne retiree reste lisible pour l'existant. */
  catalogueActif: boolean;
  chantierId: string;
  sectionId: string | null;
  /**
   * Le chantier que la section rattache, LU EN BASE par l'appelant. Jamais fourni par
   * le client : c'est la comparaison des deux qui tient la coherence.
   */
  sectionChantierId: string | null;
  debutLe: Date | null;
  finLe: Date | null;
  source: string;
}

/**
 * Une activite est documentable ou non, et le refus dit pourquoi.
 *
 * Les bornes sont CE QUI A ETE DOCUMENTE : une seule des deux est un releve en cours,
 * pas une erreur. Aucune date n'est fabriquee pour completer l'autre.
 */
export function activiteDocumentable(
  d: DemandeActivite,
): { permis: true } | { permis: false; motif: RefusActivite } {
  if (!d.catalogueActif) return { permis: false, motif: "CATALOGUE_RETIRE" };
  if (!d.source.trim()) return { permis: false, motif: "SOURCE_VIDE" };
  if (d.sectionId !== null && d.sectionChantierId !== d.chantierId) {
    return { permis: false, motif: "SECTION_FOREIGN" };
  }
  if (d.debutLe !== null && d.finLe !== null && d.finLe < d.debutLe) {
    return { permis: false, motif: "BORNES_INVERSES" };
  }
  return { permis: true };
}

/** Message destine a un agent, et non a un developpeur. */
export const EXPLICATIONS: Record<RefusActivite, string> = {
  CATALOGUE_RETIRE: "Ce type d'activité a été retiré du catalogue : elle reste lisible sur l'existant, plus saisissable.",
  SECTION_FOREIGN: "La section désignée n'appartient pas à ce chantier.",
  BORNES_INVERSES: "La date de fin précède la date de début du constat.",
  SOURCE_VIDE: "La provenance du constat doit être indiquée.",
};
