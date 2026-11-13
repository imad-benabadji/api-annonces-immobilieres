# ImmoService — API d'annonces immobilières

Projet n°2 — M2 IWOCS, Web Services · Binôme : **Imed Benabadji**, **Mohamed Riad Beaizia**

API **sans interface**, consommée par des clients que nous ne contrôlons pas :
REST documentée en OpenAPI 3.1, GraphQL, authentification JWT sans session.

---

## Prérequis

| Outil | Version | Pourquoi |
|---|---|---|
| Node.js | 22+ | exécution, scripts |
| Docker + Docker Compose | récent | PostgreSQL 17 |
| Java | 11+ | génération du SDK par `openapi-generator-cli` (lancée au `npm ci`) |

## Démarrage depuis zéro

```bash
git clone <url-du-dépôt> immoservice && cd immoservice

# 1. Configuration — à faire AVANT npm ci
cp .env.example .env
#   Dans .env, renseigner :
#   - POSTGRES_PASSWORD, et le MÊME mot de passe dans DATABASE_URL et DATABASE_URL_TEST
#   - JWT_SECRET        → openssl rand -base64 32
#   - SEED_PASSWORD     → mot de passe des comptes de test (ex. MotDePasse123!)

# 2. Base de données (crée aussi la base de test immoservice_test)
docker compose up -d

# 3. Dépendances (le postinstall génère le client Prisma ET le SDK)
npm ci

# 4. Schéma et données
npx prisma migrate deploy
npm run db:seed

# 5. Lancer
npm run dev
```

- API REST : http://localhost:3000 — **Swagger UI : http://localhost:3000/docs**
- Contrat : http://localhost:3000/openapi.json (aussi commité : `openapi.json`)
- GraphQL : http://localhost:3000/graphql (GraphiQL dans le navigateur)

> PostgreSQL écoute sur le port **5433** (et non 5432) pour ne pas entrer en conflit
> avec une autre instance locale. Modifiable via `POSTGRES_PORT` dans `.env`.
>
> Si la base de test n'existe pas (volume Docker créé avant le script d'init) :
> `docker compose down -v && docker compose up -d`, puis reprendre à l'étape 4.

## Comptes de test

Tous les comptes du seed ont pour mot de passe la valeur de `SEED_PASSWORD`.

| Email | Rôle | Pour tester |
|---|---|---|
| `admin@immo.fr` | ADMIN | voit et modifie tout |
| `agent.a@immo.fr` | AGENT | ses annonces (publiées + brouillons) |
| `agent.b@immo.fr` | AGENT | **IDOR** : agent A ne doit pas toucher ses annonces |
| `user.1@immo.fr`, `user.2@immo.fr` | USER | poser des questions |

```bash
curl -s -X POST localhost:3000/auth/login -H 'content-type: application/json' \
  -d '{"email":"agent.a@immo.fr","password":"<SEED_PASSWORD>"}'
# → { "accessToken": "eyJ…", "tokenType": "Bearer", "expiresIn": 3600 }
```

Dans Swagger UI : bouton **Authorize**, coller le jeton seul (sans `Bearer`).

## Scripts

