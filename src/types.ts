import type { Role } from "./generated/prisma/client";

// Ce que le serveur sait de l'appelant, extrait du JWT vérifié
export type Utilisateur = { id: string; role: Role };

// Variables disponibles dans le contexte Hono (c.get / c.set)
export type AppEnv = {
  Variables: {
    // null = visiteur anonyme (routes à authentification optionnelle)
    user: Utilisateur | null;
  };
};
