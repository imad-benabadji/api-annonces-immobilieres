import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import argon2 from "argon2";
import { env } from "../env";
import { ApiError, ErreurSchema } from "../lib/erreurs";
import { signerJeton } from "../lib/jwt";
import { prisma } from "../lib/prisma";
import { authentifier } from "../middlewares/auth";
import {
  ConnexionSchema,
  InscriptionSchema,
  JetonSchema,
  UtilisateurSchema,
  selectUtilisateurPublic,
  versUtilisateurPublic,
} from "../schemas/utilisateur";

import { getConnInfo } from "@hono/node-server/conninfo";
import { enregistrerEchecConnexion, verifierQuotaConnexion } from "../lib/limitation";

import type { AppEnv } from "../types";

const json = <T>(schema: T) => ({ content: { "application/json": { schema } } });
const erreur = (description: string) => ({ description, ...json(ErreurSchema) });

// Hash factice, calculé une fois : si l'email n'existe pas, on vérifie quand
// même un mot de passe → même temps de réponse → on ne révèle pas quels
// emails ont un compte (énumération par mesure du temps).
const HASH_FACTICE = argon2.hash("mot-de-passe-factice-jamais-utilise");

// ---------- POST /auth/register ----------
const inscription = createRoute({
  method: "post",
  path: "/auth/register",
      operationId: "inscription",
    security: [], // public
  tags: ["Authentification"],
  summary: "Créer un compte (toujours avec le rôle USER)",
  request: { body: { required: true, ...json(InscriptionSchema) } },
  responses: {
    201: { description: "Compte créé", ...json(UtilisateurSchema) },
    400: erreur("Données invalides"),
    409: erreur("Email déjà utilisé"),
  },
});

// ---------- POST /auth/login ----------
const connexion = createRoute({
  method: "post",
  path: "/auth/login",
      operationId: "connexion",
    security: [], // public
  tags: ["Authentification"],
  summary: "Obtenir un jeton d'accès JWT",
  request: { body: { required: true, ...json(ConnexionSchema) } },
  responses: {
    200: { description: "Authentifié", ...json(JetonSchema) },
    400: erreur("Données invalides"),
    401: erreur("Identifiants invalides"),
    429: {
      description: "Trop de tentatives : réessayer après le délai indiqué",
      headers: { "Retry-After": { description: "Délai en secondes", schema: { type: "integer" } } },
      ...json(ErreurSchema),
    },
  },
});

// ---------- GET /me ----------
const moi = createRoute({
  method: "get",
  path: "/me",
      operationId: "moi",
  tags: ["Authentification"],
  summary: "Profil de l'utilisateur connecté",
  security: [{ bearerAuth: [] }],
  middleware: [authentifier] as const,
  responses: {
    200: { description: "Profil", ...json(UtilisateurSchema) },
    401: erreur("Non authentifié"),
    404: erreur("Compte supprimé depuis l'émission du jeton"),
  },
});

export const auth = new OpenAPIHono<AppEnv>()
  .openapi(inscription, async (c) => {
    const { email, password, name } = c.req.valid("json");
    const user = await prisma.user.create({
      // role absent → @default(USER) en base. Email déjà pris → P2002 → 409 (app.ts)
      data: { email, name, passwordHash: await argon2.hash(password) },
      select: selectUtilisateurPublic,
    });
    c.header("Location", "/me");
    return c.json(versUtilisateurPublic(user), 201);
  })

  .openapi(connexion, async (c) => {
    const { email, password } = c.req.valid("json");
    // Limitation de débit AVANT toute vérification du mot de passe
    const ip = getConnInfo(c).remote.address ?? "inconnue";
    await verifierQuotaConnexion(ip, email);
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true, passwordHash: true }, // usage interne, jamais renvoyé
    });

    const valide = await argon2.verify(user?.passwordHash ?? (await HASH_FACTICE), password);
    // Même message que l'email soit inconnu ou le mot de passe faux
    if (!user || !valide) {
      await enregistrerEchecConnexion(ip, email);
      throw new ApiError(401, "UNAUTHENTICATED", "Identifiants invalides");
    }
    return c.json(
      {
        accessToken: await signerJeton({ id: user.id, role: user.role }),
        tokenType: "Bearer" as const,
        expiresIn: env.JWT_EXPIRES_IN,
      },
      200,
    );
  })

  .openapi(moi, async (c) => {
    const { id } = c.get("user")!; // garanti non null par `authentifier`
    const user = await prisma.user.findUnique({ where: { id }, select: selectUtilisateurPublic });
    if (!user) throw new ApiError(404, "NOT_FOUND", "Compte introuvable");
    c.header("Cache-Control", "private, no-cache"); // données personnelles
    return c.json(versUtilisateurPublic(user), 200);
  });
