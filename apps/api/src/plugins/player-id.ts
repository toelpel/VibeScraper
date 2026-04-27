import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin/plugin.js";

declare module "fastify" {
  interface FastifyRequest {
    playerId: string;
  }
}

const HEADER = "x-player-id";
const RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function impl(app: FastifyInstance) {
  app.addHook("onRequest", async (req: FastifyRequest, reply) => {
    if (req.url === "/health") return;
    const raw = req.headers[HEADER];
    const id = Array.isArray(raw) ? raw[0] : raw;
    if (!id || !RE.test(id)) {
      return reply.code(400).send({ error: "missing or malformed X-Player-Id header" });
    }
    req.playerId = id.toLowerCase();
  });
}

/**
 * Attaches the `X-Player-Id` header (a UUID generated client-side) onto the
 * request as `request.playerId`. Returns 400 if the header is missing or
 * malformed. Wrapped in fastify-plugin so the hook applies globally.
 */
export const playerIdPlugin = fp(impl);
