import { describe, expect, it } from "vitest";
import { CreerAnnonceSchema, ListeAnnoncesQuery, ModifierAnnonceSchema } from "../../src/schemas/annonce";
import { IdParam, LIMITE_MAX, PaginationQuery } from "../../src/schemas/commun";
import { ContenuSchema } from "../../src/schemas/question";
import { InscriptionSchema } from "../../src/schemas/utilisateur";

const annonceValide = {
  titre: "Maison de ville",
  description: "Belle maison proche du centre.",
  typeBien: "VENTE",
  prix: 180_000,
  ville: "Le Havre",
  dateDisponibilite: "2026-12-01",
};

describe("InscriptionSchema", () => {
  it("ignore un champ role envoyé par le client (pas d'élévation de privilège)", () => {
    const r = InscriptionSchema.parse({ email: "x@y.fr", password: "12345678", name: "X", role: "ADMIN" });
    expect(r).not.toHaveProperty("role");
  });
  it("normalise l'email (trim + minuscules)", () => {
    expect(InscriptionSchema.parse({ email: "  Bob@Immo.FR ", password: "12345678", name: "B" }).email).toBe(
      "bob@immo.fr",
    );
  });
  it("refuse un mot de passe trop court et un email invalide", () => {
    expect(InscriptionSchema.safeParse({ email: "pas-un-email", password: "123", name: "B" }).success).toBe(false);
  });
});

describe("CreerAnnonceSchema", () => {
  it("accepte une annonce valide", () => {
    expect(CreerAnnonceSchema.safeParse(annonceValide).success).toBe(true);
  });
  it.each([
    ["prix négatif", { prix: -5 }],
    ["prix nul", { prix: 0 }],
    ["prix décimal", { prix: 99.5 }],
    ["type inconnu", { typeBien: "ECHANGE" }],
    ["date au mauvais format", { dateDisponibilite: "01/12/2026" }],
    ["photo en http", { photos: [{ url: "http://exemple.fr/a.jpg", alt: "a" }] }],
  ])("refuse : %s", (_, champ) => {
    expect(CreerAnnonceSchema.safeParse({ ...annonceValide, ...champ }).success).toBe(false);
  });
  it("retire auteurId et statutPublication (fixés par le serveur)", () => {
    const r = CreerAnnonceSchema.parse({ ...annonceValide, auteurId: "pirate", statutPublication: "PUBLIEE" });
    expect(r).not.toHaveProperty("auteurId");
    expect(r).not.toHaveProperty("statutPublication");
  });
});

describe("ModifierAnnonceSchema", () => {
  it("refuse un PATCH vide", () => {
    expect(ModifierAnnonceSchema.safeParse({}).success).toBe(false);
  });
  it("accepte une modification partielle", () => {
    expect(ModifierAnnonceSchema.safeParse({ prix: 1000 }).success).toBe(true);
  });
});

describe("Paramètres d'URL", () => {
  it("plafonne limit côté serveur", () => {
    expect(PaginationQuery.parse({ limit: "999999" }).limit).toBe(LIMITE_MAX);
  });
  it("refuse page=abc et un tri hors liste blanche", () => {
    expect(PaginationQuery.safeParse({ page: "abc" }).success).toBe(false);
    expect(ListeAnnoncesQuery.safeParse({ tri: "passwordHash" }).success).toBe(false);
  });
  it.each(["abc", "1.5", "-3", "0", "99999999999"])("refuse l'id %s", (id) => {
    expect(IdParam.safeParse({ id }).success).toBe(false);
  });
});

describe("ContenuSchema", () => {
  it("refuse un contenu vide une fois les espaces retirés", () => {
    expect(ContenuSchema.safeParse({ contenu: "    " }).success).toBe(false);
  });
});
