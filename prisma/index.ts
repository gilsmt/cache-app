import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { PrismaClient } from "./client/client";

const globalForPrisma = global as unknown as {
    baseClient?: PrismaClient;
    pool?: Pool;
};

const pool =
    globalForPrisma.pool ??
    new Pool({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 10_000,
    });

if (!globalForPrisma.pool) {
    attachDatabasePool(pool);
}

export const prisma =
    globalForPrisma.baseClient ??
    new PrismaClient({ adapter: new PrismaPg(pool) });

if (process.env.NODE_ENV !== "production") {
    globalForPrisma.baseClient = prisma;
    globalForPrisma.pool = pool;
}
