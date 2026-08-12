import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { buildServer } from "../../server.js";

/**
 * Shared harness for the API tests.
 *
 * Requests go through `app.inject()` rather than a real socket: it exercises
 * the complete plugin chain — CORS, rate-limit, the X-Player-Id hook, the /api
 * prefix scope — without binding a port, so the suite stays fast and can run
 * many requests (the rate-limit test fires 121).
 */
export async function makeTestApp(): Promise<FastifyInstance> {
  const app = await buildServer();
  await app.ready();
  return app;
}

/** Wipe both tables. Called between test cases, not between files. */
export async function resetDb(): Promise<void> {
  await db.execute(sql`TRUNCATE TABLE saves RESTART IDENTITY CASCADE`);
  await db.execute(sql`TRUNCATE TABLE players RESTART IDENTITY CASCADE`);
}

/**
 * A fresh player id per test.
 *
 * This matters beyond hygiene: the rate limiter keys on `X-Player-Id`
 * (see server.ts `keyGenerator`), so a unique id per test gives each case its
 * own bucket. Without it, one test's requests would eat another's budget and
 * the suite would fail depending on execution order.
 */
export function newPlayerId(): string {
  return randomUUID();
}

/** Minimal valid GameState, straight from the shared factory via the API. */
export async function freshState(app: FastifyInstance, playerId: string): Promise<unknown> {
  const res = await app.inject({
    method: "GET",
    url: "/api/saves/new",
    headers: { "x-player-id": playerId },
  });
  if (res.statusCode !== 200) {
    throw new Error(`/saves/new failed: ${res.statusCode} ${res.body}`);
  }
  return res.json();
}

/** Create a save and return its id plus the ETag the API handed back. */
export async function createSave(
  app: FastifyInstance,
  playerId: string,
  name = "Testturm",
  state?: unknown,
): Promise<{ id: number; etag: string | undefined }> {
  const body = { name, state: state ?? (await freshState(app, playerId)) };
  const res = await app.inject({
    method: "POST",
    url: "/api/saves",
    headers: { "x-player-id": playerId, "content-type": "application/json" },
    payload: body,
  });
  if (res.statusCode !== 201) {
    throw new Error(`POST /saves failed: ${res.statusCode} ${res.body}`);
  }
  return { id: res.json().id as number, etag: res.headers.etag as string | undefined };
}
