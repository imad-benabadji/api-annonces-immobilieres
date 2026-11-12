import { z } from "@hono/zod-openapi";
import { z as zod } from "zod";
import type { ContentfulStatusCode } from "hono/utils/http-status";

// Messages de validation Zod en français
zod.config(zod.locales.fr());

// Codes stables : ils font partie du contrat. En changer un casse les clients.
export const CODES = [
  "VALIDATION_FAILED", // 400
  "BAD_REQUEST",       // 400 (JSON mal formé…)
  "UNAUTHENTICATED",   // 401
  "FORBIDDEN",         // 403
  "NOT_FOUND",         // 404
  "CONFLICT",          // 409
  "TOO_MANY_REQUESTS", // 429
  "INTERNAL_ERROR",    // 500
] as const;
export type CodeErreur = (typeof CODES)[number];

export type DetailChamp = { field: string; message: string };

// Seule forme d'erreur de toute l'API — et son schéma OpenAPI
export const ErreurSchema = z
  .object({
    error: z.object({
      code: z.enum(CODES),
      message: z.string(),
      details: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
    }),
  })
  .openapi("Erreur");

export type Erreur = z.infer<typeof ErreurSchema>;

// Exception métier : n'importe où dans le code, `throw new ApiError(...)`,
// le gestionnaire global (app.ts) la transforme en réponse au bon format.
export class ApiError extends Error {
  constructor(
    public readonly status: ContentfulStatusCode,
    public readonly code: CodeErreur,
    message: string,
    public readonly details?: DetailChamp[],
    public readonly entetes?: Record<string, string>, // ex. Retry-After sur un 429
  ) {
    super(message);
  }
}

export function corpsErreur(code: CodeErreur, message: string, details?: DetailChamp[]): Erreur {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

// Zod → details par champ. path vide (ex. body entier manquant) → "(racine)"
export function detailsDepuisZod(error: z.ZodError): DetailChamp[] {
  return error.issues.map((i) => ({
    field: i.path.length ? i.path.join(".") : "(racine)",
    message: i.message,
  }));
}
