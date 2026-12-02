import type { AxiosError } from "axios";

export interface ApiErrorInfo {
  message: string;
  fieldErrors: Record<string, string[]>;
}

interface ApiErrorBody {
  error?: string;
  /** Les routes /api/v2 rendent leur explication dans `message` (avec un `code` ou un `motif`). */
  message?: string;
  details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] };
}

// Le backend renvoie soit { error } (ApiError/Prisma/Multer), soit { error, details }
// pour un ZodError (details = err.flatten(), avec fieldErrors par nom de champ), soit
// { message, code|motif } pour les routes /api/v2 : sans lecture de `message`, tout refus
// de ces routes (par exemple « valider son propre releve », 403) s'affichait
// « Une erreur est survenue » (constat en production du 02/12/2026).
export function parseApiError(err: unknown): ApiErrorInfo {
  const body = (err as AxiosError<ApiErrorBody>)?.response?.data;
  const fieldErrors = body?.details?.fieldErrors ?? {};
  const texte = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : undefined);
  const message = texte(body?.error) ?? texte(body?.message) ?? body?.details?.formErrors?.[0] ?? "Une erreur est survenue";
  return { message, fieldErrors };
}
