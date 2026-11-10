import { z } from "@hono/zod-openapi";
import { MetaSchema } from "./commun";

const Auteur = z.object({ id: z.string(), name: z.string() });

export const ReponseSchema = z
  .object({
    id: z.number().int(),
    contenu: z.string(),
    createdAt: z.string().openapi({ format: "date-time" }),
    auteur: Auteur,
  })
  .openapi("Reponse");

export const QuestionSchema = z
  .object({
    id: z.number().int(),
    contenu: z.string(),
    createdAt: z.string().openapi({ format: "date-time" }),
    annonceId: z.number().int(),
    auteur: Auteur,
    reponse: ReponseSchema.nullable(),
  })
  .openapi("Question");

export const QuestionPageSchema = z
  .object({ data: z.array(QuestionSchema), meta: MetaSchema })
  .openapi("QuestionPage");

export const ContenuSchema = z
  .object({ contenu: z.string().trim().min(3).max(2000).openapi({ example: "Le bien est-il toujours disponible ?" }) })
  .openapi("Contenu");

// Liste blanche : auteurs réduits à id + name
const auteur = { select: { id: true, name: true } } as const;
export const selectReponse = { id: true, contenu: true, createdAt: true, auteur } as const;
export const selectQuestion = {
  id: true,
  contenu: true,
  createdAt: true,
  annonceId: true,
  auteur,
  reponse: { select: selectReponse },
} as const;

type ReponseBrute = { id: number; contenu: string; createdAt: Date; auteur: { id: string; name: string } };

export function versReponse(r: ReponseBrute) {
  return { ...r, createdAt: r.createdAt.toISOString() };
}

export function versQuestion(q: ReponseBrute & { annonceId: number; reponse: ReponseBrute | null }) {
  return { ...q, createdAt: q.createdAt.toISOString(), reponse: q.reponse ? versReponse(q.reponse) : null };
}
