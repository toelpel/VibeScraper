import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSave, freshState, makeTestApp, newPlayerId, resetDb } from "./support/test-app.js";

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
 * requests must not send the header.
 */
const auth = (playerId: string) => ({ "x-player-id": playerId });
const json = (playerId: string) => ({
  ...auth(playerId),
  "content-type": "application/json",
});

describe("GET /api/saves/new", () => {
  it("hands out a fresh, valid state without persisting it", async () => {
    const pid = newPlayerId();
    const state = (await freshState(app, pid)) as Record<string, unknown>;
    expect(state.tick).toBeTypeOf("number");
    expect(state.stars).toBe(1);
    expect(Array.isArray(state.rooms)).toBe(true);

    const list = await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) });
    expect(list.json().saves).toEqual([]);
  });
});

describe("POST /api/saves", () => {
  it("creates a save and returns 201 with an ETag", async () => {
    const pid = newPlayerId();
    const state = await freshState(app, pid);
    const res = await app.inject({
      method: "POST",
      url: "/api/saves",
      headers: json(pid),
      payload: { name: "Erstes Hochhaus", state },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().id).toBeTypeOf("number");
    expect(res.headers.etag).toMatch(/^"\d+"$/);
  });

  it("rejects a missing or blank name", async () => {
    const pid = newPlayerId();
    const state = await freshState(app, pid);
    for (const name of [undefined, "", "   "]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/saves",
        headers: json(pid),
        payload: { name, state },
      });
      expect(res.statusCode, `name=${JSON.stringify(name)}`).toBe(400);
    }
  });

  it("rejects a structurally invalid state", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/saves",
      headers: json(newPlayerId()),
      payload: { name: "Kaputt", state: { schemaVersion: 1 } },
    });
    expect(res.statusCode).toBe(400);
  });

  it("denormalises stars, cash and tick for the list view", async () => {
    const pid = newPlayerId();
    const state = (await freshState(app, pid)) as Record<string, unknown>;
    const custom = { ...state, stars: 3, cash: 424_242, tick: 98_765 };
    await createSave(app, pid, "Denormalisiert", custom);

    const row = (await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })).json()
      .saves[0];
    expect(row).toMatchObject({ stars: 3, cash: 424_242, tick: 98_765 });
  });

  it("enforces the per-player save limit with 409", async () => {
    const pid = newPlayerId();
    const state = await freshState(app, pid);
    for (let i = 0; i < 20; i++) {
      await createSave(app, pid, `Turm ${i}`, state);
    }
    const overflow = await app.inject({
      method: "POST",
      url: "/api/saves",
      headers: json(pid),
      payload: { name: "Einer zu viel", state },
    });
    expect(overflow.statusCode).toBe(409);
    expect(overflow.json().error).toMatch(/save limit/i);
  });
});

describe("GET /api/saves", () => {
  it("lists newest first", async () => {
    const pid = newPlayerId();
    const state = await freshState(app, pid);
    const a = await createSave(app, pid, "Alt", state);
    // Distinct updatedAt — the ordering is by timestamp, not by id.
    await new Promise((r) => setTimeout(r, 5));
    const b = await createSave(app, pid, "Neu", state);

    const ids = (
      await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })
    ).json().saves.map((s: { id: number }) => s.id);
    expect(ids).toEqual([b.id, a.id]);
  });

  it("extracts completedAt out of the JSONB state", async () => {
    const pid = newPlayerId();
    const state = (await freshState(app, pid)) as Record<string, unknown>;
    await createSave(app, pid, "Gewonnen", { ...state, completedAt: 1_700_000_000_000 });
    await createSave(app, pid, "Laufend", state);

    const rows = (
      await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })
    ).json().saves as Array<{ name: string; completedAt: number | null }>;
    expect(rows.find((r) => r.name === "Gewonnen")?.completedAt).toBe(1_700_000_000_000);
    expect(rows.find((r) => r.name === "Laufend")?.completedAt).toBeNull();
  });

  it("never returns the full state blob", async () => {
    const pid = newPlayerId();
    await createSave(app, pid);
    const row = (
      await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })
    ).json().saves[0];
    expect(row).not.toHaveProperty("state");
  });
});

describe("GET /api/saves/:id", () => {
  it("returns the full state with an ETag", async () => {
    const pid = newPlayerId();
    const { id } = await createSave(app, pid);
    const res = await app.inject({ method: "GET", url: `/api/saves/${id}`, headers: auth(pid) });
    expect(res.statusCode).toBe(200);
    expect(res.headers.etag).toMatch(/^"\d+"$/);
    expect(res.json().state.schemaVersion).toBeTypeOf("number");
  });

  it("404s for an unknown id and 400s for a non-numeric one", async () => {
    const pid = newPlayerId();
    expect(
      (await app.inject({ method: "GET", url: "/api/saves/999999", headers: auth(pid) })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "GET", url: "/api/saves/abc", headers: auth(pid) })).statusCode,
    ).toBe(400);
  });
});

