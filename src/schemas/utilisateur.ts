import { z } from "@hono/zod-openapi";

// Liste blanche des colonnes exposées. Toute requête Prisma qui renvoie un
// utilisateur au client DOIT utiliser ce select : passwordHash n'y est pas,
// et une colonne ajoutée plus tard au modèle ne fuitera pas par défaut.
export const selectUtilisateurPublic = {
  id: true,
  email: true,
  name: true,
  role: true,
  createdAt: true,
} as const;

export const UtilisateurSchema = z
  .object({
    id: z.string().openapi({ example: "cmhs1p0x80000abcd1234efgh" }),
    email: z.email().openapi({ example: "agent.a@immo.fr" }),
    name: z.string().openapi({ example: "Agent A" }),
    role: z.enum(["USER", "AGENT", "ADMIN"]),
    createdAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Utilisateur");

// Pas de champ `role` : un client qui en envoie un le voit simplement ignoré
// (z.object retire les clés inconnues). Le rôle est fixé côté serveur.
export const InscriptionSchema = z
  .object({
    email: z.string().trim().toLowerCase().check(z.email()).max(254).openapi({ example: "nouveau@immo.fr" }),
    password: z.string().min(8).max(128).openapi({ example: "MotDePasse123!" }),
    name: z.string().trim().min(1).max(100).openapi({ example: "Camille Martin" }),
  })
  .openapi("Inscription");

export const ConnexionSchema = z
  .object({
    email: z.string().trim().toLowerCase().check(z.email()).max(254).openapi({ example: "agent.a@immo.fr" }),
    password: z.string().min(1).max(128).openapi({ example: "MotDePasse123!" }),
  })
  .openapi("Connexion");

export const JetonSchema = z
  .object({
    accessToken: z.string(),
    tokenType: z.literal("Bearer"),
    expiresIn: z.number().int().openapi({ description: "Durée de validité en secondes", example: 3600 }),
  })
  .openapi("Jeton");

// Date → chaîne ISO, pour coller au schéma OpenAPI (le JSON n'a pas de type Date)
export function versUtilisateurPublic(u: { id: string; email: string; name: string; role: "USER" | "AGENT" | "ADMIN"; createdAt: Date }) {
  return { ...u, createdAt: u.createdAt.toISOString() };
}
