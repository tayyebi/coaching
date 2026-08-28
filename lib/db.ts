import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// Prisma 7 requires an explicit driver adapter; the connection string no longer lives in
// schema.prisma. See prisma.config.ts for the CLI half of the same configuration.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  }

  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

// Next's dev server re-evaluates modules on every change; without this the process
// accumulates connection pools until Postgres refuses new clients.
export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/**
 * Postgres raises `23P01` when the `coaching_session_no_overlap` exclusion constraint
 * rejects a booking — two clients raced for the same slot and this one lost.
 *
 * Driver adapters surface the driver's own error rather than a typed Prisma error, so this
 * sniffs the shape rather than matching on a Prisma error code.
 */
export function isSlotConflictError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const candidates = [
    (error as { code?: unknown }).code,
    ((error as { cause?: { code?: unknown } }).cause ?? {}).code,
  ];
  if (candidates.includes("23P01")) return true;

  const message = error instanceof Error ? error.message : String(error);
  return message.includes("23P01") || message.includes("coaching_session_no_overlap");
}
