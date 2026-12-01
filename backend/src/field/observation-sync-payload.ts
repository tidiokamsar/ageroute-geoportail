import { z } from "zod";

const champsObservation = z.object({
  type: z.enum([
    "DEGRADATION", "CHAUSSEE", "ASSAINISSEMENT", "SIGNALISATION", "OUVRAGE",
    "SECURITE", "TRAFIC", "ENVIRONNEMENT", "CHANTIER", "INCIDENT", "AUTRE",
  ]).optional(),
  gravite: z.enum(["FAIBLE", "MOYENNE", "FORTE"]).nullable().optional(),
  description: z.string().max(5000).nullable().optional(),
  missionId: z.string().uuid().nullable().optional(),
  tronconId: z.string().min(1).max(128).nullable().optional(),
  ouvrageId: z.string().min(1).max(128).nullable().optional(),
  chantierId: z.string().min(1).max(128).nullable().optional(),
  pk: z.number().finite().nonnegative().nullable().optional(),
  lat: z.number().finite().min(-90).max(90).nullable().optional(),
  lon: z.number().finite().min(-180).max(180).nullable().optional(),
  precisionM: z.number().finite().nonnegative().max(100_000).nullable().optional(),
  observeA: z.string().datetime().optional(),
}).strict();

/**
 * Lot G1 (« troncon en direct »), EXTENSION ADDITIVE : le troncon que le telephone propose et l'origine de ce rattachement.
 * Contrat : docs/terrain/CONTRAT-TRONCON-EN-DIRECT.md, section 6. Le champ est FACULTATIF et n'existe qu'a la creation : sans lui,
 * la charge est celle d'avant, a l'octet pres. Le serveur ne croit pas ce bloc sur parole : il rejoue l'appariement sur sa
 * geometrie (`terrain-direct/rattachement.ts`) et c'est lui qui decide du `tronconId` enregistre.
 */
export const schemaRattachement = z.object({
  origine: z.enum(["LOCAL_PROVISOIRE", "CHOISI_PAR_L_AGENT"]),
  tronconId: z.string().min(1).max(128),
  abscisseM: z.number().finite().nonnegative().max(10_000_000).optional(),
  distanceM: z.number().finite().nonnegative().max(100_000).optional(),
  confiance: z.number().finite().min(0).max(1).optional(),
  capDeg: z.number().finite().min(0).max(360).nullable().optional(),
  vitesseKmH: z.number().finite().nonnegative().max(1000).nullable().optional(),
  tronconPrecedentId: z.string().min(1).max(128).nullable().optional(),
  pack: z.object({ version: z.number().int().min(1).max(1000), empreinte: z.string().min(1).max(128) }).strict().optional(),
}).strict();

export type RattachementLocal = z.infer<typeof schemaRattachement>;

/**
 * Lot G2 (« capture sur le telephone »), EXTENSION ADDITIVE : la nature de capture d'une observation. Contrat :
 * docs/terrain/CONTRAT-CAPTURE-TERRAIN.md, section 8.1. FACULTATIF et seulement a la creation : sans lui, la charge est celle d'avant.
 * `PHOTOS_AUTO` : l'observation ne fait que porter un LOT DE PHOTOS AUTOMATIQUES prises en roulant. Ce n'est pas un constat : ni type
 * qualifie, ni gravite (refuse ici, et la base le refuse aussi).
 */
export const NATURES_CAPTURE = ["PHOTOS_AUTO"] as const;
export type NatureCapture = (typeof NATURES_CAPTURE)[number];
export const schemaCapture = z.object({ nature: z.enum(NATURES_CAPTURE) }).strict();

/**
 * Roles qui ECRIVENT en collecte de terrain (observations, photos, lots de photos automatiques, notes vocales, propositions de mise a
 * jour). DECISION D-C1-6 DE L'UTILISATEUR (01/12/2026, docs/terrain/DECISIONS-RELEVE-ET-VISION.md ; contrat G2, section 14.1) : un
 * LECTEUR dote du module `inspections` collecte et propose ; il ne valide rien, ne modifie aucune donnee officielle, ne touche pas a la
 * saisie d'autrui (gardes de validation et d'auteur, inchangees). Liste FERMEE : un role inconnu reste refuse.
 */
export const ROLES_COLLECTE = ["ADMIN", "GESTIONNAIRE", "INSPECTEUR", "LECTEUR"] as const;
export const estRoleCollecte = (role: string | null | undefined): boolean => !!role && (ROLES_COLLECTE as readonly string[]).includes(role);

const creationObservation = champsObservation.extend({
  type: z.enum([
    "DEGRADATION", "CHAUSSEE", "ASSAINISSEMENT", "SIGNALISATION", "OUVRAGE",
    "SECURITE", "TRAFIC", "ENVIRONNEMENT", "CHANTIER", "INCIDENT", "AUTRE",
  ]),
  observeA: z.string().datetime(),
  rattachement: schemaRattachement.optional(),
  capture: schemaCapture.optional(),
}).superRefine((v, ctx) => {
  // Une photo n'est jamais un constat : un lot de photos automatiques ne porte ni type qualifie ni gravite.
  if (v.capture && v.type !== "AUTRE") ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["type"], message: "un lot de photos automatiques est de type AUTRE" });
  if (v.capture && v.gravite != null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["gravite"], message: "un lot de photos automatiques n'a pas de gravite" });
  if (!v.rattachement) return;
  // Le troncon propose est UN : celui du bloc et celui de l'observation ne peuvent pas diverger.
  if (v.tronconId !== v.rattachement.tronconId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["rattachement", "tronconId"], message: "tronconId incoherent" });
  // Un rattachement local se verifie sur une POSITION : sans elle, le serveur n'aurait rien a rejouer.
  if (typeof v.lat !== "number" || typeof v.lon !== "number") ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lat"], message: "position requise" });
});

export type OperationObservationSync = "CREATE" | "UPDATE" | "DELETE";

/** Les champs système (auteur, statut, validation, version et suppression) restent côté serveur. */
export function preparerPayloadObservationSync(
  operation: OperationObservationSync,
  payload: Record<string, unknown>,
): { ok: true; payload: Record<string, unknown> } | { ok: false } {
  if (operation === "DELETE") return { ok: true, payload: {} };

  const schema = operation === "CREATE"
    ? creationObservation
    : champsObservation.refine((value) => Object.keys(value).length > 0);
  const resultat = schema.safeParse(payload);
  return resultat.success
    ? { ok: true, payload: resultat.data }
    : { ok: false };
}
