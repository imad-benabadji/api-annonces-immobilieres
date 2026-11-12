import { env } from "../env";
import { ApiError } from "./erreurs";
import { prisma } from "./prisma";

// Limitation de débit de /auth/login, stockée en BASE (fenêtre glissante).
// On compte les ÉCHECS par IP (un attaquant qui essaie beaucoup de comptes)
// ET par email (plusieurs machines qui attaquent le même compte).
// Les connexions réussies ne consomment pas de quota : un utilisateur légitime
// (ou une démo) ne se bloque pas lui-même.

const cles = (ip: string, email: string) => [`ip:${ip}`, `email:${email}`];
const debutFenetre = () => new Date(Date.now() - env.LOGIN_FENETRE_SECONDES * 1000);

// À appeler AVANT de vérifier le mot de passe : au-delà du seuil → 429
export async function verifierQuotaConnexion(ip: string, email: string) {
  const depuis = debutFenetre();
  const comptes = await prisma.$transaction(
    cles(ip, email).map((cle) => prisma.tentativeConnexion.count({ where: { cle, createdAt: { gte: depuis } } })),
  );
  if (comptes.some((n) => n >= env.LOGIN_MAX_TENTATIVES)) {
    throw new ApiError(429, "TOO_MANY_REQUESTS", "Trop de tentatives de connexion, réessayez plus tard", undefined, {
      "Retry-After": String(env.LOGIN_FENETRE_SECONDES),
    });
  }
}

export async function enregistrerEchecConnexion(ip: string, email: string) {
  await prisma.$transaction([
    prisma.tentativeConnexion.createMany({ data: cles(ip, email).map((cle) => ({ cle })) }),
    // Ménage opportuniste : la table ne grossit pas indéfiniment
    prisma.tentativeConnexion.deleteMany({ where: { createdAt: { lt: debutFenetre() } } }),
  ]);
}
