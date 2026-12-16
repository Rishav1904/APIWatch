import os from "node:os";
import cron from "node-cron";
import { env } from "../config/env.js";
import { query, queryOne, withTransaction } from "../config/database.js";
import { logger } from "../config/logger.js";
import { probeEndpointWithRetries } from "./httpProbe.js";
import { getEndpointHeaders } from "../repositories/endpointRepository.js";
import { processMonitoringResultForIncident } from "../services/incidentService.js";
import { processLatencyAnomaly } from "../services/anomalyService.js";
import { emitWorkspaceEvent } from "../sockets/socketManager.js";

const WORKER_ID = `${os.hostname()}-${process.pid}`;
const MAX_RECOVERY_ATTEMPTS = 3;
let pollTimer = null;
let recoveryTimer = null;
let retentionCron = null;
let isShuttingDown = false;
let isTickRunning = false;
let isRecoveryRunning = false;
const activeChecks = new Set();
const recoveryAttempts = new Map();

/**
 * Recovers stale RUNNING monitoring jobs left behind by an unexpected server crash or expired lease.
 */
export async function recoverStaleJobs() {
  const res = await query(
    `UPDATE monitoring_jobs
     SET status = 'FAILED', finished_at = UTC_TIMESTAMP(3), error_message = 'Recovered expired worker lease'
     WHERE status IN ('QUEUED', 'RUNNING')
       AND COALESCE(locked_at, created_at) < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? SECOND)`,
    [env.monitoring.jobLeaseSeconds],
  );
  if (res.affectedRows > 0) {
    logger.warn({ recovered: res.affectedRows }, "Recovered expired monitoring jobs");
  }
}

/**
 * Shared DB-backed job claiming mechanism used by BOTH scheduled and manual checks.
 * Prevents overlapping checks for the same endpoint and avoids letting manual checks
 * alter the endpoint's scheduled `next_check_at`.
 */
export async function claimMonitoringJob(endpointId, { manual = false } = {}) {
  return withTransaction(async (conn) => {
    const [epRows] = await conn.execute("SELECT * FROM endpoints WHERE id = ? FOR UPDATE", [endpointId]);
    const ep = epRows[0];
    if (!ep) return { status: "NOT_FOUND" };
    if (!manual && !ep.enabled) return { status: "DISABLED" };

    // Expire any stale lock beyond lease window before checking active lock
    await conn.execute(
      `UPDATE monitoring_jobs
       SET status = 'FAILED', finished_at = UTC_TIMESTAMP(3), error_message = 'Lease expired before completion'
       WHERE endpoint_id = ? AND status IN ('QUEUED', 'RUNNING')
         AND locked_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? SECOND)`,
      [ep.id, env.monitoring.jobLeaseSeconds],
    );

    const [runningRows] = await conn.execute(
      `SELECT id, locked_by FROM monitoring_jobs
       WHERE endpoint_id = ? AND status IN ('QUEUED', 'RUNNING')
         AND locked_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? SECOND)
       LIMIT 1 FOR UPDATE`,
      [ep.id, env.monitoring.jobLeaseSeconds],
    );
    if (runningRows.length > 0) {
      return { status: "BUSY", lockedBy: runningRows[0].locked_by };
    }

    // Only scheduled checks advance next_check_at
    if (!manual) {
      const nextCheckAt = new Date(Date.now() + (ep.interval_seconds || 60) * 1000);
      await conn.execute("UPDATE endpoints SET next_check_at = ? WHERE id = ?", [nextCheckAt, ep.id]);
    }

    const [ins] = await conn.execute(
      `INSERT INTO monitoring_jobs (workspace_id, endpoint_id, status, locked_by, locked_at, scheduled_for, started_at, attempts)
       VALUES (?, ?, 'RUNNING', ?, UTC_TIMESTAMP(3), COALESCE(?, UTC_TIMESTAMP(3)), UTC_TIMESTAMP(3), 1)`,
      [ep.workspace_id, ep.id, WORKER_ID, manual ? new Date() : ep.next_check_at || new Date()],
    );
    return { status: "CLAIMED", jobId: ins.insertId, endpoint: ep };
  });
}

