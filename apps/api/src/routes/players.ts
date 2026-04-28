import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import { players } from "../db/schema.js";
import { generateRecoveryCode, hashRecoveryCode, normalizeRecoveryCode } from "../lib/recovery.js";

const recoverBody = z.object({ code: z.string().min(8).max(40) });

export async function registerPlayerRoutes(app: FastifyInstance) {
  /**
   * Look up the calling player's registration status. Used by the StartScreen
   * to decide whether to nag the player into noting down a recovery code.
   * Always succeeds — an unregistered player just gets `hasRecoveryCode:false`.
   */
  app.get("/player/me", async (req) => {
    const [row] = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.id, req.playerId))
      .limit(1);
    return { playerId: req.playerId, hasRecoveryCode: !!row };
  });

  /**
   * Generate and bind a recovery code to the calling player. Idempotent in the
   * sense that the player can call it once: a second call returns 409 because
   * we've already burned a hash for this id and the plain code is unrecoverable.
   * The plain code is returned exactly once — the client is responsible for
   * showing it to the player and for offering download/copy.
   */
  app.post("/player/register", async (req, reply) => {
    const [existing] = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.id, req.playerId))
      .limit(1);
    if (existing) {
      return reply.code(409).send({ error: "already registered" });
    }

    // Loop on the very-unlikely UNIQUE collision so the caller doesn't see
    // a 500. Three tries is wildly more than 80 bits of entropy needs.
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = generateRecoveryCode();
      const hash = hashRecoveryCode(code.replace(/-/g, ""));
      try {
        await db.insert(players).values({ id: req.playerId, recoveryHash: hash });
        return reply.code(201).send({ recoveryCode: code });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("players_recovery_hash_unique")) continue;
        throw err;
      }
    }
    return reply.code(500).send({ error: "could not generate unique code, please retry" });
  });

  /**
   * Exchange a recovery code for the original `playerId`. Unauthenticated by
   * design — the recovery code IS the credential. Rate-limit (configured at
   * the server level) prevents brute-forcing the 80-bit space.
   *
   * The header `X-Player-Id` is still required (the global hook enforces it),
   * but its value is ignored here: we deliberately accept any UUID so a fresh
   * browser without a registered account can call this. The client overwrites
   * its localStorage with the returned id immediately afterwards.
   */
  app.post("/player/recover", async (req, reply) => {
    const body = recoverBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "invalid body" });
    const normalized = normalizeRecoveryCode(body.data.code);
    if (!normalized) return reply.code(400).send({ error: "invalid code format" });
    const hash = hashRecoveryCode(normalized);
    const [row] = await db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.recoveryHash, hash))
      .limit(1);
    if (!row) return reply.code(404).send({ error: "unknown code" });
    await db
      .update(players)
      .set({ recoveredAt: new Date() })
      .where(eq(players.id, row.id));
    return { playerId: row.id };
  });
}
