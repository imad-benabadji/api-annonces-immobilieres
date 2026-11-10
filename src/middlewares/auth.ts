import { createMiddleware } from "hono/factory";
import { ApiError } from "../lib/erreurs";
import { verifierJeton } from "../lib/jwt";
import type { AppEnv } from "../types";
import { aLeRole, type Role } from "../lib/authz";


function extraireJeton(entete: string | undefined) {
  if (!entete) return null;
  const [schema, jeton] = entete.split(" ");
  return schema === "Bearer" && jeton ? jeton : null;
}

// Route protégée : pas de jeton valide → 401
export const authentifier = createMiddleware<AppEnv>(async (c, next) => {
  const jeton = extraireJeton(c.req.header("Authorization"));
  if (!jeton) throw new ApiError(401, "UNAUTHENTICATED", "Authentification requise");
  c.set("user", await verifierJeton(jeton));
  await next();
});

// Route publique qui adapte sa réponse si l'appelant est connecté
// (ex. un agent voit ses propres brouillons). Jeton présent mais invalide → 401
// quand même : on ne traite pas silencieusement un jeton faux comme un visiteur.
export const authOptionnelle = createMiddleware<AppEnv>(async (c, next) => {
  const jeton = extraireJeton(c.req.header("Authorization"));
  c.set("user", jeton ? await verifierJeton(jeton) : null);
  await next();
});

// Autorisation au niveau FONCTION : à placer après `authentifier`.
// Mauvais rôle → 403 (ici on peut le dire : la route existe pour tout le monde).
export const exigerRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!aLeRole(c.get("user"), roles)) {
      throw new ApiError(403, "FORBIDDEN", "Action réservée aux rôles : " + roles.join(", "));
    }
    await next();
  });