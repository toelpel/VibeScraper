import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { config } from "../config.js";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = [
  resolve(here, "migrations"),
  resolve(here, "../db/migrations"),
].find(existsSync);

export async function runMigrations(maxAttempts = 20): Promise<void> {
  if (!migrationsFolder) {
    throw new Error("Migrations folder not found relative to " + here);
  }
  const client = postgres(config.DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    let lastErr: unknown;
    for (let i = 1; i <= maxAttempts; i++) {
      try {
        await migrate(drizzle(client), { migrationsFolder });
        return;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, Math.min(250 * i, 2000)));
      }
    }
    throw lastErr;
  } finally {
    await client.end({ timeout: 5 });
  }
}
