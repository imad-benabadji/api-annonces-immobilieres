import DataLoader from "dataloader";
import { GraphQLError } from "graphql";
import type { PrismaClient } from "../generated/prisma/client";
import { ApiError } from "../lib/erreurs";
import { verifierJeton } from "../lib/jwt";
import type { Utilisateur } from "../types";

// DataLoader : au lieu d'une requête SQL PAR annonce (N+1), il attend que
// tous les resolvers d'un même « tour » aient demandé leur donnée, puis fait
// UNE requête `WHERE id IN (...)`.
// Créés à CHAQUE requête HTTP (jamais globaux) : leur cache ne doit ni survivre
// à la requête (données périmées), ni être partagé entre utilisateurs.
export function creerLoaders(prisma: PrismaClient) {
  return {
    auteurs: new DataLoader<string, { id: string; name: string }>(async (ids) => {
      const lignes = await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } });
      const parId = new Map(lignes.map((u) => [u.id, u]));
      // DataLoader exige les résultats DANS L'ORDRE des ids reçus
      return ids.map((id) => parId.get(id) ?? new Error(`Auteur ${id} introuvable`));
    }),

    photos: new DataLoader<number, { id: number; url: string; alt: string; ordre: number }[]>(async (annonceIds) => {
      const lignes = await prisma.photo.findMany({
        where: { annonceId: { in: [...annonceIds] } },
        select: { id: true, url: true, alt: true, ordre: true, annonceId: true },
        orderBy: { ordre: "asc" },
      });
      return annonceIds.map((id) => lignes.filter((p) => p.annonceId === id));
    }),

    questions: new DataLoader<number, { id: number; contenu: string; createdAt: Date; auteurId: string }[]>(
      async (annonceIds) => {
        const lignes = await prisma.question.findMany({
          where: { annonceId: { in: [...annonceIds] } },
          select: { id: true, contenu: true, createdAt: true, auteurId: true, annonceId: true },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        });
        return annonceIds.map((id) => lignes.filter((q) => q.annonceId === id));
      },
    ),

    reponses: new DataLoader<number, { id: number; contenu: string; createdAt: Date; auteurId: string } | null>(
      async (questionIds) => {
        const lignes = await prisma.reponse.findMany({
          where: { questionId: { in: [...questionIds] } },
          select: { id: true, contenu: true, createdAt: true, auteurId: true, questionId: true },
        });
        const parQuestion = new Map(lignes.map((r) => [r.questionId, r]));
        return questionIds.map((id) => parQuestion.get(id) ?? null);
      },
    ),
  };
}

export type Contexte = {
  prisma: PrismaClient;
  user: Utilisateur | null;
  loaders: ReturnType<typeof creerLoaders>;
};

// Authentification FACULTATIVE au niveau de la requête (certaines queries sont
// publiques). Chaque resolver décide ensuite de ce qu'il exige.
export async function creerContexte(request: Request, prisma: PrismaClient): Promise<Contexte> {
  const entete = request.headers.get("authorization");
  let user: Utilisateur | null = null;
  if (entete) {
    const [schema, jeton] = entete.split(" ");
    if (schema !== "Bearer" || !jeton) throw erreur("UNAUTHENTICATED", "En-tête Authorization invalide");
    try {
      user = await verifierJeton(jeton);
    } catch (e) {
      if (e instanceof ApiError) throw erreur("UNAUTHENTICATED", e.message);
      throw e;
    }
  }
  return { prisma, user, loaders: creerLoaders(prisma) };
}

// Erreur d'accès GraphQL, avec un code machine stable (comme en REST)
export function erreur(code: "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "BAD_USER_INPUT", message: string) {
  return new GraphQLError(message, { extensions: { code } });
}
