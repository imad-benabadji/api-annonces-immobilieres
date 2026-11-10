// Politique d'autorisation : fonctions PURES.
// Aucun import de Hono, de Prisma ou de la base → testables sans serveur.
// Elles renvoient des fragments de `where` : la propriété est vérifiée
// DANS la requête SQL, pas dans un `if` après coup (protection IDOR).

export type Role = "USER" | "AGENT" | "ADMIN";
export type Acteur = { id: string; role: Role };

export function aLeRole(acteur: Acteur | null, roles: readonly Role[]): boolean {
  return acteur !== null && roles.includes(acteur.role);
}

// Annonces qu'un acteur peut VOIR (détail d'une annonce)
// visiteur / USER → publiées ; AGENT → publiées + les siennes ; ADMIN → tout
export function filtreVisibles(acteur: Acteur | null) {
  if (acteur?.role === "ADMIN") return {};
  if (acteur?.role === "AGENT") {
    return { OR: [{ statutPublication: "PUBLIEE" as const }, { auteurId: acteur.id }] };
  }
  return { statutPublication: "PUBLIEE" as const };
}

// Annonces qu'un acteur peut MODIFIER / SUPPRIMER / (dé)publier
// AGENT → les siennes ; ADMIN → toutes. (USER est refusé avant, par le rôle.)
export function filtreModifiables(acteur: Acteur) {
  if (acteur.role === "ADMIN") return {};
  return { auteurId: acteur.id };
}

// Questions auxquelles un acteur peut RÉPONDRE : celles posées sur une annonce
// qu'il peut modifier (AGENT → ses annonces ; ADMIN → toutes).
// Filtre sur la RELATION : la propriété est vérifiée via l'annonce parente.
export function filtreQuestionsRepondables(acteur: Acteur) {
  return { annonce: filtreModifiables(acteur) };
}
