import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { makeTestApp, newPlayerId, resetDb } from "./support/test-app.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeTestApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});

/**
 * Fastify rejects a request that declares `content-type: application/json`
 * but carries no body (FST_ERR_CTP_EMPTY_JSON_BODY -> 400), so bodyless
 * requests must not send the header. /player/register takes no payload.
 */
const auth = (playerId: string) => ({ "x-player-id": playerId });
const json = (playerId: string) => ({
  ...auth(playerId),
  "content-type": "application/json",
});

async function register(app: FastifyInstance, pid: string) {
  const res = await app.inject({ method: "POST", url: "/api/player/register", headers: auth(pid) });
  return res;
}

describe("GET /api/player/me", () => {
  it("reports an unregistered player without failing", async () => {
    const pid = newPlayerId();
    const res = await app.inject({ method: "GET", url: "/api/player/me", headers: auth(pid) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ playerId: pid, hasRecoveryCode: false });
  });

  it("flips to hasRecoveryCode after registering", async () => {
    const pid = newPlayerId();
    await register(app, pid);
    const res = await app.inject({ method: "GET", url: "/api/player/me", headers: auth(pid) });
    expect(res.json().hasRecoveryCode).toBe(true);
  });

  it("lowercases the player id from the header", async () => {
    const pid = newPlayerId().toUpperCase();
    const res = await app.inject({ method: "GET", url: "/api/player/me", headers: auth(pid) });
    expect(res.json().playerId).toBe(pid.toLowerCase());
  });
});

describe("POST /api/player/register", () => {
  it("returns a formatted recovery code exactly once", async () => {
    const pid = newPlayerId();
    const first = await register(app, pid);
    expect(first.statusCode).toBe(201);
    // Crockford base32, grouped in four blocks of four.
    expect(first.json().recoveryCode).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);

    const second = await register(app, pid);
    expect(second.statusCode).toBe(409);
    expect(second.json()).not.toHaveProperty("recoveryCode");
  });

  it("issues distinct codes to distinct players", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 5; i++) {
      codes.add((await register(app, newPlayerId())).json().recoveryCode);
    }
    expect(codes.size).toBe(5);
  });
});

describe("POST /api/player/recover", () => {
  it("exchanges a valid code for the original player id", async () => {
    const original = newPlayerId();
    const code = (await register(app, original)).json().recoveryCode as string;

    // A fresh browser: different id in the header, which must be ignored.
    const res = await app.inject({
      method: "POST",
      url: "/api/player/recover",
      headers: json(newPlayerId()),
      payload: { code },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().playerId).toBe(original);
  });

  it("accepts the code without separators and in lower case", async () => {
    const original = newPlayerId();
    const code = (await register(app, original)).json().recoveryCode as string;

    for (const variant of [code.replace(/-/g, ""), code.toLowerCase()]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/player/recover",
        headers: json(newPlayerId()),
        payload: { code: variant },
      });
      expect(res.statusCode, `variant=${variant}`).toBe(200);
      expect(res.json().playerId).toBe(original);
    }
  });

  it("404s an unknown but well-formed code", async () => {
    await register(app, newPlayerId());
    const res = await app.inject({
      method: "POST",
      url: "/api/player/recover",
      headers: json(newPlayerId()),
      payload: { code: "ZZZZ-ZZZZ-ZZZZ-ZZZZ" },
    });
    expect(res.statusCode).toBe(404);
  });

  it("400s a malformed body or code", async () => {
    const pid = newPlayerId();
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/player/recover",
          headers: json(pid),
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/player/recover",
          headers: json(pid),
          payload: { code: "zu-kurz" },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("never leaks the stored hash", async () => {
    const original = newPlayerId();
    const code = (await register(app, original)).json().recoveryCode as string;
    const res = await app.inject({
      method: "POST",
      url: "/api/player/recover",
      headers: json(newPlayerId()),
      payload: { code },
    });
    expect(Object.keys(res.json())).toEqual(["playerId"]);
    expect(res.body).not.toMatch(/hash/i);
  });

  it("lets the recovered id reach the original player's saves", async () => {
    const original = newPlayerId();
    const code = (await register(app, original)).json().recoveryCode as string;

    const state = (
      await app.inject({ method: "GET", url: "/api/saves/new", headers: auth(original) })
    ).json();
    await app.inject({
      method: "POST",
      url: "/api/saves",
      headers: json(original),
      payload: { name: "Wiederhergestellt", state },
    });

    const recovered = (
      await app.inject({
        method: "POST",
        url: "/api/player/recover",
        headers: json(newPlayerId()),
        payload: { code },
      })
    ).json().playerId as string;

    const list = await app.inject({ method: "GET", url: "/api/saves", headers: auth(recovered) });
    expect(list.json().saves.map((s: { name: string }) => s.name)).toEqual(["Wiederhergestellt"]);
  });
});
