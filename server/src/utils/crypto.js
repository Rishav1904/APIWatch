import crypto from "node:crypto";
import { env } from "../config/env.js";

function getKeyBuffer() {
  const hex = env.encryptionKey;
  if (!hex || hex.length !== 64 || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error("ENCRYPTION_KEY must be a 64-character hexadecimal string (32 bytes)");
  }
  return Buffer.from(hex, "hex");
}

export function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

export function encryptSecret(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === "") return null;
  const text = typeof plaintext === "string" ? plaintext : JSON.stringify(plaintext);
  const key = getKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(payload) {
  if (!payload) return null;
  const parts = String(payload).split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted payload format");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getKeyBuffer();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivHex, "hex"),
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskSecret(value) {
  if (!value) return "";
  const str = String(value);
  if (str.length <= 6) return "••••••";
  return `${str.slice(0, 2)}${"•".repeat(Math.min(10, str.length - 4))}${str.slice(-2)}`;
}

export function maskAuthConfig(authType, rawConfig) {
  if (!rawConfig || authType === "NONE") return null;
  const cfg = typeof rawConfig === "string" ? safeJsonParse(rawConfig, {}) : rawConfig;
  if (authType === "BEARER") {
    return { token: cfg.token ? maskSecret(cfg.token) : "", hasToken: Boolean(cfg.token) };
  }
  if (authType === "API_KEY") {
    return {
      in: cfg.in || "header",
      key: cfg.key || "X-API-Key",
      value: cfg.value ? maskSecret(cfg.value) : "",
      hasValue: Boolean(cfg.value),
    };
  }
  if (authType === "BASIC") {
    return {
      username: cfg.username || "",
      password: cfg.password ? maskSecret(cfg.password) : "",
      hasPassword: Boolean(cfg.password),
    };
  }
  return null;
}

export function safeJsonParse(str, fallback = null) {
  if (str === null || str === undefined) return fallback;
  if (typeof str === "object") return str;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
