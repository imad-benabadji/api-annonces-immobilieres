import type { z } from "zod";
import { aLeRole, filtreModifiables, filtreQuestionsRepondables, filtreVisibles } from "../lib/authz";
import { detailsDepuisZod, type DetailChamp } from "../lib/erreurs";
import { CreerAnnonceSchema, ModifierAnnonceSchema } from "../schemas/annonce";
import { PaginationQuery, meta } from "../schemas/commun";
import { ContenuSchema } from "../schemas/question";
import type { Utilisateur } from "../types";
import { erreur, type Contexte } from "./contexte";

// ---------------------------------------------------------------------
// Briques communes
// ---------------------------------------------------------------------

// Pas de middleware par route en GraphQL (un seul endpoint) :
// CHAQUE resolver protégé appelle ces gardes lui-même.
function exigerConnexion(ctx: Contexte): Utilisateur {
  if (!ctx.user) throw erreur("UNAUTHENTICATED", "Authentification requise");
  return ctx.user;
}

function exigerAgentOuAdmin(ctx: Contexte): Utilisateur {
  const user = exigerConnexion(ctx);
  if (!aLeRole(user, ["AGENT", "ADMIN"])) throw erreur("FORBIDDEN", "Action réservée aux agents et admins");
  return user;
}

// ID GraphQL = chaîne. "abc" ou "-3" → introuvable (comme un 404), jamais un crash.
function versId(id: string): number | null {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
}

// Validation Zod → soit les données, soit des FieldError (dans le payload)
function valider<S extends z.ZodType>(schema: S, donnees: unknown):
  | { ok: true; data: z.infer<S> }
  | { ok: false; errors: DetailChamp[] } {
  const r = schema.safeParse(donnees);
  return r.success ? { ok: true, data: r.data } : { ok: false, errors: detailsDepuisZod(r.error) };
}

// GraphQL envoie `null` pour un champ optionnel omis explicitement : on le retire
const sansNull = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null)) as T;

const introuvable = () => erreur("NOT_FOUND", "Annonce introuvable");
const iso = (d: Date) => d.toISOString();

// ---------------------------------------------------------------------
// Resolvers
// ---------------------------------------------------------------------

type AnnonceLigne = { id: number; auteurId: string; createdAt: Date; updatedAt: Date; dateDisponibilite: Date };
type QuestionLigne = { id: number; auteurId: string; createdAt: Date };

