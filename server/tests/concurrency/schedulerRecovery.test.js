import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { jest } from "@jest/globals";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const initialNextCheck = new Date("2026-12-15T12:00:00.000Z");
const simDb = {
  endpoint: {
    id: 11,
    workspace_id: 1,
    name: "Checkout API",
    method: "GET",
    url: "http://127.0.0.1:5060/api/checkout",
    interval_seconds: 60,
    failure_threshold: 1,
    recovery_threshold: 2,
    consecutive_failures: 0,
    consecutive_successes: 0,
    enabled: 1,
    health_status: "HEALTHY",
    last_checked_at: null,
    next_check_at: initialNextCheck,
    tags_json: "[]",
  },
  jobs: [],
  results: [],
  incidents: [],
  processedResultIds: new Set(),
  nextId: 1,
};

let mutex = Promise.resolve();
const serialize = (fn) => {
  const p = mutex.then(() => fn());
  mutex = p.catch(() => {});
  return p;
};

const mockExec = async (sql, params = []) => {
  const s = sql.replace(/\s+/g, " ").trim();
  if (s.includes("FROM endpoints WHERE id = ? FOR UPDATE")) {
    return [[{ ...simDb.endpoint }]];
  }
  if (s.includes("FROM endpoints WHERE id = ? AND workspace_id = ? FOR UPDATE")) {
    return [[{ ...simDb.endpoint }]];
  }
  if (s.startsWith("UPDATE monitoring_jobs SET status = 'FAILED'") && s.includes("Lease expired")) {
    return [{ affectedRows: 0 }];
  }
  if (s.includes("FROM monitoring_jobs WHERE endpoint_id = ? AND status IN ('QUEUED', 'RUNNING')")) {
    const active = simDb.jobs.filter((j) => j.endpoint_id === params[0] && j.status === "RUNNING");
    return [active];
  }
  if (s.startsWith("UPDATE endpoints SET next_check_at = ?")) {
    simDb.endpoint.next_check_at = params[0];
    return [{ affectedRows: 1 }];
  }
  if (s.startsWith("INSERT INTO monitoring_jobs")) {
    const id = simDb.nextId++;
    simDb.jobs.push({
      id,
      workspace_id: params[0],
      endpoint_id: params[1],
      status: "RUNNING",
      locked_by: params[2],
    });
    return [{ insertId: id }];
  }
  if (s.includes("FROM monitoring_results mr JOIN endpoints e ON e.id = mr.endpoint_id WHERE mr.processed_at IS NULL")) {
    const rows = simDb.results
      .filter((r) => r.processed_at === null && r.is_manual === 0 && r.is_seeded === 0)
      .map((r) => ({
        ...r,
        ep_id: simDb.endpoint.id,
        ep_ws_id: simDb.endpoint.workspace_id,
        ep_name: simDb.endpoint.name,
        ep_method: simDb.endpoint.method,
        ep_url: simDb.endpoint.url,
        ep_environment: "DEMO",
        failure_threshold: simDb.endpoint.failure_threshold,
        recovery_threshold: simDb.endpoint.recovery_threshold,
        tags_json: simDb.endpoint.tags_json,
      }));
    return [rows];
  }
  if (s.startsWith("INSERT INTO processed_monitoring_results") || s.startsWith("INSERT IGNORE INTO processed_monitoring_results")) {
    if (simDb.processedResultIds.has(params[0]) && !s.includes("IGNORE")) {
      const e = new Error("ER_DUP_ENTRY");
      e.code = "ER_DUP_ENTRY";
      throw e;
    }
    simDb.processedResultIds.add(params[0]);
    return [{ affectedRows: 1 }];
  }
  if (s.startsWith("UPDATE processed_monitoring_results SET outcome")) return [{ affectedRows: 1 }];
  if (s.startsWith("UPDATE monitoring_results SET processed_at")) {
    const row = simDb.results.find((r) => r.id === params[0]);
    if (row) row.processed_at = new Date();
    return [{ affectedRows: 1 }];
  }
  if (s.includes("FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND active_fingerprint = ?")) {
    return [simDb.incidents.filter((i) => i.status !== "RESOLVED" && i.fingerprint === params[2])];
  }
  if (s.includes("FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED'")) {
    return [simDb.incidents.filter((i) => i.status !== "RESOLVED")];
  }
  if (s.startsWith("UPDATE incidents SET consecutive_successes = 0")) return [{ affectedRows: 1 }];
  if (s.startsWith("INSERT INTO incidents")) {
    const id = simDb.nextId++;
    simDb.incidents.push({ id, fingerprint: params[2], status: "OPEN", failure_count: params[11] });
    return [{ insertId: id }];
  }
  if (s.startsWith("SELECT * FROM incidents WHERE id = ?")) {
    return [simDb.incidents.filter((i) => i.id === params[0])];
  }
  if (s.startsWith("INSERT INTO incident_events")) return [{ insertId: simDb.nextId++ }];
  if (s.startsWith("INSERT IGNORE INTO incident_monitoring_results")) return [{ affectedRows: 1 }];
  if (s.includes("COUNT(*) AS transitions")) return [[{ transitions: 1 }]];
  if (s.startsWith("UPDATE endpoints SET consecutive_failures")) {
    simDb.endpoint.consecutive_failures = params[0];
    simDb.endpoint.health_status = params[1];
    return [{ affectedRows: 1 }];
  }
  if (s.startsWith("SELECT * FROM endpoint_baselines")) return [[]];
  if (s.startsWith("SELECT * FROM anomaly_configurations")) return [[]];
  if (s.includes("FROM monitoring_results WHERE endpoint_id = ?")) return [[]];
  if (s.startsWith("INSERT INTO endpoint_baselines")) return [{ affectedRows: 1 }];
  return [[]];
};

