import { defineConfig } from "vitest/config";

// Tests E2E : vrai serveur HTTP + vraie base de test, appelés via le SDK généré.
export default defineConfig({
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
