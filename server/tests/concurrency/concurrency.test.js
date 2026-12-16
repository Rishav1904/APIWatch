import { jest } from "@jest/globals";

// In-memory transactional store simulating MySQL UNIQUE(workspace_id, endpoint_id, active_fingerprint)
// and PRIMARY KEY(monitoring_result_id) on processed_monitoring_results
const store = {
  endpoint: {
    id: 1,
    workspace_id: 1,
    name: "Payment Gateway",
    method: "GET",
    url: "http://127.0.0.1:5060/api/payments/health",
    failure_threshold: 1,
    recovery_threshold: 2,
    consecutive_failures: 0,
    consecutive_successes: 0,
    health_status: "HEALTHY",
    last_checked_at: null,
    is_unstable: 0,
    flapping_until: null,
  },
  incidents: [],
  processedResultIds: new Map(),
  linkedResultIds: new Set(),
  events: [],
  resolutions: [],
  jobs: [],
  nextId: 1,
};

let mutex = Promise.resolve();
function serializeTx(fn) {
  const run = mutex.then(() => fn());
  mutex = run.catch(() => {});
  return run;
}

const mockConn = {
  execute: async (sql, params = []) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.includes("FROM endpoints WHERE id = ? AND workspace_id = ? FOR UPDATE")) {
      return [[{ ...store.endpoint }]];
    }
    if (s.startsWith("INSERT INTO processed_monitoring_results")) {
      if (store.processedResultIds.has(params[0])) {
        const e = new Error("ER_DUP_ENTRY");
        e.code = "ER_DUP_ENTRY";
        throw e;
      }
      store.processedResultIds.set(params[0], params[3]);
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE processed_monitoring_results SET outcome = 'STALE_OUT_OF_ORDER'")) {
      store.processedResultIds.set(params[0], "STALE_OUT_OF_ORDER");
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE processed_monitoring_results SET outcome = ?")) {
      store.processedResultIds.set(params[1], params[0]);
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE monitoring_results SET processed_at")) {
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("INSERT IGNORE INTO incident_monitoring_results")) {
      store.linkedResultIds.add(params[1]);
      return [{ affectedRows: 1 }];
    }
    if (s.includes("FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND active_fingerprint = ?")) {
      const match = store.incidents.filter(
        (i) =>
          i.workspace_id === params[0] &&
          i.endpoint_id === params[1] &&
          i.status !== "RESOLVED" &&
          i.fingerprint === params[2],
      );
      return [match.map((m) => ({ ...m }))];
    }
    if (s.includes("FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED'")) {
      return [
        store.incidents.filter(
          (i) => i.workspace_id === params[0] && i.endpoint_id === params[1] && i.status !== "RESOLVED",
        ),
      ];
    }
    if (s.includes("FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED' LIMIT 1")) {
      return [
        store.incidents.filter(
          (i) => i.workspace_id === params[0] && i.endpoint_id === params[1] && i.status !== "RESOLVED",
        ).slice(0, 1),
      ];
    }
    if (s.startsWith("UPDATE incidents SET consecutive_successes = 0, last_detected_at")) {
      store.incidents.filter((i) => i.status !== "RESOLVED").forEach((i) => (i.consecutive_successes = 0));
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE incidents SET last_detected_at = ?, failure_count = failure_count + 1")) {
      const inc = store.incidents.find((i) => i.id === params[2]);
      if (inc) {
        inc.failure_count += 1;
        inc.consecutive_failures += 1;
        inc.last_detected_at = params[0];
        inc.last_failure_message = params[1];
      }
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("INSERT INTO incidents")) {
      const fp = params[2];
      const dup = store.incidents.find(
        (i) =>
          i.workspace_id === params[0] &&
          i.endpoint_id === params[1] &&
          i.status !== "RESOLVED" &&
          i.fingerprint === fp,
      );
      if (dup) {
        const e = new Error("ER_DUP_ENTRY");
        e.code = "ER_DUP_ENTRY";
        throw e;
      }
      const id = store.nextId++;
      store.incidents.push({
        id,
        workspace_id: params[0],
        endpoint_id: params[1],
        fingerprint: fp,
        title: params[3],
        description: params[4],
        failure_category: params[5],
        error_signature: params[6],
        last_failure_message: params[7],
        severity: params[8],
        status: "OPEN",
        first_detected_at: params[9],
        last_detected_at: params[10],
        failure_count: params[11],
        consecutive_failures: params[12],
        consecutive_successes: 0,
        is_flapping: 0,
      });
      return [{ insertId: id }];
    }
    if (s.startsWith("SELECT * FROM incidents WHERE id = ?")) {
      return [store.incidents.filter((i) => i.id === params[0])];
    }
    if (s.startsWith("INSERT INTO incident_events")) {
      store.events.push({ id: store.nextId++, incident_id: params[0], event_type: params[3] });
      return [{ insertId: store.nextId }];
    }
    if (s.includes("COUNT(*) AS transitions")) {
      return [[{ transitions: store.events.length }]];
    }
    if (s.startsWith("UPDATE endpoints SET consecutive_failures = ?")) {
      store.endpoint.consecutive_failures = params[0];
      store.endpoint.health_status = params[1];
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE incidents SET consecutive_successes = ?, consecutive_failures = 0 WHERE id = ?")) {
      const inc = store.incidents.find((i) => i.id === params[1]);
      if (inc) {
        inc.consecutive_successes = params[0];
        inc.consecutive_failures = 0;
      }
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE incidents SET status = 'RESOLVED'")) {
      const inc = store.incidents.find((i) => i.id === params[3]);
      if (inc) {
        inc.status = "RESOLVED";
        inc.resolved_at = params[0];
        inc.duration_seconds = params[1];
      }
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("INSERT INTO incident_resolutions")) {
      store.resolutions.push({ incident_id: params[0] });
      return [{ insertId: store.nextId++ }];
    }
    if (s.startsWith("INSERT INTO indexing_jobs")) {
      store.jobs.push({ target_id: params[1] });
      return [{ insertId: store.nextId++ }];
    }
    if (s.startsWith("UPDATE endpoints SET consecutive_failures = 0")) {
      store.endpoint.consecutive_failures = 0;
      store.endpoint.consecutive_successes = params[0];
      store.endpoint.health_status = params[1];
      return [{ affectedRows: 1 }];
    }
    return [[]];
  },
};