export const resolvers = {
  Query: {
    annonces: async (
      _: unknown,
      args: { page?: number; limit?: number; filtres?: { ville?: string | null; type?: "VENTE" | "LOCATION" | null; prixMax?: number | null } | null },
      ctx: Contexte,
    ) => {
      // Même règles qu'en REST : plafond à 50, page ≥ 1
      const p = PaginationQuery.safeParse({ page: args.page, limit: args.limit });
      if (!p.success) throw erreur("BAD_USER_INPUT", "Pagination invalide");
      const { page, limit } = p.data;
      const f = args.filtres ?? {};
      const where = {
        statutPublication: "PUBLIEE" as const,
        ...(f.ville ? { ville: { equals: f.ville, mode: "insensitive" as const } } : {}),
        ...(f.type ? { typeBien: f.type } : {}),
        ...(f.prixMax ? { prix: { lte: f.prixMax } } : {}),
      };
      const [data, total] = await Promise.all([
        ctx.prisma.annonce.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        ctx.prisma.annonce.count({ where }),
      ]);
      return { data, ...meta(page, limit, total) };
    },

    annonce: async (_: unknown, { id }: { id: string }, ctx: Contexte) => {
      const n = versId(id);
      if (n === null) return null;
      // Visibilité DANS le where : brouillon d'un autre → null
      return ctx.prisma.annonce.findFirst({ where: { id: n, ...filtreVisibles(ctx.user) } });
    },

    moi: async (_: unknown, __: unknown, ctx: Contexte) => {
      if (!ctx.user) return null;
      return ctx.prisma.user.findUnique({
        where: { id: ctx.user.id },
        select: { id: true, email: true, name: true, role: true }, // jamais passwordHash
      });
    },
  },

  // Relations : TOUTES passent par un DataLoader → nombre de requêtes constant
  Annonce: {
    auteur: (a: AnnonceLigne, _: unknown, ctx: Contexte) => ctx.loaders.auteurs.load(a.auteurId),
    photos: (a: AnnonceLigne, _: unknown, ctx: Contexte) => ctx.loaders.photos.load(a.id),
    questions: (a: AnnonceLigne, _: unknown, ctx: Contexte) => ctx.loaders.questions.load(a.id),
    dateDisponibilite: (a: AnnonceLigne) => iso(a.dateDisponibilite),
    createdAt: (a: AnnonceLigne) => iso(a.createdAt),
    updatedAt: (a: AnnonceLigne) => iso(a.updatedAt),
  },
  Question: {
    auteur: (q: QuestionLigne, _: unknown, ctx: Contexte) => ctx.loaders.auteurs.load(q.auteurId),
    reponse: (q: QuestionLigne, _: unknown, ctx: Contexte) => ctx.loaders.reponses.load(q.id),
    createdAt: (q: QuestionLigne) => iso(q.createdAt),
  },
  Reponse: {
    auteur: (r: QuestionLigne, _: unknown, ctx: Contexte) => ctx.loaders.auteurs.load(r.auteurId),
    createdAt: (r: QuestionLigne) => iso(r.createdAt),
  },

  Mutation: {
    creerAnnonce: async (_: unknown, { input }: { input: Record<string, unknown> }, ctx: Contexte) => {
      const user = exigerAgentOuAdmin(ctx); // 1. auth + 2. rôle
      const v = valider(CreerAnnonceSchema, sansNull(input)); // 3. validation
      if (!v.ok) return { annonce: null, errors: v.errors };
      const { photos, dateDisponibilite, ...champs } = v.data;
      const annonce = await ctx.prisma.annonce.create({
        data: {
          ...champs,
          dateDisponibilite: new Date(dateDisponibilite),
          auteurId: user.id, // l'auteur vient du JWT
          statutPublication: "BROUILLON",
          photos: photos ? { create: photos.map((p, ordre) => ({ ...p, ordre })) } : undefined,
        },
      });
      return { annonce, errors: [] };
    },

    modifierAnnonce: async (
      _: unknown,
      { id, input }: { id: string; input: Record<string, unknown> },
      ctx: Contexte,
    ) => {
      const user = exigerAgentOuAdmin(ctx);
      const n = versId(id);
      if (n === null) throw introuvable();
      const v = valider(ModifierAnnonceSchema, input); // ici null = « vider le champ » (surface)
      if (!v.ok) return { annonce: null, errors: v.errors };
      const { photos, dateDisponibilite, ...champs } = v.data;

      const annonce = await ctx.prisma.$transaction(async (tx) => {
        const { count } = await tx.annonce.updateMany({
          where: { id: n, ...filtreModifiables(user) }, // propriété DANS le where
          data: { ...champs, ...(dateDisponibilite ? { dateDisponibilite: new Date(dateDisponibilite) } : {}) },
        });
        if (count === 0) throw introuvable();
        if (photos) {
          await tx.photo.deleteMany({ where: { annonceId: n } });
          await tx.photo.createMany({ data: photos.map((p, ordre) => ({ ...p, ordre, annonceId: n })) });
        }
        return tx.annonce.findUniqueOrThrow({ where: { id: n } });
      });
      return { annonce, errors: [] };
    },

    supprimerAnnonce: async (_: unknown, { id }: { id: string }, ctx: Contexte) => {
      const user = exigerAgentOuAdmin(ctx);
      const n = versId(id);
      if (n === null) throw introuvable();
      const { count } = await ctx.prisma.annonce.deleteMany({ where: { id: n, ...filtreModifiables(user) } });
      if (count === 0) throw introuvable();
      return { id, errors: [] };
    },

    publierAnnonce: (_: unknown, { id }: { id: string }, ctx: Contexte) => changerPublication(ctx, id, "PUBLIEE"),
    depublierAnnonce: (_: unknown, { id }: { id: string }, ctx: Contexte) => changerPublication(ctx, id, "BROUILLON"),

    poserQuestion: async (_: unknown, args: { annonceId: string; contenu: string }, ctx: Contexte) => {
      const user = exigerConnexion(ctx);
      const n = versId(args.annonceId);
      const v = valider(ContenuSchema, { contenu: args.contenu });
      if (!v.ok) return { question: null, errors: v.errors };
      const annonce = n && (await ctx.prisma.annonce.findFirst({ where: { id: n, statutPublication: "PUBLIEE" } }));
      if (!annonce) throw introuvable();
      const question = await ctx.prisma.question.create({
        data: { contenu: v.data.contenu, annonceId: annonce.id, auteurId: user.id },
      });
      return { question, errors: [] };
    },

    repondreQuestion: async (_: unknown, args: { questionId: string; contenu: string }, ctx: Contexte) => {
      const user = exigerAgentOuAdmin(ctx);
      const n = versId(args.questionId);
      const v = valider(ContenuSchema, { contenu: args.contenu });
      if (!v.ok) return { reponse: null, errors: v.errors };
      // Propriété via la relation question → annonce, dans le where
      const question = n && (await ctx.prisma.question.findFirst({ where: { id: n, ...filtreQuestionsRepondables(user) } }));
      if (!question) throw erreur("NOT_FOUND", "Question introuvable");
      // Une seule réponse par question (contrainte @unique) : erreur MÉTIER → dans le payload
      const existe = await ctx.prisma.reponse.findUnique({ where: { questionId: question.id }, select: { id: true } });
      if (existe) return { reponse: null, errors: [{ field: "questionId", message: "Cette question a déjà une réponse" }] };
      const reponse = await ctx.prisma.reponse.create({
        data: { contenu: v.data.contenu, questionId: question.id, auteurId: user.id },
      });
      return { reponse, errors: [] };
    },
  },
};

async function changerPublication(ctx: Contexte, id: string, statut: "PUBLIEE" | "BROUILLON") {
  const user = exigerAgentOuAdmin(ctx);
  const n = versId(id);
  if (n === null) throw introuvable();
  const { count } = await ctx.prisma.annonce.updateMany({
    where: { id: n, ...filtreModifiables(user) },
    data: { statutPublication: statut },
  });
  if (count === 0) throw introuvable();
  return { annonce: await ctx.prisma.annonce.findUniqueOrThrow({ where: { id: n } }), errors: [] };
}
