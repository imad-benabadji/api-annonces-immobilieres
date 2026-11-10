// Écrit le contrat dans openapi.json (commité) à partir du code.
// Code-first : ce fichier n'est JAMAIS édité à la main.
import { writeFileSync } from "node:fs";
import { app } from "../src/app";
import { infosOpenAPI } from "../src/openapi";

const spec = app.getOpenAPI31Document(infosOpenAPI);
writeFileSync("openapi.json", JSON.stringify(spec, null, 2) + "\n");
console.log(`✔ openapi.json : ${Object.keys(spec.paths ?? {}).length} chemins`);
