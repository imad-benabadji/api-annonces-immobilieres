import { beforeAll, describe, expect, it } from "vitest";
import { client, connecter, erreur, statut } from "../support/client";
import { MOT_DE_PASSE, prisma, reinitialiserBase } from "../support/donnees";

beforeAll(async () => {
  await reinitialiserBase();
});

describe("Inscription", () => {
  it("crée un compte USER même si le client envoie role=ADMIN", async () => {
    // Le SDK ne sérialise QUE les champs du contrat : il retirerait "role" tout seul.
    // Pour simuler l'attaquant, on remplace le corps de la requête juste avant l'envoi.
    const corps = { email: "pirate@test.fr", password: MOT_DE_PASSE, name: "Pirate", role: "ADMIN" };
    // (le SDK sérialise lui-même ce corps en JSON)
    const cree = await client().auth.inscription({ inscription: corps }, async () => ({ body: corps as never }));

    expect(cree.role).toBe("USER");
    const enBase = await prisma.user.findUniqueOrThrow({ where: { email: "pirate@test.fr" } });
    expect(enBase.role).toBe("USER");
  });

  it("répond 409 si l'email est déjà utilisé", async () => {
    const e = await erreur(
      client().auth.inscription({ inscription: { email: "user@test.fr", password: MOT_DE_PASSE, name: "Doublon" } }),
    );
    expect(e.status).toBe(409);
    expect(e.error.code).toBe("CONFLICT");
  });

  it("répond 400 avec le détail par champ si les données sont invalides", async () => {
    const e = await erreur(client().auth.inscription({ inscription: { email: "x", password: "court", name: "" } }));
    expect(e.status).toBe(400);
    expect(e.error.code).toBe("VALIDATION_FAILED");
    expect(e.error.details?.map((d) => d.field)).toEqual(expect.arrayContaining(["email", "password", "name"]));
  });

  it("ne renvoie jamais le hash du mot de passe", async () => {
    const r = await client().auth.inscriptionRaw({
      inscription: { email: "nouveau@test.fr", password: MOT_DE_PASSE, name: "Nouveau" },
    });
    expect(await r.raw.text()).not.toMatch(/passwordHash|argon2/);
  });
});

describe("Connexion", () => {
  it("renvoie un JWT Bearer", async () => {
    const r = await client().auth.connexion({ connexion: { email: "agent.a@test.fr", password: MOT_DE_PASSE } });
    expect(r.tokenType).toBe("Bearer");
    expect(r.accessToken.split(".")).toHaveLength(3);
  });

  it("même réponse pour un mauvais mot de passe et un email inconnu (pas d'énumération)", async () => {
    const mauvaisMdp = await erreur(
      client().auth.connexion({ connexion: { email: "agent.a@test.fr", password: "faux" } }),
    );
    const inconnu = await erreur(client().auth.connexion({ connexion: { email: "inconnu@test.fr", password: "faux" } }));
    expect(mauvaisMdp.status).toBe(401);
    expect(inconnu).toEqual(mauvaisMdp);
  });
});

describe("/me", () => {
  it("200 avec un jeton valide", async () => {
    const api = await connecter("agent.a@test.fr");
    expect((await api.auth.moi()).email).toBe("agent.a@test.fr");
  });

  it("401 sans jeton, ou avec un jeton falsifié", async () => {
    expect(await statut(client().auth.moiRaw())).toBe(401);
    expect(await statut(client("faux.jeton.signature").auth.moiRaw())).toBe(401);
  });
});
