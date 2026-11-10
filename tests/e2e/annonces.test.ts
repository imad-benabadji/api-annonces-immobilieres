import { beforeAll, describe, expect, it } from "vitest";
import { client, connecter, erreur, statut } from "../support/client";
import { prisma, reinitialiserBase } from "../support/donnees";

let d: Awaited<ReturnType<typeof reinitialiserBase>>;
let agentA: Awaited<ReturnType<typeof connecter>>;
let agentB: Awaited<ReturnType<typeof connecter>>;
let user: Awaited<ReturnType<typeof connecter>>;
let admin: Awaited<ReturnType<typeof connecter>>;

beforeAll(async () => {
  d = await reinitialiserBase();
  [agentA, agentB, user, admin] = await Promise.all([
    connecter("agent.a@test.fr"),
    connecter("agent.b@test.fr"),
    connecter("user@test.fr"),
    connecter("admin@test.fr"),
  ]);
});

const nouvelleAnnonce = {
  titre: "Studio lumineux",
  description: "Studio refait à neuf, proche gare.",
  typeBien: "LOCATION" as const,
  prix: 650,
  ville: "Caen",
  dateDisponibilite: new Date("2026-12-15"),
};

// =====================================================================
// IDOR — le test exigé par le sujet : code HTTP ET état de la base
// =====================================================================
describe("Pas d'IDOR : agent A sur les annonces de l'agent B", () => {
  it("A ne peut PAS supprimer une annonce de B (404) et elle existe toujours", async () => {
    const id = d.annonces.bPubliee.id;
    expect(await statut(agentA.annonces.supprimerAnnonceRaw({ id }))).toBe(404);
    expect(await prisma.annonce.count({ where: { id } })).toBe(1);
  });

  it("A ne peut PAS modifier une annonce de B (404) et son prix est inchangé", async () => {
    const id = d.annonces.bPubliee.id;
    expect(await statut(agentA.annonces.modifierAnnonceRaw({ id, modifierAnnonce: { prix: 1 } }))).toBe(404);
    expect((await prisma.annonce.findUniqueOrThrow({ where: { id } })).prix).toBe(d.annonces.bPubliee.prix);
  });

  it("A ne peut PAS publier le brouillon de B (404) et il reste en brouillon", async () => {
    const id = d.annonces.bBrouillon.id;
    expect(await statut(agentA.publication.publierAnnonceRaw({ id }))).toBe(404);
    expect((await prisma.annonce.findUniqueOrThrow({ where: { id } })).statutPublication).toBe("BROUILLON");
  });

  it("l'ADMIN, lui, peut modifier l'annonce de B", async () => {
    const id = d.annonces.bPubliee.id;
    expect(await statut(admin.annonces.modifierAnnonceRaw({ id, modifierAnnonce: { surface: 80 } }))).toBe(200);
  });
});

// =====================================================================
describe("Visibilité des brouillons", () => {
  it("brouillon de B : visiteur 404, USER 404, agent A 404, agent B 200, admin 200", async () => {
    const id = d.annonces.bBrouillon.id;
    expect(await statut(client().annonces.lireAnnonceRaw({ id }))).toBe(404);
    expect(await statut(user.annonces.lireAnnonceRaw({ id }))).toBe(404);
    expect(await statut(agentA.annonces.lireAnnonceRaw({ id }))).toBe(404);
    expect(await statut(agentB.annonces.lireAnnonceRaw({ id }))).toBe(200);
    expect(await statut(admin.annonces.lireAnnonceRaw({ id }))).toBe(200);
  });

  it("la liste publique ne contient aucun brouillon", async () => {
    const page = await client().annonces.listerAnnonces({ limit: 50 });
    expect(page.data.every((a) => a.statutPublication === "PUBLIEE")).toBe(true);
    expect(page.meta.total).toBe(2);
  });

  it("/me/annonces : les annonces de l'agent, brouillons compris, et seulement les siennes", async () => {
    const page = await agentA.annonces.listerMesAnnonces();
    expect(page.data.map((a) => a.id).sort()).toEqual([d.annonces.aPubliee.id, d.annonces.aBrouillon.id].sort());
  });
});

