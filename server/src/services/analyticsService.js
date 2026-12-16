import { query } from "../config/database.js";
import {
  calculateIncidentMetrics,
  calculateMonitoringMetrics,
  nearestRankPercentile,
  toCsv,
} from "../utils/metrics.js";

function resolveTimeRange({ range = "24h", from, to }) {
  const now = new Date();
  if (from && to) {
    return { start: new Date(from), end: new Date(to) };
  }
  const durations = {
    "1h": 3600 * 1000,
    "6h": 6 * 3600 * 1000,
    "24h": 24 * 3600 * 1000,
    "7d": 7 * 24 * 3600 * 1000,
    "30d": 30 * 24 * 3600 * 1000,
  };
  const ms = durations[range] || durations["24h"];
  return { start: new Date(now.getTime() - ms), end: now };
}

function buildTimeSeriesBuckets(results, start, end, bucketCount = 24) {
  const startMs = start.getTime();
  const endMs = Math.max(startMs + 60000, end.getTime());
  const step = (endMs - startMs) / bucketCount;

  const buckets = Array.from({ length: bucketCount }, (_, i) => ({
    timestamp: new Date(startMs + i * step).toISOString(),
    label: new Date(startMs + i * step).toISOString().slice(11, 16),
    latencies: [],
    successCount: 0,
    failureCount: 0,
  }));

  for (const r of results) {
    const t = new Date(r.checked_at).getTime();
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((t - startMs) / step)));
    const b = buckets[idx];
    b.latencies.push(Number(r.response_time_ms));
    if (r.is_success) b.successCount += 1;
    else b.failureCount += 1;
  }

  return buckets.map((b) => {
    const total = b.successCount + b.failureCount;
    const avgMs = b.latencies.length
      ? Math.round(b.latencies.reduce((a, c) => a + c, 0) / b.latencies.length)
      : null;
    return {
      timestamp: b.timestamp,
      label: b.label,
      avgLatencyMs: avgMs,
      p95LatencyMs: nearestRankPercentile(b.latencies, 95),
      successCount: b.successCount,
      failureCount: b.failureCount,
      uptimePercentage: total > 0 ? Number(((b.successCount / total) * 100).toFixed(2)) : null,
    };
  });
}

