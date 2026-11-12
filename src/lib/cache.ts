import type { Context } from "hono";

// Lecture dont le résultat dépend de l'appelant (un brouillon n'est visible
// que de son auteur) :
// - anonyme   → "public" : un CDN / proxy peut la servir à tous les anonymes ;
// - connecté  → "private, no-cache" : seul son navigateur la garde, et revalide.
// Vary: Authorization → un cache partagé ne doit JAMAIS servir la réponse
// d'un utilisateur connecté à quelqu'un d'autre.
export function cacheSelonAppelant(c: Context, connecte: boolean) {
  c.header("Cache-Control", connecte ? "private, no-cache" : "public, max-age=60");
  c.header("Vary", "Authorization", { append: true }); // append : garde "Vary: Origin" (CORS)
}
