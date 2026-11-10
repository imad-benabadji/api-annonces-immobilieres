import { describe, expect, it } from "vitest";
import {
  aLeRole,
  filtreModifiables,
  filtreQuestionsRepondables,
  filtreVisibles,
  type Acteur,
} from "../../src/lib/authz";

const user: Acteur = { id: "u1", role: "USER" };
const agent: Acteur = { id: "a1", role: "AGENT" };
const admin: Acteur = { id: "ad", role: "ADMIN" };

describe("aLeRole", () => {
  it("refuse un visiteur anonyme", () => {
    expect(aLeRole(null, ["USER", "AGENT", "ADMIN"])).toBe(false);
  });
  it("accepte seulement les rôles listés", () => {
    expect(aLeRole(agent, ["AGENT", "ADMIN"])).toBe(true);
    expect(aLeRole(user, ["AGENT", "ADMIN"])).toBe(false);
  });
});

describe("filtreVisibles", () => {
  it("visiteur et USER : uniquement les publiées", () => {
    expect(filtreVisibles(null)).toEqual({ statutPublication: "PUBLIEE" });
    expect(filtreVisibles(user)).toEqual({ statutPublication: "PUBLIEE" });
  });
  it("AGENT : publiées + ses propres annonces (donc ses brouillons)", () => {
    expect(filtreVisibles(agent)).toEqual({
      OR: [{ statutPublication: "PUBLIEE" }, { auteurId: "a1" }],
    });
  });
  it("ADMIN : aucun filtre", () => {
    expect(filtreVisibles(admin)).toEqual({});
  });
});

describe("filtreModifiables", () => {
  it("AGENT : restreint à ses propres annonces (anti-IDOR)", () => {
    expect(filtreModifiables(agent)).toEqual({ auteurId: "a1" });
  });
  it("le filtre d'un agent ne laisse jamais passer l'annonce d'un autre", () => {
    expect(filtreModifiables({ id: "a2", role: "AGENT" })).not.toEqual(filtreModifiables(agent));
  });
  it("ADMIN : toutes les annonces", () => {
    expect(filtreModifiables(admin)).toEqual({});
  });
});

describe("filtreQuestionsRepondables", () => {
  it("vérifie la propriété à travers la relation question → annonce", () => {
    expect(filtreQuestionsRepondables(agent)).toEqual({ annonce: { auteurId: "a1" } });
    expect(filtreQuestionsRepondables(admin)).toEqual({ annonce: {} });
  });
});
