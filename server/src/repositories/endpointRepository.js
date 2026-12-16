import { query, queryOne, withTransaction } from "../config/database.js";

export async function listEndpoints(workspaceId, { search, healthStatus, environment, enabled, sort = "created_at", order = "DESC" } = {}) {
  const conditions = ["e.workspace_id = ?"];
  const params = [workspaceId];

  if (search) {
    conditions.push("(e.name LIKE ? OR e.url LIKE ? OR e.service_name LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (healthStatus) {
    conditions.push("e.health_status = ?");
    params.push(healthStatus);
  }
  if (environment) {
    conditions.push("e.environment = ?");
    params.push(environment);
  }
  if (enabled !== undefined && enabled !== "") {
    conditions.push("e.enabled = ?");
    params.push(enabled === "true" || enabled === true ? 1 : 0);
  }

  const allowedSort = new Set(["name", "created_at", "last_checked_at", "last_latency_ms", "health_status"]);
  const sortCol = allowedSort.has(sort) ? sort : "created_at";
  const sortDir = String(order).toUpperCase() === "ASC" ? "ASC" : "DESC";

  return query(
    `SELECT e.*,
            (SELECT COUNT(*) FROM incidents i WHERE i.endpoint_id = e.id AND i.status <> 'RESOLVED') AS active_incident_count
     FROM endpoints e
     WHERE ${conditions.join(" AND ")}
     ORDER BY e.${sortCol} ${sortDir}`,
    params,
  );
}

export async function countWorkspaceEndpoints(workspaceId) {
  const row = await queryOne("SELECT COUNT(*) AS count FROM endpoints WHERE workspace_id = ?", [workspaceId]);
  return row?.count || 0;
}

export async function findEndpointById(workspaceId, endpointId) {
  return queryOne(
    `SELECT e.*,
            (SELECT COUNT(*) FROM incidents i WHERE i.endpoint_id = e.id AND i.status <> 'RESOLVED') AS active_incident_count
     FROM endpoints e
     WHERE e.workspace_id = ? AND e.id = ?`,
    [workspaceId, endpointId],
  );
}

export async function findEndpointByIdInternal(endpointId) {
  return queryOne("SELECT * FROM endpoints WHERE id = ?", [endpointId]);
}

export async function getEndpointHeaders(endpointId) {
  return query("SELECT * FROM endpoint_headers WHERE endpoint_id = ? ORDER BY id ASC", [endpointId]);
}

export async function createEndpoint(data, headers) {
  return withTransaction(async (conn) => {
    const [res] = await conn.execute(
      `INSERT INTO endpoints (
        workspace_id, name, description, service_name, url, method,
        query_params_json, request_body, auth_type, auth_config_encrypted,
        expected_status_codes_json, interval_seconds, timeout_ms, retry_count,
        failure_threshold, recovery_threshold, max_latency_ms, environment,
        tags_json, allow_mutating_schedule, enabled, health_status,
        next_check_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.workspaceId,
        data.name,
        data.description || null,
        data.serviceName || null,
        data.url,
        data.method,
        JSON.stringify(data.queryParams || []),
        data.requestBody || null,
        data.authType,
        data.authConfigEncrypted || null,
        JSON.stringify(data.expectedStatusCodes || [200]),
        data.intervalSeconds,
        data.timeoutMs,
        data.retryCount,
        data.failureThreshold,
        data.recoveryThreshold,
        data.maxLatencyMs,
        data.environment,
        JSON.stringify(data.tags || []),
        data.allowMutatingSchedule ? 1 : 0,
        data.enabled ? 1 : 0,
        data.enabled ? "UNKNOWN" : "PAUSED",
        data.enabled ? new Date() : null,
        data.createdBy,
      ],
    );
    const endpointId = res.insertId;

    for (const h of headers) {
      await conn.execute(
        `INSERT INTO endpoint_headers (endpoint_id, header_key, header_value, is_secret, encrypted_value)
         VALUES (?, ?, ?, ?, ?)`,
        [endpointId, h.key, h.isSecret ? null : h.value, h.isSecret ? 1 : 0, h.encryptedValue || null],
      );
    }

    await conn.execute(
      `INSERT INTO anomaly_configurations (workspace_id, endpoint_id) VALUES (?, ?)`,
      [data.workspaceId, endpointId],
    );

    return endpointId;
  });
}

export async function updateEndpoint(workspaceId, endpointId, patch, headers = null) {
  return withTransaction(async (conn) => {
    const map = {
      name: "name",
      description: "description",
      serviceName: "service_name",
      url: "url",
      method: "method",
      requestBody: "request_body",
      authType: "auth_type",
      authConfigEncrypted: "auth_config_encrypted",
      intervalSeconds: "interval_seconds",
      timeoutMs: "timeout_ms",
      retryCount: "retry_count",
      failureThreshold: "failure_threshold",
      recoveryThreshold: "recovery_threshold",
      maxLatencyMs: "max_latency_ms",
      environment: "environment",
      allowMutatingSchedule: "allow_mutating_schedule",
      enabled: "enabled",
      healthStatus: "health_status",
      nextCheckAt: "next_check_at",
    };

    const sets = [];
    const params = [];

    for (const [key, col] of Object.entries(map)) {
      if (patch[key] !== undefined) {
        sets.push(`${col} = ?`);
        if (typeof patch[key] === "boolean") {
          params.push(patch[key] ? 1 : 0);
        } else {
          params.push(patch[key]);
        }
      }
    }

    if (patch.queryParams !== undefined) {
      sets.push("query_params_json = ?");
      params.push(JSON.stringify(patch.queryParams));
    }
    if (patch.expectedStatusCodes !== undefined) {
      sets.push("expected_status_codes_json = ?");
      params.push(JSON.stringify(patch.expectedStatusCodes));
    }
    if (patch.tags !== undefined) {
      sets.push("tags_json = ?");
      params.push(JSON.stringify(patch.tags));
    }

    if (sets.length > 0) {
      params.push(workspaceId, endpointId);
      await conn.execute(
        `UPDATE endpoints SET ${sets.join(", ")} WHERE workspace_id = ? AND id = ?`,
        params,
      );
    }

    if (headers !== null) {
      await conn.execute("DELETE FROM endpoint_headers WHERE endpoint_id = ?", [endpointId]);
      for (const h of headers) {
        await conn.execute(
          `INSERT INTO endpoint_headers (endpoint_id, header_key, header_value, is_secret, encrypted_value)
           VALUES (?, ?, ?, ?, ?)`,
          [endpointId, h.key, h.isSecret ? null : h.value, h.isSecret ? 1 : 0, h.encryptedValue || null],
        );
      }
    }
  });
}

export async function deleteEndpoint(workspaceId, endpointId) {
  await query("DELETE FROM endpoints WHERE workspace_id = ? AND id = ?", [workspaceId, endpointId]);
}

export async function listMonitoringResults(
  workspaceId,
  { endpointId, limit = 50, offset = 0, from, to, status, includeSeeded = true, checkType = "" } = {},
) {
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const conditions = ["mr.workspace_id = ?"];
  const params = [workspaceId];

  if (endpointId) {
    conditions.push("mr.endpoint_id = ?");
    params.push(Number(endpointId));
  }
  if (from) {
    conditions.push("mr.checked_at >= ?");
    params.push(new Date(from));
  }
  if (to) {
    conditions.push("mr.checked_at <= ?");
    params.push(new Date(to));
  }
  if (status === "success") {
    conditions.push("mr.is_success = 1");
  } else if (status === "failure") {
    conditions.push("mr.is_success = 0");
  } else if (status === "degraded") {
    conditions.push("mr.is_degraded = 1");
  }
  if (!includeSeeded) {
    conditions.push("mr.is_seeded = 0");
  }
  if (checkType === "manual") {
    conditions.push("mr.is_manual = 1");
  } else if (checkType === "scheduled") {
    conditions.push("mr.is_manual = 0");
  }

  const items = await query(
    `SELECT mr.*, e.name AS endpoint_name, e.method AS endpoint_method, e.url AS endpoint_url
     FROM monitoring_results mr
     JOIN endpoints e ON e.id = mr.endpoint_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY mr.checked_at DESC, mr.id DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  );

  const [countRow] = await query(
    `SELECT COUNT(*) AS total FROM monitoring_results mr WHERE ${conditions.join(" AND ")}`,
    params,
  );

  return { items, total: countRow?.total || 0 };
}