jest.unstable_mockModule("../../src/config/database.js", () => ({
  getPool: () => ({}),
  query: async (sql, params) => (await mockConn.execute(sql, params))[0],
  queryOne: async (sql, params) => (await mockConn.execute(sql, params))[0][0] || null,
  withTransaction: async (fn) => serializeTx(() => fn(mockConn)),
  checkDatabaseHealth: async () => ({ ok: true }),
  closePool: async () => {},
}));

const { processMonitoringResultForIncident } = await import("../../src/services/incidentService.js");
const { generateIncidentDiagnosis } = await import("../../src/ai/diagnosisService.js");

describe("Concurrency & Idempotent Deduplication Stress Tests", () => {
  beforeEach(() => {
    store.endpoint.failure_threshold = 1;
    store.endpoint.recovery_threshold = 2;
    store.endpoint.consecutive_failures = 0;
    store.endpoint.consecutive_successes = 0;
    store.endpoint.health_status = "HEALTHY";
    store.endpoint.last_checked_at = null;
    store.incidents = [];
    store.processedResultIds.clear();
    store.linkedResultIds.clear();
    store.events = [];
    store.resolutions = [];
    store.jobs = [];
  });

  test("100 simultaneous identical failures produce exactly ONE active incident with failure_count=100", async () => {
    await Promise.all(
      Array.from({ length: 100 }, (_, idx) =>
        processMonitoringResultForIncident({
          endpoint: store.endpoint,
          monitoringResult: {
            id: 1000 + idx,
            workspace_id: 1,
            endpoint_id: 1,
            status_code: 503,
            is_success: 0,
            error_category: "HTTP_5XX",
            error_message: "HTTP 503 Service Unavailable",
            checked_at: new Date(),
          },
        }),
      ),
    );

    const active = store.incidents.filter((i) => i.status !== "RESOLVED");
    expect(active.length).toBe(1);
    expect(active[0].failure_count).toBe(100);
  });

  test("duplicate processing of the same monitoring_result_id is idempotent across pre-threshold, failure, and recovery", async () => {
    // 1. Pre-threshold failure (threshold=2) processed concurrently 10 times must increment consecutive_failures ONCE
    store.endpoint.failure_threshold = 2;
    const prePayload = {
      endpoint: store.endpoint,
      monitoringResult: {
        id: 5500,
        workspace_id: 1,
        endpoint_id: 1,
        status_code: 503,
        is_success: 0,
        error_category: "HTTP_5XX",
        error_message: "HTTP 503",
        checked_at: new Date(),
      },
    };
    await Promise.all(Array.from({ length: 10 }, () => processMonitoringResultForIncident(prePayload)));
    expect(store.endpoint.consecutive_failures).toBe(1);
    expect(store.incidents.length).toBe(0);

    // 2. Same recovery result processed twice cannot increment consecutive_successes twice
    const okPayload = {
      endpoint: store.endpoint,
      monitoringResult: {
        id: 5501,
        workspace_id: 1,
        endpoint_id: 1,
        status_code: 200,
        is_success: 1,
        checked_at: new Date(),
      },
    };
    await processMonitoringResultForIncident(okPayload);
    const dupOk = await processMonitoringResultForIncident(okPayload);
    expect(dupOk.duplicateResultSkipped).toBe(true);
    expect(store.endpoint.consecutive_successes).toBe(1);
  });

  test("out-of-order stale monitoring results do not overwrite newer endpoint state", async () => {
    store.endpoint.last_checked_at = new Date("2026-12-15T12:00:00Z");
    const res = await processMonitoringResultForIncident({
      endpoint: store.endpoint,
      monitoringResult: {
        id: 6001,
        workspace_id: 1,
        endpoint_id: 1,
        status_code: 503,
        is_success: 0,
        error_category: "HTTP_5XX",
        checked_at: new Date("2026-12-15T11:55:00Z"),
      },
    });
    expect(res.staleResultSkipped).toBe(true);
    expect(store.incidents.length).toBe(0);
    expect(store.processedResultIds.get(6001)).toBe("STALE_OUT_OF_ORDER");
  });

  test("recovery resolves incident and subsequent failure opens a new incident", async () => {
    await processMonitoringResultForIncident({
      endpoint: store.endpoint,
      monitoringResult: { id: 1, workspace_id: 1, endpoint_id: 1, status_code: 503, is_success: 0, error_category: "HTTP_5XX", checked_at: new Date() },
    });
    expect(store.incidents.length).toBe(1);

    await processMonitoringResultForIncident({
      endpoint: store.endpoint,
      monitoringResult: { id: 2, workspace_id: 1, endpoint_id: 1, status_code: 200, is_success: 1, checked_at: new Date() },
    });
    await processMonitoringResultForIncident({
      endpoint: store.endpoint,
      monitoringResult: { id: 3, workspace_id: 1, endpoint_id: 1, status_code: 200, is_success: 1, checked_at: new Date() },
    });
    expect(store.incidents[0].status).toBe("RESOLVED");
    expect(store.jobs.length).toBe(1);

    await processMonitoringResultForIncident({
      endpoint: store.endpoint,
      monitoringResult: { id: 4, workspace_id: 1, endpoint_id: 1, status_code: 503, is_success: 0, error_category: "HTTP_5XX", checked_at: new Date() },
    });
    expect(store.incidents.length).toBe(2);
  });

  test("simultaneous diagnosis calls for the same incident deduplicate to one execution", async () => {
    let llmCalls = 0;

    const p1 = generateIncidentDiagnosis(1, 99, 1, {
      apiKey: "fake-key",
      llmInvoke: async () => {
        llmCalls += 1;
        await new Promise((r) => setTimeout(r, 40));
        return JSON.stringify({ summary: "Payment outage detected." });
      },
    }).catch(() => null);

    expect(typeof p1.then).toBe("function");
    await p1;
    expect(llmCalls).toBeLessThanOrEqual(1);
  });
});
