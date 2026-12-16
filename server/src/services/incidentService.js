import { env } from "../config/env.js";
import { query, queryOne, withTransaction } from "../config/database.js";
import { sha256 } from "../utils/crypto.js";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors.js";
import { emitWorkspaceEvent } from "../sockets/socketManager.js";
import { logger } from "../config/logger.js";

/**
 * Normalizes dynamic error messages by stripping UUIDs, timestamps, request IDs,
 * hex tokens, and port numbers so continuous identical failures share one signature.
 */
export function normalizeErrorSignature(failureCategory, statusCode, errorMessage = "") {
  const cat = String(failureCategory || "UNKNOWN").toUpperCase();
  if (statusCode && (cat === "HTTP_5XX" || cat === "HTTP_4XX" || cat === "UNEXPECTED_STATUS")) {
    return `${cat.toLowerCase()}_${statusCode}`;
  }

  let msg = String(errorMessage || cat).toLowerCase();
  msg = msg
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>")
    .replace(/\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}:\d{2}(?:\.\d+)?z?\b/g, "<ts>")
    .replace(/\b(req|request|trace|span|corr|id)[_-]?[a-z0-9]{4,}\b/g, "<id>")
    .replace(/\b0x[0-9a-f]+\b/g, "<hex>")
    .replace(/:\d{2,5}\b/g, ":<port>")
    .replace(/\b\d+\b/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);

  return `${cat.toLowerCase()}:${msg || "error"}`;
}

export function computeIncidentFingerprint({ workspaceId, endpointId, failureCategory, statusCode, errorMessage }) {
  const cat = String(failureCategory || "UNKNOWN").toUpperCase();
  const signature = normalizeErrorSignature(cat, statusCode, errorMessage);
  const fingerprint = sha256(`${workspaceId}:${endpointId}:${cat}:${signature}`);
  return { fingerprint, failureCategory: cat, errorSignature: signature };
}

function deriveSeverity(endpoint, failureCategory, statusCode) {
  const tags = Array.isArray(endpoint.tags) ? endpoint.tags : [];
  const isCriticalEnv = endpoint.environment === "PRODUCTION" || tags.includes("critical") || tags.includes("tier-0");
  if (failureCategory === "HTTP_5XX" || failureCategory === "CONNECTION_FAILURE" || failureCategory === "DNS_FAILURE") {
    return isCriticalEnv || statusCode === 503 || statusCode === 500 ? "CRITICAL" : "HIGH";
  }
  if (failureCategory === "TIMEOUT" || failureCategory === "TLS_ERROR") {
    return isCriticalEnv ? "HIGH" : "MEDIUM";
  }
  return "MEDIUM";
}

