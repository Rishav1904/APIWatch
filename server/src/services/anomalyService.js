import { query, queryOne } from "../config/database.js";
import { safeJsonParse } from "../utils/crypto.js";
import { emitWorkspaceEvent } from "../sockets/socketManager.js";

/**
 * Computes sample mean, sample standard deviation, min, and max for numeric latencies.
 */
export function computeMeanAndStdDev(values) {
  if (!Array.isArray(values) || values.length === 0) {
    return { count: 0, mean: 0, stdDev: 0, min: 0, max: 0 };
  }
  const nums = values.map((v) => Number(v)).filter(Number.isFinite);
  const n = nums.length;
  if (n === 0) return { count: 0, mean: 0, stdDev: 0, min: 0, max: 0 };

  const mean = nums.reduce((a, b) => a + b, 0) / n;
  if (n === 1) {
    return { count: 1, mean, stdDev: 0, min: nums[0], max: nums[0] };
  }
  const variance = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  return {
    count: n,
    mean,
    stdDev: Math.sqrt(variance),
    min: Math.min(...nums),
    max: Math.max(...nums),
  };
}

/**
 * Calculates Z-score with a protective minimum standard deviation floor
 * so zero or near-zero variance does not cause division-by-zero or false positives.
 */
export function computeZScore(currentLatency, historicalMean, historicalStdDev, minEffectiveStdDev = 5) {
  const effectiveStdDev = Math.max(Number(historicalStdDev) || 0, minEffectiveStdDev);
  return (Number(currentLatency) - Number(historicalMean)) / effectiveStdDev;
}

export function computeEwma(currentLatency, previousEwma, alpha = 0.2) {
  const cur = Number(currentLatency);
  if (previousEwma === null || previousEwma === undefined || !Number.isFinite(Number(previousEwma))) {
    return cur;
  }
  return Number(alpha) * cur + (1 - Number(alpha)) * Number(previousEwma);
}

/**
 * Pure deterministic anomaly evaluation against historical baseline & configuration.
 */
export function evaluateLatencySample({
  currentLatency,
  historicalLatencies,
  previousEwma,
  config,
}) {
  const {
    minSamples = 30,
    zWarning = 2.0,
    zHigh = 3.0,
    zCritical = 5.0,
    ewmaAlpha = 0.2,
    ewmaPctThreshold = 50,
    ewmaAbsThresholdMs = 100,
  } = config || {};

  const cur = Number(currentLatency);
  const stats = computeMeanAndStdDev(historicalLatencies);
  const nextEwma = computeEwma(cur, previousEwma ?? (stats.count > 0 ? stats.mean : cur), ewmaAlpha);

  if (stats.count < minSamples) {
    return {
      sufficientSamples: false,
      sampleCount: stats.count,
      mean: Math.round(stats.mean * 100) / 100,
      stdDev: Math.round(stats.stdDev * 100) / 100,
      ewma: Math.round(nextEwma * 100) / 100,
      zScore: 0,
      deviationPct: 0,
      isAnomaly: false,
      severity: null,
      method: null,
    };
  }

  const zScore = computeZScore(cur, stats.mean, stats.stdDev);
  const deviationPct = stats.mean > 0 ? ((cur - stats.mean) / stats.mean) * 100 : 0;

  let zSeverity = null;
  if (zScore >= zCritical) zSeverity = "CRITICAL";
  else if (zScore >= zHigh) zSeverity = "HIGH";
  else if (zScore >= zWarning) zSeverity = "WARNING";

  const ewmaIncreaseMs = nextEwma - stats.mean;
  const ewmaIncreasePct = stats.mean > 0 ? (ewmaIncreaseMs / stats.mean) * 100 : 0;
  const ewmaTriggered = ewmaIncreaseMs >= ewmaAbsThresholdMs && ewmaIncreasePct >= ewmaPctThreshold;

  const isAnomaly = Boolean(zSeverity || ewmaTriggered);
  let method = null;
  if (zSeverity && ewmaTriggered) method = "COMBINED";
  else if (zSeverity) method = "Z_SCORE";
  else if (ewmaTriggered) method = "EWMA";

  const severity = zSeverity || (ewmaTriggered ? (ewmaIncreasePct >= ewmaPctThreshold * 2 ? "HIGH" : "WARNING") : null);

  return {
    sufficientSamples: true,
    sampleCount: stats.count,
    mean: Math.round(stats.mean * 100) / 100,
    stdDev: Math.round(stats.stdDev * 100) / 100,
    ewma: Math.round(nextEwma * 100) / 100,
    zScore: Math.round(zScore * 100) / 100,
    deviationPct: Math.round(deviationPct * 100) / 100,
    isAnomaly,
    severity,
    method,
  };
}

