import pino from "pino";
import { env } from "./env.js";

const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "password",
  "passwordHash",
  "token",
  "refreshToken",
  "accessToken",
  "apiKey",
  "authConfig",
  "headers.authorization",
  "headers['x-api-key']",
];

export const logger = pino({
  level: env.logLevel,
  redact: {
    paths: redactPaths,
    censor: "[REDACTED]",
  },
  base: {
    service: "apiwatch-server",
    env: env.nodeEnv,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});
