/**
 * PARAMETRES DE COLLECTE ADMINISTRES (decision D-C1-4 « collecte » de l'utilisateur, 01/12/2026). NOYAU PUR : schema, valeurs par defaut,
 * profils. Contrat : docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 14.2.
 *
 * Les seuils sont PROVISOIRES : ils ne sont jamais figes dans le code des ecrans ; le code ne porte que leurs valeurs PAR DEFAUT (servies
 * tant qu'aucun ADMIN n'a pose de version) et leurs bornes. Toute valeur en vigueur vient du serveur, versionnee et justifiee.
 */
import { z } from "zod";

export const CLE_PARAMETRES_COLLECTE = "PARAMETRES_COLLECTE";

const entier = (min: number, max: number) => z.number().int().min(min).max(max);

export const schemaValeursCollecte = z.object({
  /** Espacement entre deux photos automatiques, en metres. */
  espacementPhotoM: entier(25, 500),
  /** Precision GPS annoncee : souhaitee, acceptable, degradee jusqu'a `degradeeMaxM` ; au-dela, non fiable. */
  precisionGps: z.object({ souhaiteeM: entier(1, 200), acceptableM: entier(1, 200), degradeeMaxM: entier(1, 200) }).strict(),
  /** Part du stockage du site occupee : alerte, puis critique (la capture automatique s'arrete). */
  stockage: z.object({ alertePct: entier(1, 99), critiquePct: entier(1, 99) }).strict(),
  /** Repli quand l'appareil ne dit pas son stockage : photos automatiques en file et megaoctets. */
  capaciteIndicative: z.object({ photos: entier(10, 10_000), mo: entier(10, 10_000) }).strict(),
  /**
   * BORNE ABSOLUE de la capture locale, en Mo, appliquee MEME quand le navigateur dit son quota (revue du lot du 02/12/2026, MOYEN 3) : le
   * quota du site n'est pas l'espace libre du telephone. Capacite = minimum(quota, borne) ; alertes et arret calcules sur elle. Absente
   * d'une version posee avant elle : la valeur par defaut.
   */
  capaciteMaxMo: entier(50, 100_000).default(2048),
}).strict().superRefine((v, ctx) => {
  const p = v.precisionGps;
  if (!(p.souhaiteeM <= p.acceptableM && p.acceptableM <= p.degradeeMaxM)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["precisionGps"], message: "souhaitee <= acceptable <= degradee max attendu" });
  }
  if (!(v.stockage.alertePct < v.stockage.critiquePct)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stockage"], message: "alerte < critique attendu" });
  }
});

export type ValeursCollecte = z.infer<typeof schemaValeursCollecte>;

/** Valeurs decidees le 01/12/2026, PROVISOIRES (a reviser apres l'experimentation RN1). */
export const VALEURS_DEFAUT: ValeursCollecte = Object.freeze({
  espacementPhotoM: 100,
  precisionGps: { souhaiteeM: 10, acceptableM: 20, degradeeMaxM: 50 },
  stockage: { alertePct: 70, critiquePct: 85 },
  capaciteIndicative: { photos: 400, mo: 120 },
  capaciteMaxMo: 2048,
}) as ValeursCollecte;

export const PROFILS_PREDEFINIS = ["DEFAUT", "EXPERIMENTATION_RN1"] as const;
export type ProfilPredefini = (typeof PROFILS_PREDEFINIS)[number];
export type ProfilCollecte = ProfilPredefini | "PERSONNALISE";

/**
 * Profils predefinis. Aujourd'hui `EXPERIMENTATION_RN1` porte les MEMES valeurs que `DEFAUT` : l'essai sur RN1 sert precisement a les
 * reviser ; le profil nomme l'essai dans les donnees de l'appareil et dans l'historique, et se revise sans toucher au defaut.
 */
export const PROFILS: Readonly<Record<ProfilPredefini, { libelle: string; valeurs: ValeursCollecte }>> = {
  DEFAUT: { libelle: "Valeurs par défaut (provisoires, 01/12/2026)", valeurs: VALEURS_DEFAUT },
  EXPERIMENTATION_RN1: { libelle: "Expérimentation RN1 (seuils provisoires à réviser après l'essai)", valeurs: VALEURS_DEFAUT },
};

export const JUSTIFICATION_MIN = 10;

/** Corps d'une ecriture : un profil predefini, OU un jeu de valeurs (profil PERSONNALISE). Exactement l'un des deux. */
export const schemaEcritureCollecte = z.object({
  profil: z.enum(PROFILS_PREDEFINIS).optional(),
  valeurs: z.unknown().optional(),
  justification: z.string().max(2000).optional(),
}).strict().refine((c) => (c.profil === undefined) !== (c.valeurs === undefined), { message: "profil OU valeurs, exactement l'un des deux" });

export type IssueValeurs = { ok: true; profil: ProfilCollecte; valeurs: ValeursCollecte } | { ok: false; erreurs: unknown };

/** Les valeurs qu'une ecriture poserait : celles du profil, ou celles fournies (validees). */
export function valeursDeLEcriture(e: { profil?: ProfilPredefini; valeurs?: unknown }): IssueValeurs {
  if (e.profil) return { ok: true, profil: e.profil, valeurs: PROFILS[e.profil].valeurs };
  const v = schemaValeursCollecte.safeParse(e.valeurs);
  return v.success ? { ok: true, profil: "PERSONNALISE", valeurs: v.data } : { ok: false, erreurs: v.error.flatten() };
}

/** Une valeur lue en base illisible (schema change, ligne alteree) vaut le defaut : jamais une erreur, jamais un seuil invente. */
export function lireValeursBase(brut: unknown): { valeurs: ValeursCollecte; lisible: boolean } {
  const v = schemaValeursCollecte.safeParse(brut);
  return v.success ? { valeurs: v.data, lisible: true } : { valeurs: VALEURS_DEFAUT, lisible: false };
}
