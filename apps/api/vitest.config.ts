import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./src/__tests__/support/global-setup.ts"],
    // The tests share one Postgres and TRUNCATE between cases, so files must
    // not run concurrently — a parallel file would wipe another's fixtures
    // mid-assertion.
    fileParallelism: false,
    // Migrations on a cold container plus the 121-request rate-limit case need
    // more than the 5s default.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
