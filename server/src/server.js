import { createServer } from "node:http";
import { Server } from "socket.io";
import { env, validateRequiredEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { closePool, checkDatabaseHealth } from "./config/database.js";
import { createApp } from "./app.js";
import { attachSocketServer } from "./sockets/socketManager.js";
import { startScheduler, stopScheduler } from "./scheduler/monitoringScheduler.js";
import { startIndexingWorker, stopIndexingWorker } from "./jobs/indexingWorker.js";

validateRequiredEnv();

const app = createApp();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: env.corsOrigins,
    credentials: true,
  },
});

attachSocketServer(io);

async function bootstrap() {
  const dbHealth = await checkDatabaseHealth();
  if (!dbHealth.ok) {
    logger.warn(
      { error: dbHealth.error },
      "MySQL is not reachable at startup. Ensure MySQL is running and migrations have been applied.",
    );
  }

  httpServer.listen(env.port, () => {
    logger.info(
      { port: env.port, demoMode: env.demoMode, aiConfigured: Boolean(env.ai.googleApiKey) },
      `APIWatch server listening on http://localhost:${env.port}`,
    );
  });

  if (dbHealth.ok) {
    await startScheduler();
    startIndexingWorker();
  }
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Graceful shutdown initiated");

  stopIndexingWorker();
  await stopScheduler();

  await new Promise((resolve) => httpServer.close(resolve));
  await new Promise((resolve) => io.close(resolve));
  await closePool();

  logger.info("APIWatch server shut down cleanly");
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "Unhandled promise rejection");
});

bootstrap().catch((err) => {
  logger.error({ err }, "Failed to start APIWatch server");
  process.exit(1);
});
