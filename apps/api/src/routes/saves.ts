import { createInitialState, gameStateSchema, loadGameState } from "@vibescraper/shared";
import { and, count, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import { saves } from "../db/schema.js";

const createBody = z.object({
  name: z.string().trim().min(1).max(60),
  state: gameStateSchema,
});

const updateBody = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  state: gameStateSchema,
});

/**
 * Hard cap on slots per anonymous player. Generous enough that hobbyists with
 * a "scratch / serious / experimental" trio of towers are fine, low enough
 * that a single bad actor can't fill the table from one browser. If real
 * accounts arrive later this can become a tier (free vs subscriber).
 */
const SAVES_PER_PLAYER_LIMIT = 20;

/**
 * Format the `updatedAt` timestamp as a strong ETag. We use millisecond
 * precision (Postgres `timestamptz` keeps microseconds, but JS Date drops
 * the tail) — enough to detect a competing autosave from another tab, which
 * is the only conflict scenario this guards against.
 */
function etagFor(updatedAt: Date): string {
  return `"${updatedAt.getTime()}"`;
}

export async function registerSaveRoutes(app: FastifyInstance) {
  // Quick helper for "start new game" — does not persist.
  app.get("/saves/new", async () => createInitialState());

  // List current player's saves, newest first. We also extract `completedAt`
  // from the JSONB state so the saves list can show a crown badge for
  // wedding-completed towers without paying the cost of returning the full
  // state blob.
  app.get("/saves", async (req) => {
    const rows = await db
      .select({
        id: saves.id,
        name: saves.name,
        stars: saves.stars,
        cash: saves.cash,
        tick: saves.tick,
        createdAt: saves.createdAt,
        updatedAt: saves.updatedAt,
        // `string | null`, not `number | null`: the postgres driver hands
        // bigint back as a string to avoid silent precision loss. The old
        // `sql<number | null>` was a lie that survived typecheck and shipped
        // a string to the client, where lib/api.ts declares it a number.
        // Ticks fit comfortably in a JS number, so the cast below is lossless.
        completedAt: sql<string | null>`(state->>'completedAt')::bigint`.as("completedAt"),
      })
      .from(saves)
      .where(eq(saves.owner, req.playerId))
      .orderBy(desc(saves.updatedAt))
      .limit(50);
    return {
      saves: rows.map((r) => ({
        ...r,
        completedAt: r.completedAt == null ? null : Number(r.completedAt),
      })),
    };
  });

  // Full state for one save. Sets ETag on the response so the client can
  // send `If-Match` on its next PUT (multi-tab conflict guard).
  app.get<{ Params: { id: string } }>("/saves/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: "invalid id" });
    const [row] = await db
      .select()
      .from(saves)
      .where(and(eq(saves.id, id), eq(saves.owner, req.playerId)))
      .limit(1);
    if (!row) return reply.code(404).send({ error: "not found" });
    // Touch last-accessed so the future cleanup job knows this save is
    // actively played, even if the player never autosaves (paused tower).
    await db
      .update(saves)
      .set({ lastAccessedAt: new Date() })
      .where(eq(saves.id, id));
    reply.header("ETag", etagFor(row.updatedAt));
    return { id: row.id, name: row.name, state: loadGameState(row.state), updatedAt: row.updatedAt.toISOString() };
  });

  // Create a new save slot. Enforces the per-player quota.
  app.post("/saves", async (req, reply) => {
    const body = createBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.message });

    const [{ value: existingCount } = { value: 0 }] = await db
      .select({ value: count() })
      .from(saves)
      .where(eq(saves.owner, req.playerId));
    if (existingCount >= SAVES_PER_PLAYER_LIMIT) {
      return reply.code(409).send({
        error: `save limit reached (${SAVES_PER_PLAYER_LIMIT}). Lösche einen alten Turm um Platz zu schaffen.`,
      });
    }

    const state = loadGameState(body.data.state);
    const [row] = await db
      .insert(saves)
      .values({
        owner: req.playerId,
        name: body.data.name,
        state,
        stars: state.stars,
        cash: state.cash,
        tick: state.tick,
      })
      .returning({ id: saves.id, createdAt: saves.createdAt, updatedAt: saves.updatedAt });
    if (row) reply.header("ETag", etagFor(row.updatedAt));
    return reply.code(201).send(row);
  });

  // Update an existing save (overwrite state). Also used for autosave.
  // Honors `If-Match` for multi-tab conflict detection: if the client's ETag
  // is stale, we 412 instead of silently overwriting another tab's progress.
  app.put<{ Params: { id: string } }>("/saves/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: "invalid id" });
    const body = updateBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.message });

    const [current] = await db
      .select({ updatedAt: saves.updatedAt })
      .from(saves)
      .where(and(eq(saves.id, id), eq(saves.owner, req.playerId)))
      .limit(1);
    if (!current) return reply.code(404).send({ error: "not found" });

    const ifMatch = req.headers["if-match"];
    if (typeof ifMatch === "string" && ifMatch !== "*") {
      const expected = etagFor(current.updatedAt);
      // Tolerate a list of tags ("a","b") per RFC; we only generate one.
      const provided = ifMatch.split(",").map((s) => s.trim());
      if (!provided.includes(expected)) {
        reply.header("ETag", expected);
        return reply.code(412).send({ error: "stale save — another tab wrote first", currentEtag: expected });
      }
    }

    const state = loadGameState(body.data.state);
    const now = new Date();
    const patch: Record<string, unknown> = {
      state,
      stars: state.stars,
      cash: state.cash,
      tick: state.tick,
      updatedAt: now,
      lastAccessedAt: now,
    };
    if (body.data.name) patch.name = body.data.name;
    const result = await db
      .update(saves)
      .set(patch)
      .where(and(eq(saves.id, id), eq(saves.owner, req.playerId)))
      .returning({ id: saves.id, updatedAt: saves.updatedAt });
    if (result.length === 0) return reply.code(404).send({ error: "not found" });
    if (result[0]) reply.header("ETag", etagFor(result[0].updatedAt));
    return { id, updatedAt: result[0]?.updatedAt.toISOString() };
  });

  app.delete<{ Params: { id: string } }>("/saves/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: "invalid id" });
    const result = await db
      .delete(saves)
      .where(and(eq(saves.id, id), eq(saves.owner, req.playerId)))
      .returning({ id: saves.id });
    if (result.length === 0) return reply.code(404).send({ error: "not found" });
    return { id };
  });
}
