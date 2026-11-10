import { defineConfig } from "vitest/config";

// Tests unitaires : fonctions pures et schémas, sans serveur.
export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    setupFiles: ["tests/support/garde-fou.ts"],
  },
});
