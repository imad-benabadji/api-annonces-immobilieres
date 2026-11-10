# Usage de l'IA

## 1. Partage du travail

| Phase | Délégué à l'IA | Écrit / décidé par nous | Pourquoi ce partage |
|---|---|---|---|
| 1 · Données | Premier jet de docker-compose, prisma.config.ts, seed | Adaptation du schéma (suppression Better Auth, `Reponse` en modèle avec `@unique`, `ville`), choix d'argon2 | Le code d'infrastructure suit la doc ; les choix de modélisation, nous devons pouvoir les défendre |
| 2 · Socle | Premier jet de `app.ts`, `erreurs.ts`, route `/health` | Liste des codes d'erreur stables, choix code-first avec `@hono/zod-openapi`, `tsx` pour `start` | La forme des erreurs fait partie du contrat : nous l'avons fixée nous-mêmes |
| 3 · Auth | Premier jet de `jwt.ts`, middlewares, routes auth | Algorithme imposé à la vérification, message de login identique, hash factice contre l'énumération, `select` liste blanche | La sécurité de l'authentification est ce qui sera interrogé à l'oral : chaque choix doit être compris |
| 4 · Annonces | Premier jet des schémas et des 8 routes | Découpage des ressources (`/me/annonces`, sous-ressource `/publication`), 403 rôle vs 404 propriété, liste publique non personnalisée (cacheable), plafond de pagination | Le découpage REST est explicitement évalué à l'oral |
## 2. Suggestions rejetées

1. …

## 3. Bugs introduits par génération

### Phase 1 — Version de Prisma
- **Constat** : `npm i prisma` installe actuellement `8.0.0-rc` (tag `latest` sur npm), alors que le sujet impose Prisma 7.x.
- **Détection** : vérification de `npm view prisma dist-tags` avant installation.
- **Correction** : versions épinglées `prisma@7`, `@prisma/client@7`, `@prisma/adapter-pg@7`.
### Phase 4 — Typage cassé par `security: [{}, …]`
- **Constat** : `c.req.valid("param")` typé `never` sur `GET /annonces/{id}`, alors que les autres routes compilaient.
- **Détection** : `tsc` ; isolement par bissection (suppression d'une option de la route à la fois).
- **Cause** : le tableau `[{}, { bearerAuth: [] }]` (authentification optionnelle) est inféré avec un type que `createRoute` n'accepte pas.
- **Correction** : annotation explicite `as Record<string, string[]>[]`.