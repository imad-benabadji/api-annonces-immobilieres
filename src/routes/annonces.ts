import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { filtreModifiables, filtreVisibles } from "../lib/authz";
import { ApiError, ErreurSchema } from "../lib/erreurs";
import { prisma } from "../lib/prisma";
import { authOptionnelle, authentifier, exigerRole } from "../middlewares/auth";
import {
  AnnoncePageSchema,
  AnnonceSchema,
  CreerAnnonceSchema,
  ListeAnnoncesQuery,
  ModifierAnnonceSchema,
  selectAnnonce,
  versAnnonce,
} from "../schemas/annonce";
import { IdParam, PaginationQuery, meta } from "../schemas/commun";
import type { AppEnv } from "../types";
import { cacheSelonAppelant } from "../lib/cache";

const json = <T>(schema: T) => ({ content: { "application/json": { schema } } });
const erreur = (description: string) => ({ description, ...json(ErreurSchema) });

const R401 = erreur("Non authentifié");
const R403 = erreur("Rôle insuffisant (réservé aux agents et admins)");
// 404 et pas 403 sur l'annonce d'un autre : on ne confirme pas qu'elle existe
const R404 = erreur("Annonce introuvable — ou non visible / non modifiable par l'appelant");
const R400 = erreur("Requête invalide");

const agentOuAdmin = [authentifier, exigerRole("AGENT", "ADMIN")];
const securite = [{ bearerAuth: [] }];

const ORDRE = {
  "-createdAt": { createdAt: "desc" },
  createdAt: { createdAt: "asc" },
  prix: { prix: "asc" },
  "-prix": { prix: "desc" },
} as const;

// =====================================================================
// Lecture
// =====================================================================

const lister = createRoute({
  method: "get",
  path: "/annonces",
  tags: ["Annonces"],
  operationId: "listerAnnonces",
    security: [], // public
  summary: "Liste paginée et filtrable des annonces PUBLIÉES",
  request: { query: ListeAnnoncesQuery },
  responses: { 200: { description: "Page d'annonces", ...json(AnnoncePageSchema) }, 400: R400 },
});

const detail = createRoute({
  method: "get",
  path: "/annonces/{id}",
  tags: ["Annonces"],
  operationId: "lireAnnonce",
  summary: "Détail d'une annonce (un brouillon n'est visible que de son auteur et des admins)",
  description: "Authentification facultative : sans jeton, seules les annonces publiées sont visibles.",
  // {} = sans jeton accepté ; bearerAuth = jeton accepté (optionnel)
  security: [{}, { bearerAuth: [] }] as Record<string, string[]>[],
  middleware: authOptionnelle,
  request: { params: IdParam },
  responses: { 200: { description: "Annonce", ...json(AnnonceSchema) }, 400: R400, 401: R401, 404: R404 },
});

const mesAnnonces = createRoute({
  method: "get",
  path: "/me/annonces",
  tags: ["Annonces"],
  operationId: "listerMesAnnonces",
  summary: "Annonces de l'agent connecté, brouillons compris",
  security: securite,
  middleware: agentOuAdmin,
  request: { query: PaginationQuery },
  responses: {
    200: { description: "Page d'annonces", ...json(AnnoncePageSchema) },
    400: R400,
    401: R401,
    403: R403,
  },
});

// =====================================================================
// Écriture (agent propriétaire ou admin)
// =====================================================================

const creer = createRoute({
  method: "post",
  path: "/annonces",
  tags: ["Annonces"],
  operationId: "creerAnnonce",
  summary: "Créer une annonce (toujours en brouillon)",
  security: securite,
  middleware: agentOuAdmin,
  request: { body: { required: true, ...json(CreerAnnonceSchema) } },
  responses: { 201: { description: "Créée", ...json(AnnonceSchema) }, 400: R400, 401: R401, 403: R403 },
});

const modifier = createRoute({
  method: "patch",
  path: "/annonces/{id}",
  tags: ["Annonces"],
  operationId: "modifierAnnonce",
  summary: "Modifier partiellement une de ses annonces (photos fournies = photos remplacées)",
  security: securite,
  middleware: agentOuAdmin,
  request: { params: IdParam, body: { required: true, ...json(ModifierAnnonceSchema) } },
  responses: {
    200: { description: "Modifiée", ...json(AnnonceSchema) },
    400: R400,
    401: R401,
    403: R403,
    404: R404,
  },
});

const supprimer = createRoute({
  method: "delete",
  path: "/annonces/{id}",
  tags: ["Annonces"],
  operationId: "supprimerAnnonce",
  summary: "Supprimer une de ses annonces",
  security: securite,
  middleware: agentOuAdmin,
  request: { params: IdParam },
  responses: { 204: { description: "Supprimée" }, 400: R400, 401: R401, 403: R403, 404: R404 },
});

const publier = createRoute({
  method: "put",
  path: "/annonces/{id}/publication",
  tags: ["Publication"],
  operationId: "publierAnnonce",
  summary: "Publier une de ses annonces (idempotent)",
  security: securite,
  middleware: agentOuAdmin,
  request: { params: IdParam },
  responses: {
    200: { description: "Publiée", ...json(AnnonceSchema) },
    400: R400,
    401: R401,
    403: R403,
    404: R404,
  },
});

