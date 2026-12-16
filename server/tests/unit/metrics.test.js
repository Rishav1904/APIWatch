import {
  calculateIncidentMetrics,
  calculateMonitoringMetrics,
  mergeDowntimeIntervalsSeconds,
  nearestRankPercentile,
  toCsv,
} from "../../src/utils/metrics.js";

describe("Analytics & Metrics Calculations", () => {
  test("handles empty monitoring dataset without fabricating 100% uptime", () => {
    const m = calculateMonitoringMetrics([]);
    expect(m.totalChecks).toBe(0);
    expect(m.uptimePercentage).toBeNull();
    expect(m.errorRatePercentage).toBeNull();
    expect(m.p95LatencyMs).toBeNull();
    expect(m.p99LatencyMs).toBeNull();
  });

  test("calculates nearest-rank P95, P99, uptime, error rate, and differentiates timeouts", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      is_success: i < 19 ? 1 : 0,
      is_degraded: 0,
      status_code: i < 19 ? 200 : null,
      error_category: i < 19 ? null : "TIMEOUT",
      response_time_ms: i < 19 ? (i + 1) * 10 : 5000,
    }));

    const m = calculateMonitoringMetrics(rows);
    expect(m.totalChecks).toBe(20);
    expect(m.successfulChecks).toBe(19);
    expect(m.failedChecks).toBe(1);
    expect(m.timeoutChecks).toBe(1);
    expect(m.uptimePercentage).toBe(95);
    expect(m.errorRatePercentage).toBe(5);
    expect(m.measuredAvgResponseTimeMs).toBe(100);
    expect(m.avgResponseTimeMs).toBe(345);
    // 19 measured values [10..190]: P50 = 100, P95 = 190
    expect(m.p50LatencyMs).toBe(100);
    expect(m.p95LatencyMs).toBe(190);
    expect(m.p99LatencyMs).toBe(190);
    expect(m.statusCodeDistribution["200"]).toBe(19);
    expect(m.statusCodeDistribution.TIMEOUT).toBe(1);
  });

  test("nearestRankPercentile handles edge arrays", () => {
    expect(nearestRankPercentile([], 95)).toBeNull();
    expect(nearestRankPercentile([100], 95)).toBe(100);
    expect(nearestRankPercentile([10, 20, 30, 40, 50], 95)).toBe(50);
  });

  test("calculates MTTR, MTTA, MTBF, and total downtime", () => {
    const base = new Date("2026-01-01T10:00:00Z").getTime();
    const incidents = [
      {
        status: "RESOLVED",
        first_detected_at: new Date(base).toISOString(),
        acknowledged_at: new Date(base + 60000).toISOString(),
        resolved_at: new Date(base + 300000).toISOString(),
        duration_seconds: 300,
      },
      {
        status: "RESOLVED",
        first_detected_at: new Date(base + 3600000).toISOString(),
        acknowledged_at: new Date(base + 3720000).toISOString(),
        resolved_at: new Date(base + 4200000).toISOString(),
        duration_seconds: 600,
      },
    ];
    const im = calculateIncidentMetrics(incidents);
    expect(im.totalIncidents).toBe(2);
    expect(im.resolvedIncidents).toBe(2);
    expect(im.mttrSeconds).toBe(450);
    expect(im.mttaSeconds).toBe(90);
    expect(im.mtbfSeconds).toBe(3600);
    expect(im.totalDowntimeSeconds).toBe(900);

    // Overlapping incidents from 10:00-10:10 and 10:05-10:15 must merge to 15 min (900s), not 20 min (1200s)
    const overlap = mergeDowntimeIntervalsSeconds([
      { first_detected_at: "2026-01-01T10:00:00Z", resolved_at: "2026-01-01T10:10:00Z", status: "RESOLVED" },
      { first_detected_at: "2026-01-01T10:05:00Z", resolved_at: "2026-01-01T10:15:00Z", status: "RESOLVED" },
    ]);
    expect(overlap).toBe(900);
  });

  test("toCsv properly escapes commas and quotes", () => {
    const csv = toCsv(
      [{ key: "name", label: "Endpoint" }, { key: "msg", label: "Message" }],
      [{ name: 'Payments, "Main"', msg: "OK" }],
    );
    expect(csv).toBe('Endpoint,Message\n"Payments, ""Main""",OK');
  });
});
