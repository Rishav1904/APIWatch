import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env first, then server/.env if present, regardless of workspace CWD
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

function parseCsv(val) {
  if (!val) return [];
  return val
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseBool(val, fallback = false) {
  if (val === undefined || val === "") return fallback;
  return ["true", "1", "yes"].includes(String(val).toLowerCase());
}

function parseIntOr(val, fallback) {
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : fallback;
}

const nodeEnv = process.env.NODE_ENV || "development";
const isProd = nodeEnv === "production";
const isTest = nodeEnv === "test";

const chromaHost = process.env.CHROMA_HOST || "127.0.0.1";
const chromaPort = parseIntOr(process.env.CHROMA_PORT, 8000);
const chromaUrl = process.env.CHROMA_URL || `http://${chromaHost}:${chromaPort}`;

export const env = {
  nodeEnv,
  isProd,
  isTest,
  logLevel: process.env.LOG_LEVEL || (isTest ? "silent" : "info"),
  port: parseIntOr(process.env.PORT, 5050),
  clientPort: parseIntOr(process.env.CLIENT_PORT, 5173),
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  backendUrl: process.env.BACKEND_URL || `http://localhost:${parseIntOr(process.env.PORT, 5050)}`,
  corsOrigins: parseCsv(
    process.env.CORS_ORIGINS || "http://localhost:5173,http://localhost:5050",
  ),

  demoMode: parseBool(process.env.DEMO_MODE, !isProd),
  demoApiPort: parseIntOr(process.env.DEMO_API_PORT, 5062),
  demoApiUrl: process.env.DEMO_API_URL || "http://127.0.0.1:5062",
  allowDemoLocalhost: parseBool(process.env.ALLOW_DEMO_LOCALHOST, !isProd),

  db: {
    host: process.env.DB_HOST || "127.0.0.1",
    port: parseIntOr(process.env.DB_PORT, 3306),
    name: process.env.DB_NAME || "apiwatch",
    user: process.env.DB_USER || "apiwatch",
    password: process.env.DB_PASSWORD || "apiwatch_dev_password",
    poolSize: parseIntOr(process.env.DB_POOL_SIZE, 15),
  },

  auth: {
    jwtAccessSecret:
      process.env.JWT_ACCESS_SECRET ||
      (isProd ? "" : "dev_access_secret_apiwatch_change_in_production_32chars"),
    jwtRefreshSecret:
      process.env.JWT_REFRESH_SECRET ||
      (isProd ? "" : "dev_refresh_secret_apiwatch_change_in_production_32chars"),
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
    refreshExpiresDays: parseIntOr(process.env.JWT_REFRESH_EXPIRES_DAYS, 7),
    cookieSecure: parseBool(process.env.COOKIE_SECURE, isProd),
  },

  encryptionKey:
    process.env.ENCRYPTION_KEY ||
    (isProd
      ? ""
      : "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),

  monitoring: {
    allowedHosts: parseCsv(process.env.ALLOWED_HOSTS),
    maxConcurrent: parseIntOr(process.env.MAX_CONCURRENT_MONITORS, 10),
    schedulerPollMs: parseIntOr(process.env.SCHEDULER_POLL_MS, 2000),
    jobLeaseSeconds: parseIntOr(process.env.SCHEDULER_JOB_LEASE_SECONDS, 60),
    defaultRequestTimeoutMs: parseIntOr(process.env.DEFAULT_REQUEST_TIMEOUT_MS, 5000),
    retentionDays: parseIntOr(process.env.MONITOR_RETENTION_DAYS, 30),
    maxResponseBytes: parseIntOr(process.env.MAX_RESPONSE_BYTES, 1048576),
    flappingWindowMinutes: parseIntOr(process.env.FLAPPING_WINDOW_MINUTES, 15),
    flappingThreshold: parseIntOr(process.env.FLAPPING_THRESHOLD, 4),
  },

  jobs: {
    indexingPollMs: parseIntOr(process.env.INDEXING_POLL_MS, 5000),
    indexingLeaseSeconds: parseIntOr(process.env.INDEXING_JOB_LEASE_SECONDS, 120),
  },

  ai: {
    googleApiKey: process.env.GOOGLE_API_KEY || "",
    geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    embedModel: process.env.EMBED_MODEL || "gemini-embedding-001",
    chromaHost,
    chromaPort,
    chromaUrl,
    chromaTenant: process.env.CHROMA_TENANT || "default_tenant",
    chromaDatabase: process.env.CHROMA_DATABASE || "default_database",
    chromaDocsCollection: process.env.CHROMA_DOCS_COLLECTION || "apiwatch_documents",
    chromaIncidentsCollection: process.env.CHROMA_INCIDENTS_COLLECTION || "apiwatch_incidents",
    chunkSize: parseIntOr(process.env.RAG_CHUNK_SIZE, 800),
    chunkOverlap: parseIntOr(process.env.RAG_CHUNK_OVERLAP, 120),
    minSimilarity: Number.parseFloat(process.env.RAG_MIN_SIMILARITY || "0.35"),
  },

  smtp: {
    host: process.env.SMTP_HOST || "",
    port: parseIntOr(process.env.SMTP_PORT, 587),
    secure: parseBool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    from: process.env.SMTP_FROM || "APIWatch Alerts <alerts@apiwatch.local>",
  },
};

export function validateRequiredEnv() {
  const errors = [];
  if (!env.db.host) errors.push("DB_HOST is required");
  if (!env.db.name) errors.push("DB_NAME is required");
  if (!env.db.user) errors.push("DB_USER is required");
  if (env.db.poolSize < 1 || env.db.poolSize > 200) {
    errors.push("DB_POOL_SIZE must be between 1 and 200");
  }
  if (!Number.isInteger(env.port) || env.port < 1 || env.port > 65535) {
    errors.push("PORT must be a valid TCP port (1-65535)");
  }

  if (env.isProd) {
    if (!env.auth.jwtAccessSecret || env.auth.jwtAccessSecret.length < 32) {
      errors.push("JWT_ACCESS_SECRET must be at least 32 characters in production");
    }
    if (!env.auth.jwtRefreshSecret || env.auth.jwtRefreshSecret.length < 32) {
      errors.push("JWT_REFRESH_SECRET must be at least 32 characters in production");
    }
    if (!env.encryptionKey || !/^[0-9a-fA-F]{64}$/.test(env.encryptionKey)) {
      errors.push("ENCRYPTION_KEY must be a 64-character hex string in production");
    }
  } else if (env.encryptionKey && !/^[0-9a-fA-F]{64}$/.test(env.encryptionKey)) {
    errors.push("ENCRYPTION_KEY must be a 64-character hex string");
  }

  if (errors.length > 0) {
    throw new Error(
      `Invalid environment configuration:\n - ${errors.join("\n - ")}\nRefer to .env.example for required settings.`,
    );
  }
}
