// Jeu de données de test, recréé au début de chaque fichier E2E.
import argon2 from "argon2";
import { prisma } from "../../src/lib/prisma";

export const MOT_DE_PASSE = "MotDePasseTest123!";

export async function reinitialiserBase() {
  await prisma.$transaction([
    prisma.tentativeConnexion.deleteMany(),
    prisma.favori.deleteMany(),
    prisma.reponse.deleteMany(),
    prisma.question.deleteMany(),
    prisma.photo.deleteMany(),
    prisma.annonce.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  const passwordHash = await argon2.hash(MOT_DE_PASSE);
  const creer = (email: string, role: "USER" | "AGENT" | "ADMIN") =>
    prisma.user.create({ data: { email, name: email.split("@")[0]!, role, passwordHash } });

  const [admin, agentA, agentB, user] = await Promise.all([
    creer("admin@test.fr", "ADMIN"),
    creer("agent.a@test.fr", "AGENT"),
    creer("agent.b@test.fr", "AGENT"),
    creer("user@test.fr", "USER"),
  ]);

  const annonce = (auteurId: string, statutPublication: "PUBLIEE" | "BROUILLON", ville: string, prix: number) =>
    prisma.annonce.create({
      data: {
        titre: `Annonce ${ville} ${statutPublication}`,
        description: "Description de test suffisamment longue.",
        typeBien: "VENTE",
        statutPublication,
        prix,
        ville,
        dateDisponibilite: new Date("2026-12-01"),
        auteurId,
      },
    });

  const aPubliee = await annonce(agentA.id, "PUBLIEE", "Le Havre", 150_000);
  const aBrouillon = await annonce(agentA.id, "BROUILLON", "Le Havre", 160_000);
  const bPubliee = await annonce(agentB.id, "PUBLIEE", "Rouen", 200_000);
  const bBrouillon = await annonce(agentB.id, "BROUILLON", "Rouen", 210_000);

  const questionChezB = await prisma.question.create({
    data: { contenu: "Le bien est-il disponible ?", annonceId: bPubliee.id, auteurId: user.id },
  });

  return {
    comptes: { admin, agentA, agentB, user },
    annonces: { aPubliee, aBrouillon, bPubliee, bBrouillon },
    questions: { questionChezB },
  };
}

export { prisma };
