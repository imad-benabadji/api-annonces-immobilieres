import "dotenv/config";
import { z } from "zod";

// Validé au démarrage : une variable manquante plante tout de suite,
// avec un message clair, au lieu d'un "undefined" au milieu d'une requête.
const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET trop court (openssl rand -base64 32)"),
  // Durée de vie du jeton d'accès, en secondes (1 h par défaut)
  JWT_EXPIRES_IN: z.coerce.number().int().positive().default(3600),
  LOGIN_MAX_TENTATIVES: z.coerce.number().int().positive().default(10),
  LOGIN_FENETRE_SECONDES: z.coerce.number().int().positive().default(900),
  PORT: z.coerce.number().int().positive().default(3000),
    // LOG_SQL=1 : affiche chaque requête SQL (pour MESURER le N+1 en démo)
  LOG_SQL: z.enum(["0", "1"]).default("0"),
  // Origines navigateur autorisées, séparées par des virgules. Jamais "*".
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean))
    .pipe(z.array(z.url()).min(1)),
});

export const env = Env.parse(process.env);