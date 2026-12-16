/**
 * Deterministic SLA, Reliability, and Latency Analytics Calculations.
 *
 * Exact definitions:
 * - Uptime % = (Successful checks / Total checks) * 100. Returns null when total === 0 (never fabricates 100%).
 * - Error Rate % = (Failed checks / Total checks) * 100. Returns null when total === 0.
 * - Average Response Time = Sum(response_time_ms) / N over applicable checks.
 * - P50 / P95 / P99 Latency = Nearest-rank percentile: index = ceil((P / 100) * N) - 1 on sorted latencies.
 * - MTTR (Mean Time To Resolution) = Average duration_seconds across resolved incidents.
 * - MTTA (Mean Time To Acknowledge) = Average (acknowledged_at - first_detected_at) in seconds across acknowledged incidents.
 * - MTBF (Mean Time Between Failures) = Average time between consecutive incident first_detected_at timestamps.
 * - Total Downtime = Union (merged non-overlapping intervals) across incidents so concurrent failures do not double-count downtime.
 */

export function nearestRankPercentile(values, percentile) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = [...values].map(Number).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const rank = Math.ceil((percentile / 100) * sorted.length) - 1;
  const idx = Math.max(0, Math.min(sorted.length - 1, rank));
  return Math.round(sorted[idx] * 100) / 100;
}

export function calculateMonitoringMetrics(results) {
  if (!Array.isArray(results) || results.length === 0) {
    return {
      totalChecks: 0,
      successfulChecks: 0,
      failedChecks: 0,
      degradedChecks: 0,
      timeoutChecks: 0,
      uptimePercentage: null,
      errorRatePercentage: null,
      avgResponseTimeMs: null,
      measuredAvgResponseTimeMs: null,
      p50LatencyMs: null,
      p95LatencyMs: null,
      p99LatencyMs: null,
      minLatencyMs: null,
      maxLatencyMs: null,
      statusCodeDistribution: {},
    };
  }

  let successfulChecks = 0;
  let failedChecks = 0;
  let degradedChecks = 0;
  let timeoutChecks = 0;
  const allLatencies = [];
  const measuredLatencies = [];
  const statusCodeDistribution = {};

  for (const r of results) {
    const ok = Boolean(r.is_success ?? r.isSuccess);
    const degraded = Boolean(r.is_degraded ?? r.isDegraded);
    const errCat = r.error_category ?? r.errorCategory;
    const ms = Number(r.response_time_ms ?? r.responseTimeMs ?? 0);
    const code = r.status_code ?? r.statusCode;

    if (ok) successfulChecks += 1;
    else failedChecks += 1;

    if (degraded) degradedChecks += 1;
    if (errCat === "TIMEOUT") timeoutChecks += 1;

    if (Number.isFinite(ms)) {
      allLatencies.push(ms);
      if (errCat !== "TIMEOUT") {
        measuredLatencies.push(ms);
      }
    }

    const codeKey = code ? String(code) : errCat || "NO_RESPONSE";
    statusCodeDistribution[codeKey] = (statusCodeDistribution[codeKey] || 0) + 1;
  }

  const totalChecks = results.length;
  const uptimePercentage = Number(((successfulChecks / totalChecks) * 100).toFixed(2));
  const errorRatePercentage = Number(((failedChecks / totalChecks) * 100).toFixed(2));

  const sumAll = allLatencies.reduce((acc, v) => acc + v, 0);
  const avgResponseTimeMs = allLatencies.length
    ? Math.round((sumAll / allLatencies.length) * 100) / 100
    : null;

  const sumMeasured = measuredLatencies.reduce((acc, v) => acc + v, 0);
  const measuredAvgResponseTimeMs = measuredLatencies.length
    ? Math.round((sumMeasured / measuredLatencies.length) * 100) / 100
    : null;

  const latencySource = measuredLatencies.length > 0 ? measuredLatencies : allLatencies;

  return {
    totalChecks,
    successfulChecks,
    failedChecks,
    degradedChecks,
    timeoutChecks,
    uptimePercentage,
    errorRatePercentage,
    avgResponseTimeMs,
    measuredAvgResponseTimeMs,
    p50LatencyMs: nearestRankPercentile(latencySource, 50),
    p95LatencyMs: nearestRankPercentile(latencySource, 95),
    p99LatencyMs: nearestRankPercentile(latencySource, 99),
    minLatencyMs: latencySource.length ? Math.min(...latencySource) : null,
    maxLatencyMs: latencySource.length ? Math.max(...latencySource) : null,
    statusCodeDistribution,
  };
}

