import { beforeAll, describe, expect, it } from "vitest";
import { client, connecter, erreur, statut } from "../support/client";
import { prisma, reinitialiserBase } from "../support/donnees";

let d: Awaited<ReturnType<typeof reinitialiserBase>>;
let agentA: Awaited<ReturnType<typeof connecter>>;
let agentB: Awaited<ReturnType<typeof connecter>>;
let user: Awaited<ReturnType<typeof connecter>>;

beforeAll(async () => {
  d = await reinitialiserBase();
  [agentA, agentB, user] = await Promise.all([
    connecter("agent.a@test.fr"),
    connecter("agent.b@test.fr"),
    connecter("user@test.fr"),
  ]);
});

const contenu = (texte: string) => ({ contenu: { contenu: texte } });

describe("Questions", () => {
  it("un utilisateur connecté pose une question sur une annonce publiée", async () => {
    const q = await user.questions.poserQuestion({ id: d.annonces.aPubliee.id, ...contenu("Y a-t-il un parking ?") });
    expect(q.auteur.id).toBe(d.comptes.user.id);
    expect(q.reponse).toBeNull();
  });

  it("anonyme → 401 ; question sur un brouillon → 404", async () => {
    expect(await statut(client().questions.poserQuestionRaw({ id: d.annonces.aPubliee.id, ...contenu("Bonjour ?") }))).toBe(401);
    expect(await statut(user.questions.poserQuestionRaw({ id: d.annonces.bBrouillon.id, ...contenu("Bonjour ?") }))).toBe(404);
  });

  it("les questions d'un brouillon ne sont pas lisibles par un visiteur", async () => {
    expect(await statut(client().questions.listerQuestionsRaw({ id: d.annonces.bBrouillon.id }))).toBe(404);
  });
});

describe("Réponses", () => {
  it("agent A ne peut PAS répondre à une question posée chez B (404), rien en base", async () => {
    const id = d.questions.questionChezB.id;
    expect(await statut(agentA.questions.repondreQuestionRaw({ id, ...contenu("Je réponds chez B") }))).toBe(404);
    expect(await prisma.reponse.count({ where: { questionId: id } })).toBe(0);
  });

  it("un USER ne peut pas répondre (403)", async () => {
    const id = d.questions.questionChezB.id;
    expect(await statut(user.questions.repondreQuestionRaw({ id, ...contenu("Moi aussi") }))).toBe(403);
  });

  it("B répond chez lui (201), puis une 2e réponse est refusée (409)", async () => {
    const id = d.questions.questionChezB.id;
    const r = await agentB.questions.repondreQuestion({ id, ...contenu("Oui, visites le samedi.") });
    expect(r.auteur.id).toBe(d.comptes.agentB.id);

    const e = await erreur(agentB.questions.repondreQuestion({ id, ...contenu("Encore") }));
    expect(e.status).toBe(409);
    expect(await prisma.reponse.count({ where: { questionId: id } })).toBe(1);
  });

  it("la réponse apparaît dans la liste publique des questions", async () => {
    const page = await client().questions.listerQuestions({ id: d.annonces.bPubliee.id });
    expect(page.data[0]?.reponse?.contenu).toBe("Oui, visites le samedi.");
  });
});
