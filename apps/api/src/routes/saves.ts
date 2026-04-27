import { createInitialState, gameStateSchema, loadGameState } from "@vibescraper/shared";
import { and, desc, eq, sql } from "drizzle-orm";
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
        completedAt: sql<number | null>`(state->>'completedAt')::bigint`.as("completedAt"),
      })
      .from(saves)
      .where(eq(saves.owner, req.playerId))
      .orderBy(desc(saves.updatedAt))
      .limit(50);
    return { saves: rows };
  });

  // Full state for one save.
  app.get<{ Params: { id: string } }>("/saves/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: "invalid id" });
    const [row] = await db
      .select()
      .from(saves)
      .where(and(eq(saves.id, id), eq(saves.owner, req.playerId)))
      .limit(1);
    if (!row) return reply.code(404).send({ error: "not found" });
    return { id: row.id, name: row.name, state: loadGameState(row.state) };
  });

  // Create a new save slot.
  app.post("/saves", async (req, reply) => {
    const body = createBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.message });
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
      .returning({ id: saves.id, createdAt: saves.createdAt });
    return reply.code(201).send(row);
  });

  // Update an existing save (overwrite state). Also used for autosave.
  app.put<{ Params: { id: string } }>("/saves/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return reply.code(400).send({ error: "invalid id" });
    const body = updateBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.message });
    const state = loadGameState(body.data.state);
    const patch: Record<string, unknown> = {
      state,
      stars: state.stars,
      cash: state.cash,
      tick: state.tick,
      updatedAt: new Date(),
    };
    if (body.data.name) patch.name = body.data.name;
    const result = await db
      .update(saves)
      .set(patch)
      .where(and(eq(saves.id, id), eq(saves.owner, req.playerId)))
      .returning({ id: saves.id });
    if (result.length === 0) return reply.code(404).send({ error: "not found" });
    return { id };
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