/**
 * Computes merged non-overlapping downtime intervals across incidents so concurrent
 * outages on two services do not double-count wall-clock downtime.
 */
export function mergeDowntimeIntervalsSeconds(incidents, nowMs = Date.now()) {
  const intervals = [];
  for (const inc of incidents) {
    if (!inc.first_detected_at) continue;
    const start = new Date(inc.first_detected_at).getTime();
    const end = inc.resolved_at
      ? new Date(inc.resolved_at).getTime()
      : inc.status === "RESOLVED" && Number.isFinite(Number(inc.duration_seconds))
        ? start + Number(inc.duration_seconds) * 1000
        : nowMs;
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      intervals.push([start, end]);
    }
  }
  if (intervals.length === 0) return 0;

  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const [curStart, curEnd] = intervals[i];
    const last = merged[merged.length - 1];
    if (curStart <= last[1]) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }
  return Math.round(merged.reduce((acc, [s, e]) => acc + (e - s), 0) / 1000);
}

export function calculateIncidentMetrics(incidents) {
  if (!Array.isArray(incidents) || incidents.length === 0) {
    return {
      totalIncidents: 0,
      openIncidents: 0,
      resolvedIncidents: 0,
      mttrSeconds: null,
      mttaSeconds: null,
      mtbfSeconds: null,
      totalDowntimeSeconds: 0,
    };
  }

  const resolved = incidents.filter((i) => i.status === "RESOLVED" && (i.resolved_at || Number.isFinite(Number(i.duration_seconds))));
  const acknowledged = incidents.filter((i) => i.acknowledged_at && i.first_detected_at);

  const durations = resolved.map((i) => {
    if (Number.isFinite(Number(i.duration_seconds))) return Number(i.duration_seconds);
    return Math.max(
      0,
      Math.round((new Date(i.resolved_at).getTime() - new Date(i.first_detected_at).getTime()) / 1000),
    );
  });

  const mttrSeconds = durations.length
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : null;

  const totalDowntimeSeconds = mergeDowntimeIntervalsSeconds(resolved);

  const ackDurations = acknowledged.map((i) =>
    Math.max(
      0,
      Math.round(
        (new Date(i.acknowledged_at).getTime() - new Date(i.first_detected_at).getTime()) / 1000,
      ),
    ),
  );
  const mttaSeconds = ackDurations.length
    ? Math.round(ackDurations.reduce((a, b) => a + b, 0) / ackDurations.length)
    : null;

  let mtbfSeconds = null;
  if (incidents.length >= 2) {
    const sorted = [...incidents]
      .map((i) => new Date(i.first_detected_at).getTime())
      .sort((a, b) => a - b);
    const gaps = [];
    for (let idx = 1; idx < sorted.length; idx++) {
      gaps.push(Math.max(0, (sorted[idx] - sorted[idx - 1]) / 1000));
    }
    if (gaps.length > 0) {
      mtbfSeconds = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
    }
  }

  return {
    totalIncidents: incidents.length,
    openIncidents: incidents.filter((i) => i.status !== "RESOLVED").length,
    resolvedIncidents: resolved.length,
    mttrSeconds,
    mttaSeconds,
    mtbfSeconds,
    totalDowntimeSeconds,
  };
}

export function toCsv(headers, rows) {
  const escapeCell = (val) => {
    if (val === null || val === undefined) return "";
    const s = String(val);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const headerLine = headers.map((h) => escapeCell(h.label)).join(",");
  const lines = rows.map((row) =>
    headers.map((h) => escapeCell(typeof h.accessor === "function" ? h.accessor(row) : row[h.key])).join(","),
  );
  return [headerLine, ...lines].join("\n");
}
