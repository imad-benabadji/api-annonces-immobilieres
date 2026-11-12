import { OpenAPIHono } from "@hono/zod-openapi";
import { swaggerUI } from "@hono/swagger-ui";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { Prisma } from "./generated/prisma/client";
import { env } from "./env";
import { ApiError, corpsErreur, detailsDepuisZod } from "./lib/erreurs";
import { annonces } from "./routes/annonces";
import { questions } from "./routes/questions";
import { auth } from "./routes/auth";
import { sante } from "./routes/sante";
import type { AppEnv } from "./types";
import { infosOpenAPI } from "./openapi";
import { creerYoga } from "./graphql";
import { etag } from "hono/etag";


export const app = new OpenAPIHono<AppEnv>({
  // Appelé quand un schéma (body, query, path) échoue :
  // on remplace la réponse par défaut par NOTRE format d'erreur.
  defaultHook: (result, c) => {
    if (!result.success) {
      return c.json(
        corpsErreur("VALIDATION_FAILED", "La requête est invalide", detailsDepuisZod(result.error)),
        400,
      );
    }
  },
});

if (env.NODE_ENV !== "test") app.use(logger());
app.use(secureHeaders()); // en-têtes de sécurité de base (nosniff, frame-options…)

// CORS : règle appliquée par le NAVIGATEUR (curl, Postman, un script l'ignorent).
// Elle protège l'utilisateur d'un site tiers, pas notre serveur.
app.use(
  cors({
    origin: env.CORS_ORIGINS, // liste explicite, jamais "*"
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowHeaders: ["Authorization", "Content-Type", "If-None-Match"],
    exposeHeaders: ["Location", "ETag"], // lisibles par le JS du client
    credentials: false, // Bearer en en-tête, pas de cookie à transmettre
    maxAge: 600, // le navigateur garde la réponse préliminaire 10 min
  }),
);
// no-store par défaut, si la route n'a rien déclaré
app.use(async (c, next) => {
  await next();
  if (!c.res.headers.has("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
});
// ETag sur les lectures d'annonces : empreinte du corps de la réponse.
// Si le client renvoie la même empreinte (If-None-Match) → 304, corps vide.
// AVANT les routes : dans Hono, l'ordre de déclaration est l'ordre d'exécution.
app.get("/annonces", etag());
app.get("/annonces/:id", etag());
// --- Routes ---
app.route("/", sante);
app.route("/", auth);
app.route("/", annonces);
app.route("/", questions);

// --- GraphQL : un seul endpoint, GraphiQL (interface de test) sur GET /graphql ---
const yoga = creerYoga();
app.on(["GET", "POST"], "/graphql", (c) => yoga.fetch(c.req.raw));

// --- Contrat OpenAPI ---
app.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
});

app.doc31("/openapi.json", infosOpenAPI);

app.get("/docs", swaggerUI({ url: "/openapi.json" }));


// --- Erreurs : une seule forme pour toute l'API ---
app.notFound((c) => c.json(corpsErreur("NOT_FOUND", "Ressource introuvable"), 404));

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(corpsErreur(err.code, err.message, err.details), err.status, err.entetes);  }
  if (err instanceof HTTPException) {
    // Levée par Hono lui-même, ex. JSON mal formé dans le body
    return c.json(corpsErreur("BAD_REQUEST", err.message), err.status as 400);
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return c.json(corpsErreur("CONFLICT", "Cette ressource existe déjà"), 409);
    if (err.code === "P2025") return c.json(corpsErreur("NOT_FOUND", "Ressource introuvable"), 404);
  }
  // Inattendu : on logue le détail côté serveur, on ne le renvoie JAMAIS au client
  console.error(err);
  return c.json(corpsErreur("INTERNAL_ERROR", "Erreur interne"), 500);
});
