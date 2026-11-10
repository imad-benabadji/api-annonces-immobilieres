import { sign, verify } from "hono/jwt";
import { z } from "zod";
import { env } from "../env";
import { ApiError } from "./erreurs";
import type { Utilisateur } from "../types";

// Algorithme imposé des deux côtés : on n'accepte JAMAIS l'algo annoncé
// par l'en-tête du jeton (attaque "alg: none" / confusion d'algorithme).
const ALG = "HS256";

// Forme attendue de la charge utile, revalidée à la lecture
const Charge = z.object({
  sub: z.string(),
  role: z.enum(["USER", "AGENT", "ADMIN"]),
  iat: z.number(),
  exp: z.number(),
});

export async function signerJeton(user: Utilisateur) {
  const maintenant = Math.floor(Date.now() / 1000);
  // Charge utile LISIBLE par tous (base64) : identifiant et rôle seulement
  return sign(
    { sub: user.id, role: user.role, iat: maintenant, exp: maintenant + env.JWT_EXPIRES_IN },
    env.JWT_SECRET,
    ALG,
  );
}

export async function verifierJeton(jeton: string): Promise<Utilisateur> {
  try {
    // verify contrôle la signature ET l'expiration (exp)
    const charge = Charge.parse(await verify(jeton, env.JWT_SECRET, ALG));
    return { id: charge.sub, role: charge.role };
  } catch {
    // Signature fausse, jeton expiré, mal formé… : même réponse, sans détail
    throw new ApiError(401, "UNAUTHENTICATED", "Jeton invalide ou expiré");
  }
}
