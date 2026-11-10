import { OpenAPIHono } from "@hono/zod-openapi";
import { swaggerUI } from "@hono/swagger-ui";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { Prisma } from "./generated/prisma/client";
import { env } from "./env";
import { ApiError, corpsErreur, detailsDepuisZod } from "./lib/erreurs";
import { sante } from "./routes/sante";
import { auth } from "./routes/auth";
import type { AppEnv } from "./types";
import { annonces } from "./routes/annonces";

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

// --- Routes ---
app.route("/", sante);
app.route("/", auth);
app.route("/", annonces);
// --- Contrat OpenAPI ---
app.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
});

app.doc31("/openapi.json", {
  openapi: "3.1.0",
  info: { title: "ImmoService API", version: "1.0.0", description: "API d'annonces immobilières" },
});

app.get("/docs", swaggerUI({ url: "/openapi.json" }));

// --- Erreurs : une seule forme pour toute l'API ---
app.notFound((c) => c.json(corpsErreur("NOT_FOUND", "Ressource introuvable"), 404));

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(corpsErreur(err.code, err.message, err.details), err.status);
  }
  if (err instanceof HTTPException) {
    // Levée par Hono lui-même, ex. JSON mal formé dans le body
    return c.json(corpsErreur("BAD_REQUEST", err.message), err.status as 400);
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return c.json(corpsErreur("CONFLICT", "Cette ressource existe déjà"), 409);
    if (err.code === "P2025") return c.json(corpsErreur("NOT_FOUND", "Ressource introuvable"), 404);
  }
  // Inattendu : détail logué côté serveur, JAMAIS renvoyé au client
  console.error(err);
  return c.json(corpsErreur("INTERNAL_ERROR", "Erreur interne"), 500);
});
