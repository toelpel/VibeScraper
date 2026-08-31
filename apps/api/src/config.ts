import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

// Walk up from this file looking for the first .env (monorepo-safe).
const here = dirname(fileURLToPath(import.meta.url));
let dir = here;
for (let i = 0; i < 6; i++) {
  const candidate = resolve(dir, ".env");
  if (existsSync(candidate)) {
    // `quiet` seit dotenv 17: ohne das Flag schreibt jeder Boot eine
    // "injected env (n) from .env // tip: ..."-Zeile in die Logs.
    loadEnv({ path: candidate, quiet: true });
    break;
  }
  const parent = dirname(dir);
  if (parent === dir) break;
  dir = parent;
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  API_HOST: z.string().default("0.0.0.0"),
  API_PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1).optional(),
  POSTGRES_HOST: z.string().min(1).optional(),
  POSTGRES_PORT: z.coerce.number().int().positive().default(5432),
  POSTGRES_USER: z.string().min(1).optional(),
  POSTGRES_PASSWORD: z.string().min(1).optional(),
  POSTGRES_DB: z.string().min(1).optional(),
});

const parsed = schema.parse(process.env);

function resolveDatabaseUrl(): string {
  // Components win over DATABASE_URL — the API always URL-encodes the
  // password itself, while a hand-built DATABASE_URL passed through env can
  // contain unescaped special characters (`@`, `?`, `:`, `{`, …) and fail
  // to parse. If you really want to override, unset POSTGRES_HOST etc.
  const { POSTGRES_HOST, POSTGRES_PORT, POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB } = parsed;
  if (POSTGRES_HOST && POSTGRES_USER && POSTGRES_PASSWORD && POSTGRES_DB) {
    const u = encodeURIComponent(POSTGRES_USER);
    const p = encodeURIComponent(POSTGRES_PASSWORD);
    return `postgres://${u}:${p}@${POSTGRES_HOST}:${POSTGRES_PORT}/${POSTGRES_DB}`;
  }
  if (parsed.DATABASE_URL) return parsed.DATABASE_URL;
  throw new Error(
    "Either POSTGRES_HOST + POSTGRES_USER + POSTGRES_PASSWORD + POSTGRES_DB or DATABASE_URL must be set",
  );
}

export const config = {
  ...parsed,
  DATABASE_URL: resolveDatabaseUrl(),
};
export type Config = typeof config;