const depublier = createRoute({
  method: "delete",
  path: "/annonces/{id}/publication",
  tags: ["Publication"],
  operationId: "depublierAnnonce",
  summary: "Dépublier une de ses annonces (retour en brouillon, idempotent)",
  security: securite,
  middleware: agentOuAdmin,
  request: { params: IdParam },
  responses: {
    200: { description: "Dépubliée", ...json(AnnonceSchema) },
    400: R400,
    401: R401,
    403: R403,
    404: R404,
  },
});

// =====================================================================
// Implémentation
// =====================================================================

const introuvable = () => new ApiError(404, "NOT_FOUND", "Annonce introuvable");

// Change le statut de publication SI l'annonce est modifiable par l'acteur
async function changerPublication(
  id: number,
  acteur: Parameters<typeof filtreModifiables>[0],
  statut: "PUBLIEE" | "BROUILLON",
) {
  const { count } = await prisma.annonce.updateMany({
    where: { id, ...filtreModifiables(acteur) },
    data: { statutPublication: statut },
  });
  if (count === 0) throw introuvable();
  return prisma.annonce.findUniqueOrThrow({ where: { id }, select: selectAnnonce });
}

export const annonces = new OpenAPIHono<AppEnv>();

annonces.openapi(lister, async (c) => {
  const { page, limit, ville, type, prixMax, tri } = c.req.valid("query");
  const where = {
    statutPublication: "PUBLIEE" as const,
    ...(ville ? { ville: { equals: ville, mode: "insensitive" as const } } : {}),
    ...(type ? { typeBien: type } : {}),
    ...(prixMax ? { prix: { lte: prixMax } } : {}),
  };
  const [data, total] = await Promise.all([
    prisma.annonce.findMany({
      where,
      select: selectAnnonce,
      orderBy: [ORDRE[tri], { id: "asc" }], // id en second : ordre stable entre pages
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.annonce.count({ where }),
  ]);
      // Même réponse pour tout le monde (publiées uniquement) → cacheable partout, 1 min
  c.header("Cache-Control", "public, max-age=60");
  return c.json({ data: data.map(versAnnonce), meta: meta(page, limit, total) }, 200);
});

annonces.openapi(detail, async (c) => {
  const { id } = c.req.valid("param");
  // La visibilité est DANS le where : brouillon d'un autre → null → 404
  const annonce = await prisma.annonce.findFirst({
    where: { id, ...filtreVisibles(c.get("user")) },
    select: selectAnnonce,
  });
  if (!annonce) throw introuvable();
  cacheSelonAppelant(c, c.get("user") !== null);
  return c.json(versAnnonce(annonce), 200);
});

annonces.openapi(mesAnnonces, async (c) => {
  const { page, limit } = c.req.valid("query");
  const where = { auteurId: c.get("user")!.id };
  const [data, total] = await Promise.all([
    prisma.annonce.findMany({
      where,
      select: selectAnnonce,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.annonce.count({ where }),
  ]);
  c.header("Cache-Control", "private, no-cache"); // propre à l'agent connecté
  return c.json({ data: data.map(versAnnonce), meta: meta(page, limit, total) }, 200);
});

annonces.openapi(creer, async (c) => {
  const { photos, dateDisponibilite, ...champs } = c.req.valid("json");
  const annonce = await prisma.annonce.create({
    data: {
      ...champs,
      dateDisponibilite: new Date(dateDisponibilite),
      auteurId: c.get("user")!.id, // l'auteur vient du JWT, JAMAIS du body
      statutPublication: "BROUILLON",
      photos: photos ? { create: photos.map((p, ordre) => ({ ...p, ordre })) } : undefined,
    },
    select: selectAnnonce,
  });
  c.header("Location", `/annonces/${annonce.id}`);
  return c.json(versAnnonce(annonce), 201);
});

annonces.openapi(modifier, async (c) => {
  const { id } = c.req.valid("param");
  const { photos, dateDisponibilite, ...champs } = c.req.valid("json");
  const proprietaire = filtreModifiables(c.get("user")!);

  const annonce = await prisma.$transaction(async (tx) => {
    // updateMany accepte un where non unique → on peut y mettre la propriété
    const { count } = await tx.annonce.updateMany({
      where: { id, ...proprietaire },
      data: { ...champs, ...(dateDisponibilite ? { dateDisponibilite: new Date(dateDisponibilite) } : {}) },
    });
    if (count === 0) throw introuvable();
    if (photos) {
      await tx.photo.deleteMany({ where: { annonceId: id } });
      await tx.photo.createMany({ data: photos.map((p, ordre) => ({ ...p, ordre, annonceId: id })) });
    }
    return tx.annonce.findUniqueOrThrow({ where: { id }, select: selectAnnonce });
  });
  return c.json(versAnnonce(annonce), 200);
});

annonces.openapi(supprimer, async (c) => {
  const { id } = c.req.valid("param");
  // deleteMany et pas delete : delete n'accepte qu'un where UNIQUE,
  // impossible d'y ajouter auteurId. 0 ligne = absente OU pas à vous → 404.
  const { count } = await prisma.annonce.deleteMany({ where: { id, ...filtreModifiables(c.get("user")!) } });
  if (count === 0) throw introuvable();
  return c.body(null, 204);
});

annonces.openapi(publier, async (c) => {
  const annonce = await changerPublication(c.req.valid("param").id, c.get("user")!, "PUBLIEE");
  return c.json(versAnnonce(annonce), 200);
});

annonces.openapi(depublier, async (c) => {
  const annonce = await changerPublication(c.req.valid("param").id, c.get("user")!, "BROUILLON");
  return c.json(versAnnonce(annonce), 200);
});
