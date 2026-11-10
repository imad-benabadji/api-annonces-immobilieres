import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/lib/erreurs";
import { signerJeton, verifierJeton } from "../../src/lib/jwt";

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("JWT", () => {
  it("un jeton signé se vérifie et rend l'identité", async () => {
    const jeton = await signerJeton({ id: "u1", role: "AGENT" });
    await expect(verifierJeton(jeton)).resolves.toEqual({ id: "u1", role: "AGENT" });
  });

  it("refuse un jeton dont la charge utile a été modifiée (USER → ADMIN)", async () => {
    const [entete, , signature] = (await signerJeton({ id: "u1", role: "USER" })).split(".");
    const falsifie = [entete, b64({ sub: "u1", role: "ADMIN", iat: 0, exp: 9_999_999_999 }), signature].join(".");
    await expect(verifierJeton(falsifie)).rejects.toBeInstanceOf(ApiError);
  });

  it('refuse un jeton "alg: none" sans signature', async () => {
    const jeton = [b64({ alg: "none", typ: "JWT" }), b64({ sub: "u1", role: "ADMIN", iat: 0, exp: 9_999_999_999 }), ""].join(".");
    await expect(verifierJeton(jeton)).rejects.toBeInstanceOf(ApiError);
  });
});