jest.unstable_mockModule("../../src/config/database.js", () => ({
  getPool: () => ({}),
  query: async (sql, params) => (await mockExec(sql, params))[0],
  queryOne: async (sql, params) => (await mockExec(sql, params))[0][0] || null,
  withTransaction: async (fn) => serialize(() => fn({ execute: mockExec })),
  checkDatabaseHealth: async () => ({ ok: true }),
  closePool: async () => {},
}));

const {
  claimMonitoringJob,
  recoverUnprocessedMonitoringResults,
} = await import("../../src/scheduler/monitoringScheduler.js");
const { processMonitoringResultForIncident } = await import("../../src/services/incidentService.js");
const { processLatencyAnomaly } = await import("../../src/services/anomalyService.js");

describe("Regression Tests: Migration 002, Manual Checks, Job Concurrency & Result Recovery", () => {
  beforeEach(() => {
    simDb.endpoint.next_check_at = initialNextCheck;
    simDb.endpoint.consecutive_failures = 0;
    simDb.endpoint.health_status = "HEALTHY";
    simDb.jobs = [];
    simDb.results = [];
    simDb.incidents = [];
    simDb.processedResultIds.clear();
  });

  test("002 migration uses MySQL 8.4-compatible INFORMATION_SCHEMA checks (no ADD COLUMN IF NOT EXISTS)", async () => {
    const sql002 = await fs.readFile(
      path.resolve(__dirname, "../../database/migrations/002_hardening_idempotency_and_anomalies.sql"),
      "utf8",
    );
    expect(sql002).not.toMatch(/ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS/i);
    expect(sql002).not.toMatch(/ADD\s+INDEX\s+IF\s+NOT\s+EXISTS/i);
    expect(sql002).toMatch(/INFORMATION_SCHEMA\.COLUMNS/i);
    expect(sql002).toMatch(/PREPARE\s+stmt\s+FROM\s+@sql/i);
  });

  test("manual checks are excluded from automatic incident counters and anomaly baselines", async () => {
    const manualFail = {
      id: 901,
      workspace_id: 1,
      endpoint_id: 11,
      status_code: 503,
      response_time_ms: 120,
      is_success: 0,
      is_manual: 1,
      is_seeded: 0,
      error_category: "HTTP_5XX",
      checked_at: new Date(),
    };
    const incRes = await processMonitoringResultForIncident({
      endpoint: simDb.endpoint,
      monitoringResult: manualFail,
    });
    expect(incRes.manualCheckSkipped).toBe(true);
    expect(simDb.incidents.length).toBe(0);

    const manualOk = {
      ...manualFail,
      id: 902,
      status_code: 200,
      is_success: 1,
      response_time_ms: 950,
    };
    const anomRes = await processLatencyAnomaly({
      endpoint: simDb.endpoint,
      monitoringResult: manualOk,
    });
    expect(anomRes).toBeNull();
  });

  test("manual and scheduled checks share job locking, prevent overlap, and manual checks preserve next_check_at", async () => {
    // 1. Manual claim succeeds without modifying next_check_at
    const manualClaim = await claimMonitoringJob(11, { manual: true });
    expect(manualClaim.status).toBe("CLAIMED");
    expect(simDb.endpoint.next_check_at).toEqual(initialNextCheck);

    // 2. Overlapping scheduled or manual claim returns BUSY while job is RUNNING
    const overlapScheduled = await claimMonitoringJob(11, { manual: false });
    const overlapManual = await claimMonitoringJob(11, { manual: true });
    expect(overlapScheduled.status).toBe("BUSY");
    expect(overlapManual.status).toBe("BUSY");

    // 3. Once completed, scheduled claim succeeds and advances next_check_at
    simDb.jobs[0].status = "COMPLETED";
    const schedClaim = await claimMonitoringJob(11, { manual: false });
    expect(schedClaim.status).toBe("CLAIMED");
    expect(simDb.endpoint.next_check_at.getTime()).toBeGreaterThan(initialNextCheck.getTime());
  });

  test("recoverUnprocessedMonitoringResults recovers interrupted scheduled results idempotently", async () => {
    simDb.results.push({
      id: 7001,
      workspace_id: 1,
      endpoint_id: 11,
      status_code: 503,
      response_time_ms: 150,
      is_success: 0,
      is_manual: 0,
      is_seeded: 0,
      error_category: "HTTP_5XX",
      error_message: "HTTP 503",
      retry_count: 0,
      checked_at: new Date(Date.now() - 30000),
      processed_at: null,
    });

    const first = await recoverUnprocessedMonitoringResults({ minAgeSeconds: 0, suppressNotifications: true });
    expect(first.recovered).toBe(1);
    expect(simDb.incidents.length).toBe(1);
    expect(simDb.results[0].processed_at).not.toBeNull();

    // Second run finds nothing left to process (no duplicate incident)
    const second = await recoverUnprocessedMonitoringResults({ minAgeSeconds: 0, suppressNotifications: true });
    expect(second.recovered).toBe(0);
    expect(simDb.incidents.length).toBe(1);
  });
});
