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

const creationObservation = champsObservation.extend({
  type: z.enum([
    "DEGRADATION", "CHAUSSEE", "ASSAINISSEMENT", "SIGNALISATION", "OUVRAGE",
    "SECURITE", "TRAFIC", "ENVIRONNEMENT", "CHANTIER", "INCIDENT", "AUTRE",
  ]),
  observeA: z.string().datetime(),
  rattachement: schemaRattachement.optional(),
}).superRefine((v, ctx) => {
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
