import "dotenv/config";
import { z } from "zod";

// Validé au démarrage : une variable manquante plante tout de suite,
// avec un message clair, au lieu d'un "undefined" au milieu d'une requête.
const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32, "JWT_SECRET trop court (openssl rand -base64 32)"),
  PORT: z.coerce.number().int().positive().default(3000),
});

export const env = Env.parse(process.env);
