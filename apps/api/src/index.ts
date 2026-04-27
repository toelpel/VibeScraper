import { config } from "./config.js";
import { runMigrations } from "./db/auto-migrate.js";
import { buildServer } from "./server.js";

const app = await buildServer();

try {
  await runMigrations();
  app.log.info("migrations applied");
  await app.listen({ host: config.API_HOST, port: config.API_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
