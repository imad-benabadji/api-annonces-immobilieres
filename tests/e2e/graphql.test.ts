import { PrismaPg } from "@prisma/adapter-pg";
import { beforeAll, describe, expect, inject, it } from "vitest";
import { PrismaClient } from "../../src/generated/prisma/client";
import { creerYoga } from "../../src/graphql";
import { client } from "../support/client";
import { MOT_DE_PASSE, prisma, reinitialiserBase } from "../support/donnees";

let d: Awaited<ReturnType<typeof reinitialiserBase>>;
const jetons: Record<string, string> = {};

// Appel HTTP réel de /graphql (le SDK OpenAPI ne couvre que REST)
async function gql(query: string, jeton?: string) {
  const r = await fetch(`${inject("baseUrl")}/graphql`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify({ query }),
  });
  return (await r.json()) as { data?: any; errors?: { message: string; extensions?: { code?: string } }[] };
}
const code = (r: Awaited<ReturnType<typeof gql>>) => r.errors?.[0]?.extensions?.code;

beforeAll(async () => {
  d = await reinitialiserBase();
  for (const email of ["agent.a@test.fr", "agent.b@test.fr", "user@test.fr"]) {
    jetons[email] = (await client().auth.connexion({ connexion: { email, password: MOT_DE_PASSE } })).accessToken;
  }
});

// =====================================================================
describe("GraphQL — lecture et visibilité", () => {
  it("liste paginée des annonces publiées, avec leur auteur", async () => {
    const r = await gql("{ annonces(limit: 50) { total data { statutPublication auteur { name } } } }");
    expect(r.data.annonces.total).toBe(2);
    expect(r.data.annonces.data.every((a: any) => a.statutPublication === "PUBLIEE")).toBe(true);
  });

  it("plafond de pagination : limit 999999 → 50", async () => {
    const r = await gql("{ annonces(limit: 999999) { limit } }");
    expect(r.data.annonces.limit).toBe(50);
  });

  it("brouillon de B : null pour A, visible pour B", async () => {
    const q = `{ annonce(id: "${d.annonces.bBrouillon.id}") { titre } }`;
    expect((await gql(q, jetons["agent.a@test.fr"])).data.annonce).toBeNull();
    expect((await gql(q, jetons["agent.b@test.fr"])).data.annonce).not.toBeNull();
  });

  it("le type Auteur n'expose pas l'email (le schéma le refuse)", async () => {
    const r = await gql("{ annonces { data { auteur { email } } } }");
    expect(r.errors?.[0]?.message).toMatch(/Cannot query field "email"/);
  });

  it("jeton falsifié → UNAUTHENTICATED", async () => {
    expect(code(await gql("{ moi { email } }", "faux.jeton.x"))).toBe("UNAUTHENTICATED");
  });
});

// =====================================================================
describe("GraphQL — autorisation dans CHAQUE resolver", () => {
  const creer = `mutation { creerAnnonce(input: { titre: "Studio GraphQL", description: "Créé via GraphQL pour les tests",
    typeBien: VENTE, prix: 90000, ville: "Caen", dateDisponibilite: "2026-12-01" }) { annonce { id statutPublication } errors { field } } }`;

  it("anonyme → UNAUTHENTICATED, USER → FORBIDDEN", async () => {
    expect(code(await gql(creer))).toBe("UNAUTHENTICATED");
    expect(code(await gql(creer, jetons["user@test.fr"]))).toBe("FORBIDDEN");
  });

  it("IDOR : A ne peut PAS supprimer l'annonce de B (NOT_FOUND) et elle existe toujours", async () => {
    const id = d.annonces.bPubliee.id;
    const r = await gql(`mutation { supprimerAnnonce(id: "${id}") { id } }`, jetons["agent.a@test.fr"]);
    expect(code(r)).toBe("NOT_FOUND");
    expect(await prisma.annonce.count({ where: { id } })).toBe(1);
  });

  it("IDOR : A ne peut PAS répondre à une question posée chez B", async () => {
    const id = d.questions.questionChezB.id;
    const r = await gql(`mutation { repondreQuestion(questionId: "${id}", contenu: "Je réponds chez B") { reponse { id } } }`,
      jetons["agent.a@test.fr"]);
    expect(code(r)).toBe("NOT_FOUND");
    expect(await prisma.reponse.count({ where: { questionId: id } })).toBe(0);
  });

  it("agent : création → toujours en brouillon", async () => {
    const r = await gql(creer, jetons["agent.a@test.fr"]);
    expect(r.data.creerAnnonce.errors).toEqual([]);
    expect(r.data.creerAnnonce.annonce.statutPublication).toBe("BROUILLON");
  });
});