describe("PUT /api/saves/:id", () => {
  it("overwrites the state and moves the ETag forward", async () => {
    const pid = newPlayerId();
    const { id, etag } = await createSave(app, pid);
    const state = (await freshState(app, pid)) as Record<string, unknown>;

    const res = await app.inject({
      method: "PUT",
      url: `/api/saves/${id}`,
      headers: { ...json(pid), "if-match": etag! },
      payload: { name: "Umbenannt", state: { ...state, cash: 777 } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers.etag).not.toBe(etag);

    const row = (
      await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })
    ).json().saves[0];
    expect(row).toMatchObject({ name: "Umbenannt", cash: 777 });
  });

  it("412s on a stale If-Match and reports the current tag", async () => {
    const pid = newPlayerId();
    const { id } = await createSave(app, pid);
    const state = await freshState(app, pid);
    const res = await app.inject({
      method: "PUT",
      url: `/api/saves/${id}`,
      headers: { ...json(pid), "if-match": '"1"' },
      payload: { name: "Konkurrent", state },
    });
    expect(res.statusCode).toBe(412);
    expect(res.json().currentEtag).toMatch(/^"\d+"$/);
    expect(res.headers.etag).toBe(res.json().currentEtag);
  });

  it("accepts a wildcard If-Match and a tag list", async () => {
    const pid = newPlayerId();
    const { id, etag } = await createSave(app, pid);
    const state = await freshState(app, pid);

    const wildcard = await app.inject({
      method: "PUT",
      url: `/api/saves/${id}`,
      headers: { ...json(pid), "if-match": "*" },
      payload: { state },
    });
    expect(wildcard.statusCode).toBe(200);

    const current = wildcard.headers.etag as string;
    const list = await app.inject({
      method: "PUT",
      url: `/api/saves/${id}`,
      headers: { ...json(pid), "if-match": `"999", ${current}` },
      payload: { state },
    });
    expect(list.statusCode).toBe(200);
    // Sanity: the first save's tag is genuinely stale by now.
    expect(current).not.toBe(etag);
  });

  it("keeps the existing name when the payload omits it", async () => {
    const pid = newPlayerId();
    const { id } = await createSave(app, pid, "Behalt mich");
    const state = await freshState(app, pid);
    await app.inject({
      method: "PUT",
      url: `/api/saves/${id}`,
      headers: json(pid),
      payload: { state },
    });
    const row = (
      await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })
    ).json().saves[0];
    expect(row.name).toBe("Behalt mich");
  });

  it("404s for an unknown id", async () => {
    const pid = newPlayerId();
    const state = await freshState(app, pid);
    const res = await app.inject({
      method: "PUT",
      url: "/api/saves/424242",
      headers: json(pid),
      payload: { state },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("DELETE /api/saves/:id", () => {
  it("removes the save and 404s on a second attempt", async () => {
    const pid = newPlayerId();
    const { id } = await createSave(app, pid);
    expect(
      (await app.inject({ method: "DELETE", url: `/api/saves/${id}`, headers: auth(pid) }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "DELETE", url: `/api/saves/${id}`, headers: auth(pid) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })).json().saves,
    ).toEqual([]);
  });
});

describe("player isolation", () => {
  it("hides another player's save behind 404 on every route", async () => {
    const owner = newPlayerId();
    const stranger = newPlayerId();
    const { id, etag } = await createSave(app, owner, "Privat");
    const state = await freshState(app, owner);

    const read = await app.inject({
      method: "GET",
      url: `/api/saves/${id}`,
      headers: auth(stranger),
    });
    const write = await app.inject({
      method: "PUT",
      url: `/api/saves/${id}`,
      headers: { ...json(stranger), "if-match": etag! },
      payload: { state },
    });
    const remove = await app.inject({
      method: "DELETE",
      url: `/api/saves/${id}`,
      headers: auth(stranger),
    });

    // 404, not 403 — a stranger must not even learn that the id exists.
    expect([read.statusCode, write.statusCode, remove.statusCode]).toEqual([404, 404, 404]);

    // And the owner's save is untouched.
    expect(
      (await app.inject({ method: "GET", url: `/api/saves/${id}`, headers: auth(owner) }))
        .statusCode,
    ).toBe(200);
  });

  it("keeps lists separate", async () => {
    const a = newPlayerId();
    const b = newPlayerId();
    await createSave(app, a, "A-Turm");
    await createSave(app, b, "B-Turm");

    const listOf = async (pid: string) =>
      (await app.inject({ method: "GET", url: "/api/saves", headers: auth(pid) })).json()
        .saves as Array<{ name: string }>;
    expect((await listOf(a)).map((s) => s.name)).toEqual(["A-Turm"]);
    expect((await listOf(b)).map((s) => s.name)).toEqual(["B-Turm"]);
  });
});

describe("save migration on read", () => {
  it("accepts a legacy v1 save and migrates it on the way in", async () => {
    const pid = newPlayerId();
    const state = (await freshState(app, pid)) as Record<string, unknown>;
    // Strip everything the migrations are responsible for re-adding.
    const legacy = {
      schemaVersion: 1,
      seed: 42,
      tick: 5000,
      stars: 2,
      cash: 123_456,
      rooms: state.rooms,
    };
    const { id } = await createSave(app, pid, "Uralt", legacy);
    const stored = (
      await app.inject({ method: "GET", url: `/api/saves/${id}`, headers: auth(pid) })
    ).json().state;

    expect(stored.schemaVersion).toBeGreaterThan(1);
    expect(stored.persons).toEqual([]);
    expect(stored.cash).toBe(123_456);
  });
});
