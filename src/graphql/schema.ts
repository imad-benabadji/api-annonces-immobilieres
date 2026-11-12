// Le schéma GraphQL : c'est le CONTRAT de /graphql (l'équivalent d'openapi.json).
// Les erreurs MÉTIER (validation) font partie des types de retour (payloads) ;
// les erreurs d'accès (non connecté, interdit, introuvable) sont des erreurs GraphQL
// avec un code dans `extensions.code`.
export const typeDefs = /* GraphQL */ `
  enum Role {
    USER
    AGENT
    ADMIN
  }
  enum TypeBien {
    VENTE
    LOCATION
  }
  enum StatutPublication {
    BROUILLON
    PUBLIEE
  }
  enum StatutBien {
    DISPONIBLE
    LOUE
    VENDU
  }

  "Auteur tel qu'il est exposé publiquement : ni email, ni hash"
  type Auteur {
    id: ID!
    name: String!
  }

  "L'utilisateur connecté"
  type Moi {
    id: ID!
    email: String!
    name: String!
    role: Role!
  }

  type Photo {
    id: ID!
    url: String!
    alt: String!
    ordre: Int!
  }

  type Reponse {
    id: ID!
    contenu: String!
    createdAt: String!
    auteur: Auteur!
  }

  type Question {
    id: ID!
    contenu: String!
    createdAt: String!
    auteur: Auteur!
    reponse: Reponse
  }

  type Annonce {
    id: ID!
    titre: String!
    description: String!
    typeBien: TypeBien!
    statutPublication: StatutPublication!
    statutBien: StatutBien!
    prix: Int!
    ville: String!
    surface: Int
    dateDisponibilite: String!
    createdAt: String!
    updatedAt: String!
    auteur: Auteur!
    photos: [Photo!]!
    questions: [Question!]!
  }

  type AnnoncePage {
    data: [Annonce!]!
    page: Int!
    limit: Int!
    total: Int!
    pages: Int!
  }

  input FiltresAnnonces {
    ville: String
    type: TypeBien
    prixMax: Int
  }

  type Query {
    "Annonces PUBLIÉES, paginées (limit plafonné à 50 côté serveur)"
    annonces(page: Int = 1, limit: Int = 20, filtres: FiltresAnnonces): AnnoncePage!
    "Détail : un brouillon n'est visible que de son auteur et des admins. null si introuvable."
    annonce(id: ID!): Annonce
    "Profil de l'utilisateur connecté (null si anonyme)"
    moi: Moi
  }

  input PhotoInput {
    url: String!
    alt: String!
  }

  input CreerAnnonceInput {
    titre: String!
    description: String!
    typeBien: TypeBien!
    prix: Int!
    ville: String!
    surface: Int
    "Format AAAA-MM-JJ"
    dateDisponibilite: String!
    statutBien: StatutBien
    photos: [PhotoInput!]
  }

  input ModifierAnnonceInput {
    titre: String
    description: String
    typeBien: TypeBien
    prix: Int
    ville: String
    surface: Int
    dateDisponibilite: String
    statutBien: StatutBien
    photos: [PhotoInput!]
  }

  "Erreur de validation sur un champ : fait partie de la réponse, pas une erreur technique"
  type FieldError {
    field: String!
    message: String!
  }

  type AnnoncePayload {
    annonce: Annonce
    errors: [FieldError!]!
  }

  type SuppressionPayload {
    id: ID
    errors: [FieldError!]!
  }

  type QuestionPayload {
    question: Question
    errors: [FieldError!]!
  }

  type ReponsePayload {
    reponse: Reponse
    errors: [FieldError!]!
  }

  type Mutation {
    creerAnnonce(input: CreerAnnonceInput!): AnnoncePayload!
    modifierAnnonce(id: ID!, input: ModifierAnnonceInput!): AnnoncePayload!
    supprimerAnnonce(id: ID!): SuppressionPayload!
    publierAnnonce(id: ID!): AnnoncePayload!
    depublierAnnonce(id: ID!): AnnoncePayload!
    poserQuestion(annonceId: ID!, contenu: String!): QuestionPayload!
    repondreQuestion(questionId: ID!, contenu: String!): ReponsePayload!
  }
`;
