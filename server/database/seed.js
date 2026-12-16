import crypto from "node:crypto";
import bcrypt from "bcrypt";
import { env } from "../src/config/env.js";
import { query, queryOne, closePool } from "../src/config/database.js";
import { logger } from "../src/config/logger.js";

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

export async function runSeed() {
  const existingUser = await queryOne(
    "SELECT id FROM users WHERE email = 'admin@apiwatch.dev'",
  );
  if (existingUser) {
    logger.info("Seed data already present; skipping duplicate seed.");
    return;
  }

  const passwordHash = await bcrypt.hash("Password123!", 10);
  const demoBase = env.demoApiUrl.replace(/\/$/, "");

  // 1. Users
  await query(
    `INSERT INTO users (name, email, password_hash, job_title, timezone) VALUES
      (?, 'admin@apiwatch.dev', ?, 'Staff SRE & Workspace Admin', 'UTC'),
      (?, 'dev@apiwatch.dev', ?, 'Backend Platform Engineer', 'UTC'),
      (?, 'viewer@apiwatch.dev', ?, 'Engineering Manager', 'UTC')`,
    ["Aarav Sharma", passwordHash, "Maya Lin", passwordHash, "Liam Carter", passwordHash],
  );

  const admin = await queryOne("SELECT id FROM users WHERE email='admin@apiwatch.dev'");
  const dev = await queryOne("SELECT id FROM users WHERE email='dev@apiwatch.dev'");
  const viewer = await queryOne("SELECT id FROM users WHERE email='viewer@apiwatch.dev'");

  // 2. Workspaces
  await query(
    `INSERT INTO workspaces (name, slug, description, owner_id, max_endpoints, retention_days) VALUES
      ('Commerce Platform (Demo)', 'commerce-demo', 'Primary demo workspace monitoring Auth, Products, Checkout, Payments, Inventory, Orders, and Database Health.', ?, 100, 30),
      ('Internal Sandbox', 'internal-sandbox', 'Isolated secondary workspace used to verify multi-tenant RBAC and data isolation.', ?, 50, 14)`,
    [admin.id, admin.id],
  );

  const ws1 = await queryOne("SELECT id FROM workspaces WHERE slug='commerce-demo'");
  const ws2 = await queryOne("SELECT id FROM workspaces WHERE slug='internal-sandbox'");

  await query(
    `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES
      (?, ?, 'ADMIN'),
      (?, ?, 'DEVELOPER'),
      (?, ?, 'VIEWER'),
      (?, ?, 'ADMIN')`,
    [ws1.id, admin.id, ws1.id, dev.id, ws1.id, viewer.id, ws2.id, admin.id],
  );

  // Default notification settings
  for (const u of [admin, dev, viewer]) {
    await query(
      `INSERT INTO notification_settings (workspace_id, user_id, email_enabled, in_app_enabled, min_severity, cooldown_minutes)
       VALUES (?, ?, 1, 1, 'LOW', 5)`,
      [ws1.id, u.id],
    );
  }

  // 3. Monitored Endpoints (Demo APIs)
  const demoEndpoints = [
    {
      name: "Database Health API",
      service_name: "database-health",
      description: "Primary PostgreSQL / PgBouncer cluster health and connection pool telemetry.",
      url: `${demoBase}/api/health/db`,
      interval_seconds: 10,
      max_latency_ms: 450,
      tags: ["database", "critical", "tier-0"],
    },
    {
      name: "Auth Service",
      service_name: "auth-service",
      description: "JWT verification and session token issuance service.",
      url: `${demoBase}/api/auth/health`,
      interval_seconds: 15,
      max_latency_ms: 500,
      tags: ["auth", "security", "tier-0"],
    },
    {
      name: "Payment Gateway API",
      service_name: "payment-service",
      description: "Processes credit card authorizations, captures, and webhook settlements.",
      url: `${demoBase}/api/payments/health`,
      interval_seconds: 10,
      max_latency_ms: 500,
      tags: ["payments", "pci", "tier-0"],
    },
    {
      name: "Inventory API",
      service_name: "inventory-service",
      description: "Real-time warehouse stock reservation and SKU availability service.",
      url: `${demoBase}/api/inventory`,
      interval_seconds: 15,
      max_latency_ms: 600,
      tags: ["inventory", "tier-1"],
    },
    {
      name: "Checkout API",
      service_name: "checkout-service",
      description: "Orchestrates cart validation, payment capture, and inventory reservation.",
      url: `${demoBase}/api/checkout`,
      interval_seconds: 10,
      max_latency_ms: 700,
      tags: ["checkout", "revenue", "tier-0"],
    },
    {
      name: "Order Service",
      service_name: "order-service",
      description: "Creates order records and emits fulfillment events after payment capture.",
      url: `${demoBase}/api/orders`,
      interval_seconds: 15,
      max_latency_ms: 700,
      tags: ["orders", "fulfillment", "tier-1"],
    },
    {
      name: "Products Catalog API",
      service_name: "products-service",
      description: "Read-heavy product catalog and pricing endpoint backed by Redis cache.",
      url: `${demoBase}/api/products`,
      interval_seconds: 20,
      max_latency_ms: 400,
      tags: ["catalog", "tier-2"],
    },
    {
      name: "Notifications API",
      service_name: "notification-service",
      description: "Asynchronous order confirmation email and push notification dispatcher.",
      url: `${demoBase}/api/notifications`,
      interval_seconds: 20,
      max_latency_ms: 800,
      tags: ["notifications", "async", "tier-2"],
    },
  ];

  const endpointByService = {};
  for (const ep of demoEndpoints) {
    const res = await query(
      `INSERT INTO endpoints (
        workspace_id, name, description, service_name, url, method,
        expected_status_codes_json, interval_seconds, timeout_ms, retry_count,
        failure_threshold, recovery_threshold, max_latency_ms, environment,
        tags_json, enabled, health_status, next_check_at, created_by
      ) VALUES (?, ?, ?, ?, ?, 'GET', '[200]', ?, 5000, 1, 2, 2, ?, 'DEMO', ?, 1, 'HEALTHY', UTC_TIMESTAMP(3), ?)`,
      [
        ws1.id,
        ep.name,
        ep.description,
        ep.service_name,
        ep.url,
        ep.interval_seconds,
        ep.max_latency_ms,
        JSON.stringify(ep.tags),
        admin.id,
      ],
    );
    const epId = res.insertId;
    endpointByService[ep.service_name] = epId;

    await query(
      `INSERT INTO anomaly_configurations (workspace_id, endpoint_id, enabled, window_size, min_samples, z_warning, z_high, z_critical, ewma_alpha, ewma_pct_threshold, ewma_abs_threshold_ms, consecutive_required, recovery_consecutive)
       VALUES (?, ?, 1, 50, 30, 2.0, 3.0, 5.0, 0.2, 50.0, 100, 2, 3)`,
      [ws1.id, epId],
    );

    // Seed 24 clearly-marked historical monitoring samples per endpoint (is_seeded = 1)
    const nowMs = Date.now();
    for (let i = 24; i >= 1; i--) {
      const checkedAt = new Date(nowMs - i * 60000);
      const latency = 160 + ((i * 17 + epId * 13) % 60);
      await query(
        `INSERT INTO monitoring_results (
          workspace_id, endpoint_id, status_code, response_time_ms, response_size_bytes,
          is_success, is_degraded, error_category, retry_count, is_seeded, checked_at
        ) VALUES (?, ?, 200, ?, 256, 1, 0, NULL, 0, 1, ?)`,
        [ws1.id, epId, latency, checkedAt],
      );
    }
  }

  // 4. Service Dependency Graph
  const serviceDefs = [
    { name: "Database Health API", svc: "database-health", type: "DATABASE" },
    { name: "Auth Service", svc: "auth-service", type: "AUTH" },
    { name: "Payment Gateway API", svc: "payment-service", type: "PAYMENT" },
    { name: "Inventory API", svc: "inventory-service", type: "INTERNAL" },
    { name: "Checkout API", svc: "checkout-service", type: "INTERNAL" },
    { name: "Order Service", svc: "order-service", type: "INTERNAL" },
    { name: "Products Catalog API", svc: "products-service", type: "INTERNAL" },
    { name: "Notifications API", svc: "notification-service", type: "EXTERNAL" },
  ];

  const svcIds = {};
  for (const s of serviceDefs) {
    const r = await query(
      `INSERT INTO services (workspace_id, name, description, environment, endpoint_id, service_type)
       VALUES (?, ?, ?, 'DEMO', ?, ?)`,
      [ws1.id, s.name, `${s.name} microservice`, endpointByService[s.svc], s.type],
    );
    svcIds[s.svc] = r.insertId;
  }

  const edges = [
    ["payment-service", "database-health", "DATABASE", 1, "CRITICAL"],
    ["auth-service", "database-health", "DATABASE", 1, "CRITICAL"],
    ["inventory-service", "database-health", "DATABASE", 1, "HIGH"],
    ["checkout-service", "payment-service", "PAYMENT", 1, "CRITICAL"],
    ["checkout-service", "auth-service", "AUTH", 1, "CRITICAL"],
    ["checkout-service", "inventory-service", "INTERNAL", 1, "HIGH"],
    ["order-service", "payment-service", "PAYMENT", 1, "CRITICAL"],
    ["order-service", "inventory-service", "INTERNAL", 1, "HIGH"],
    ["order-service", "notification-service", "EXTERNAL_API", 0, "LOW"],
    ["products-service", "database-health", "DATABASE", 1, "MEDIUM"],
  ];

  for (const [src, tgt, depType, req, imp] of edges) {
    await query(
      `INSERT INTO service_dependencies (workspace_id, source_service_id, target_service_id, dependency_type, is_required, importance)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [ws1.id, svcIds[src], svcIds[tgt], depType, req, imp],
    );
  }

  // 5. Realistic Historical Resolved Incident (Seeded for RAG retrieval)
  const pastStart = new Date(Date.now() - 48 * 3600 * 1000);
  const pastEnd = new Date(Date.now() - 47.5 * 3600 * 1000);
  const payEpId = endpointByService["payment-service"];
  const fp = sha256(`${ws1.id}:${payEpId}:HTTP_5XX:http_503`);

  const incRes = await query(
    `INSERT INTO incidents (
      workspace_id, endpoint_id, fingerprint, title, description,
      failure_category, error_signature, last_failure_message, severity, status,
      assigned_to, first_detected_at, last_detected_at, acknowledged_at,
      investigating_at, resolved_at, duration_seconds, failure_count,
      consecutive_failures, consecutive_successes, root_cause, root_cause_verified,
      resolution_notes, is_seeded
    ) VALUES (?, ?, ?, ?, ?, 'HTTP_5XX', 'http_503', 'HTTP 503 Service Unavailable - connection pool exhausted', 'CRITICAL', 'RESOLVED', ?, ?, ?, ?, ?, ?, 1800, 12, 0, 5, ?, 1, ?, 1)`,
    [
      ws1.id,
      payEpId,
      fp,
      "Payment Gateway API returning HTTP 503 during peak checkout",
      "Payment Gateway API latency climbed from 190ms to 850ms before failing with HTTP 503 Service Unavailable.",
      dev.id,
      pastStart,
      pastEnd,
      new Date(pastStart.getTime() + 180000),
      new Date(pastStart.getTime() + 420000),
      pastEnd,
      "Database connection pool exhaustion caused by unclosed transactions during retry storm.",
      "Increased PgBouncer pool_size from 25 to 80, patched connection release in payment-worker finally block, and enabled circuit-breaker backoff. Verified 5 consecutive 200 OK checks.",
    ],
  );
  const pastIncidentId = incRes.insertId;

  await query(
    `INSERT INTO incident_events (incident_id, workspace_id, actor_id, event_type, from_status, to_status, message, created_at) VALUES
      (?, ?, NULL, 'CREATED', NULL, 'OPEN', 'Incident automatically opened after reaching failure threshold (HTTP 503).', ?),
      (?, ?, ?, 'ACKNOWLEDGED', 'OPEN', 'ACKNOWLEDGED', 'Maya Lin acknowledged the incident.', ?),
      (?, ?, ?, 'INVESTIGATING', 'ACKNOWLEDGED', 'INVESTIGATING', 'Started inspecting PgBouncer active connections and payment-worker logs.', ?),
      (?, ?, ?, 'RESOLVED', 'INVESTIGATING', 'RESOLVED', 'Resolved after increasing connection pool limit and fixing connection leak.', ?)`,
    [
      pastIncidentId, ws1.id, pastStart,
      pastIncidentId, ws1.id, dev.id, new Date(pastStart.getTime() + 180000),
      pastIncidentId, ws1.id, dev.id, new Date(pastStart.getTime() + 420000),
      pastIncidentId, ws1.id, dev.id, pastEnd,
    ],
  );

  const resDocText = `Service: Payment Gateway API | Failure: HTTP 503 | Root Cause: Database connection pool exhaustion | Resolution: Increased PgBouncer pool_size and fixed connection leak`;
  await query(
    `INSERT INTO incident_resolutions (
      incident_id, workspace_id, resolved_by, resolution_type, root_cause,
      resolution_steps, investigation_summary, recovery_verification,
      is_verified, verified_by, verified_at, indexing_status, content_hash
    ) VALUES (?, ?, ?, 'MANUAL', ?, ?, ?, '5 consecutive HTTP 200 OK checks under 250ms', 1, ?, ?, 'PENDING', ?)`,
    [
      pastIncidentId,
      ws1.id,
      dev.id,
      "Database connection pool exhaustion caused by unclosed transactions during retry storm.",
      "1. Inspect PgBouncer SHOW POOLS for cl_waiting spikes.\n2. Patch payment-worker transaction cleanup.\n3. Increase pool_size to 80 and restart workers.",
      "Latency escalated from 190ms to 850ms 4 minutes prior to HTTP 503 errors.",
      admin.id,
      pastEnd,
      sha256(resDocText),
    ],
  );

  await query(
    `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
     VALUES (?, 'INCIDENT_RESOLUTION', ?, 'UPSERT', 'PENDING', ?)`,
    [ws1.id, pastIncidentId, sha256(resDocText)],
  );

  // 6. Runbooks & Technical Documentation
  const docs = [
    {
      title: "Payment Gateway HTTP 503 & Connection Pool Runbook",
      doc_type: "RUNBOOK",
      content: `# Payment Gateway HTTP 503 Runbook

## Symptoms
- Sudden or gradual latency spike (>600ms EWMA) followed by HTTP 503 Service Unavailable.
- Downstream Checkout API and Order Service simultaneously begin returning HTTP 502 or 503.

## Common Root Causes
1. Database connection pool saturation (PgBouncer cl_waiting > 0, active connections at 100%).
2. Upstream PSP gateway throttling or TLS handshake stalls.
3. Unbounded client retries amplifying load during partial degradation.

## Immediate Verification Steps
1. Check Database Health API status and pool saturation metrics.
2. Inspect payment-service logs for \`ECONNRESET\`, \`pool timeout\`, or \`too many clients\`.
3. Verify recent deployments or connection pool configuration changes.

## Safe Recovery Actions
- Drain and recycle stalled worker pods cleanly.
- Temporarily raise PgBouncer max_client_conn if DB CPU < 70%.
- Confirm recovery with at least 3 consecutive HTTP 200 checks below 450ms.`,
    },
    {
      title: "Checkout & Order Upstream Dependency Troubleshooting Guide",
      doc_type: "TECHNICAL_DOC",
      content: `# Checkout & Order Service Architecture Notes

## Dependency Topology
- Checkout API synchronously calls Auth Service, Inventory API, and Payment Gateway API.
- Order Service depends on Payment Gateway API and Inventory API.
- Payment Gateway API and Auth Service both depend on the primary Database Health cluster.

## Failure Cascading Behavior
When Payment Gateway API experiences latency degradation (>700ms) or HTTP 503 outages:
- Checkout API thread pools block waiting on payment authorization, causing cascading HTTP 502/504 errors.
- Always inspect upstream services (Payment Gateway API and Database Health API) before scaling Checkout replicas.`,
    },
    {
      title: "Latency Anomaly & Slow Query Triage Playbook",
      doc_type: "RUNBOOK",
      content: `# Latency Anomaly Triage Playbook

## Trigger Conditions
- Rolling Z-score >= 3.0 or sustained EWMA > +50% above historical baseline while still returning HTTP 200.

## Investigation Steps
1. Check if database query latency or lock contention increased concurrently.
2. Compare P95 and P99 response times against the 7-day baseline.
3. Check for GC pauses, CPU throttling, or cold-start scaling events.
4. Inspect upstream dependency latency before restarting healthy stateless pods.`,
    },
    {
      title: "Auth Service 401 / 429 & Token Signing Key Rotation Guide",
      doc_type: "TECHNICAL_DOC",
      content: `# Auth Service Troubleshooting

## HTTP 401 Spike
- Verify JWKS endpoint availability and clock skew across microservices.
- Confirm signing key rotation did not evict active public keys prematurely.

## HTTP 429 Rate Limiting
- Check client retry loops without exponential backoff.
- Inspect Redis rate-limiter latency.`,
    },
  ];

  for (const d of docs) {
    const hash = sha256(d.content);
    const docRes = await query(
      `INSERT INTO documents (workspace_id, title, doc_type, source_format, content, content_hash, version, indexing_status, created_by, updated_by)
       VALUES (?, ?, ?, 'MARKDOWN', ?, ?, 1, 'PENDING', ?, ?)`,
      [ws1.id, d.title, d.doc_type, d.content, hash, admin.id, admin.id],
    );
    await query(
      `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
       VALUES (?, 'DOCUMENT', ?, 'UPSERT', 'PENDING', ?)`,
      [ws1.id, docRes.insertId, hash],
    );
  }

  // Seed one isolated endpoint in Workspace 2 so isolation tests & switcher work cleanly
  await query(
    `INSERT INTO endpoints (
      workspace_id, name, description, service_name, url, method,
      expected_status_codes_json, interval_seconds, timeout_ms, retry_count,
      failure_threshold, recovery_threshold, max_latency_ms, environment,
      tags_json, enabled, health_status, created_by
    ) VALUES (?, 'Sandbox Echo Health', 'Isolated endpoint in Internal Sandbox workspace.', 'sandbox-echo', ?, 'GET', '[200]', 60, 5000, 1, 2, 2, 1000, 'DEVELOPMENT', '["sandbox"]', 0, 'PAUSED', ?)`,
    [ws2.id, `${demoBase}/api/products`, admin.id],
  );

  logger.info("Seed data inserted successfully");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runSeed()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      logger.error({ err }, "Database seed failed");
      await closePool();
      process.exit(1);
    });
}
