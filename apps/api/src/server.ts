import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import sensible from "@fastify/sensible";
import Fastify from "fastify";
import { config } from "./config.js";
import { playerIdPlugin } from "./plugins/player-id.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerPlayerRoutes } from "./routes/players.js";
import { registerSaveRoutes } from "./routes/saves.js";

export async function buildServer() {
  const isProd = config.NODE_ENV === "production";
  const app = Fastify({
    // 2 MB hard cap. Authoritative `GameState` for a long-running tower with
    // ~hundreds of rooms + persons sits at ~150–400 KB; 2 MB leaves headroom
    // for a maxed-out album of 24 thumbnails (~96 KB each ≈ 2.3 MB worst-
    // case but the album is FIFO-bounded long before that).
    bodyLimit: 2 * 1024 * 1024,
    logger: isProd
      ? { level: "info" }
      : {
          level: "debug",
          transport: {
            target: "pino-pretty",
            options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" },
          },
        },
  });

  await app.register(sensible);
  await app.register(cors, {
    origin: config.NODE_ENV === "production" ? false : true,
    // Explizit, nicht auf den Default verlassen: @fastify/cors 11 hat den
    // Default von GET,HEAD,PUT,PATCH,POST,DELETE auf GET,HEAD,POST verengt.
    // Ohne diese Zeile lehnt der Browser die Preflights fuer
    // `PUT /api/saves/:id` und `DELETE /api/saves/:id` ab — still, und erst
    // dann, wenn Web und API auf getrennten Origins laufen.
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "X-Player-Id", "If-Match"],
    exposedHeaders: ["ETag"],
  });

  // Global rate limit. Keyed by `X-Player-Id` when present (so abusive bots
  // can't bypass by IP-rotating), with the IP as a fallback for the
  // unauthenticated /player/recover route. Numbers are sized for autosave
  // every 20s × multiple tabs + occasional bursts during placement.
  await app.register(rateLimit, {
    global: true,
    max: 120,
    timeWindow: "1 minute",
    keyGenerator: (req) => {
      const raw = req.headers["x-player-id"];
      const id = Array.isArray(raw) ? raw[0] : raw;
      return id && /^[0-9a-f-]{36}$/i.test(id) ? `pid:${id.toLowerCase()}` : `ip:${req.ip}`;
    },
    // @fastify/rate-limit *wirft* den Rueckgabewert dieses Builders. Ein
    // nacktes Objekt ist kein Error und traegt keinen Status, weshalb Fastify
    // daraus einen 500er machte statt eines 429ers — RecoverDialog.vue prueft
    // auf `status === 429` und zeigte seine Meldung deshalb nie an.
    // `statusCode` kommt aus dem Context (429, bzw. 403 wenn gebannt).
    errorResponseBuilder: (_req, ctx) => {
      const err = new Error("rate limit exceeded") as Error & {
        statusCode: number;
        retryAfterSec: number;
      };
      err.statusCode = ctx.statusCode;
      err.retryAfterSec = Math.ceil(ctx.ttl / 1000);
      return err;
    },
  });

  await app.register(playerIdPlugin);
  await app.register(registerHealthRoutes);
  await app.register(
    async (scope) => {
      await scope.register(registerSaveRoutes);
      await scope.register(registerPlayerRoutes);
    },
    { prefix: "/api" },
  );

  return app;
}
