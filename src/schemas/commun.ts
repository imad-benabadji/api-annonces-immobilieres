import { z } from "@hono/zod-openapi";

// Identifiant numérique venant de l'URL. "abc", "1.5", "-3" → 400.
// max : au-delà d'un INT PostgreSQL, la base lèverait une erreur → 500 sinon.
export const IdParam = z.object({
  id: z.coerce
    .number()
    .int()
    .positive()
    .max(2_147_483_647)
    .openapi({ param: { name: "id", in: "path" }, example: 1 }),
});

// Plafond serveur : quoi que demande le client, jamais plus de LIMITE_MAX par page
export const LIMITE_MAX = 50;

export const PaginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .default(20)
    .transform((n) => Math.min(n, LIMITE_MAX)) // ?limit=999999 → 50, pas d'erreur
    .openapi({ example: 20, description: `Plafonné à ${LIMITE_MAX} côté serveur` }),
});

export const MetaSchema = z
  .object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    pages: z.number().int(),
  })
  .openapi("MetaPagination");

export function meta(page: number, limit: number, total: number) {
  return { page, limit, total, pages: Math.ceil(total / limit) };
}
