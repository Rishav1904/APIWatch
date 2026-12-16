import { runMigrations } from "./migrate.js";
import { runSeed } from "./seed.js";
import { closePool } from "../src/config/database.js";
import { logger } from "../src/config/logger.js";

async function initDatabase() {
  logger.info("Initializing APIWatch MySQL database...");
  await runMigrations();
  await runSeed();
  logger.info("Database initialization complete.");
}

initDatabase()
  .then(async () => {
    await closePool();
    process.exit(0);
  })
  .catch(async (err) => {
    logger.error({ err }, "Database initialization failed");
    await closePool();
    process.exit(1);
  });
