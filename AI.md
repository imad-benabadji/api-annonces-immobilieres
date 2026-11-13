# Usage de l'IA

Outil utilisé : **Claude** (Anthropic), en conversation, tout au long du projet.

Nous avons travaillé phase par phase, avec une branche et une merge request par phase,
relue par l'autre membre du binôme. L'historique Git garde une trace de chaque étape.

## 1. Partage du travail

Principe général : **l'IA a produit le premier jet du code, des tests et des documents.
Nous avons exécuté chaque étape sur nos machines, vérifié le comportement (curl, Swagger,
tests), diagnostiqué les erreurs d'environnement, choisi entre les options proposées et
relu chaque merge request.** Nous n'avons gardé que le code que nous savions expliquer.

À partir de la phase 3, l'IA a exécuté elle-même le code sur une base PostgreSQL de test
avant de nous le transmettre. Mais son environnement ne pouvait ni lancer les migrations
Prisma ni télécharger le générateur de SDK : ces étapes n'ont été vérifiées que chez nous.

| Phase | Délégué à l'IA | Décidé / fait par nous | Pourquoi ce partage |
|---|---|---|---|
| 1 · Données | `docker-compose.yml`, `prisma.config.ts`, adaptation du schéma du TP1, seed | Exécution, résolution des erreurs d'environnement (mot de passe Postgres incohérent, client Prisma non généré), mise en place du dépôt et des branches | L'infrastructure suit la documentation ; les erreurs d'environnement ne se voient que sur nos machines |
| 2 · Socle | `app.ts`, format d'erreur unique, route `/health`, Swagger UI | Accord sur Hono, recommandé par l'IA face à NestJS, et tests manuels (base coupée → 500 sans détail) | La forme des erreurs fait partie du contrat : nous devions la comprendre et la valider |
| 3 · Auth | `jwt.ts`, middlewares, register / login / `/me` | Vérification de chaque cas (`role=ADMIN` ignoré, 409, 401, jeton trafiqué), test dans Swagger | Chaque choix de sécurité est interrogé à l'oral |
| 4 · Annonces | Découpage REST proposé, schémas, 8 routes, `authz.ts` | Test IDOR manuel avec deux agents (dont une première tentative ratée sur les mauvais identifiants, voir §4), validation du découpage | Le découpage des ressources est explicitement évalué |
| 5 · Questions | Routes, schémas, configuration CORS | Tests (404 / 403 / 201 / 409), demande d'explication complète sur CORS | Nous ne voulions pas d'une configuration CORS recopiée sans la comprendre |
| 6 · Contrat | Script d'export, scripts de génération | **Choix d'`openapi-generator-cli`** contre la proposition initiale (voir §2), installation de Java, exécution et contrôle de la génération | Rester sur l'outillage du cours |
| 7 · Tests | Infrastructure (garde-fou, serveur réel, données de test), tests unitaires et E2E | Exécution, sabotage volontaire du filtre de propriété pour vérifier que les tests échouent | Un test qui ne casse jamais ne prouve rien |
| 8 · Durcissement | Middleware de cache, ETag, limitation de débit, tests | **Intégration à la main**, fichier par fichier, plutôt que par l'archive proposée (voir §2), diagnostic de l'ETag absent | Comprendre chaque modification avant de l'intégrer |
| 9 · GraphQL | Schéma, resolvers, DataLoaders, tests (dont la mesure du N+1) | Exécution, reprise après une fusion faite dans le désordre | — |
| 10 · Livrables | Premier jet du README et de `SECURITY.md` | Relecture, démarrage à froid en suivant uniquement le README | Le README doit marcher pour quelqu'un qui n'a jamais vu le projet |

## 2. Suggestions rejetées ou modifiées

1. **Générer le SDK avec `@hey-api/openapi-ts`.** L'IA l'avait proposé (générateur Node,
   sans Java) parce qu'un membre du binôme n'avait pas Java. Nous l'avons refusé : le
   sujet et le cours utilisent `openapi-generator-cli`, et s'écarter de l'outillage attendu
   nous aurait obligés à nous justifier sans réel bénéfice. Nous avons installé Java sur les
   deux postes. Ce choix a aussi fait disparaître un problème annexe : hey-api ne
   fonctionnait pas avec TypeScript 7 et nous aurait imposé de rester sur la v6.

2. **Limitation de débit comptant toutes les tentatives de connexion.** C'était la première
   version, rejetée à l'essai : 10 connexions *réussies* en 15 minutes depuis la même IP
   bloquaient le compte, ce qui nous aurait bloqués nous-mêmes en démo, ou bloqué
   l'évaluateur. Seuls les échecs comptent désormais. La protection contre la force brute
   reste identique, et le blocage s'applique même avec le bon mot de passe, pour ne pas
   indiquer à un attaquant qu'il a trouvé.

3. **Intégrer la phase 8 en décompressant une archive par-dessus le projet.** Nous l'avons
   refusé : l'archive écrasait une douzaine de fichiers d'un coup, sans que nous voyions ce
   qui changeait, et pouvait effacer nos propres modifications. Nous avons demandé la liste
   des changements fichier par fichier et nous les avons appliqués à la main. C'est cette
   méthode qui nous a fait comprendre pourquoi l'ETag n'était pas envoyé (voir §4).

4. **Supprimer les branches de phase après fusion**, comme au TP1. Nous avons choisi de
   les garder, protégées par une règle `phase-*`, pour pouvoir montrer l'historique phase
   par phase.

## 3. Bugs introduits par du code ou des instructions générés

### Test d'élévation de rôle qui ne testait rien (phase 7)
- **Constat** : le test « `role=ADMIN` à l'inscription → compte USER » restait vert alors
  que le serveur avait été volontairement modifié pour accepter le rôle.