// =====================================================================
describe("Liste : filtres, pagination, plafond", () => {
  it("filtre par ville sans tenir compte de la casse", async () => {
    const page = await client().annonces.listerAnnonces({ ville: "le havre" });
    expect(page.data.map((a) => a.id)).toEqual([d.annonces.aPubliee.id]);
  });

  it("plafonne limit à 50 côté serveur", async () => {
    expect((await client().annonces.listerAnnonces({ limit: 999_999 })).meta.limit).toBe(50);
  });

  it("pagine avec des métadonnées cohérentes", async () => {
    const page = await client().annonces.listerAnnonces({ limit: 1, page: 2 });
    expect(page.meta).toEqual({ page: 2, limit: 1, total: 2, pages: 2 });
    expect(page.data).toHaveLength(1);
  });

  it("trie par prix décroissant", async () => {
    const prix = (await client().annonces.listerAnnonces({ tri: "-prix" })).data.map((a) => a.prix);
    expect(prix).toEqual([...prix].sort((a, b) => b - a));
  });

  it("n'expose ni email ni hash des auteurs", async () => {
    const r = await client().annonces.listerAnnoncesRaw({ limit: 50 });
    expect(await r.raw.text()).not.toMatch(/passwordHash|@test\.fr/);
  });
});

// =====================================================================
describe("Rôles et validation", () => {
  it("anonyme → 401, USER → 403 pour créer une annonce", async () => {
    expect(await statut(client().annonces.creerAnnonceRaw({ creerAnnonce: nouvelleAnnonce }))).toBe(401);
    expect(await statut(user.annonces.creerAnnonceRaw({ creerAnnonce: nouvelleAnnonce }))).toBe(403);
  });

  it("prix négatif → 400 avec le champ en cause, rien en base", async () => {
    const avant = await prisma.annonce.count();
    const e = await erreur(agentA.annonces.creerAnnonce({ creerAnnonce: { ...nouvelleAnnonce, prix: -10 } }));
    expect(e.status).toBe(400);
    expect(e.error.details?.[0]?.field).toBe("prix");
    expect(await prisma.annonce.count()).toBe(avant);
  });

  it("annonce inexistante → 404", async () => {
    expect(await statut(client().annonces.lireAnnonceRaw({ id: 999_999 }))).toBe(404);
  });
});

// =====================================================================
describe("Cycle de vie complet d'une annonce (agent propriétaire)", () => {
  it("créer (brouillon) → modifier → publier → dépublier → supprimer", async () => {
    const creee = await agentA.annonces.creerAnnonce({
      creerAnnonce: { ...nouvelleAnnonce, photos: [{ url: "https://picsum.photos/seed/t/640/480", alt: "Séjour" }] },
    });
    expect(creee.statutPublication).toBe("BROUILLON");
    expect(creee.auteur.id).toBe(d.comptes.agentA.id);
    expect(creee.photos).toHaveLength(1);

    const modifiee = await agentA.annonces.modifierAnnonce({ id: creee.id, modifierAnnonce: { prix: 700 } });
    expect(modifiee.prix).toBe(700);

    expect((await agentA.publication.publierAnnonce({ id: creee.id })).statutPublication).toBe("PUBLIEE");
    expect((await agentA.publication.publierAnnonce({ id: creee.id })).statutPublication).toBe("PUBLIEE"); // idempotent
    expect((await agentA.publication.depublierAnnonce({ id: creee.id })).statutPublication).toBe("BROUILLON");

    expect(await statut(agentA.annonces.supprimerAnnonceRaw({ id: creee.id }))).toBe(204);
    expect(await prisma.annonce.count({ where: { id: creee.id } })).toBe(0);
    expect(await statut(agentA.annonces.supprimerAnnonceRaw({ id: creee.id }))).toBe(404);
  });
});
