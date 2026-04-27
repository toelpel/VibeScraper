import cors from "@fastify/cors";
import sensible from "@fastify/sensible";
import Fastify from "fastify";
import { config } from "./config.js";
import { playerIdPlugin } from "./plugins/player-id.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerSaveRoutes } from "./routes/saves.js";

export async function buildServer() {
  const isProd = config.NODE_ENV === "production";
  const app = Fastify({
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
    allowedHeaders: ["Content-Type", "X-Player-Id"],
  });

  await app.register(playerIdPlugin);
  await app.register(registerHealthRoutes);
  await app.register(registerSaveRoutes, { prefix: "/api" });

  return app;
}
