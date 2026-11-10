import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { prisma } from "../lib/prisma";
import { ErreurSchema } from "../lib/erreurs";

const route = createRoute({
  method: "get",
  path: "/health",
  tags: ["Sante"],
  operationId: "sante",
  security: [], // public
  summary: "État du service et de la base",
  responses: {
    200: {
      description: "Service opérationnel",
      content: { "application/json": { schema: z.object({ status: z.literal("ok"), db: z.literal("ok") }) } },
    },
    500: { description: "Base injoignable", content: { "application/json": { schema: ErreurSchema } } },
  },
});

export const sante = new OpenAPIHono().openapi(route, async (c) => {
  await prisma.$queryRaw`SELECT 1`; // base KO → exception → 500 au format unique
  return c.json({ status: "ok" as const, db: "ok" as const }, 200);
});
