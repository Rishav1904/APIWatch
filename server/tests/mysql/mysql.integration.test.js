import mysql from "mysql2/promise";
import { env } from "../../src/config/env.js";

const TEST_DB = process.env.TEST_DB_NAME || "apiwatch_test";

// Set DB_NAME before importing app/services so pool connects to isolated test DB
process.env.DB_NAME = TEST_DB;
env.db.name = TEST_DB;

const { runMigrations } = await import("../../database/migrate.js");
const { closePool, query, queryOne, withTransaction } = await import("../../src/config/database.js");
const authService = await import("../../src/services/authService.js");
const endpointService = await import("../../src/services/endpointService.js");
const { processMonitoringResultForIncident, transitionIncident } = await import(
  "../../src/services/incidentService.js"
);

describe("Real MySQL 8 Integration & Concurrency Tests", () => {
  let adminUser;
  let ws1Id;
  let ws2Id;
  let ep1;
  let ep2;

  beforeAll(async () => {
    const adminConn = await mysql.createConnection({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
      timezone: "Z",
      multipleStatements: true,
    });
    await adminConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await adminConn.end();

    // Run real versioned migrations (001 + 002) from scratch on clean MySQL 8.4 DB
    await runMigrations();

    // Also verify partial/re-applied migration 002 idempotency on MySQL 8.4
    await query("DELETE FROM schema_migrations WHERE version = '002'");
    await runMigrations();

    const reg = await authService.register({
      name: "MySQL Tester",
      email: "mysql-tester@apiwatch.dev",
      password: "Password123!",
      workspaceName: "MySQL Workspace 1",
    });
    adminUser = reg.user;
    ws1Id = reg.workspaces[0].id;

    const ws2 = await (await import("../../src/services/workspaceService.js")).createWorkspace(
      adminUser.id,
      { name: "MySQL Workspace 2" },
    );
    ws2Id = ws2.id;

    ep1 = await endpointService.createEndpoint(ws1Id, adminUser.id, {
      name: "Payments API",
      url: "https://api.example.com/payments",
      method: "GET",
      failureThreshold: 1,
      recoveryThreshold: 2,
      enabled: true,
    });
    ep2 = await endpointService.createEndpoint(ws2Id, adminUser.id, {
      name: "Orders API WS2",
      url: "https://api.example.com/orders",
      method: "GET",
      failureThreshold: 1,
      recoveryThreshold: 2,
      enabled: true,
    });
  }, 30000);

  afterAll(async () => {
    await closePool();
    const adminConn = await mysql.createConnection({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
    });
    await adminConn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await adminConn.end();
  });

  test("Scenario 1: Processing the same monitoring_result_id 100 times concurrently updates counters once", async () => {
    const res = await query(
      `INSERT INTO monitoring_results (
        workspace_id, endpoint_id, status_code, response_time_ms, is_success,
        error_category, error_message, checked_at
      ) VALUES (?, ?, 503, 120, 0, 'HTTP_5XX', 'HTTP 503', UTC_TIMESTAMP(3))`,
      [ws1Id, ep1.id],
    );
    const resultRow = await queryOne("SELECT * FROM monitoring_results WHERE id = ?", [res.insertId]);

    await Promise.all(
      Array.from({ length: 100 }, () =>
        processMonitoringResultForIncident({
          endpoint: { ...ep1, failure_threshold: 1, recovery_threshold: 2 },
          monitoringResult: resultRow,
        }),
      ),
    );

    const active = await query(
      "SELECT * FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED'",
      [ws1Id, ep1.id],
    );
    expect(active.length).toBe(1);
    expect(active[0].failure_count).toBe(1);
  });

  test("Scenario 2 & 3: 100 distinct failures produce 1 active incident; duplicate recovery checks do not double-count", async () => {
    const resultIds = [];
    for (let i = 0; i < 99; i++) {
      const ins = await query(
        `INSERT INTO monitoring_results (
          workspace_id, endpoint_id, status_code, response_time_ms, is_success,
          error_category, error_message, checked_at
        ) VALUES (?, ?, 503, 110, 0, 'HTTP_5XX', 'HTTP 503', DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MILLISECOND))`,
        [ws1Id, ep1.id, i + 10],
      );
      resultIds.push(ins.insertId);
    }

    const rows = await query("SELECT * FROM monitoring_results WHERE id IN (" + resultIds.join(",") + ")");
    await Promise.all(
      rows.map((r) =>
        processMonitoringResultForIncident({
          endpoint: { ...ep1, failure_threshold: 1, recovery_threshold: 2 },
          monitoringResult: r,
        }),
      ),
    );

    const [inc] = await query(
      "SELECT * FROM incidents WHERE workspace_id = ? AND endpoint_id = ? AND status <> 'RESOLVED'",
      [ws1Id, ep1.id],
    );
    expect(inc.failure_count).toBe(100);

    // Duplicate processing of a single recovery check cannot increment recovery count twice
    const recIns = await query(
      `INSERT INTO monitoring_results (
        workspace_id, endpoint_id, status_code, response_time_ms, is_success, checked_at
      ) VALUES (?, ?, 200, 90, 1, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 500 MILLISECOND))`,
      [ws1Id, ep1.id],
    );
    const recRow = await queryOne("SELECT * FROM monitoring_results WHERE id = ?", [recIns.insertId]);

    await Promise.all(
      Array.from({ length: 10 }, () =>
        processMonitoringResultForIncident({
          endpoint: { ...ep1, failure_threshold: 1, recovery_threshold: 2 },
          monitoringResult: recRow,
        }),
      ),
    );

    const stillOpen = await queryOne("SELECT * FROM incidents WHERE id = ?", [inc.id]);
    expect(stillOpen.status).toBe("OPEN");
    expect(stillOpen.consecutive_successes).toBe(1);
  });

  test("Scenario 4, 5 & 6: Multi-workspace isolation, transaction rollback, resolution, and reopening", async () => {
    // Workspace 2 endpoint failure stays isolated
    const ins2 = await query(
      `INSERT INTO monitoring_results (
        workspace_id, endpoint_id, status_code, response_time_ms, is_success, error_category, checked_at
      ) VALUES (?, ?, 500, 150, 0, 'HTTP_5XX', UTC_TIMESTAMP(3))`,
      [ws2Id, ep2.id],
    );
    const row2 = await queryOne("SELECT * FROM monitoring_results WHERE id = ?", [ins2.insertId]);
    await processMonitoringResultForIncident({
      endpoint: { ...ep2, failure_threshold: 1, recovery_threshold: 2 },
      monitoringResult: row2,
    });

    const ws1Incidents = await query("SELECT * FROM incidents WHERE workspace_id = ?", [ws1Id]);
    const ws2Incidents = await query("SELECT * FROM incidents WHERE workspace_id = ?", [ws2Id]);
    expect(ws1Incidents.length).toBe(1);
    expect(ws2Incidents.length).toBe(1);

    // Transaction rollback verification
    await expect(
      withTransaction(async (conn) => {
        await conn.execute("UPDATE workspaces SET description = 'should_rollback' WHERE id = ?", [ws1Id]);
        throw new Error("Simulated worker crash mid-transaction");
      }),
    ).rejects.toThrow("Simulated worker crash");
    const ws1Row = await queryOne("SELECT description FROM workspaces WHERE id = ?", [ws1Id]);
    expect(ws1Row.description).not.toBe("should_rollback");

    // Manual resolve + reopen creates indexing jobs cleanly
    await transitionIncident(ws1Id, ws1Incidents[0].id, adminUser.id, {
      action: "RESOLVE",
      rootCause: "Pool saturated",
      resolutionNotes: "Increased pool",
      verifyRootCause: true,
    });
    const resolved = await queryOne("SELECT * FROM incidents WHERE id = ?", [ws1Incidents[0].id]);
    expect(resolved.status).toBe("RESOLVED");

    const jobs = await query("SELECT * FROM indexing_jobs WHERE workspace_id = ?", [ws1Id]);
    expect(jobs.length).toBeGreaterThanOrEqual(1);

    await transitionIncident(ws1Id, ws1Incidents[0].id, adminUser.id, { action: "REOPEN" });
    const reopened = await queryOne("SELECT * FROM incidents WHERE id = ?", [ws1Incidents[0].id]);
    expect(reopened.status).toBe("OPEN");
    expect(reopened.is_reopened).toBe(1);
  });
});