- **Détection** : sabotage volontaire du code.
- **Cause** : le SDK généré ne sérialise que les champs décrits dans le contrat. Le champ
  `role` était donc retiré **côté client** et n'arrivait jamais au serveur. Le test
  vérifiait le SDK, pas l'API.
- **Correction** : le test remplace le corps de la requête juste avant l'envoi, comme le
  ferait un attaquant. Après un nouveau sabotage, il échoue bien.

### Email avec des espaces refusé (phase 7)
- **Constat** : `" Bob@Immo.fr "` donnait un 400 au lieu d'un compte `bob@immo.fr`.
- **Détection** : test unitaire de `InscriptionSchema`.
- **Cause** : `z.email().transform(trim)` vérifie le format **avant** de retirer les espaces.
- **Correction** : `z.string().trim().toLowerCase().check(z.email())`.

### Contrat ambigu sur `dateDisponibilite` (phase 6)
- **Constat** : le générateur a créé un type `CreerAnnonceDateDisponibilite` au lieu d'une
  simple date.
- **Cause** : le schéma acceptait `datetime().or(date())`, ce qui donne un `anyOf` de deux
  formats dans le contrat.
- **Correction** : un seul format (`AAAA-MM-JJ`). Le SDK expose maintenant un `Date`.
  C'est le SDK généré qui a révélé l'ambiguïté, avant même l'écriture des tests.

### Erreurs GraphQL masquées sous Vitest (phase 9)
- **Constat** : en test, `NOT_FOUND` et `FORBIDDEN` arrivaient comme
  `INTERNAL_SERVER_ERROR`, alors que tout était correct avec `npm run dev`.
- **Cause** : le paquet `graphql` est publié en double (ESM et CommonJS). Vitest chargeait
  une version pour notre code et l'autre pour Yoga, ce qui faisait deux classes
  `GraphQLError` différentes. Yoga ne reconnaissait pas nos erreurs et les masquait.
- **Correction** : un alias dans `vitest.e2e.config.ts` force une seule version.

### Mesure du N+1 trompeuse (phase 9)
- **Constat** : en remplaçant le DataLoader par `prisma.user.findUniqueOrThrow`, le test
  N+1 restait vert.
- **Cause** : Prisma regroupe automatiquement les `findUnique` lancés dans le même tick.
  Le sabotage n'en était pas un.
- **Correction** : sabotage refait avec `findFirst` (non regroupé) : 9 requêtes SQL pour
  2 annonces, 15 pour 8, et le test échoue. Nous avons aussi ajouté une assertion qui
  vérifie que le compteur de requêtes fonctionne.

### Typage cassé par `security: [{}, …]` (phase 4)
- **Constat** : `c.req.valid("param")` était typé `never` sur `GET /annonces/{id}` seulement.
- **Détection** : `tsc`, puis isolement en retirant les options de la route une par une.
- **Cause** : le tableau `[{}, { bearerAuth: [] }]` (authentification optionnelle) est
  inféré avec un type que `createRoute` n'accepte pas.
- **Correction** : annotation `as Record<string, string[]>[]`.

### Instructions supposant un comportement d'une ancienne version
- **Prisma 7** : la procédure supposait que `migrate dev` régénère le client, ce qui n'est
  plus le cas en v7 (seed en échec `Cannot find module …/generated/prisma/client`).
  Correction : `npx prisma generate`, et un `postinstall` vérifié.
- **npm** : `npm i prisma` installait `8.0.0-rc` (tag `latest`), alors que le sujet impose
  la v7. Repéré avant l'installation, versions épinglées.
- **TypeScript** : `tsc fichier.ts` refuse de démarrer quand un `tsconfig.json` existe
  (erreur TS5112). Correction : un `tsconfig.sdk.json` dédié.
- **Générateur de SDK** : il ne supprime pas les fichiers devenus inutiles (un ancien modèle
  traînait encore). Correction : `rm -rf sdk` avant chaque génération.
- **Seed** : `const annonces = []` refusé en mode `strict` (type `any[]` implicite).
  Correction : tableau typé.

## 4. Erreurs de notre côté (pour être complets)

- **ETag jamais envoyé (phase 8)** : en intégrant à la main, nous avions placé
  `app.get("/annonces", etag())` *après* les `app.route(...)`. Dans Hono, l'ordre de
  déclaration est l'ordre d'exécution : la route répondait avant le middleware. Les tests
  E2E l'ont détecté (3 échecs), et le middleware a été déplacé avant les routes.
- **Premier test IDOR manuel faussé (phase 4)** : nous avions pris les identifiants
  d'annonces de l'agent A en croyant viser l'agent B. Le résultat semblait montrer une
  faille. En lisant à qui appartenaient les annonces, nous avons compris l'erreur, et le
  test refait avec les bons identifiants a donné 404 avec l'annonce intacte en base.
- **Git** : modifications commencées sur `main`, branche créée avant la fusion de la phase
  précédente, fusion de la phase 9 faite avant celle de la phase 8, `npm ci` oublié après
  `git pull`. Nous avons appris à vérifier `git log` avant chaque nouvelle branche, et à
  relancer `npm ci` et `npx prisma migrate dev` après chaque `git pull`.

## 5. Ce qui nous permet de faire confiance au résultat

- 34 tests unitaires et 52 tests E2E, dont les E2E REST passent par le SDK généré depuis le contrat.
- Des sabotages volontaires (filtre de propriété, rôle, brouillons, prix, limitation de
  débit, ETag, DataLoader) : chaque fois, les tests concernés ont échoué. Deux de ces
  sabotages ont révélé des tests qui ne testaient rien, et nous les avons corrigés.
- Le contrat est validé par Redocly, et un test vérifie qu'il est à jour.
- Un démarrage à froid fait en suivant uniquement le README.
