import { Router } from "express";
import { env } from "../config/env.js";
import { checkDatabaseHealth } from "../config/database.js";
import { checkChromaHealth } from "../ai/chromaClient.js";

const router = Router();

router.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "apiwatch-server",
    version: "2.0.0",
    demoMode: env.demoMode,
    aiConfigured: Boolean(env.ai.googleApiKey),
    smtpConfigured: Boolean(env.smtp.host),
    timestamp: new Date().toISOString(),
  });
});

router.get("/ready", async (_req, res) => {
  const [mysql, chroma] = await Promise.all([
    checkDatabaseHealth(),
    checkChromaHealth(),
  ]);

  const ready = mysql.ok;
  res.status(ready ? 200 : 503).json({
    ready,
    dependencies: {
      mysql,
      chromadb: chroma,
      geminiConfigured: Boolean(env.ai.googleApiKey),
      smtpConfigured: Boolean(env.smtp.host),
    },
    timestamp: new Date().toISOString(),
  });
});

export default router;
