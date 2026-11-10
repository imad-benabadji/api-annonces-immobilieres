import argon2 from "argon2";
import { prisma } from "../src/lib/prisma";
import type { Annonce } from "../src/generated/prisma/client";

const password = process.env.SEED_PASSWORD;
if (!password) throw new Error("SEED_PASSWORD manquant dans .env");

// NB_ANNONCES=30 npm run db:seed → utile plus tard pour mesurer le N+1
const NB_ANNONCES = Number(process.env.NB_ANNONCES ?? 12);

const VILLES = ["Le Havre", "Rouen", "Caen", "Étretat", "Honfleur", "Fécamp"];
const JOUR = 24 * 60 * 60 * 1000;

async function main() {
  // Enfants avant parents (les Cascade le feraient, mais on reste explicite)
  await prisma.$transaction([
    prisma.favori.deleteMany(),
    prisma.reponse.deleteMany(),
    prisma.question.deleteMany(),
    prisma.photo.deleteMany(),
    prisma.annonce.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  // argon2 est volontairement lent : on hache une fois, tous les comptes
  // de test partagent le même mot de passe.
  const passwordHash = await argon2.hash(password!);

  const creer = (email: string, name: string, role: "USER" | "AGENT" | "ADMIN") =>
    prisma.user.create({ data: { email, name, role, passwordHash } });

  const admin = await creer("admin@immo.fr", "Admin", "ADMIN");
  const agentA = await creer("agent.a@immo.fr", "Agent A", "AGENT");
  const agentB = await creer("agent.b@immo.fr", "Agent B", "AGENT");
  const user1 = await creer("user.1@immo.fr", "Utilisateur 1", "USER");
  const user2 = await creer("user.2@immo.fr", "Utilisateur 2", "USER");

  const annonces: Annonce[] = [];
    for (let i = 0; i < NB_ANNONCES; i++) {
    const auteur = i % 2 === 0 ? agentA : agentB; // alternance A / B
    const location = i % 3 === 0;
    const brouillon = i % 3 === 2;                 // i = 2 (A), 5 (B), 8 (A), 11 (B)…
    const ville = VILLES[i % VILLES.length]!;

    annonces.push(
      await prisma.annonce.create({
        data: {
          titre: `${location ? "Appartement à louer" : "Maison à vendre"} — ${ville} #${i + 1}`,
          description: `Bien n°${i + 1} situé à ${ville}, proche commerces et transports.`,
          typeBien: location ? "LOCATION" : "VENTE",
          statutPublication: brouillon ? "BROUILLON" : "PUBLIEE",
          prix: location ? 500 + i * 50 : 120_000 + i * 15_000,
          ville,
          surface: 30 + i * 5,
          dateDisponibilite: new Date(Date.now() + i * 7 * JOUR),
          auteurId: auteur.id,
          photos: {
            create: [0, 1].map((j) => ({
              url: `https://picsum.photos/seed/immo-${i}-${j}/640/480`,
              alt: `Photo ${j + 1} du bien n°${i + 1} à ${ville}`,
              ordre: j,
            })),
          },
        },
      }),
    );
  }

  const publieeDe = (agentId: string) =>
    annonces.find((a) => a.auteurId === agentId && a.statutPublication === "PUBLIEE")!;
  const annonceA = publieeDe(agentA.id);
  const annonceB = publieeDe(agentB.id);

  // Une question avec réponse (chez A), une sans réponse (chez B)
  const q1 = await prisma.question.create({
    data: { contenu: "Le bien est-il toujours disponible ?", annonceId: annonceA.id, auteurId: user1.id },
  });
  await prisma.reponse.create({
    data: { contenu: "Oui, visites possibles le samedi.", questionId: q1.id, auteurId: agentA.id },
  });
  await prisma.question.create({
    data: { contenu: "Les charges sont-elles comprises ?", annonceId: annonceB.id, auteurId: user2.id },
  });

  await prisma.favori.create({ data: { userId: user1.id, annonceId: annonceB.id } });

  const nbBrouillons = annonces.filter((a) => a.statutPublication === "BROUILLON").length;
  console.log(`✔ 5 comptes (admin ${admin.email}, 2 agents, 2 users) — mot de passe : SEED_PASSWORD`);
  console.log(`✔ ${annonces.length} annonces dont ${nbBrouillons} brouillons, réparties entre A et B`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
