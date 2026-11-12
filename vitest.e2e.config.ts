import { defineConfig } from "vitest/config";

// Tests E2E : vrai serveur HTTP + vraie base de test, appelés via le SDK généré.
export default defineConfig({
  // "graphql" est publié en double (ESM index.mjs + CommonJS index.js). Vitest
  // chargeait l'un pour notre code et Yoga l'autre : deux classes GraphQLError
  // différentes, et Yoga masquait nos erreurs en INTERNAL_SERVER_ERROR.
  // On force la même version partout.
  resolve: { alias: [{ find: /^graphql$/, replacement: "graphql/index.js" }] },
  test: {
    include: ["tests/e2e/**/*.test.ts"],
    setupFiles: ["tests/support/garde-fou.ts"],
    globalSetup: ["tests/support/serveur.ts"],
    // Une seule base partagée : les fichiers s'exécutent l'un après l'autre
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
