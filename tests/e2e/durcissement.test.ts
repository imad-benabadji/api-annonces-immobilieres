import { beforeAll, describe, expect, it } from "vitest";
import { ResponseError } from "../../sdk";
import { client, connecter, statut } from "../support/client";
import { MOT_DE_PASSE, prisma, reinitialiserBase } from "../support/donnees";

let d: Awaited<ReturnType<typeof reinitialiserBase>>;

beforeAll(async () => {
  d = await reinitialiserBase();
});

// =====================================================================
describe("Cache HTTP", () => {
  it("liste publique : Cache-Control public + ETag", async () => {
    const r = await client().annonces.listerAnnoncesRaw({});
    expect(r.raw.headers.get("cache-control")).toBe("public, max-age=60");
    expect(r.raw.headers.get("etag")).toMatch(/^"[0-9a-f]+"$/);
  });

  it("If-None-Match avec le même ETag → 304 sans corps", async () => {
    const etag = (await client().annonces.listerAnnoncesRaw({})).raw.headers.get("etag")!;
    const avecEtag = client().annonces.listerAnnoncesRaw({}, { headers: { "If-None-Match": etag } });
    expect(await statut(avecEtag)).toBe(304);
  });

  it("l'ETag change quand les données changent → 200 à nouveau", async () => {
    const etag = (await client().annonces.listerAnnoncesRaw({})).raw.headers.get("etag")!;
    await prisma.annonce.update({ where: { id: d.annonces.aPubliee.id }, data: { prix: 149_000 } });
    const r = await client().annonces.listerAnnoncesRaw({}, { headers: { "If-None-Match": etag } });
    expect(r.raw.status).toBe(200);
    expect(r.raw.headers.get("etag")).not.toBe(etag);
  });

  it("détail : public pour un visiteur, private pour un connecté, avec Vary: Authorization", async () => {
    const id = d.annonces.aPubliee.id;
    const anonyme = await client().annonces.lireAnnonceRaw({ id });
    const connecte = await (await connecter("agent.a@test.fr")).annonces.lireAnnonceRaw({ id });
    expect(anonyme.raw.headers.get("cache-control")).toBe("public, max-age=60");
    expect(connecte.raw.headers.get("cache-control")).toBe("private, no-cache");
    expect(connecte.raw.headers.get("vary")).toMatch(/Authorization/);
  });

  it("/me : private ; connexion et erreurs : no-store", async () => {
    const api = await connecter("user@test.fr");
    expect((await api.auth.moiRaw()).raw.headers.get("cache-control")).toBe("private, no-cache");
    const login = await client().auth.connexionRaw({ connexion: { email: "user@test.fr", password: MOT_DE_PASSE } });
    expect(login.raw.headers.get("cache-control")).toBe("no-store");
  });
});

// =====================================================================
describe("Limitation de débit sur /auth/login", () => {
  it("les connexions réussies ne consomment pas de quota", async () => {
    for (let i = 0; i < 12; i++) {
      await client().auth.connexion({ connexion: { email: "agent.b@test.fr", password: MOT_DE_PASSE } });
    }
  });

  it("au-delà de 10 échecs → 429 avec Retry-After, même avec le bon mot de passe", async () => {
    const essai = (password: string) =>
      client().auth.connexionRaw({ connexion: { email: "user@test.fr", password } });

    for (let i = 0; i < 10; i++) expect(await statut(essai("mauvais"))).toBe(401);

    const refus = await essai("mauvais").catch((e: unknown) => e);
    expect(refus).toBeInstanceOf(ResponseError);
    const { response } = refus as ResponseError;
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("900");
    expect((await response.json()).error.code).toBe("TOO_MANY_REQUESTS");
    expect(await statut(essai(MOT_DE_PASSE))).toBe(429); // bloqué, même avec le bon
  });

  it("le compteur est en base (pas en mémoire)", async () => {
    expect(await prisma.tentativeConnexion.count({ where: { cle: "email:user@test.fr" } })).toBe(10);
  });
});
