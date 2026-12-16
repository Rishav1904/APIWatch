import { jest } from "@jest/globals";
import request from "supertest";
import bcrypt from "bcrypt";

// Stateful in-memory DB mock for Express + Supertest integration tests without requiring live MySQL
const dbState = {
  users: [],
  refreshTokens: [],
  workspaces: [],
  workspaceMembers: [],
  endpoints: [],
  endpointHeaders: [],
  monitoringJobs: [],
  monitoringResults: [],
  incidents: [],
  incidentEvents: [],
  documents: [],
  indexingJobs: [],
  aiDiagnoses: [],
  diagnosisEvidence: [],
  notifications: [],
  auditLogs: [],
  nextId: 100,
};

const getNextId = () => ++dbState.nextId;

async function mockExecute(sql, params = []) {
  const s = sql.replace(/\s+/g, " ").trim();

  if (s.startsWith("SELECT 1")) return [[{ ok: 1 }]];
  if (s.includes("FROM users WHERE email = ?")) {
    return [dbState.users.filter((u) => u.email === params[0])];
  }
  if (s.includes("FROM users WHERE id = ?")) {
    return [dbState.users.filter((u) => u.id === Number(params[0]))];
  }
  if (s.startsWith("INSERT INTO users")) {
    const id = getNextId();
    dbState.users.push({
      id,
      name: params[0],
      email: params[1],
      password_hash: params[2],
      is_active: 1,
      timezone: "UTC",
      created_at: new Date(),
      updated_at: new Date(),
    });
    return [{ insertId: id }];
  }
  if (s.startsWith("UPDATE users SET last_login_at")) {
    return [{ affectedRows: 1 }];
  }
  if (s.startsWith("INSERT INTO workspaces")) {
    const id = getNextId();
    dbState.workspaces.push({
      id,
      name: params[0],
      slug: params[1],
      description: params[2],
      owner_id: params[3],
      max_endpoints: 100,
      retention_days: 30,
      created_at: new Date(),
    });
    return [{ insertId: id }];
  }
  if (s.startsWith("INSERT INTO workspace_members")) {
    dbState.workspaceMembers.push({
      id: getNextId(),
      workspace_id: params[0],
      user_id: params[1],
      role: params[2] || "ADMIN",
      joined_at: new Date(),
    });
    return [{ insertId: dbState.nextId }];
  }
  if (s.startsWith("INSERT INTO notification_settings")) {
    return [{ insertId: getNextId() }];
  }
  if (s.includes("FROM workspace_members wm JOIN workspaces w") && s.includes("wm.workspace_id = ?")) {
    const [wsId, userId] = params;
    const m = dbState.workspaceMembers.find(
      (x) => x.workspace_id === Number(wsId) && x.user_id === Number(userId),
    );
    if (!m) return [[]];
    const w = dbState.workspaces.find((x) => x.id === Number(wsId));
    return [[{ ...w, role: m.role }]];
  }
  if (s.includes("FROM workspace_members wm") && s.includes("WHERE wm.user_id = ?")) {
    const userId = Number(params[0]);
    const list = dbState.workspaceMembers
      .filter((m) => m.user_id === userId)
      .map((m) => {
        const w = dbState.workspaces.find((x) => x.id === m.workspace_id);
        return { ...w, role: m.role, endpoint_count: 0, member_count: 1 };
      });
    return [list];
  }
  if (s.startsWith("INSERT INTO refresh_tokens")) {
    const id = getNextId();
    dbState.refreshTokens.push({
      id,
      user_id: params[0],
      token_hash: params[1],
      family_id: params[2],
      device_info: params[3],
      ip_address: params[4],
      expires_at: params[5],
      revoked_at: null,
    });
    return [{ insertId: id }];
  }
  if (s.includes("FROM refresh_tokens WHERE token_hash = ?")) {
    return [dbState.refreshTokens.filter((t) => t.token_hash === params[0])];
  }
  if (s.startsWith("UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3), replaced_by_token_id")) {
    const tok = dbState.refreshTokens.find((t) => t.id === params[1]);
    if (tok) {
      tok.revoked_at = new Date();
      tok.replaced_by_token_id = params[0];
    }
    return [{ affectedRows: 1 }];
  }
  if (s.startsWith("UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE family_id")) {
    dbState.refreshTokens
      .filter((t) => t.family_id === params[0])
      .forEach((t) => (t.revoked_at = new Date()));
    return [{ affectedRows: 1 }];
  }
  if (s.includes("SELECT COUNT(*) AS count FROM endpoints")) {
    const count = dbState.endpoints.filter((e) => e.workspace_id === Number(params[0])).length;
    return [[{ count }]];
  }
  if (s.includes("SELECT * FROM workspaces WHERE id = ?")) {
    return [dbState.workspaces.filter((w) => w.id === Number(params[0]))];
  }
  if (s.startsWith("INSERT INTO endpoints")) {
    const id = getNextId();
    dbState.endpoints.push({
      id,
      workspace_id: params[0],
      name: params[1],
      description: params[2],
      service_name: params[3],
      url: params[4],
      method: params[5],
      query_params_json: params[6],
      request_body: params[7],
      auth_type: params[8],
      auth_config_encrypted: params[9],
      expected_status_codes_json: params[10],
      interval_seconds: params[11],
      timeout_ms: params[12],
      retry_count: params[13],
      failure_threshold: params[14],
      recovery_threshold: params[15],
      max_latency_ms: params[16],
      environment: params[17],
      tags_json: params[18],
      allow_mutating_schedule: params[19],
      enabled: params[20],
      health_status: params[21],
      next_check_at: params[22],
      created_by: params[23],
      created_at: new Date(),
      updated_at: new Date(),
    });
    return [{ insertId: id }];
  }
  if (s.startsWith("INSERT INTO anomaly_configurations")) {
    return [{ insertId: getNextId() }];
  }
  if (s.includes("FROM endpoints WHERE id = ? FOR UPDATE")) {
    return [dbState.endpoints.filter((e) => e.id === Number(params[0]))];
  }
  if (s.includes("FROM monitoring_jobs WHERE endpoint_id = ? AND status IN ('QUEUED', 'RUNNING')")) {
    return [dbState.monitoringJobs.filter((j) => j.endpoint_id === Number(params[0]) && j.status === "RUNNING")];
  }
  if (s.includes("FROM monitoring_results WHERE workspace_id = ? AND is_manual = 0")) {
    return [dbState.monitoringResults.filter((r) => r.workspace_id === Number(params[0]) && r.is_manual === 0)];
  }
  if (s.includes("FROM endpoints e WHERE e.workspace_id = ? AND e.id = ?")) {
    return [
      dbState.endpoints
        .filter((e) => e.workspace_id === Number(params[0]) && e.id === Number(params[1]))
        .map((e) => ({ ...e, active_incident_count: 0 })),
    ];
  }
  if (s.includes("FROM endpoints e WHERE e.workspace_id = ?")) {
    return [
      dbState.endpoints
        .filter((e) => e.workspace_id === Number(params[0]))
        .map((e) => ({ ...e, active_incident_count: 0 })),
    ];
  }
  if (s.includes("FROM endpoint_headers")) {
    return [dbState.endpointHeaders.filter((h) => h.endpoint_id === Number(params[0]))];
  }
  if (s.startsWith("INSERT INTO audit_logs")) {
    dbState.auditLogs.push({ id: getNextId(), workspace_id: params[0], action: params[2] });
    return [{ insertId: dbState.nextId }];
  }
  if (s.startsWith("INSERT INTO documents")) {
    const id = getNextId();
    dbState.documents.push({
      id,
      workspace_id: params[0],
      title: params[1],
      doc_type: params[2],
      source_format: params[3],
      file_name: params[4],
      content: params[5],
      content_hash: params[6],
      version: 1,
      indexing_status: "PENDING",
      chunk_count: 0,
      created_at: new Date(),
      updated_at: new Date(),
    });
    return [{ insertId: id }];
  }
  if (s.includes("FROM documents WHERE workspace_id = ? AND content_hash = ?")) {
    return [
      dbState.documents.filter(
        (d) => d.workspace_id === Number(params[0]) && d.content_hash === params[1],
      ),
    ];
  }
  if (s.includes("FROM documents d LEFT JOIN users u") && s.includes("d.id = ?")) {
    return [
      dbState.documents
        .filter((d) => d.workspace_id === Number(params[0]) && d.id === Number(params[1]))
        .map((d) => ({ ...d, created_by_name: "Tester" })),
    ];
  }
  if (s.includes("FROM document_chunks")) return [[]];
  if (s.startsWith("INSERT INTO indexing_jobs")) {
    const id = getNextId();
    dbState.indexingJobs.push({ id, workspace_id: params[0], target_type: params[1], target_id: params[2] });
    return [{ insertId: id }];
  }
  return [[]];
}