| Script | Rôle |
|---|---|
| `npm run dev` | serveur avec rechargement |
| `npm run build` | vérification TypeScript `strict` (aucune erreur attendue) |
| `npm start` | serveur sans rechargement |
| `npm test` | tests unitaires (politique d'autorisation, schémas Zod, JWT, contrat à jour) |
| `npm run test:e2e` | tests E2E : vrai serveur HTTP + base de test, **via le SDK généré** |
| `npm run db:migrate` | nouvelle migration (`prisma migrate dev`) |
| `npm run db:seed` | réinitialise les données de démonstration |
| `npm run openapi:export` | régénère `openapi.json` depuis le code |
| `npm run sdk:generate` | régénère le SDK `sdk/` depuis `openapi.json` |
| `npm run sdk:check` | vérifie que le SDK généré compile en `strict` |

Les tests E2E **refusent de démarrer** si `DATABASE_URL_TEST` est absente, identique à
`DATABASE_URL`, ou si le nom de la base ne contient pas « test ».
`npm run test:e2e` régénère d'abord le contrat puis le SDK (`pretest:e2e`).

Démonstration du N+1 GraphQL : `LOG_SQL=1 npm run dev` affiche chaque requête SQL.

## Choix techniques

**Framework : Hono + `@hono/zod-openapi`.** Léger, TypeScript natif, standard Web
(`Request`/`Response`). Surtout, un **même schéma Zod** sert à la validation, aux types
TypeScript et à la génération de la spec : la documentation ne peut pas diverger du code
qui valide réellement les requêtes. NestJS a été écarté (courbe d'apprentissage des
modules / décorateurs / injection trop coûteuse pour la durée du projet).

**OpenAPI : code-first.** `openapi.json` est **exporté** depuis le code
(`npm run openapi:export`), jamais écrit à la main ; il est commité pour être lisible sans
lancer le serveur et pour que chaque merge request montre l'impact sur le contrat.
Un test unitaire échoue si le fichier commité n'est plus à jour. La spec est validée par
Redocly (`npx @redocly/cli lint openapi.json`).

**SDK : `openapi-generator-cli` (`typescript-fetch`), version épinglée dans
`openapitools.json`.** Les tests E2E l'utilisent : si le contrat dérive du code, ils ne
compilent plus ou échouent.

**Authentification : JWT HS256 sans session.** Algorithme imposé à la vérification,
expiration 1 h, mots de passe hachés avec argon2. Voir `SECURITY.md`.

**Autorisation : fonctions pures** (`src/lib/authz.ts`), sans dépendance au framework,
appliquées **dans le `where`** des requêtes Prisma (anti-IDOR), réutilisées telles quelles
par les resolvers GraphQL.

**GraphQL : GraphQL Yoga**, schéma SDL (`src/graphql/schema.ts`). Erreurs de validation
dans le type de retour (`errors: [FieldError!]!`), DataLoader par requête sur toutes les
relations, profondeur maximale 6.

## Organisation

```
src/
├── app.ts              application : middlewares, routes, erreurs (format unique)
├── server.ts           démarrage HTTP
├── env.ts              variables d'environnement validées au démarrage
├── openapi.ts          en-tête du contrat
├── lib/                authz (pure), jwt, erreurs, prisma, limitation de débit, cache
├── middlewares/        authentification, rôles
├── schemas/            schémas Zod = validation + types + OpenAPI
├── routes/             REST : santé, auth, annonces, questions
└── graphql/            schéma, resolvers, contexte et DataLoaders
prisma/                 schéma, migrations versionnées, seed
tests/unit/             fonctions pures et schémas
tests/e2e/              REST via SDK + GraphQL, base de test
```

## Points d'entrée REST

| Méthode | Route | Accès |
|---|---|---|
| POST | `/auth/register` | public — rôle toujours USER |
| POST | `/auth/login` | public — 429 après 10 échecs / 15 min |
| GET | `/me` | connecté |
| GET | `/annonces` | public — publiées, filtres `ville`, `type`, `prixMax`, `tri`, pagination |
| GET | `/annonces/{id}` | public — brouillon visible de son auteur et des admins |
| GET | `/me/annonces` | AGENT, ADMIN — ses annonces, brouillons compris |
| POST | `/annonces` | AGENT, ADMIN — créée en brouillon |
| PATCH / DELETE | `/annonces/{id}` | propriétaire, ADMIN |
| PUT / DELETE | `/annonces/{id}/publication` | propriétaire, ADMIN — publier / dépublier |
| GET / POST | `/annonces/{id}/questions` | lecture publique / poser : connecté |
| POST | `/questions/{id}/reponse` | agent propriétaire de l'annonce, ADMIN — une seule (409) |

Toutes les erreurs ont la même forme :
`{ "error": { "code": "…", "message": "…", "details": [{ "field": "…", "message": "…" }] } }`

## Documents

- `SECURITY.md` — audit OWASP API Top 10, stockage et vol du JWT
- `AI.md` — usage de l'IA dans ce projet
