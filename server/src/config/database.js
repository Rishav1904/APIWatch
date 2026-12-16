import mysql from "mysql2/promise";
import { env } from "./env.js";
import { logger } from "./logger.js";

let pool = null;

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
      database: env.db.name,
      waitForConnections: true,
      connectionLimit: env.db.poolSize,
      queueLimit: 0,
      timezone: "Z",
      dateStrings: false,
      decimalNumbers: true,
      multipleStatements: false,
    });
  }
  return pool;
}

export async function query(sql, params = []) {
  const [rows] = await getPool().execute(sql, params);
  return rows;
}

export async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

const TRANSIENT_LOCK_CODES = new Set(["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"]);

export async function withTransaction(fn, { maxRetries = 3 } = {}) {
  let attempt = 0;
  while (true) {
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch (rollbackErr) {
        logger.error({ err: rollbackErr }, "Transaction rollback failed");
      }
      attempt += 1;
      if (TRANSIENT_LOCK_CODES.has(err?.code) && attempt <= maxRetries) {
        const jitterMs = 20 + Math.floor(Math.random() * 40) * attempt;
        logger.warn({ code: err.code, attempt }, "Retrying transaction after transient DB lock");
        await new Promise((r) => setTimeout(r, jitterMs));
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}

export async function checkDatabaseHealth() {
  try {
    await query("SELECT 1 AS ok");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