const candidateStreaks = new Map();

export async function processLatencyAnomaly({ endpoint, monitoringResult, suppressNotifications = false }) {
  const {
    id: resultId,
    workspace_id: workspaceId,
    endpoint_id: endpointId,
    response_time_ms: rawLatency,
    is_success: isSuccess,
    retry_count: retryCount,
    is_seeded: isSeeded,
    is_manual: isManual,
    checked_at: checkedAt,
  } = monitoringResult;

  const currentLatency = Number(rawLatency);
  if (
    !isSuccess ||
    (retryCount && Number(retryCount) > 0) ||
    isSeeded ||
    isManual ||
    !Number.isFinite(currentLatency)
  ) {
    return null;
  }

  const baselineRow = await queryOne(
    "SELECT * FROM endpoint_baselines WHERE endpoint_id = ?",
    [endpointId],
  );

  // Prevent duplicate processing of the same monitoring result
  if (resultId && baselineRow?.last_sample_id && Number(baselineRow.last_sample_id) >= Number(resultId)) {
    return null;
  }

  const cfgRow = await queryOne(
    "SELECT * FROM anomaly_configurations WHERE endpoint_id = ?",
    [endpointId],
  );
  if (cfgRow && !cfgRow.enabled) return null;

  const config = {
    windowSize: Number(cfgRow?.window_size || 50),
    minSamples: Number(cfgRow?.min_samples || 30),
    zWarning: Number(cfgRow?.z_warning ?? 2.0),
    zHigh: Number(cfgRow?.z_high ?? 3.0),
    zCritical: Number(cfgRow?.z_critical ?? 5.0),
    ewmaAlpha: Number(cfgRow?.ewma_alpha ?? 0.2),
    ewmaPctThreshold: Number(cfgRow?.ewma_pct_threshold ?? 50.0),
    ewmaAbsThresholdMs: Number(cfgRow?.ewma_abs_threshold_ms ?? 100),
    consecutiveRequired: Number(cfgRow?.consecutive_required || 2),
    recoveryConsecutive: Number(cfgRow?.recovery_consecutive || 3),
  };

  // Fetch clean historical samples EXCLUDING current sample, seeded rows, manual checks, retries, and previously flagged extreme outliers
  const historyRows = await query(
    `SELECT response_time_ms
     FROM monitoring_results
     WHERE endpoint_id = ? AND workspace_id = ?
       AND is_success = 1 AND is_seeded = 0 AND is_manual = 0 AND retry_count = 0 AND is_anomaly_outlier = 0
       AND id < ?
     ORDER BY checked_at DESC, id DESC
     LIMIT ${Math.min(500, config.windowSize)}`,
    [endpointId, workspaceId, resultId || Number.MAX_SAFE_INTEGER],
  );
  const historicalLatencies = historyRows.map((r) => Number(r.response_time_ms));

  const evaluation = evaluateLatencySample({
    currentLatency,
    historicalLatencies,
    previousEwma: baselineRow?.ewma_ms !== undefined && baselineRow?.ewma_ms !== null ? Number(baselineRow.ewma_ms) : null,
    config,
  });

  const hour = String(new Date(checkedAt || Date.now()).getUTCHours());
  const hourly = safeJsonParse(baselineRow?.hourly_baselines_json, {});
  const bucket = hourly[hour] || { count: 0, mean: 0 };

  // Exclude extreme anomalies (Z >= zHigh) from baseline & mark as outlier so future windows stay clean
  const isExtremeOutlier = evaluation.sufficientSamples && evaluation.zScore >= config.zHigh;

  if (isExtremeOutlier && resultId) {
    await query("UPDATE monitoring_results SET is_anomaly_outlier = 1 WHERE id = ?", [resultId]);
  }

  if (!isExtremeOutlier) {
    const nextCount = Number(bucket.count || 0) + 1;
    const prevHourMean = Number(bucket.mean || 0);
    const nextHourMean = prevHourMean + (currentLatency - prevHourMean) / nextCount;
    hourly[hour] = { count: nextCount, mean: Math.round(nextHourMean * 100) / 100 };

    const updatedWindow = [currentLatency, ...historicalLatencies].slice(0, config.windowSize);
    const updatedStats = computeMeanAndStdDev(updatedWindow);

    await query(
      `INSERT INTO endpoint_baselines (
        workspace_id, endpoint_id, sample_count, mean_ms, std_dev_ms, ewma_ms,
        min_ms, max_ms, hourly_baselines_json, last_sample_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        sample_count = VALUES(sample_count),
        mean_ms = VALUES(mean_ms),
        std_dev_ms = VALUES(std_dev_ms),
        ewma_ms = VALUES(ewma_ms),
        min_ms = VALUES(min_ms),
        max_ms = VALUES(max_ms),
        hourly_baselines_json = VALUES(hourly_baselines_json),
        last_sample_id = VALUES(last_sample_id)`,
      [
        workspaceId,
        endpointId,
        updatedStats.count,
        Math.round(updatedStats.mean * 100) / 100,
        Math.round(updatedStats.stdDev * 100) / 100,
        evaluation.ewma,
        Math.round(updatedStats.min),
        Math.round(updatedStats.max),
        JSON.stringify(hourly),
        resultId || null,
      ],
    );
  } else if (baselineRow) {
    await query("UPDATE endpoint_baselines SET ewma_ms = ?, last_sample_id = ? WHERE endpoint_id = ?", [
      evaluation.ewma,
      resultId || null,
      endpointId,
    ]);
  }

  if (!evaluation.sufficientSamples) return { evaluation, anomalyEvent: null };

  const activeEvent = await queryOne(
    "SELECT * FROM anomaly_events WHERE endpoint_id = ? AND workspace_id = ? AND status = 'ACTIVE' ORDER BY detected_at DESC LIMIT 1",
    [endpointId, workspaceId],
  );

  if (evaluation.isAnomaly) {
    const streak = (candidateStreaks.get(endpointId) || 0) + 1;
    candidateStreaks.set(endpointId, streak);

    if (activeEvent) {
      await query(
        `UPDATE anomaly_events
         SET observed_latency_ms = ?, expected_latency_ms = ?, std_dev_ms = ?,
             ewma_ms = ?, z_score = ?, deviation_pct = ?, severity = ?,
             detection_method = ?, consecutive_count = consecutive_count + 1,
             consecutive_normal_count = 0, monitoring_result_id = ?
         WHERE id = ?`,
        [
          currentLatency,
          evaluation.mean,
          evaluation.stdDev,
          evaluation.ewma,
          evaluation.zScore,
          evaluation.deviationPct,
          evaluation.severity,
          evaluation.method,
          resultId || null,
          activeEvent.id,
        ],
      );
      const updated = await queryOne("SELECT * FROM anomaly_events WHERE id = ?", [activeEvent.id]);
      emitWorkspaceEvent(workspaceId, "anomaly:updated", { anomaly: updated, endpointId });
      return { evaluation, anomalyEvent: updated };
    } else if (streak >= config.consecutiveRequired) {
      const res = await query(
        `INSERT INTO anomaly_events (
          workspace_id, endpoint_id, monitoring_result_id, detection_method, severity, status,
          observed_latency_ms, expected_latency_ms, std_dev_ms, ewma_ms, z_score,
          deviation_pct, baseline_sample_count, consecutive_count, detected_at
        ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          workspaceId,
          endpointId,
          resultId || null,
          evaluation.method,
          evaluation.severity,
          currentLatency,
          evaluation.mean,
          evaluation.stdDev,
          evaluation.ewma,
          evaluation.zScore,
          evaluation.deviationPct,
          evaluation.sampleCount,
          streak,
          checkedAt ? new Date(checkedAt) : new Date(),
        ],
      );
      const created = await queryOne("SELECT * FROM anomaly_events WHERE id = ?", [res.insertId]);
      await query("UPDATE endpoints SET health_status = IF(health_status = 'DOWN', 'DOWN', 'DEGRADED') WHERE id = ?", [
        endpointId,
      ]);
      emitWorkspaceEvent(workspaceId, "anomaly:detected", { anomaly: created, endpointId });

      if (!suppressNotifications) {
        try {
          const { notifyEndpointDegraded } = await import("./notificationService.js");
          await notifyEndpointDegraded({ workspaceId, endpoint, anomaly: created });
        } catch {
          // non-blocking
        }
      }
      return { evaluation, anomalyEvent: created };
    }
  } else {
    candidateStreaks.set(endpointId, 0);
    if (activeEvent) {
      const nextNormal = Number(activeEvent.consecutive_normal_count || 0) + 1;
      if (nextNormal >= config.recoveryConsecutive) {
        await query(
          `UPDATE anomaly_events
           SET status = 'RESOLVED', resolved_at = UTC_TIMESTAMP(3), consecutive_normal_count = ?
           WHERE id = ?`,
          [nextNormal, activeEvent.id],
        );
        const resolved = await queryOne("SELECT * FROM anomaly_events WHERE id = ?", [activeEvent.id]);
        emitWorkspaceEvent(workspaceId, "anomaly:resolved", { anomaly: resolved, endpointId });
        return { evaluation, anomalyEvent: resolved };
      } else {
        await query("UPDATE anomaly_events SET consecutive_normal_count = ? WHERE id = ?", [
          nextNormal,
          activeEvent.id,
        ]);
      }
    }
  }

  return { evaluation, anomalyEvent: activeEvent || null };
}

export async function listAnomalies(workspaceId, { status, endpointId, limit = 50 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const conditions = ["ae.workspace_id = ?"];
  const params = [workspaceId];

  if (status) {
    conditions.push("ae.status = ?");
    params.push(status);
  }
  if (endpointId) {
    conditions.push("ae.endpoint_id = ?");
    params.push(Number(endpointId));
  }

  const events = await query(
    `SELECT ae.*, e.name AS endpoint_name, e.url AS endpoint_url, e.method AS endpoint_method, e.environment
     FROM anomaly_events ae
     JOIN endpoints e ON e.id = ae.endpoint_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY FIELD(ae.status, 'ACTIVE', 'RESOLVED'), ae.detected_at DESC
     LIMIT ${safeLimit}`,
    params,
  );

  const baselines = await query(
    `SELECT eb.*, e.name AS endpoint_name, e.last_latency_ms, e.health_status,
            ac.z_warning, ac.z_high, ac.z_critical, ac.ewma_alpha, ac.min_samples, ac.recovery_consecutive
     FROM endpoint_baselines eb
     JOIN endpoints e ON e.id = eb.endpoint_id
     LEFT JOIN anomaly_configurations ac ON ac.endpoint_id = eb.endpoint_id
     WHERE eb.workspace_id = ?
     ORDER BY e.name ASC`,
    [workspaceId],
  );

  return { events, baselines };
}

export async function updateAnomalyConfig(workspaceId, endpointId, patch) {
  const ep = await queryOne("SELECT id FROM endpoints WHERE id = ? AND workspace_id = ?", [endpointId, workspaceId]);
  if (!ep) return null;
  candidateStreaks.delete(endpointId);

  await query(
    `INSERT INTO anomaly_configurations (
      workspace_id, endpoint_id, enabled, window_size, min_samples,
      z_warning, z_high, z_critical, ewma_alpha, ewma_pct_threshold,
      ewma_abs_threshold_ms, consecutive_required, recovery_consecutive
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      enabled = VALUES(enabled),
      window_size = VALUES(window_size),
      min_samples = VALUES(min_samples),
      z_warning = VALUES(z_warning),
      z_high = VALUES(z_high),
      z_critical = VALUES(z_critical),
      ewma_alpha = VALUES(ewma_alpha),
      ewma_pct_threshold = VALUES(ewma_pct_threshold),
      ewma_abs_threshold_ms = VALUES(ewma_abs_threshold_ms),
      consecutive_required = VALUES(consecutive_required),
      recovery_consecutive = VALUES(recovery_consecutive)`,
    [
      workspaceId,
      endpointId,
      patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : 1,
      patch.windowSize ?? 50,
      patch.minSamples ?? 30,
      patch.zWarning ?? 2.0,
      patch.zHigh ?? 3.0,
      patch.zCritical ?? 5.0,
      patch.ewmaAlpha ?? 0.2,
      patch.ewmaPctThreshold ?? 50.0,
      patch.ewmaAbsThresholdMs ?? 100,
      patch.consecutiveRequired ?? 2,
      patch.recoveryConsecutive ?? 3,
    ],
  );
  return queryOne("SELECT * FROM anomaly_configurations WHERE endpoint_id = ?", [endpointId]);
}