export async function runEndpointCheck(endpointOrId, { manual = false } = {}) {
  if (!endpointOrId) return null;
  const endpointId = typeof endpointOrId === "object" ? endpointOrId.id : Number(endpointOrId);

  const claim = await claimMonitoringJob(endpointId, { manual });
  if (claim.status === "BUSY") {
    return { busy: true, lockedBy: claim.lockedBy };
  }
  if (claim.status !== "CLAIMED") {
    return null;
  }

  const { jobId, endpoint } = claim;

  try {
    const headerRows = await getEndpointHeaders(endpoint.id);
    const probe = await probeEndpointWithRetries(endpoint, headerRows);
    const checkedAt = new Date();

    // Verify endpoint was not deleted while outbound HTTP probe was in flight
    const stillExists = await queryOne("SELECT * FROM endpoints WHERE id = ?", [endpoint.id]);
    if (!stillExists) {
      await query(
        "UPDATE monitoring_jobs SET status = 'FAILED', finished_at = UTC_TIMESTAMP(3), error_message = 'Endpoint deleted during check' WHERE id = ?",
        [jobId],
      ).catch(() => {});
      return null;
    }

    // Manual checks are marked processed immediately because they are excluded from scheduled analytics,
    // anomaly baselines, and automatic incident counters.
    const insertRes = await query(
      `INSERT INTO monitoring_results (
        workspace_id, endpoint_id, job_id, status_code, response_time_ms,
        response_size_bytes, is_success, is_degraded, error_category,
        error_message, retry_count, is_seeded, is_manual, checked_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        endpoint.workspace_id,
        endpoint.id,
        jobId,
        probe.statusCode,
        probe.responseTimeMs,
        probe.responseSizeBytes || 0,
        probe.isSuccess ? 1 : 0,
        probe.isDegraded ? 1 : 0,
        probe.errorCategory,
        probe.errorMessage ? probe.errorMessage.slice(0, 500) : null,
        probe.retryCount || 0,
        manual ? 1 : 0,
        checkedAt,
        manual ? checkedAt : null,
      ],
    );

    const monitoringResult = await queryOne(
      "SELECT * FROM monitoring_results WHERE id = ?",
      [insertRes.insertId],
    );

    const prevHealth = stillExists.health_status;
    let incidentOutcome = null;
    let anomalyOutcome = null;

    if (!manual) {
      await query(
        `UPDATE endpoints
         SET last_checked_at = IF(last_checked_at IS NULL OR last_checked_at <= ?, ?, last_checked_at),
             last_status_code = IF(last_checked_at IS NULL OR last_checked_at <= ?, ?, last_status_code),
             last_latency_ms = IF(last_checked_at IS NULL OR last_checked_at <= ?, ?, last_latency_ms),
             last_error_category = IF(last_checked_at IS NULL OR last_checked_at <= ?, ?, last_error_category)
         WHERE id = ?`,
        [
          checkedAt,
          checkedAt,
          checkedAt,
          probe.statusCode,
          checkedAt,
          probe.responseTimeMs,
          checkedAt,
          probe.errorCategory,
          endpoint.id,
        ],
      );

      // Run deterministic incident deduplication + anomaly detection (AI never blocks monitoring!)
      incidentOutcome = await processMonitoringResultForIncident({
        endpoint: stillExists,
        monitoringResult,
      });
      anomalyOutcome = await processLatencyAnomaly({
        endpoint: stillExists,
        monitoringResult,
      });
    }

    await query(
      "UPDATE monitoring_jobs SET status = 'COMPLETED', finished_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [jobId],
    );

    const updatedEndpoint = await queryOne("SELECT * FROM endpoints WHERE id = ?", [endpoint.id]);

    emitWorkspaceEvent(endpoint.workspace_id, "monitor:result", {
      endpointId: endpoint.id,
      manual,
      result: monitoringResult,
      healthStatus: updatedEndpoint?.health_status,
      anomaly: anomalyOutcome?.anomalyEvent || null,
    });

    if (!manual && updatedEndpoint && updatedEndpoint.health_status !== prevHealth) {
      emitWorkspaceEvent(endpoint.workspace_id, "endpoint:health_changed", {
        endpointId: endpoint.id,
        previousHealth: prevHealth,
        healthStatus: updatedEndpoint.health_status,
      });
    }

    return {
      busy: false,
      manual,
      result: monitoringResult,
      incidentOutcome,
      anomalyOutcome,
      healthStatus: updatedEndpoint?.health_status,
    };
  } catch (err) {
    logger.error({ err, endpointId: endpoint.id, jobId }, "Monitoring check execution failed");
    await query(
      "UPDATE monitoring_jobs SET status = 'FAILED', finished_at = UTC_TIMESTAMP(3), error_message = ? WHERE id = ?",
      [err.message?.slice(0, 500) || "Unknown error", jobId],
    ).catch(() => {});
    return null;
  }
}

/**
 * Recovers scheduled monitoring results left with `processed_at IS NULL` after unexpected interruptions.
 * Uses bounded retries (max 3) and relies on durable `processed_monitoring_results` idempotency.
 */
export async function recoverUnprocessedMonitoringResults({
  minAgeSeconds = 10,
  limit = 50,
  suppressNotifications = true,
} = {}) {
  if (isShuttingDown || isRecoveryRunning) return { recovered: 0, failed: 0 };
  isRecoveryRunning = true;
  let recovered = 0;
  let failed = 0;

  try {
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    const rows = await query(
      `SELECT mr.*, e.id AS ep_id, e.workspace_id AS ep_ws_id, e.name AS ep_name,
              e.method AS ep_method, e.url AS ep_url, e.environment AS ep_environment,
              e.failure_threshold, e.recovery_threshold, e.tags_json
       FROM monitoring_results mr
       JOIN endpoints e ON e.id = mr.endpoint_id
       WHERE mr.processed_at IS NULL
         AND mr.is_manual = 0
         AND mr.is_seeded = 0
         AND mr.checked_at <= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? SECOND)
       ORDER BY mr.checked_at ASC, mr.id ASC
       LIMIT ${safeLimit}`,
      [Math.max(0, Number(minAgeSeconds) || 0)],
    );

    for (const row of rows) {
      if (isShuttingDown) break;
      const attempts = recoveryAttempts.get(row.id) || 0;
      if (attempts >= MAX_RECOVERY_ATTEMPTS) {
        await withTransaction(async (conn) => {
          await conn.execute(
            `INSERT IGNORE INTO processed_monitoring_results (monitoring_result_id, workspace_id, endpoint_id, outcome)
             VALUES (?, ?, ?, 'RECOVERY_MAX_RETRIES_EXCEEDED')`,
            [row.id, row.workspace_id, row.endpoint_id],
          );
          await conn.execute("UPDATE monitoring_results SET processed_at = UTC_TIMESTAMP(3) WHERE id = ?", [
            row.id,
          ]);
        });
        recoveryAttempts.delete(row.id);
        failed += 1;
        continue;
      }

      recoveryAttempts.set(row.id, attempts + 1);

      try {
        const endpoint = {
          id: row.ep_id,
          workspace_id: row.ep_ws_id,
          name: row.ep_name,
          method: row.ep_method,
          url: row.ep_url,
          environment: row.ep_environment,
          failure_threshold: row.failure_threshold,
          recovery_threshold: row.recovery_threshold,
          tags_json: row.tags_json,
        };

        await processMonitoringResultForIncident({
          endpoint,
          monitoringResult: row,
          suppressNotifications,
        });
        await processLatencyAnomaly({
          endpoint,
          monitoringResult: row,
          suppressNotifications,
        });

        await query(
          "UPDATE monitoring_results SET processed_at = COALESCE(processed_at, UTC_TIMESTAMP(3)) WHERE id = ?",
          [row.id],
        );
        recoveryAttempts.delete(row.id);
        recovered += 1;
      } catch (err) {
        logger.warn({ err, resultId: row.id, attempt: attempts + 1 }, "Failed to recover unprocessed monitoring result");
      }
    }

    if (recovered > 0) {
      logger.info({ recovered, failed }, "Recovered unprocessed monitoring results");
    }
    return { recovered, failed };
  } catch (err) {
    logger.warn({ err }, "Unprocessed monitoring result recovery scan failed");
    return { recovered, failed };
  } finally {
    isRecoveryRunning = false;
  }
}

async function schedulerTick() {
  if (isShuttingDown || isTickRunning) return;
  isTickRunning = true;
  try {
    const availableSlots = env.monitoring.maxConcurrent - activeChecks.size;
    if (availableSlots <= 0) return;

    const dueEndpoints = await query(
      `SELECT e.*
       FROM endpoints e
       WHERE e.enabled = 1
         AND (e.next_check_at IS NULL OR e.next_check_at <= UTC_TIMESTAMP(3))
         AND NOT EXISTS (
           SELECT 1 FROM monitoring_jobs mj
           WHERE mj.endpoint_id = e.id
             AND mj.status IN ('QUEUED', 'RUNNING')
             AND mj.locked_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? SECOND)
         )
       ORDER BY COALESCE(e.next_check_at, e.created_at) ASC
       LIMIT ${Math.max(1, availableSlots)}`,
      [env.monitoring.jobLeaseSeconds],
    );

    for (const ep of dueEndpoints) {
      if (isShuttingDown) break;
      if (activeChecks.size >= env.monitoring.maxConcurrent) break;

      const task = runEndpointCheck(ep)
        .catch((err) => logger.error({ err, endpointId: ep.id }, "Scheduled check error"))
        .finally(() => activeChecks.delete(task));

      activeChecks.add(task);
    }
  } catch (err) {
    logger.error({ err }, "Monitoring scheduler tick failed");
  } finally {
    isTickRunning = false;
  }
}

export async function purgeExpiredMonitoringData() {
  try {
    const res = await query(
      `DELETE mr FROM monitoring_results mr
       JOIN workspaces w ON w.id = mr.workspace_id
       WHERE mr.is_seeded = 0
         AND mr.checked_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL COALESCE(w.retention_days, ?) DAY)`,
      [env.monitoring.retentionDays],
    );
    if (res.affectedRows > 0) {
      logger.info({ deleted: res.affectedRows }, "Purged expired monitoring results");
    }
  } catch (err) {
    logger.warn({ err }, "Failed to purge expired monitoring results");
  }
}

export async function startScheduler() {
  isShuttingDown = false;
  await recoverStaleJobs();
  await recoverUnprocessedMonitoringResults({ minAgeSeconds: 5, suppressNotifications: true });

  pollTimer = setInterval(() => {
    schedulerTick().catch((err) => logger.error({ err }, "Scheduler interval error"));
  }, env.monitoring.schedulerPollMs);

  recoveryTimer = setInterval(() => {
    recoverUnprocessedMonitoringResults({ minAgeSeconds: 10, suppressNotifications: true }).catch(() => {});
  }, 30000);

  schedulerTick().catch((err) => logger.error({ err }, "Initial scheduler tick error"));

  retentionCron = cron.schedule("0 * * * *", () => {
    purgeExpiredMonitoringData().catch(() => {});
  });

  logger.info(
    { pollMs: env.monitoring.schedulerPollMs, maxConcurrent: env.monitoring.maxConcurrent, workerId: WORKER_ID },
    "Centralized monitoring scheduler started",
  );
}

export async function stopScheduler() {
  isShuttingDown = true;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (recoveryTimer) {
    clearInterval(recoveryTimer);
    recoveryTimer = null;
  }
  if (retentionCron) {
    retentionCron.stop();
    retentionCron = null;
  }
  if (activeChecks.size > 0) {
    logger.info({ pending: activeChecks.size }, "Waiting for active monitoring checks to finish");
    await Promise.allSettled(Array.from(activeChecks));
  }
  logger.info("Centralized monitoring scheduler stopped gracefully");
}
