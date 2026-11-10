// En-tête du contrat, partagé par /openapi.json et par le script d'export
export const infosOpenAPI = {
  openapi: "3.1.0",
  info: {
    title: "ImmoService API",
    version: "1.0.0",
    description: "API d'annonces immobilières — M2 IWOCS, projet n°2",
    license: { name: "Usage pédagogique", identifier: "UNLICENSED" },
  },
  servers: [{ url: "http://localhost:3000", description: "Développement local" }],
};
