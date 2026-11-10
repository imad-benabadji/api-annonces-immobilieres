import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { app } from "../../src/app";
import { infosOpenAPI } from "../../src/openapi";

describe("Contrat OpenAPI", () => {
  it("openapi.json commité est à jour avec le code (sinon : npm run openapi:export)", () => {
    const commite = JSON.parse(readFileSync("openapi.json", "utf8"));
    const genere = JSON.parse(JSON.stringify(app.getOpenAPI31Document(infosOpenAPI)));
    expect(genere).toEqual(commite);
  });
});