export async function getDashboardData(workspaceId, { range = "24h", from, to, endpointId = null } = {}) {
  const { start, end } = resolveTimeRange({ range, from, to });

  const endpoints = await query(
    `SELECT e.*,
            (SELECT COUNT(*) FROM incidents i WHERE i.endpoint_id = e.id AND i.status <> 'RESOLVED') AS active_incident_count
     FROM endpoints e
     WHERE e.workspace_id = ?
     ORDER BY e.id ASC`,
    [workspaceId],
  );

  const resultConditions = ["workspace_id = ?", "is_manual = 0", "checked_at BETWEEN ? AND ?"];
  const resultParams = [workspaceId, start, end];
  if (endpointId) {
    resultConditions.push("endpoint_id = ?");
    resultParams.push(Number(endpointId));
  }

  const [results, incidents, recentActivity, recentDiagnoses, activeAnomalies] = await Promise.all([
    query(
      `SELECT id, endpoint_id, status_code, response_time_ms, is_success, is_degraded, error_category, is_seeded, checked_at
       FROM monitoring_results
       WHERE ${resultConditions.join(" AND ")}
       ORDER BY checked_at ASC`,
      resultParams,
    ),
    query(
      `SELECT i.*, e.name AS endpoint_name, e.method AS endpoint_method, e.url AS endpoint_url
       FROM incidents i
       JOIN endpoints e ON e.id = i.endpoint_id
       WHERE i.workspace_id = ? AND i.first_detected_at BETWEEN ? AND ?
       ORDER BY i.first_detected_at DESC`,
      [workspaceId, start, end],
    ),
    query(
      `SELECT mr.*, e.name AS endpoint_name, e.method AS endpoint_method
       FROM monitoring_results mr
       JOIN endpoints e ON e.id = mr.endpoint_id
       WHERE mr.workspace_id = ?
       ORDER BY mr.checked_at DESC, mr.id DESC
       LIMIT 25`,
      [workspaceId],
    ),
    query(
      `SELECT ad.id, ad.incident_id, ad.mode, ad.summary, ad.confidence_label, ad.created_at,
              e.name AS endpoint_name
       FROM ai_diagnoses ad
       JOIN endpoints e ON e.id = ad.endpoint_id
       WHERE ad.workspace_id = ?
       ORDER BY ad.created_at DESC
       LIMIT 5`,
      [workspaceId],
    ),
    query(
      `SELECT ae.*, e.name AS endpoint_name
       FROM anomaly_events ae
       JOIN endpoints e ON e.id = ae.endpoint_id
       WHERE ae.workspace_id = ? AND ae.status = 'ACTIVE'
       ORDER BY ae.detected_at DESC`,
      [workspaceId],
    ),
  ]);

  const activeIncidentsAll = await query(
    `SELECT i.*, e.name AS endpoint_name
     FROM incidents i
     JOIN endpoints e ON e.id = i.endpoint_id
     WHERE i.workspace_id = ? AND i.status <> 'RESOLVED'
     ORDER BY i.last_detected_at DESC`,
    [workspaceId],
  );

  const overallMetrics = calculateMonitoringMetrics(results);
  const incidentMetrics = calculateIncidentMetrics(incidents);
  const trendSeries = buildTimeSeriesBuckets(results, start, end, range === "1h" ? 12 : 24);

  // Per-endpoint breakdown & sparkline bars (last 30 checks)
  const endpointHealthTable = endpoints.map((ep) => {
    const epResults = results.filter((r) => r.endpoint_id === ep.id);
    const epMetrics = calculateMonitoringMetrics(epResults);
    const recentBars = epResults.slice(-30).map((r) => ({
      id: r.id,
      ok: Boolean(r.is_success),
      degraded: Boolean(r.is_degraded),
      ms: r.response_time_ms,
      code: r.status_code,
      ts: r.checked_at,
    }));
    return {
      id: ep.id,
      name: ep.name,
      method: ep.method,
      url: ep.url,
      environment: ep.environment,
      healthStatus: ep.health_status,
      isUnstable: Boolean(ep.is_unstable),
      enabled: Boolean(ep.enabled),
      lastStatusCode: ep.last_status_code,
      lastLatencyMs: ep.last_latency_ms,
      lastCheckedAt: ep.last_checked_at,
      activeIncidentCount: Number(ep.active_incident_count || 0),
      uptimePercentage: epMetrics.uptimePercentage,
      avgResponseTimeMs: epMetrics.avgResponseTimeMs,
      p50LatencyMs: epMetrics.p50LatencyMs,
      p95LatencyMs: epMetrics.p95LatencyMs,
      p99LatencyMs: epMetrics.p99LatencyMs,
      failedChecks: epMetrics.failedChecks,
      totalChecks: epMetrics.totalChecks,
      recentBars,
    };
  });

  const slowestEndpoints = [...endpointHealthTable]
    .filter((e) => e.avgResponseTimeMs !== null)
    .sort((a, b) => b.avgResponseTimeMs - a.avgResponseTimeMs)
    .slice(0, 6);

  const mostFailingEndpoints = [...endpointHealthTable]
    .filter((e) => e.failedChecks > 0)
    .sort((a, b) => b.failedChecks - a.failedChecks)
    .slice(0, 6);

  const statusCodeChart = Object.entries(overallMetrics.statusCodeDistribution).map(([code, count]) => ({
    code,
    count,
  }));

  const healthDistribution = [
    { name: "Healthy", value: endpoints.filter((e) => e.health_status === "HEALTHY").length, color: "#10b981" },
    { name: "Degraded", value: endpoints.filter((e) => e.health_status === "DEGRADED").length, color: "#f59e0b" },
    { name: "Down", value: endpoints.filter((e) => e.health_status === "DOWN").length, color: "#ef4444" },
    { name: "Paused", value: endpoints.filter((e) => e.health_status === "PAUSED").length, color: "#64748b" },
    { name: "Unknown", value: endpoints.filter((e) => e.health_status === "UNKNOWN").length, color: "#94a3b8" },
  ].filter((x) => x.value > 0);

  // Incident frequency by day/bucket
  const incFreqMap = new Map();
  for (const inc of incidents) {
    const day = new Date(inc.first_detected_at).toISOString().slice(0, 10);
    incFreqMap.set(day, (incFreqMap.get(day) || 0) + 1);
  }
  const incidentFrequency = Array.from(incFreqMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  return {
    range: { start, end, label: range },
    summary: {
      totalEndpoints: endpoints.length,
      healthyEndpoints: endpoints.filter((e) => e.health_status === "HEALTHY").length,
      degradedEndpoints: endpoints.filter((e) => e.health_status === "DEGRADED").length,
      downEndpoints: endpoints.filter((e) => e.health_status === "DOWN").length,
      pausedEndpoints: endpoints.filter((e) => e.health_status === "PAUSED").length,
      overallUptime: overallMetrics.uptimePercentage,
      avgResponseTimeMs: overallMetrics.avgResponseTimeMs,
      p50LatencyMs: overallMetrics.p50LatencyMs,
      p95LatencyMs: overallMetrics.p95LatencyMs,
      p99LatencyMs: overallMetrics.p99LatencyMs,
      errorRatePercentage: overallMetrics.errorRatePercentage,
      activeIncidents: activeIncidentsAll.length,
      activeAnomalies: activeAnomalies.length,
      totalChecks: overallMetrics.totalChecks,
    },
    incidentMetrics,
    charts: {
      trendSeries,
      statusCodeChart,
      healthDistribution,
      incidentFrequency,
      slowestEndpoints,
      mostFailingEndpoints,
    },
    endpointHealthTable,
    recentIncidents: activeIncidentsAll.slice(0, 8).length > 0 ? activeIncidentsAll.slice(0, 8) : incidents.slice(0, 8),
    recentActivity,
    recentDiagnoses,
    activeAnomalies,
  };
}

export async function exportMonitoringCsv(workspaceId, { endpointId, from, to, includeManual = true } = {}) {
  const conditions = ["mr.workspace_id = ?"];
  const params = [workspaceId];
  if (!includeManual) {
    conditions.push("mr.is_manual = 0");
  }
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

  const rows = await query(
    `SELECT mr.id, e.name AS endpoint_name, e.method, e.url, mr.status_code,
            mr.response_time_ms, mr.response_size_bytes, mr.is_success, mr.is_degraded,
            mr.error_category, mr.error_message, mr.retry_count, mr.is_seeded, mr.is_manual, mr.checked_at
     FROM monitoring_results mr
     JOIN endpoints e ON e.id = mr.endpoint_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY mr.checked_at DESC
     LIMIT 5000`,
    params,
  );

  return toCsv(
    [
      { key: "id", label: "Result ID" },
      { key: "endpoint_name", label: "Endpoint" },
      { key: "method", label: "Method" },
      { key: "url", label: "URL" },
      { key: "status_code", label: "HTTP Status" },
      { key: "response_time_ms", label: "Latency (ms)" },
      { key: "response_size_bytes", label: "Bytes" },
      { label: "Success", accessor: (r) => (r.is_success ? "TRUE" : "FALSE") },
      { label: "Degraded", accessor: (r) => (r.is_degraded ? "TRUE" : "FALSE") },
      { key: "error_category", label: "Error Category" },
      { key: "error_message", label: "Error Message" },
      { key: "retry_count", label: "Retries" },
      { label: "Check Type", accessor: (r) => (r.is_manual ? "MANUAL" : r.is_seeded ? "SEEDED" : "SCHEDULED") },
      { label: "Checked At (UTC)", accessor: (r) => new Date(r.checked_at).toISOString() },
    ],
    rows,
  );
}

export async function exportIncidentsCsv(workspaceId) {
  const rows = await query(
    `SELECT i.id, e.name AS endpoint_name, i.title, i.failure_category, i.severity, i.status,
            i.failure_count, i.duration_seconds, i.first_detected_at, i.acknowledged_at,
            i.resolved_at, i.root_cause, i.root_cause_verified, i.resolution_notes
     FROM incidents i
     JOIN endpoints e ON e.id = i.endpoint_id
     WHERE i.workspace_id = ?
     ORDER BY i.first_detected_at DESC
     LIMIT 2000`,
    [workspaceId],
  );

  return toCsv(
    [
      { key: "id", label: "Incident ID" },
      { key: "endpoint_name", label: "Endpoint" },
      { key: "title", label: "Title" },
      { key: "failure_category", label: "Category" },
      { key: "severity", label: "Severity" },
      { key: "status", label: "Status" },
      { key: "failure_count", label: "Failures" },
      { key: "duration_seconds", label: "Duration (s)" },
      { label: "First Detected (UTC)", accessor: (r) => r.first_detected_at ? new Date(r.first_detected_at).toISOString() : "" },
      { label: "Resolved At (UTC)", accessor: (r) => r.resolved_at ? new Date(r.resolved_at).toISOString() : "" },
      { key: "root_cause", label: "Root Cause" },
      { label: "Verified", accessor: (r) => (r.root_cause_verified ? "YES" : "NO") },
      { key: "resolution_notes", label: "Resolution Notes" },
    ],
    rows,
  );
}
