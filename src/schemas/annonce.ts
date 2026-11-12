import { z } from "@hono/zod-openapi";
import { MetaSchema, PaginationQuery } from "./commun";


export const TypeBien = z.enum(["VENTE", "LOCATION"]).openapi("TypeBien");
export const StatutPublication = z.enum(["BROUILLON", "PUBLIEE"]).openapi("StatutPublication");
export const StatutBien = z.enum(["DISPONIBLE", "LOUE", "VENDU"]).openapi("StatutBien");

// ---------- Sortie ----------

export const PhotoSchema = z
  .object({ id: z.number().int(), url: z.url(), alt: z.string(), ordre: z.number().int() })
  .openapi("Photo");

export const AnnonceSchema = z
  .object({
    id: z.number().int().openapi({ example: 1 }),
    titre: z.string(),
    description: z.string(),
    typeBien: TypeBien,
    statutPublication: StatutPublication,
    statutBien: StatutBien,
    prix: z.number().int().openapi({ description: "En euros (mensuel pour une location)", example: 185000 }),
    ville: z.string().openapi({ example: "Le Havre" }),
    surface: z.number().int().nullable().openapi({ description: "En m²", example: 75 }),
    dateDisponibilite: z.string().openapi({ format: "date-time" }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
    auteur: z.object({ id: z.string(), name: z.string() }),
    photos: z.array(PhotoSchema),
  })
  .openapi("Annonce");

export const AnnoncePageSchema = z
  .object({ data: z.array(AnnonceSchema), meta: MetaSchema })
  .openapi("AnnoncePage");

// Liste blanche Prisma : exactement ce que décrit AnnonceSchema, rien de plus.
// L'auteur n'expose que id et name (ni email, ni passwordHash).
export const selectAnnonce = {
  id: true,
  titre: true,
  description: true,
  typeBien: true,
  statutPublication: true,
  statutBien: true,
  prix: true,
  ville: true,
  surface: true,
  dateDisponibilite: true,
  createdAt: true,
  updatedAt: true,
  auteur: { select: { id: true, name: true } },
  photos: { select: { id: true, url: true, alt: true, ordre: true }, orderBy: { ordre: "asc" } },
} as const;

type AnnonceBrute = {
  dateDisponibilite: Date;
  createdAt: Date;
  updatedAt: Date;
} & Omit<z.infer<typeof AnnonceSchema>, "dateDisponibilite" | "createdAt" | "updatedAt">;

// Dates → chaînes ISO (le JSON n'a pas de type Date)
export function versAnnonce(a: AnnonceBrute) {
  return {
    ...a,
    dateDisponibilite: a.dateDisponibilite.toISOString(),
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

// ---------- Entrées ----------

// Tri : liste blanche. ?tri=passwordHash ou ?tri=nimporte → 400, jamais 500.
export const TRIS = ["-createdAt", "createdAt", "prix", "-prix"] as const;

export const ListeAnnoncesQuery = PaginationQuery.extend({
  ville: z.string().trim().min(1).max(100).optional().openapi({ example: "Le Havre" }),
  type: TypeBien.optional(),
  prixMax: z.coerce.number().int().positive().optional().openapi({ example: 250000 }),
  tri: z.enum(TRIS).default("-createdAt"),
});

const PhotoEntree = z.object({
  url: z.url({ protocol: /^https$/ }).max(2048).openapi({ example: "https://picsum.photos/seed/immo/640/480" }),
  alt: z.string().trim().min(1).max(200).openapi({ example: "Salon lumineux" }),
});

export const CreerAnnonceSchema = z
  .object({
    titre: z.string().trim().min(5).max(120),
    description: z.string().trim().min(10).max(5000),
    typeBien: TypeBien,
    prix: z.number().int().positive().max(100_000_000),
    ville: z.string().trim().min(1).max(100),
    surface: z.number().int().positive().max(100_000).optional(),
    dateDisponibilite: z.iso.date().openapi({ example: "2026-12-01", description: "Format AAAA-MM-JJ" }),
    statutBien: StatutBien.optional(),
    photos: z.array(PhotoEntree).max(10).optional(),
  })
  .openapi("CreerAnnonce");

// PATCH : tous les champs optionnels, mais au moins un.
// Pas de statutPublication ici : la publication a sa propre sous-ressource.
export const ModifierAnnonceSchema = CreerAnnonceSchema.partial()
  .extend({ surface: z.number().int().positive().max(100_000).nullable().optional() })
  .refine((o) => Object.keys(o).length > 0, { message: "Au moins un champ à modifier" })
  .openapi("ModifierAnnonce");
