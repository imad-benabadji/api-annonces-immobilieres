# Usage de l'IA

## 1. Partage du travail

| Phase | Délégué à l'IA | Écrit / décidé par nous | Pourquoi ce partage |
|---|---|---|---|
| 1 · Données | Premier jet de docker-compose, prisma.config.ts, seed | Adaptation du schéma (suppression Better Auth, `Reponse` en modèle avec `@unique`, `ville`), choix d'argon2 | Le code d'infrastructure suit la doc ; les choix de modélisation, nous devons pouvoir les défendre |
| 2 · Socle | Premier jet de `app.ts`, `erreurs.ts`, route `/health` | Liste des codes d'erreur stables, choix code-first avec `@hono/zod-openapi`, `tsx` pour `start` | La forme des erreurs fait partie du contrat : nous l'avons fixée nous-mêmes |
## 2. Suggestions rejetées

1. …

## 3. Bugs introduits par génération

### Phase 1 — Version de Prisma
- **Constat** : `npm i prisma` installe actuellement `8.0.0-rc` (tag `latest` sur npm), alors que le sujet impose Prisma 7.x.
- **Détection** : vérification de `npm view prisma dist-tags` avant installation.
- **Correction** : versions épinglées `prisma@7`, `@prisma/client@7`, `@prisma/adapter-pg@7`.