jest.unstable_mockModule("../../src/config/database.js", () => ({
  getPool: () => ({}),
  query: async (sql, params) => (await mockExecute(sql, params))[0],
  queryOne: async (sql, params) => (await mockExecute(sql, params))[0][0] || null,
  withTransaction: async (fn) => fn({ execute: mockExecute }),
  checkDatabaseHealth: async () => ({ ok: true }),
  closePool: async () => {},
}));

const { createApp } = await import("../../src/app.js");
const app = createApp();

describe("APIWatch REST API Integration Tests (Supertest)", () => {
  let adminToken;
  let adminWorkspaceId;
  let viewerToken;
  let refreshCookie;

  beforeAll(async () => {
    const hash = await bcrypt.hash("Password123!", 10);
    dbState.users.push({
      id: 1,
      name: "Admin User",
      email: "admin@test.dev",
      password_hash: hash,
      is_active: 1,
      timezone: "UTC",
    });
    dbState.users.push({
      id: 2,
      name: "Viewer User",
      email: "viewer@test.dev",
      password_hash: hash,
      is_active: 1,
      timezone: "UTC",
    });
    dbState.workspaces.push({ id: 10, name: "WS One", slug: "ws-one", owner_id: 1, max_endpoints: 50, retention_days: 30 });
    dbState.workspaces.push({ id: 20, name: "WS Two", slug: "ws-two", owner_id: 2, max_endpoints: 50, retention_days: 30 });
    dbState.workspaceMembers.push({ id: 1, workspace_id: 10, user_id: 1, role: "ADMIN" });
    dbState.workspaceMembers.push({ id: 2, workspace_id: 10, user_id: 2, role: "VIEWER" });
    dbState.workspaceMembers.push({ id: 3, workspace_id: 20, user_id: 2, role: "ADMIN" });
  });

  test("GET /api/health returns service status", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  test("POST /api/auth/register creates user + workspace and returns access token", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ name: "New Engineer", email: "new@test.dev", password: "Password123!" });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.body.workspaces.length).toBe(1);
  });

  test("POST /api/auth/login + /refresh rotates token and detects token reuse", async () => {
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin@test.dev", password: "Password123!" });

    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.accessToken;
    adminWorkspaceId = 10;
    refreshCookie = loginRes.headers["set-cookie"].find((c) => c.startsWith("apiwatch_refresh="));
    expect(refreshCookie).toBeTruthy();

    // Rotate refresh token once
    const refresh1 = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", refreshCookie)
      .set("X-Requested-With", "APIWatch");
    expect(refresh1.status).toBe(200);
    expect(refresh1.body.accessToken).toBeTruthy();

    // Reusing the OLD refresh token triggers family revocation (401)
    const reuse = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", refreshCookie)
      .set("X-Requested-With", "APIWatch");
    expect(reuse.status).toBe(401);

    // Login viewer
    const viewerLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "viewer@test.dev", password: "Password123!" });
    viewerToken = viewerLogin.body.accessToken;
  });

  test("enforces workspace isolation and RBAC permissions", async () => {
    // Admin is NOT a member of Workspace 20
    const crossWs = await request(app)
      .get("/api/workspaces/20/endpoints")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(crossWs.status).toBe(403);

    // Viewer IS a member of Workspace 10, can read endpoints, but CANNOT create endpoints
    const readOk = await request(app)
      .get(`/api/workspaces/${adminWorkspaceId}/endpoints`)
      .set("Authorization", `Bearer ${viewerToken}`);
    expect(readOk.status).toBe(200);

    const writeDenied = await request(app)
      .post(`/api/workspaces/${adminWorkspaceId}/endpoints`)
      .set("Authorization", `Bearer ${viewerToken}`)
      .send({ name: "Test", url: "https://example.com/health" });
    expect(writeDenied.status).toBe(403);
  });

  test("blocks SSRF private/metadata URLs and allows valid controlled demo endpoint", async () => {
    const blocked = await request(app)
      .post(`/api/workspaces/${adminWorkspaceId}/endpoints`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Metadata Attack", url: "http://169.254.169.254/latest/meta-data" });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe("SSRF_BLOCKED");

    const demoCreated = await request(app)
      .post(`/api/workspaces/${adminWorkspaceId}/endpoints`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Demo Payments",
        url: "http://127.0.0.1:5060/api/payments/health",
        method: "GET",
        authType: "BEARER",
        authConfig: { token: "super_secret_demo_token_12345" },
      });
    expect(demoCreated.status).toBe(201);
    // Secret masked in API response
    expect(demoCreated.body.endpoint.authConfig.token).not.toContain("super_secret");
  });

  test("knowledge base prevents duplicate documents and queues outbox indexing job", async () => {
    const first = await request(app)
      .post(`/api/workspaces/${adminWorkspaceId}/knowledge/documents`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        title: "Payment Pool Runbook",
        docType: "RUNBOOK",
        content: "Restart stalled connection pool workers after checking PgBouncer cl_waiting.",
      });
    expect(first.status).toBe(201);
    expect(dbState.indexingJobs.length).toBeGreaterThanOrEqual(1);

    const dup = await request(app)
      .post(`/api/workspaces/${adminWorkspaceId}/knowledge/documents`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        title: "Duplicate Copy",
        docType: "RUNBOOK",
        content: "Restart stalled connection pool workers after checking PgBouncer cl_waiting.",
      });
    expect(dup.status).toBe(409);
  });

  test("manual check returns 409 Conflict when check is already running, and dashboard analytics exclude manual results", async () => {
    const ep = dbState.endpoints[0];
    expect(ep).toBeTruthy();

    // Simulate active running job for endpoint
    dbState.monitoringJobs.push({ id: 9001, endpoint_id: ep.id, status: "RUNNING" });
    const busyRes = await request(app)
      .post(`/api/workspaces/${adminWorkspaceId}/endpoints/${ep.id}/check`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(busyRes.status).toBe(409);
    expect(busyRes.body.error.code).toBe("CONFLICT");
    expect(busyRes.body.error.message).toMatch(/already in progress/i);

    // Seed 1 scheduled success (100ms) and 1 manual failure (9999ms)
    dbState.monitoringResults.push(
      { id: 1, workspace_id: adminWorkspaceId, endpoint_id: ep.id, status_code: 200, response_time_ms: 100, is_success: 1, is_degraded: 0, is_manual: 0, is_seeded: 0, checked_at: new Date() },
      { id: 2, workspace_id: adminWorkspaceId, endpoint_id: ep.id, status_code: 503, response_time_ms: 9999, is_success: 0, is_degraded: 0, is_manual: 1, is_seeded: 0, checked_at: new Date() },
    );

    const dashRes = await request(app)
      .get(`/api/workspaces/${adminWorkspaceId}/dashboard?range=24h`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(dashRes.status).toBe(200);
    // Uptime must be 100% (manual 503 excluded) and avg latency 100ms (manual 9999ms excluded)
    expect(dashRes.body.summary.overallUptime).toBe(100);
    expect(dashRes.body.summary.avgResponseTimeMs).toBe(100);
    expect(dashRes.body.summary.totalChecks).toBe(1);
  });
});