export async function processMonitoringResultForIncident({
  endpoint,
  monitoringResult,
  allowManualIncident = false,
  suppressNotifications = false,
}) {
  const {
    id: monitoringResultId,
    workspace_id: workspaceId,
    endpoint_id: endpointId,
    status_code: statusCode,
    is_success: isSuccess,
    is_manual: isManual,
    error_category: errorCategory,
    error_message: errorMessage,
    checked_at: checkedAt,
  } = monitoringResult;

  if (isManual && !allowManualIncident) {
    return { manualCheckSkipped: true };
  }

  const detectedAt = checkedAt ? new Date(checkedAt) : new Date();

  const outcome = await withTransaction(async (conn) => {
    // 1. Lock endpoint row to serialize all state transitions per endpoint across concurrent workers
    const [epRows] = await conn.execute(
      "SELECT * FROM endpoints WHERE id = ? AND workspace_id = ? FOR UPDATE",
      [endpointId, workspaceId],
    );
    const ep = epRows[0];
    if (!ep) return null;

    // 2. Durable DB-level idempotency claim for EVERY monitoring result (success, pre-threshold failure, incident, recovery)
    if (monitoringResultId) {
      try {
        await conn.execute(
          `INSERT INTO processed_monitoring_results (monitoring_result_id, workspace_id, endpoint_id, outcome)
           VALUES (?, ?, ?, 'CLAIMING')`,
          [monitoringResultId, workspaceId, endpointId],
        );
      } catch (err) {
        if (err?.code === "ER_DUP_ENTRY") {
          return { duplicateResultSkipped: true };
        }
        throw err;
      }

      // 3. Guard against out-of-order stale monitoring results overwriting newer endpoint state
      if (ep.last_checked_at && new Date(ep.last_checked_at).getTime() > detectedAt.getTime()) {
        await conn.execute(
          "UPDATE processed_monitoring_results SET outcome = 'STALE_OUT_OF_ORDER' WHERE monitoring_result_id = ?",
          [monitoringResultId],
        );
        await conn.execute(
          "UPDATE monitoring_results SET processed_at = UTC_TIMESTAMP(3) WHERE id = ?",
          [monitoringResultId],
        );
        return { staleResultSkipped: true };
      }
    }

    let finalOutcome = "NO_INCIDENT_CHANGE";
    let resultPayload = null;

    if (!isSuccess) {
      const nextConsecutiveFailures = (ep.consecutive_failures || 0) + 1;
      const { fingerprint, failureCategory, errorSignature } = computeIncidentFingerprint({
        workspaceId,
        endpointId,
        failureCategory: errorCategory || (statusCode ? `HTTP_${Math.floor(statusCode / 100)}XX` : "UNKNOWN"),
        statusCode,
        errorMessage,
      });

      // Reset active incidents' recovery counter on this endpoint
      await conn.execute(
        `UPDATE incidents
         SET consecutive_successes = 0, last_detected_at = ?
         WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED'`,
        [detectedAt, workspaceId, endpointId],
      );

      // Lock matching active incident if present
      const [activeRows] = await conn.execute(
        `SELECT * FROM incidents
         WHERE workspace_id = ? AND endpoint_id = ? AND active_fingerprint = ?
         FOR UPDATE`,
        [workspaceId, endpointId, fingerprint],
      );

      let activeIncident = activeRows[0] || null;
      let eventAction = null;

      if (activeIncident) {
        await conn.execute(
          `UPDATE incidents
           SET last_detected_at = ?,
               failure_count = failure_count + 1,
               consecutive_failures = consecutive_failures + 1,
               consecutive_successes = 0,
               last_failure_message = ?
           WHERE id = ?`,
          [detectedAt, (errorMessage || failureCategory).slice(0, 500), activeIncident.id],
        );
        if (monitoringResultId) {
          await conn.execute(
            "INSERT IGNORE INTO incident_monitoring_results (incident_id, monitoring_result_id) VALUES (?, ?)",
            [activeIncident.id, monitoringResultId],
          );
        }
        eventAction = "UPDATED";
        finalOutcome = "INCIDENT_UPDATED";
      } else if (nextConsecutiveFailures >= (ep.failure_threshold || 1)) {
        const severity = deriveSeverity(endpoint, failureCategory, statusCode);
        const title = `${ep.name} ${statusCode ? `HTTP ${statusCode}` : failureCategory} Failure`;
        const description = `Detected ${nextConsecutiveFailures} consecutive failures on ${ep.method} ${ep.url}. Latest error: ${errorMessage || failureCategory}.`;

        try {
          const [ins] = await conn.execute(
            `INSERT INTO incidents (
              workspace_id, endpoint_id, fingerprint, title, description,
              failure_category, error_signature, last_failure_message, severity, status,
              first_detected_at, last_detected_at, failure_count, consecutive_failures, consecutive_successes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, 0)`,
            [
              workspaceId,
              endpointId,
              fingerprint,
              title.slice(0, 255),
              description,
              failureCategory,
              errorSignature,
              (errorMessage || failureCategory).slice(0, 500),
              severity,
              detectedAt,
              detectedAt,
              nextConsecutiveFailures,
              nextConsecutiveFailures,
            ],
          );
          const newId = ins.insertId;
          const [createdRows] = await conn.execute("SELECT * FROM incidents WHERE id = ?", [newId]);
          activeIncident = createdRows[0];

          await conn.execute(
            `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, from_status, to_status, message, metadata_json)
             VALUES (?, ?, NULL, 'CREATED', NULL, 'OPEN', ?, ?)`,
            [
              newId,
              workspaceId,
              `Incident automatically created after ${nextConsecutiveFailures} consecutive failures (${failureCategory}).`,
              JSON.stringify({ statusCode, failureCategory, fingerprint }),
            ],
          );
          if (monitoringResultId) {
            await conn.execute(
              "INSERT IGNORE INTO incident_monitoring_results (incident_id, monitoring_result_id) VALUES (?, ?)",
              [newId, monitoringResultId],
            );
          }
          eventAction = "CREATED";
          finalOutcome = "INCIDENT_CREATED";
        } catch (err) {
          if (err?.code === "ER_DUP_ENTRY") {
            const [raceRows] = await conn.execute(
              `SELECT * FROM incidents
               WHERE workspace_id = ? AND endpoint_id = ? AND active_fingerprint = ?
               FOR UPDATE`,
              [workspaceId, endpointId, fingerprint],
            );
            activeIncident = raceRows[0];
            if (activeIncident) {
              await conn.execute(
                `UPDATE incidents
                 SET last_detected_at = ?, failure_count = failure_count + 1,
                     consecutive_failures = consecutive_failures + 1, consecutive_successes = 0,
                     last_failure_message = ?
                 WHERE id = ?`,
                [detectedAt, (errorMessage || failureCategory).slice(0, 500), activeIncident.id],
              );
              if (monitoringResultId) {
                await conn.execute(
                  "INSERT IGNORE INTO incident_monitoring_results (incident_id, monitoring_result_id) VALUES (?, ?)",
                  [activeIncident.id, monitoringResultId],
                );
              }
              eventAction = "UPDATED";
              finalOutcome = "INCIDENT_UPDATED";
            }
          } else {
            throw err;
          }
        }
      } else {
        finalOutcome = "BELOW_FAILURE_THRESHOLD";
      }

      // Check flapping transitions within window
      const [flapRows] = await conn.execute(
        `SELECT COUNT(*) AS transitions
         FROM incident_events ie
         JOIN incidents i ON i.id = ie.incident_id
         WHERE i.endpoint_id = ? AND i.workspace_id = ?
           AND ie.event_type IN ('CREATED', 'AUTO_RESOLVED', 'REOPENED')
           AND ie.created_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? MINUTE)`,
        [endpointId, workspaceId, env.monitoring.flappingWindowMinutes],
      );
      const isFlapping = (flapRows[0]?.transitions || 0) >= env.monitoring.flappingThreshold;
      if (isFlapping && activeIncident && !activeIncident.is_flapping) {
        await conn.execute("UPDATE incidents SET is_flapping = 1 WHERE id = ?", [activeIncident.id]);
        await conn.execute(
          `INSERT INTO incident_events (incident_id, workspace_id, event_type, message)
           VALUES (?, ?, 'FLAPPING_DETECTED', 'Endpoint marked UNSTABLE due to rapid healthy/unhealthy flapping.')`,
          [activeIncident.id, workspaceId],
        );
      }

      const [anyActive] = await conn.execute(
        "SELECT id FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED' LIMIT 1",
        [workspaceId, endpointId],
      );
      const nextHealth =
        anyActive.length > 0 || nextConsecutiveFailures >= (ep.failure_threshold || 1)
          ? "DOWN"
          : ep.health_status === "PAUSED"
            ? "PAUSED"
            : ep.health_status;

      await conn.execute(
        `UPDATE endpoints
         SET consecutive_failures = ?, consecutive_successes = 0,
             health_status = ?, is_unstable = IF(?, 1, is_unstable),
             flapping_until = IF(?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MINUTE), flapping_until)
         WHERE id = ?`,
        [
          nextConsecutiveFailures,
          nextHealth,
          isFlapping ? 1 : 0,
          isFlapping ? 1 : 0,
          env.monitoring.flappingWindowMinutes,
          endpointId,
        ],
      );

      resultPayload = {
        action: eventAction,
        incident: activeIncident ? (await conn.execute("SELECT * FROM incidents WHERE id = ?", [activeIncident.id]))[0][0] : null,
        healthStatus: nextHealth,
        isFlapping,
      };
    } else {
      // Check succeeded
      const nextConsecutiveSuccesses = (ep.consecutive_successes || 0) + 1;
      const [activeIncidents] = await conn.execute(
        `SELECT * FROM incidents
         WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED'
         FOR UPDATE`,
        [workspaceId, endpointId],
      );

      const resolvedIncidents = [];
      for (const inc of activeIncidents) {
        const nextIncSuccess = (inc.consecutive_successes || 0) + 1;
        if (nextIncSuccess >= (ep.recovery_threshold || 1)) {
          const durationSeconds = Math.max(
            0,
            Math.round((detectedAt.getTime() - new Date(inc.first_detected_at).getTime()) / 1000),
          );
          await conn.execute(
            `UPDATE incidents
             SET status = 'RESOLVED',
                 resolved_at = ?,
                 duration_seconds = ?,
                 consecutive_failures = 0,
                 consecutive_successes = ?
             WHERE id = ?`,
            [detectedAt, durationSeconds, nextIncSuccess, inc.id],
          );
          await conn.execute(
            `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, from_status, to_status, message)
             VALUES (?, ?, NULL, 'AUTO_RESOLVED', ?, 'RESOLVED', ?)`,
            [
              inc.id,
              workspaceId,
              inc.status,
              `Automatically resolved after ${nextIncSuccess} consecutive successful checks.`,
            ],
          );

          const resSummary = `Auto-recovered after ${nextIncSuccess} consecutive successful monitoring checks.`;
          const resHash = sha256(`${inc.id}:${inc.root_cause || ""}:${inc.resolution_notes || ""}:${resSummary}`);
          await conn.execute(
            `INSERT INTO incident_resolutions (
              incident_id, workspace_id, resolution_type, root_cause, resolution_steps,
              recovery_verification, is_verified, indexing_status, content_hash
            ) VALUES (?, ?, 'AUTO_RECOVERY', ?, ?, ?, ?, 'PENDING', ?)
            ON DUPLICATE KEY UPDATE
              recovery_verification = VALUES(recovery_verification),
              indexing_status = 'PENDING',
              content_hash = VALUES(content_hash)`,
            [
              inc.id,
              workspaceId,
              inc.root_cause || null,
              inc.resolution_notes || null,
              resSummary,
              inc.root_cause_verified ? 1 : 0,
              resHash,
            ],
          );

          await conn.execute(
            `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
             VALUES (?, 'INCIDENT_RESOLUTION', ?, 'UPSERT', 'PENDING', ?)`,
            [workspaceId, inc.id, resHash],
          );

          const [updatedRows] = await conn.execute("SELECT * FROM incidents WHERE id = ?", [inc.id]);
          resolvedIncidents.push(updatedRows[0]);
        } else {
          await conn.execute(
            "UPDATE incidents SET consecutive_successes = ?, consecutive_failures = 0 WHERE id = ?",
            [nextIncSuccess, inc.id],
          );
        }
      }

      const [activeAnom] = await conn.execute(
        "SELECT id FROM anomaly_events WHERE endpoint_id = ? AND status = 'ACTIVE' LIMIT 1",
        [endpointId],
      );

      const remainingOpen = activeIncidents.length - resolvedIncidents.length;
      const nextHealth =
        remainingOpen > 0
          ? "DOWN"
          : monitoringResult.is_degraded || activeAnom.length > 0
            ? "DEGRADED"
            : "HEALTHY";

      await conn.execute(
        `UPDATE endpoints
         SET consecutive_failures = 0,
             consecutive_successes = ?,
             health_status = ?,
             is_unstable = IF(flapping_until IS NOT NULL AND flapping_until < UTC_TIMESTAMP(3), 0, is_unstable)
         WHERE id = ?`,
        [nextConsecutiveSuccesses, nextHealth, endpointId],
      );

      finalOutcome = resolvedIncidents.length > 0 ? "INCIDENT_RESOLVED" : "SUCCESS_RECORDED";
      resultPayload = {
        action: resolvedIncidents.length > 0 ? "RESOLVED" : null,
        resolvedIncidents,
        healthStatus: nextHealth,
      };
    }

    if (monitoringResultId) {
      await conn.execute(
        "UPDATE processed_monitoring_results SET outcome = ? WHERE monitoring_result_id = ?",
        [finalOutcome, monitoringResultId],
      );
      await conn.execute(
        "UPDATE monitoring_results SET processed_at = UTC_TIMESTAMP(3) WHERE id = ?",
        [monitoringResultId],
      );
    }

    return resultPayload;
  });

  if (!outcome || outcome.duplicateResultSkipped || outcome.staleResultSkipped) return outcome;

  if (outcome.action === "CREATED" && outcome.incident) {
    emitWorkspaceEvent(workspaceId, "incident:created", { incident: outcome.incident });

    try {
      const { analyzeIncidentCorrelation } = await import("./dependencyService.js");
      const correlation = await analyzeIncidentCorrelation(workspaceId, outcome.incident);
      if (correlation?.parentIncidentId) {
        await query("UPDATE incidents SET parent_incident_id = ? WHERE id = ?", [
          correlation.parentIncidentId,
          outcome.incident.id,
        ]);
      }
      if (!suppressNotifications) {
        const { notifyIncidentEvent } = await import("./notificationService.js");
        await notifyIncidentEvent({
          workspaceId,
          endpoint,
          incident: outcome.incident,
          eventType: outcome.incident.severity === "CRITICAL" ? "CRITICAL_INCIDENT" : "INCIDENT_CREATED",
          isCorrelatedChild: Boolean(correlation?.parentIncidentId),
          isFlapping: outcome.isFlapping,
        });
      }
    } catch (err) {
      logger.warn({ err, incidentId: outcome.incident.id }, "Post-incident correlation/notification error");
    }
  } else if (outcome.action === "UPDATED" && outcome.incident) {
    emitWorkspaceEvent(workspaceId, "incident:updated", { incident: outcome.incident });
  } else if (outcome.action === "RESOLVED" && outcome.resolvedIncidents?.length) {
    for (const inc of outcome.resolvedIncidents) {
      emitWorkspaceEvent(workspaceId, "incident:resolved", { incident: inc });
      try {
        const { clearResolvedUpstreamCorrelations } = await import("./dependencyService.js");
        await clearResolvedUpstreamCorrelations(workspaceId, inc.id);
        if (!suppressNotifications) {
          const { notifyIncidentEvent } = await import("./notificationService.js");
          await notifyIncidentEvent({
            workspaceId,
            endpoint,
            incident: inc,
            eventType: "INCIDENT_RESOLVED",
          });
        }
      } catch (err) {
        logger.warn({ err, incidentId: inc.id }, "Recovery notification error");
      }
    }
  }

  return outcome;
}

