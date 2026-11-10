// globalSetup E2E : migre la base de test puis démarre le VRAI serveur HTTP
// sur un port libre. Les tests l'appellent via le SDK, comme un client externe.
import "./garde-fou";
import { execSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    baseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  // Applique les migrations versionnées sur la base de test
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: process.env });

  // Import APRÈS le garde-fou : l'app se connecte à la base de test
  const { serve } = await import("@hono/node-server");
  const { app } = await import("../../src/app");

  const serveur = serve({ fetch: app.fetch, port: 0 }); // 0 = port libre
  await new Promise<void>((ok) => serveur.once("listening", () => ok()));
  const { port } = serveur.address() as AddressInfo;
  project.provide("baseUrl", `http://localhost:${port}`);

  return async () => {
    await new Promise<void>((ok) => serveur.close(() => ok()));
  };
}
