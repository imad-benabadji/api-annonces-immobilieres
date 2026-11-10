// Chargé AVANT tout test (setupFiles) et par le globalSetup E2E.
// Bascule l'application sur la base de TEST, et refuse de démarrer sinon :
// une suite qui vide les tables ne doit JAMAIS toucher la base de dev.
import "dotenv/config";

const test = process.env.DATABASE_URL_TEST;
if (!test) {
  throw new Error("DATABASE_URL_TEST manquante : la suite de tests refuse de démarrer.");
}
if (!new URL(test).pathname.includes("test")) {
  throw new Error(`La base de test doit contenir "test" dans son nom (reçu : ${new URL(test).pathname}).`);
}
// Les processus de test héritent de l'environnement du globalSetup, déjà basculé :
// la comparaison avec la base de dev n'a de sens qu'avant la bascule.
const dejaBascule = process.env.BASE_TEST_ACTIVE === "1";
if (!dejaBascule && test === process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL_TEST est identique à DATABASE_URL : refus de vider la base de dev.");
}

// dotenv ne réécrit pas une variable déjà définie : on force ici, avant
// que src/env.ts ne soit importé par le code testé.
process.env.DATABASE_URL = test;
process.env.NODE_ENV = "test";
process.env.BASE_TEST_ACTIVE = "1";
