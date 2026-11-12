import { maxDepthPlugin } from "@escape.tech/graphql-armor-max-depth";
import { createSchema, createYoga } from "graphql-yoga";
import type { PrismaClient } from "../generated/prisma/client";
import { prisma as prismaParDefaut } from "../lib/prisma";
import { creerContexte, type Contexte } from "./contexte";
import { resolvers } from "./resolvers";
import { typeDefs } from "./schema";

// Le client Prisma est injecté : les tests peuvent passer un client qui compte
// les requêtes SQL (mesure du N+1).
export function creerYoga(prisma: PrismaClient = prismaParDefaut, profondeurMax = 6) {
  return createYoga<object, Contexte>({
    schema: createSchema<Contexte>({ typeDefs, resolvers }),
    graphqlEndpoint: "/graphql",
    context: ({ request }) => creerContexte(request, prisma),
    // Garde-fou : une requête trop imbriquée est refusée AVANT exécution.
    // 6 = la requête légitime la plus profonde (annonces → data → questions →
    // reponse → auteur → name). Notre schéma n'a pas de cycle aujourd'hui ; la
    // limite protège les évolutions futures (ex. Auteur.annonces).
    plugins: [maxDepthPlugin({ n: profondeurMax })],
    // Erreurs inattendues masquées : "Unexpected error." côté client, détail dans les logs
    maskedErrors: true,
    logging: false,
  });
}