// =====================================================================
describe("GraphQL — erreurs de validation dans le type de retour", () => {
  it("prix négatif et date invalide → errors[] dans le payload, pas d'erreur GraphQL, rien en base", async () => {
    const avant = await prisma.annonce.count();
    const r = await gql(`mutation { creerAnnonce(input: { titre: "Titre ok", description: "Description correcte",
      typeBien: VENTE, prix: -5, ville: "Caen", dateDisponibilite: "01/12/2026" }) { annonce { id } errors { field message } } }`,
      jetons["agent.a@test.fr"]);
    expect(r.errors).toBeUndefined();
    expect(r.data.creerAnnonce.annonce).toBeNull();
    expect(r.data.creerAnnonce.errors.map((e: any) => e.field).sort()).toEqual(["dateDisponibilite", "prix"]);
    expect(await prisma.annonce.count()).toBe(avant);
  });

  it("deuxième réponse à une même question → erreur métier dans le payload", async () => {
    const id = d.questions.questionChezB.id;
    const repondre = `mutation { repondreQuestion(questionId: "${id}", contenu: "Oui, toujours dispo") { reponse { id } errors { message } } }`;
    expect((await gql(repondre, jetons["agent.b@test.fr"])).data.repondreQuestion.errors).toEqual([]);
    const r = await gql(repondre, jetons["agent.b@test.fr"]);
    expect(r.data.repondreQuestion.reponse).toBeNull();
    expect(r.data.repondreQuestion.errors[0].message).toMatch(/déjà une réponse/);
  });
});

// =====================================================================
// N+1 : on exécute GraphQL en mémoire avec un client Prisma qui COMPTE les requêtes SQL
describe("GraphQL — pas de N+1 grâce à DataLoader", () => {
  const REQUETE = `{ annonces(limit: LIMIT) { data { titre auteur { name } photos { url }
    questions { contenu auteur { name } reponse { contenu auteur { name } } } } } }`;

  async function compterRequetesSQL(limit: number) {
    let n = 0;
    const compteur = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
      log: [{ emit: "event", level: "query" }],
    });
    compteur.$on("query", () => n++);
    const yoga = creerYoga(compteur as unknown as PrismaClient);
    const r = await yoga.fetch(new Request("http://test/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: REQUETE.replace("LIMIT", String(limit)) }),
    }));
    const corps = (await r.json()) as { data: { annonces: { data: unknown[] } } };
    await compteur.$disconnect();
    return { requetes: n, annonces: corps.data.annonces.data.length };
  }

  beforeAll(async () => {
    // 8 annonces publiées, chacune avec auteur, photo, question ET réponse
    for (let i = 0; i < 8; i++) {
      const agent = i % 2 ? d.comptes.agentA : d.comptes.agentB;
      const a = await prisma.annonce.create({
        data: {
          titre: `N+1 ${i}`, description: "Annonce pour mesurer le N+1", typeBien: "VENTE",
          statutPublication: "PUBLIEE", prix: 100_000 + i, ville: "Fécamp",
          dateDisponibilite: new Date("2026-12-01"), auteurId: agent.id,
          photos: { create: [{ url: `https://picsum.photos/seed/n${i}/640/480`, alt: "Photo" }] },
        },
      });
      const q = await prisma.question.create({ data: { contenu: "Question ?", annonceId: a.id, auteurId: d.comptes.user.id } });
      await prisma.reponse.create({ data: { contenu: "Réponse.", questionId: q.id, auteurId: agent.id } });
    }
  });

  it("le nombre de requêtes SQL est le même pour 2 et pour 8 annonces", async () => {
    const deux = await compterRequetesSQL(2);
    const huit = await compterRequetesSQL(8);
    expect(deux.annonces).toBe(2);
    expect(huit.annonces).toBe(8);
    expect(deux.requetes).toBeGreaterThan(0); // le compteur fonctionne
    expect(huit.requetes).toBe(deux.requetes); // constant : pas de N+1
  });

  it("garde-fou de profondeur : une requête plus profonde que la limite est refusée", async () => {
    const yoga = creerYoga(prisma, 3);
    const r = await yoga.fetch(new Request("http://test/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "{ annonces { data { auteur { name } } } }" }),
    }));
    const corps = (await r.json()) as { errors?: { message: string }[] };
    expect(corps.errors?.[0]?.message).toMatch(/depth/i);
  });
});
