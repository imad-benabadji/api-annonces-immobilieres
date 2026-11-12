import { PrismaPg } from "@prisma/adapter-pg";
// Prisma 7 : import depuis le client GÉNÉRÉ, pas depuis "@prisma/client"
import { PrismaClient } from "../generated/prisma/client";
import { env } from "../env";

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter, log: env.LOG_SQL === "1" ? ["query"] : [] });