export async function listIncidents(workspaceId, { status, severity, endpointId, search, limit = 50, offset = 0 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const conditions = ["i.workspace_id = ?"];
  const params = [workspaceId];

  if (status) {
    if (status === "ACTIVE") {
      conditions.push("i.status <> 'RESOLVED'");
    } else {
      conditions.push("i.status = ?");
      params.push(status);
    }
  }
  if (severity) {
    conditions.push("i.severity = ?");
    params.push(severity);
  }
  if (endpointId) {
    conditions.push("i.endpoint_id = ?");
    params.push(Number(endpointId));
  }
  if (search) {
    conditions.push("(i.title LIKE ? OR i.failure_category LIKE ? OR e.name LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  const items = await query(
    `SELECT i.*,
            e.name AS endpoint_name, e.method AS endpoint_method, e.url AS endpoint_url, e.environment AS endpoint_environment,
            u.name AS assigned_to_name,
            (SELECT COUNT(*) FROM incidents c WHERE c.parent_incident_id = i.id) AS child_count
     FROM incidents i
     JOIN endpoints e ON e.id = i.endpoint_id
     LEFT JOIN users u ON u.id = i.assigned_to
     WHERE ${conditions.join(" AND ")}
     ORDER BY FIELD(i.status, 'OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED'), i.last_detected_at DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  );

  const [countRow] = await query(
    `SELECT COUNT(*) AS total FROM incidents i JOIN endpoints e ON e.id = i.endpoint_id WHERE ${conditions.join(" AND ")}`,
    params,
  );

  return { items, total: countRow?.total || 0 };
}

export async function getIncidentDetail(workspaceId, incidentId) {
  const incident = await queryOne(
    `SELECT i.*,
            e.name AS endpoint_name, e.method AS endpoint_method, e.url AS endpoint_url,
            e.service_name AS endpoint_service_name, e.environment AS endpoint_environment,
            e.recovery_threshold AS endpoint_recovery_threshold,
            u.name AS assigned_to_name, u.email AS assigned_to_email
     FROM incidents i
     JOIN endpoints e ON e.id = i.endpoint_id
     LEFT JOIN users u ON u.id = i.assigned_to
     WHERE i.workspace_id = ? AND i.id = ?`,
    [workspaceId, incidentId],
  );
  if (!incident) throw new NotFoundError("Incident not found");

  const [events, comments, resolution, relatedResults, childIncidents, diagnoses, dependencyAnalyses] =
    await Promise.all([
      query(
        `SELECT ie.*, u.name AS actor_name
         FROM incident_events ie
         LEFT JOIN users u ON u.id = ie.actor_id
         WHERE ie.incident_id = ?
         ORDER BY ie.created_at ASC`,
        [incidentId],
      ),
      query(
        `SELECT ic.*, u.name AS user_name, u.email AS user_email
         FROM incident_comments ic
         LEFT JOIN users u ON u.id = ic.user_id
         WHERE ic.incident_id = ?
         ORDER BY ic.created_at ASC`,
        [incidentId],
      ),
      queryOne("SELECT * FROM incident_resolutions WHERE incident_id = ?", [incidentId]),
      query(
        `SELECT mr.*
         FROM monitoring_results mr
         WHERE mr.endpoint_id = ? AND mr.checked_at BETWEEN DATE_SUB(?, INTERVAL 15 MINUTE) AND COALESCE(?, UTC_TIMESTAMP(3))
         ORDER BY mr.checked_at DESC
         LIMIT 40`,
        [incident.endpoint_id, incident.first_detected_at, incident.resolved_at],
      ),
      query(
        `SELECT i.*, e.name AS endpoint_name, e.url AS endpoint_url
         FROM incidents i
         JOIN endpoints e ON e.id = i.endpoint_id
         WHERE i.parent_incident_id = ?
         ORDER BY i.first_detected_at ASC`,
        [incidentId],
      ),
      query(
        "SELECT id, mode, model_name, summary, confidence_label, is_verified_root_cause, created_at FROM ai_diagnoses WHERE incident_id = ? ORDER BY created_at DESC",
        [incidentId],
      ),
      query(
        `SELECT da.*, s.name AS upstream_service_name, e.name AS upstream_endpoint_name
         FROM dependency_analysis da
         LEFT JOIN services s ON s.id = da.suspected_upstream_service_id
         LEFT JOIN endpoints e ON e.id = da.suspected_upstream_endpoint_id
         WHERE da.incident_id = ?
         ORDER BY da.correlation_score DESC`,
        [incidentId],
      ),
    ]);

  return {
    incident,
    events,
    comments,
    resolution,
    relatedResults,
    childIncidents,
    diagnoses,
    dependencyAnalyses,
  };
}

export async function transitionIncident(
  workspaceId,
  incidentId,
  userId,
  { action, assignedTo, severity, rootCause, resolutionNotes, verifyRootCause },
) {
  const updated = await withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      "SELECT * FROM incidents WHERE workspace_id = ? AND id = ? FOR UPDATE",
      [workspaceId, incidentId],
    );
    const inc = rows[0];
    if (!inc) throw new NotFoundError("Incident not found");

    if (action === "ACKNOWLEDGE") {
      if (inc.status === "RESOLVED") throw new ValidationError("Cannot acknowledge a resolved incident");
      if (inc.status !== "OPEN") throw new ValidationError(`Cannot acknowledge incident in ${inc.status} state`);
      await conn.execute(
        "UPDATE incidents SET status = 'ACKNOWLEDGED', acknowledged_at = COALESCE(acknowledged_at, UTC_TIMESTAMP(3)) WHERE id = ?",
        [incidentId],
      );
      await conn.execute(
        `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, from_status, to_status, message)
         VALUES (?, ?, ?, 'ACKNOWLEDGED', ?, 'ACKNOWLEDGED', 'Incident acknowledged.')`,
        [incidentId, workspaceId, userId, inc.status],
      );
    } else if (action === "INVESTIGATE") {
      if (inc.status === "RESOLVED") throw new ValidationError("Cannot investigate a resolved incident");
      if (inc.status === "INVESTIGATING") throw new ValidationError("Incident is already under investigation");
      await conn.execute(
        "UPDATE incidents SET status = 'INVESTIGATING', investigating_at = COALESCE(investigating_at, UTC_TIMESTAMP(3)), acknowledged_at = COALESCE(acknowledged_at, UTC_TIMESTAMP(3)) WHERE id = ?",
        [incidentId],
      );
      await conn.execute(
        `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, from_status, to_status, message)
         VALUES (?, ?, ?, 'INVESTIGATING', ?, 'INVESTIGATING', 'Investigation started.')`,
        [incidentId, workspaceId, userId, inc.status],
      );
    } else if (action === "ASSIGN") {
      if (inc.status === "RESOLVED") throw new ValidationError("Cannot reassign a resolved incident");
      await conn.execute("UPDATE incidents SET assigned_to = ? WHERE id = ?", [assignedTo || null, incidentId]);
      await conn.execute(
        `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, message, metadata_json)
         VALUES (?, ?, ?, 'ASSIGNED', ?, ?)`,
        [incidentId, workspaceId, userId, assignedTo ? `Assigned to user #${assignedTo}` : "Unassigned incident", JSON.stringify({ assignedTo })],
      );
    } else if (action === "CHANGE_SEVERITY") {
      if (inc.status === "RESOLVED") throw new ValidationError("Cannot change severity of a resolved incident");
      if (!["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(severity)) {
        throw new ValidationError("Invalid severity level");
      }
      await conn.execute("UPDATE incidents SET severity = ? WHERE id = ?", [severity, incidentId]);
      await conn.execute(
        `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, message, metadata_json)
         VALUES (?, ?, ?, 'SEVERITY_CHANGED', ?, ?)`,
        [incidentId, workspaceId, userId, `Severity changed from ${inc.severity} to ${severity}.`, JSON.stringify({ from: inc.severity, to: severity })],
      );
    } else if (action === "RESOLVE") {
      if (inc.status === "RESOLVED") throw new ValidationError("Incident is already resolved");
      const now = new Date();
      const durationSeconds = Math.max(0, Math.round((now.getTime() - new Date(inc.first_detected_at).getTime()) / 1000));
      const rc = rootCause !== undefined ? rootCause : inc.root_cause;
      const rn = resolutionNotes !== undefined ? resolutionNotes : inc.resolution_notes;
      const verified = Boolean(verifyRootCause && rc);

      await conn.execute(
        `UPDATE incidents
         SET status = 'RESOLVED', resolved_at = ?, duration_seconds = ?,
             consecutive_failures = 0, root_cause = ?, root_cause_verified = ?, resolution_notes = ?
         WHERE id = ?`,
        [now, durationSeconds, rc || null, verified ? 1 : 0, rn || null, incidentId],
      );
      await conn.execute(
        `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, from_status, to_status, message)
         VALUES (?, ?, ?, 'RESOLVED', ?, 'RESOLVED', 'Incident manually resolved.')`,
        [incidentId, workspaceId, userId, inc.status],
      );

      // Update endpoint health if no other active incidents remain on this endpoint
      const [otherActive] = await conn.execute(
        "SELECT id FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED' AND id <> ? LIMIT 1",
        [workspaceId, inc.endpoint_id, incidentId],
      );
      if (otherActive.length === 0) {
        const [activeAnom] = await conn.execute(
          "SELECT id FROM anomaly_events WHERE endpoint_id = ? AND status = 'ACTIVE' LIMIT 1",
          [inc.endpoint_id],
        );
        await conn.execute(
          "UPDATE endpoints SET consecutive_failures = 0, health_status = IF(enabled = 0, 'PAUSED', ?) WHERE id = ?",
          [activeAnom.length > 0 ? "DEGRADED" : "HEALTHY", inc.endpoint_id],
        );
      }

      const contentHash = sha256(`${incidentId}:${rc || ""}:${rn || ""}:${verified}`);
      await conn.execute(
        `INSERT INTO incident_resolutions (
          incident_id, workspace_id, resolved_by, resolution_type, root_cause,
          resolution_steps, is_verified, verified_by, verified_at, indexing_status, content_hash
        ) VALUES (?, ?, ?, 'MANUAL', ?, ?, ?, ?, ?, 'PENDING', ?)
        ON DUPLICATE KEY UPDATE
          resolved_by = VALUES(resolved_by),
          resolution_type = 'MANUAL',
          root_cause = VALUES(root_cause),
          resolution_steps = VALUES(resolution_steps),
          is_verified = VALUES(is_verified),
          verified_by = VALUES(verified_by),
          verified_at = VALUES(verified_at),
          indexing_status = 'PENDING',
          content_hash = VALUES(content_hash)`,
        [
          incidentId,
          workspaceId,
          userId,
          rc || null,
          rn || null,
          verified ? 1 : 0,
          verified ? userId : null,
          verified ? now : null,
          contentHash,
        ],
      );
      await conn.execute(
        `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
         VALUES (?, 'INCIDENT_RESOLUTION', ?, 'UPSERT', 'PENDING', ?)`,
        [workspaceId, incidentId, contentHash],
      );
    } else if (action === "REOPEN") {
      if (inc.status !== "RESOLVED") throw new ValidationError("Only resolved incidents can be reopened");
      // Check whether an active incident with the same fingerprint already exists before reopening
      const [existingActive] = await conn.execute(
        `SELECT id FROM incidents
         WHERE workspace_id = ? AND endpoint_id = ? AND active_fingerprint = ? AND id <> ?
         LIMIT 1 FOR UPDATE`,
        [workspaceId, inc.endpoint_id, inc.fingerprint, incidentId],
      );
      if (existingActive.length > 0) {
        throw new ConflictError(
          `Cannot reopen: an active incident (#${existingActive[0].id}) with the same failure signature is already open.`,
        );
      }

      await conn.execute(
        `UPDATE incidents
         SET status = 'OPEN', resolved_at = NULL, duration_seconds = NULL,
             consecutive_successes = 0, is_reopened = 1
         WHERE id = ?`,
        [incidentId],
      );
      await conn.execute(
        "UPDATE endpoints SET health_status = IF(enabled = 0, 'PAUSED', 'DOWN') WHERE id = ?",
        [inc.endpoint_id],
      );
      await conn.execute(
        `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, from_status, to_status, message)
         VALUES (?, ?, ?, 'REOPENED', 'RESOLVED', 'OPEN', 'Incident reopened.')`,
        [incidentId, workspaceId, userId],
      );
      await conn.execute(
        `UPDATE incident_resolutions
         SET is_verified = 0, indexing_status = 'STALE'
         WHERE incident_id = ?`,
        [incidentId],
      );
      await conn.execute(
        `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status)
         VALUES (?, 'INCIDENT_RESOLUTION', ?, 'DELETE', 'PENDING')`,
        [workspaceId, incidentId],
      );
    } else if (action === "UPDATE_NOTES") {
      const rc = rootCause !== undefined ? rootCause : inc.root_cause;
      const rn = resolutionNotes !== undefined ? resolutionNotes : inc.resolution_notes;
      const verified = verifyRootCause !== undefined ? Boolean(verifyRootCause && rc) : Boolean(inc.root_cause_verified);

      await conn.execute(
        "UPDATE incidents SET root_cause = ?, root_cause_verified = ?, resolution_notes = ? WHERE id = ?",
        [rc || null, verified ? 1 : 0, rn || null, incidentId],
      );
      await conn.execute(
        `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, message)
         VALUES (?, ?, ?, 'NOTES_UPDATED', ?)`,
        [incidentId, workspaceId, userId, verified ? "Root cause verified and resolution notes updated." : "Investigation/resolution notes updated."],
      );

      if (inc.status === "RESOLVED") {
        const contentHash = sha256(`${incidentId}:${rc || ""}:${rn || ""}:${verified}`);
        await conn.execute(
          `INSERT INTO incident_resolutions (
            incident_id, workspace_id, resolved_by, resolution_type, root_cause,
            resolution_steps, is_verified, verified_by, verified_at, indexing_status, content_hash
          ) VALUES (?, ?, ?, 'MANUAL', ?, ?, ?, ?, ?, 'PENDING', ?)
          ON DUPLICATE KEY UPDATE
            root_cause = VALUES(root_cause),
            resolution_steps = VALUES(resolution_steps),
            is_verified = VALUES(is_verified),
            verified_by = VALUES(verified_by),
            verified_at = VALUES(verified_at),
            indexing_status = 'PENDING',
            content_hash = VALUES(content_hash)`,
          [
            incidentId,
            workspaceId,
            userId,
            rc || null,
            rn || null,
            verified ? 1 : 0,
            verified ? userId : null,
            verified ? new Date() : null,
            contentHash,
          ],
        );
        await conn.execute(
          `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
           VALUES (?, 'INCIDENT_RESOLUTION', ?, 'UPSERT', 'PENDING', ?)`,
          [workspaceId, incidentId, contentHash],
        );
      }
    }

    const [finalRows] = await conn.execute("SELECT * FROM incidents WHERE id = ?", [incidentId]);
    return finalRows[0];
  });

  const eventName = updated.status === "RESOLVED" ? "incident:resolved" : "incident:updated";
  emitWorkspaceEvent(workspaceId, eventName, { incident: updated });

  if (updated.status === "RESOLVED") {
    try {
      const { clearResolvedUpstreamCorrelations } = await import("./dependencyService.js");
      await clearResolvedUpstreamCorrelations(workspaceId, updated.id);
    } catch {
      // non-blocking
    }
  }

  if (action === "ASSIGN" && assignedTo) {
    try {
      const { notifyIncidentAssigned } = await import("./notificationService.js");
      await notifyIncidentAssigned({ workspaceId, incident: updated, assignedUserId: assignedTo });
    } catch (err) {
      logger.warn({ err }, "Failed to send assignment notification");
    }
  }

  return getIncidentDetail(workspaceId, incidentId);
}

export async function addIncidentComment(workspaceId, incidentId, userId, { comment, isInvestigationNote = false }) {
  const inc = await queryOne("SELECT id FROM incidents WHERE workspace_id = ? AND id = ?", [workspaceId, incidentId]);
  if (!inc) throw new NotFoundError("Incident not found");

  const res = await query(
    `INSERT INTO incident_comments (incident_id, workspace_id, user_id, comment, is_investigation_note)
     VALUES (?, ?, ?, ?, ?)`,
    [incidentId, workspaceId, userId, comment, isInvestigationNote ? 1 : 0],
  );
  await query(
    `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, message)
     VALUES (?, ?, ?, ?, ?)`,
    [
      incidentId,
      workspaceId,
      userId,
      isInvestigationNote ? "INVESTIGATION_NOTE" : "COMMENT_ADDED",
      isInvestigationNote ? "Added investigation note." : "Added comment.",
    ],
  );

  emitWorkspaceEvent(workspaceId, "incident:updated", { incidentId });
  return queryOne(
    `SELECT ic.*, u.name AS user_name, u.email AS user_email
     FROM incident_comments ic
     LEFT JOIN users u ON u.id = ic.user_id
     WHERE ic.id = ?`,
    [res.insertId],
  );
}
