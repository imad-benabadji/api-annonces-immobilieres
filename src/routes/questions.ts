import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { Prisma } from "../generated/prisma/client";
import { filtreQuestionsRepondables, filtreVisibles } from "../lib/authz";
import { ApiError, ErreurSchema } from "../lib/erreurs";
import { prisma } from "../lib/prisma";
import { authOptionnelle, authentifier, exigerRole } from "../middlewares/auth";
import { IdParam, PaginationQuery, meta } from "../schemas/commun";
import {
  ContenuSchema,
  QuestionPageSchema,
  QuestionSchema,
  ReponseSchema,
  selectQuestion,
  selectReponse,
  versQuestion,
  versReponse,
} from "../schemas/question";
import type { AppEnv } from "../types";
import { cacheSelonAppelant } from "../lib/cache";

const json = <T>(schema: T) => ({ content: { "application/json": { schema } } });
const erreur = (description: string) => ({ description, ...json(ErreurSchema) });

const R400 = erreur("Requête invalide");
const R401 = erreur("Non authentifié");

// =====================================================================
// Routes
// =====================================================================

const lister = createRoute({
  method: "get",
  path: "/annonces/{id}/questions",
  tags: ["Questions"],
  operationId: "listerQuestions",
  summary: "Questions (et réponses) d'une annonce visible par l'appelant",
  security: [{}, { bearerAuth: [] }] as Record<string, string[]>[],
  middleware: authOptionnelle,
  request: { params: IdParam, query: PaginationQuery },
  responses: {
    200: { description: "Page de questions", ...json(QuestionPageSchema) },
    400: R400,
    401: R401,
    404: erreur("Annonce introuvable ou non visible"),
  },
});

const poser = createRoute({
  method: "post",
  path: "/annonces/{id}/questions",
  tags: ["Questions"],
  operationId: "poserQuestion",
  summary: "Poser une question sur une annonce publiée",
  security: [{ bearerAuth: [] }],
  middleware: authentifier,
  request: { params: IdParam, body: { required: true, ...json(ContenuSchema) } },
  responses: {
    201: { description: "Question créée", ...json(QuestionSchema) },
    400: R400,
    401: R401,
    404: erreur("Annonce introuvable ou non publiée"),
  },
});

const repondre = createRoute({
  method: "post",
  path: "/questions/{id}/reponse",
  tags: ["Questions"],
  operationId: "repondreQuestion",
  summary: "Répondre à une question posée sur une de ses annonces (une seule réponse par question)",
  security: [{ bearerAuth: [] }],
  middleware: [authentifier, exigerRole("AGENT", "ADMIN")],
  request: { params: IdParam, body: { required: true, ...json(ContenuSchema) } },
  responses: {
    201: { description: "Réponse créée", ...json(ReponseSchema) },
    400: R400,
    401: R401,
    403: erreur("Rôle insuffisant (réservé aux agents et admins)"),
    // 404 et pas 403 : on ne confirme pas l'existence d'une question sur l'annonce d'un autre
    404: erreur("Question introuvable, ou posée sur une annonce d'un autre agent"),
    409: erreur("Cette question a déjà une réponse"),
  },
});

// =====================================================================
// Implémentation
// =====================================================================

export const questions = new OpenAPIHono<AppEnv>();

questions.openapi(lister, async (c) => {
  const { id } = c.req.valid("param");
  const { page, limit } = c.req.valid("query");

  // Mêmes règles de visibilité que le détail : brouillon d'un autre → 404
  const annonce = await prisma.annonce.findFirst({
    where: { id, ...filtreVisibles(c.get("user")) },
    select: { id: true },
  });
  if (!annonce) throw new ApiError(404, "NOT_FOUND", "Annonce introuvable");

  const where = { annonceId: id };
  const [data, total] = await Promise.all([
    prisma.question.findMany({
      where,
      select: selectQuestion,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.question.count({ where }),
  ]);
  cacheSelonAppelant(c, c.get("user") !== null);
  return c.json({ data: data.map(versQuestion), meta: meta(page, limit, total) }, 200);
});

questions.openapi(poser, async (c) => {
  const { id } = c.req.valid("param");
  const { contenu } = c.req.valid("json");

  // On ne pose une question que sur une annonce PUBLIÉE (pas sur un brouillon)
  const annonce = await prisma.annonce.findFirst({
    where: { id, statutPublication: "PUBLIEE" },
    select: { id: true },
  });
  if (!annonce) throw new ApiError(404, "NOT_FOUND", "Annonce introuvable");

  const question = await prisma.question.create({
    data: { contenu, annonceId: id, auteurId: c.get("user")!.id }, // auteur = JWT
    select: selectQuestion,
  });
  c.header("Location", `/annonces/${id}/questions`);
  return c.json(versQuestion(question), 201);
});

questions.openapi(repondre, async (c) => {
  const { id } = c.req.valid("param");
  const { contenu } = c.req.valid("json");
  const acteur = c.get("user")!;

  // Propriété vérifiée via la RELATION question → annonce, dans le where
  const question = await prisma.question.findFirst({
    where: { id, ...filtreQuestionsRepondables(acteur) },
    select: { id: true },
  });
  if (!question) throw new ApiError(404, "NOT_FOUND", "Question introuvable");

  // questionId est @unique : une 2e réponse → P2002 → 409.
  // Pas de "findFirst puis create" : deux requêtes simultanées passeraient
  // toutes les deux le test. La contrainte de la base, elle, ne laisse rien passer.
  try {
    const reponse = await prisma.reponse.create({
      data: { contenu, questionId: id, auteurId: acteur.id },
      select: selectReponse,
    });
    return c.json(versReponse(reponse), 201);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new ApiError(409, "CONFLICT", "Cette question a déjà une réponse");
    }
    throw e;
  }
});
