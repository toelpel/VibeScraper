import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeTestApp, newPlayerId } from "./support/test-app.js";

/**
 * Cross-cutting server behaviour: the X-Player-Id gate, CORS, and the rate
 * limiter.
 *
 * Every case here corresponds to a defect that shipped or nearly shipped and
 * that neither typecheck nor build caught:
 *   - the plugin chain booting at all (fastify-plugin 6 removed the subpath
 *     import used by the player-id plugin — ERR_MODULE_NOT_FOUND at startup)
 *   - CORS allowing PUT/DELETE (@fastify/cors 11 narrowed the default methods)
 *   - the limiter answering 429 (a plain object thrown from
 *     errorResponseBuilder produced a 500, so the client's 429 branch was dead)
 */

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeTestApp();
});
afterAll(async () => {
  await app.close();
});

describe("boot", () => {
  it("registers the whole plugin chain and serves /health unauthenticated", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("ok");
  });

  it("mounts the API under the /api prefix", async () => {
    const pid = newPlayerId();
    expect(
      (await app.inject({ method: "GET", url: "/api/saves", headers: { "x-player-id": pid } }))
        .statusCode,
    ).toBe(200);
    // Unprefixed must not resolve.
    expect(
      (await app.inject({ method: "GET", url: "/saves", headers: { "x-player-id": pid } }))
        .statusCode,
    ).toBe(404);
  });
});

describe("X-Player-Id gate", () => {
  it("rejects a missing, malformed or non-UUID header with 400", async () => {
    for (const header of [undefined, "", "not-a-uuid", "12345", newPlayerId().slice(0, -1)]) {
      const res = await app.inject({
        method: "GET",
        url: "/api/saves",
        headers: header === undefined ? {} : { "x-player-id": header },
      });
      expect(res.statusCode, `header=${JSON.stringify(header)}`).toBe(400);
    }
  });

  it("accepts a well-formed UUID", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/saves",
      headers: { "x-player-id": newPlayerId() },
    });
    expect(res.statusCode).toBe(200);
  });

  it("leaves /health outside the gate", async () => {
    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
  });
});

describe("CORS", () => {
  const preflight = (method: string) =>
    app.inject({
      method: "OPTIONS",
      url: "/api/saves/1",
      headers: {
        origin: "http://localhost:5173",
        "access-control-request-method": method,
        "access-control-request-headers": "content-type,x-player-id,if-match",
      },
    });

  it("allows every method the client actually uses", async () => {
    // Regression guard: @fastify/cors 11 narrowed its default `methods` to
    // GET,HEAD,POST. The app writes via PUT and DELETE, so relying on the
    // default silently breaks saving and deleting across origins.
    const res = await preflight("PUT");
    const allowed = String(res.headers["access-control-allow-methods"])
      .split(",")
      .map((m) => m.trim().toUpperCase());
    for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]) {
      expect(allowed, `${method} must be allowed`).toContain(method);
    }
  });

  it("answers the PUT and DELETE preflights successfully", async () => {
    expect((await preflight("PUT")).statusCode).toBeLessThan(300);
    expect((await preflight("DELETE")).statusCode).toBeLessThan(300);
  });

  it("allows the headers the client sends", async () => {
    const allowed = String((await preflight("PUT")).headers["access-control-allow-headers"])
      .toLowerCase();
    for (const header of ["content-type", "x-player-id", "if-match"]) {
      expect(allowed).toContain(header);
    }
  });

  it("exposes ETag so the client can read it for If-Match", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/saves",
      headers: { "x-player-id": newPlayerId(), origin: "http://localhost:5173" },
    });
    expect(String(res.headers["access-control-expose-headers"])).toMatch(/etag/i);
  });
});

describe("rate limit", () => {
  it("answers 429 — not 500 — once the budget is spent", async () => {
    // RecoverDialog.vue branches on `status === 429`. The limiter throws
    // whatever errorResponseBuilder returns, so a plain object (no statusCode)
    // used to surface as 500 and that branch never ran.
    const pid = newPlayerId();
    const headers = { "x-player-id": pid };

    let limited: Awaited<ReturnType<typeof app.inject>> | undefined;
    for (let i = 0; i < 130; i++) {
      const res = await app.inject({ method: "GET", url: "/api/saves", headers });
      if (res.statusCode !== 200) {
        limited = res;
        break;
      }
    }

    expect(limited, "limiter never kicked in within 130 requests").toBeDefined();
    expect(limited!.statusCode).toBe(429);
    expect(limited!.headers["retry-after"]).toBeDefined();
  });

  it("buckets per player id, so one player cannot exhaust another", async () => {
    // The keyGenerator keys on X-Player-Id specifically so an IP-rotating bot
    // can't bypass the limit — and so one player's burst can't lock out others.
    const heavy = newPlayerId();
    for (let i = 0; i < 125; i++) {
      await app.inject({ method: "GET", url: "/api/saves", headers: { "x-player-id": heavy } });
    }
    const heavyRes = await app.inject({
      method: "GET",
      url: "/api/saves",
      headers: { "x-player-id": heavy },
    });
    expect(heavyRes.statusCode).toBe(429);

    const bystander = await app.inject({
      method: "GET",
      url: "/api/saves",
      headers: { "x-player-id": newPlayerId() },
    });
    expect(bystander.statusCode).toBe(200);
  });
});
