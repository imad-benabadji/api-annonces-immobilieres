# Sécurité — ImmoService

Audit mené avec l'**OWASP API Security Top 10 (2023)**. Pour chaque risque : ce que nous
avons vérifié, comment c'est traité, et le test qui le prouve. Une protection sans test qui
échoue quand on la retire (sabotage volontaire) n'est pas considérée comme acquise.

## 1. Les dix risques

| Risque OWASP | Ce qui est fait | Preuve |
|---|---|---|
| **API1 — BOLA / IDOR** (agir sur l'objet d'un autre) | Propriété vérifiée **dans le `where`** de la requête (`filtreModifiables`, `filtreVisibles`, `filtreQuestionsRepondables`), jamais dans un `if` après lecture. `deleteMany`/`updateMany` : 0 ligne → 404, sans révéler l'existence. Mêmes fonctions en REST et en GraphQL. | E2E « agent A sur les annonces de B » : code **et** état de la base (REST + GraphQL). Sabotage `return {}` → 8 tests échouent. |
| **API2 — Authentification cassée** | argon2 ; JWT **HS256 imposé** à la vérification (refus de `alg: none`) ; expiration 1 h ; charge utile revalidée ; même message et même temps de réponse pour email inconnu / mauvais mot de passe (hash factice) ; **10 échecs / 15 min → 429** par IP et par email, compteur **en base**. | Unitaires JWT (falsification, `alg: none`) ; E2E énumération, 429 + `Retry-After`. |
| **API3 — BOPLA** (mass assignment, exposition de propriétés) | Schémas Zod en liste blanche : `role`, `auteurId`, `statutPublication` envoyés par le client sont **retirés**. Sorties en `select` explicites : `passwordHash` et email des auteurs ne sortent jamais. GraphQL : le type `Auteur` n'a pas de champ `email`. | E2E `role=ADMIN` → compte USER (le test contourne le SDK pour envoyer le champ) ; E2E absence de `passwordHash` / email dans les réponses. |
| **API4 — Consommation de ressources** | Pagination plafonnée à 50 **côté serveur** (REST et GraphQL) ; profondeur GraphQL max 6 ; longueurs maximales sur toutes les chaînes ; 10 photos max ; ETag/304 pour ne pas renvoyer un corps inchangé. | E2E `limit=999999` → 50 ; requête trop profonde refusée ; 304. |
| **API5 — Autorisation au niveau fonction** | Rôle vérifié avant toute action (`exigerRole` en REST → 403 ; gardes `exigerAgentOuAdmin` dans **chaque** resolver GraphQL, faute de middleware par route). | E2E USER → 403 / `FORBIDDEN`, anonyme → 401 / `UNAUTHENTICATED`. |
| **API6 — Flux métier sensibles** | Une seule réponse par question, garantie par une contrainte `@unique` (pas par une vérification préalable, sujette aux accès concurrents). | E2E 2ᵉ réponse → 409. |
| **API7 — SSRF** | Le serveur ne télécharge jamais les URL de photos (simple stockage) ; `https` imposé. Non applicable en l'état. | Unitaire : URL `http` refusée. |
| **API8 — Mauvaise configuration** | En-têtes de sécurité (`secureHeaders`) ; CORS en liste explicite (jamais `*`) ; erreurs inattendues masquées (`INTERNAL_ERROR`, détail en log seulement) ; `Cache-Control: no-store` par défaut, `Vary: Authorization` sur les réponses personnalisées ; aucun secret dans le dépôt ; variables validées au démarrage. | E2E en-têtes de cache ; vérifié à la main : `/health` base coupée → 500 sans détail. |
| **API9 — Inventaire** | Contrat `openapi.json` commité, validé (Redocly) et **testé à jour** ; Swagger UI sur `/docs` ; schéma GraphQL unique. | Unitaire « contrat à jour ». |
| **API10 — Consommation d'API tierces** | Aucune API tierce appelée. Non applicable. | — |

## 2. Failles identifiées et traitées

Repérées à la conception :
- **Énumération des comptes par le temps de réponse** : sans compte, argon2 ne serait pas
  exécuté et la réponse serait plus rapide. Le login vérifie toujours un mot de passe
  (hash factice si l'email est inconnu) et renvoie le même message.
- **Fuite par un cache partagé** : la réponse détaillée d'un agent (brouillon inclus)
  pourrait être gardée par un proxy et resservie à un visiteur. Réponses `private` pour
  les utilisateurs connectés et `Vary: Authorization`.

Détectées par les tests :
- **Test d'élévation de rôle inopérant** : le SDK ne sérialise que les champs du contrat,
  donc `role` n'était jamais envoyé et le test passait même avec un serveur vulnérable.
  Détecté par sabotage ; le test envoie désormais le corps brut d'un attaquant.

Proposition écartée :
- **Limitation de débit en mémoire** : remise à zéro à chaque redémarrage et propre à
  chaque instance (deux instances = deux fois plus d'essais). Le compteur est en base.

## 3. Où le client doit-il stocker le JWT ?

| Stockage | XSS (script injecté) | CSRF | Commentaire |
|---|---|---|---|
| `localStorage` | ❌ lisible par tout script de la page | ✅ non envoyé automatiquement | simple, mais un seul XSS suffit à voler le jeton |
| Mémoire (variable JS) | ⚠️ plus difficile à extraire | ✅ | perdu au rechargement de la page |
| Cookie `HttpOnly; Secure; SameSite=Strict` | ✅ illisible en JS | ⚠️ envoyé automatiquement → `SameSite` / jeton anti-CSRF | le plus sûr pour une application web |

Notre API attend le jeton dans l'en-tête `Authorization: Bearer`, ce qui convient aux
clients non navigateurs (mobile, scripts, autres services). Pour un front web, nous
recommandons de le garder **en mémoire**, ou de passer par un backend-for-frontend qui le
place dans un cookie `HttpOnly`.

## 4. Si un JWT est volé

Il reste **valide jusqu'à son expiration (1 h au maximum)**. L'API est sans état : elle ne
consulte pas la base pour accepter un jeton, donc elle **ne peut pas le révoquer**. C'est la
contrepartie de l'absence de session.

Ce qui en limite l'impact aujourd'hui : la durée de vie courte, le rôle revérifié à partir
de la signature, et le fait que `/me` relise la base (un compte supprimé → 404).

Ce que nous ferions en production, par ordre de coût :
1. **Jeton d'accès de 5 à 15 min + refresh token** stocké en base, à usage unique (rotation),
   révocable. Le vol d'un refresh token déjà utilisé est détecté.
2. **`tokenVersion` sur l'utilisateur**, incrémenté à la déconnexion globale ou au
   changement de mot de passe, comparé à chaque requête : révocation immédiate, au prix
   d'une lecture en base par requête.
3. **Liste de révocation** (identifiants `jti`) : réintroduit un état côté serveur.

## 5. Limites connues

- Pas de limite globale de taille du corps des requêtes (seules les longueurs de champs sont bornées).
- Limitation de débit sur `/auth/login` uniquement (pas sur la création de questions).
- Derrière un reverse proxy, l'IP vue est celle du proxy : il faudrait lire
  `X-Forwarded-For`, mais **seulement** d'un proxy de confiance (sinon l'en-tête est falsifiable).
- Introspection GraphQL et GraphiQL actives : utiles pour l'évaluation, à désactiver en production.
- HTTPS à assurer par l'hébergement (reverse proxy) : l'API seule parle HTTP.
