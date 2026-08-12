/**
 * Vitest globalSetup for the API integration tests.
 *
 * Points the API at a throwaway Postgres and applies the migrations once for
 * the whole run. Individual test files then truncate between cases (see
 * `support/test-app.ts`) — far cheaper than re-migrating per file.
 *
 * Connection string, in order of precedence:
 *   1. TEST_DATABASE_URL — explicit override
 *   2. in CI: port 5432, matching the postgres service in ci.yml
 *   3. locally: port 55433, matching `pnpm --filter @vibescraper/api test:db:up`
 *
 * The local port deliberately differs from 5432 so the suite never collides
 * with a dev Postgres — or with an unrelated project's — on the default port.
 *
 * `DATABASE_URL` from a developer's .env is deliberately NOT used: these tests
 * TRUNCATE tables, and pointing them at a real dev database would wipe saves.
 */
const CI_URL = "postgres://vibescraper:vibescraper@localhost:5432/vibescraper_test";
const LOCAL_URL = "postgres://vibescraper:vibescraper@localhost:55433/vibescraper_test";

export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL ?? (process.env.CI ? CI_URL : LOCAL_URL);

  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = url;
  // config.ts lets POSTGRES_* components win over DATABASE_URL. A developer's
  // .env or shell could therefore silently redirect these tests at their dev
  // database — clear the components so the URL above is authoritative.
  for (const key of [
    "POSTGRES_HOST",
    "POSTGRES_PORT",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_DB",
  ]) {
    delete process.env[key];
  }

  // Imported lazily: config.ts reads process.env at module load, so the
  // assignments above have to happen first.
  const { runMigrations } = await import("../../db/auto-migrate.js");
  try {
    await runMigrations();
  } catch (err) {
    throw new Error(
      `Could not migrate the test database at ${url}.\n\n` +
        `Start one with:\n` +
        `  pnpm --filter @vibescraper/api test:db:up\n` +
        `…and tear it down again with test:db:down.\n` +
        `Or point TEST_DATABASE_URL at an existing throwaway database.\n\n` +
        `Original error: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
