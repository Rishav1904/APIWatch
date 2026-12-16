import express from "express";
import cors from "cors";

const app = express();
const port = Number(process.env.DEMO_API_PORT || 5062);

app.use(cors());
app.use(express.json());

const DEFAULT_SERVICES = {
  "database-health": { mode: "HEALTHY", statusCode: 200, latencyMs: 140, jitterMs: 30, failureRate: 0 },
  "auth-service": { mode: "HEALTHY", statusCode: 200, latencyMs: 170, jitterMs: 35, failureRate: 0 },
  "payment-service": { mode: "HEALTHY", statusCode: 200, latencyMs: 190, jitterMs: 30, failureRate: 0 },
  "inventory-service": { mode: "HEALTHY", statusCode: 200, latencyMs: 165, jitterMs: 35, failureRate: 0 },
  "checkout-service": { mode: "HEALTHY", statusCode: 200, latencyMs: 210, jitterMs: 40, failureRate: 0 },
  "order-service": { mode: "HEALTHY", statusCode: 200, latencyMs: 200, jitterMs: 40, failureRate: 0 },
  "products-service": { mode: "HEALTHY", statusCode: 200, latencyMs: 130, jitterMs: 25, failureRate: 0 },
  "notification-service": { mode: "HEALTHY", statusCode: 200, latencyMs: 185, jitterMs: 35, failureRate: 0 },
};

const state = {
  cascadeEnabled: true,
  services: structuredClone(DEFAULT_SERVICES),
};

const DEPENDENCIES = {
  "payment-service": ["database-health"],
  "auth-service": ["database-health"],
  "inventory-service": ["database-health"],
  "checkout-service": ["payment-service", "auth-service", "inventory-service"],
  "order-service": ["payment-service", "inventory-service"],
  "products-service": ["database-health"],
};

function findUnhealthyUpstream(serviceKey, visited = new Set()) {
  if (visited.has(serviceKey)) return null;
  visited.add(serviceKey);
  const upstreams = DEPENDENCIES[serviceKey] || [];
  for (const up of upstreams) {
    const cfg = state.services[up];
    if (cfg && ["OUTAGE", "TIMEOUT", "INVALID_JSON"].includes(cfg.mode)) {
      return { service: up, config: cfg };
    }
    const deeper = findUnhealthyUpstream(up, visited);
    if (deeper) return deeper;
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handleServiceRequest(serviceKey, req, res, payload) {
  const cfg = state.services[serviceKey] || { mode: "HEALTHY", statusCode: 200, latencyMs: 180, jitterMs: 30, failureRate: 0 };

  if (cfg.mode === "TIMEOUT") {
    await sleep(12000);
    if (!res.headersSent) {
      return res.status(504).json({ error: "Gateway Timeout", service: serviceKey });
    }
    return;
  }

  const delay = Math.max(10, (cfg.latencyMs || 180) + Math.floor(Math.random() * (cfg.jitterMs || 20)));
  await sleep(delay);

  // Check cascading failure from upstream dependency
  if (state.cascadeEnabled && cfg.mode === "HEALTHY") {
    const unhealthyUp = findUnhealthyUpstream(serviceKey);
    if (unhealthyUp) {
      return res.status(502).json({
        service: serviceKey,
        status: "upstream_failure",
        error: `Upstream dependency ${unhealthyUp.service} returned ${unhealthyUp.config.statusCode || unhealthyUp.config.mode}`,
        upstreamService: unhealthyUp.service,
        timestamp: new Date().toISOString(),
      });
    }
  }

  if (cfg.mode === "INVALID_JSON") {
    res.setHeader("Content-Type", "application/json");
    return res.status(200).send("{broken_json: [missing_quote");
  }

  if (cfg.mode === "INTERMITTENT") {
    const fail = Math.random() < (cfg.failureRate || 0.5);
    if (fail) {
      return res.status(cfg.statusCode || 503).json({
        service: serviceKey,
        status: "intermittent_failure",
        error: `Simulated intermittent HTTP ${cfg.statusCode || 503}`,
        timestamp: new Date().toISOString(),
      });
    }
  }

  if (cfg.mode === "OUTAGE" || (cfg.statusCode && cfg.statusCode >= 400 && cfg.mode !== "HEALTHY")) {
    const code = cfg.statusCode || 503;
    return res.status(code).json({
      service: serviceKey,
      status: "error",
      code,
      error: `Simulated ${code} failure on ${serviceKey}`,
      timestamp: new Date().toISOString(),
    });
  }

  return res.status(200).json({
    service: serviceKey,
    status: "ok",
    latencySimulatedMs: delay,
    timestamp: new Date().toISOString(),
    ...payload,
  });
}

// Health endpoint for container readiness
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "apiwatch-demo-api", timestamp: new Date().toISOString() });
});

// Simulated microservice endpoints
app.get("/api/health/db", (req, res) =>
  handleServiceRequest("database-health", req, res, { poolActive: 14, poolMax: 80 }),
);
app.get("/api/auth/health", (req, res) =>
  handleServiceRequest("auth-service", req, res, { jwksLoaded: true }),
);
app.post("/api/auth/login", (req, res) =>
  handleServiceRequest("auth-service", req, res, { tokenIssued: true }),
);
app.get("/api/products", (req, res) =>
  handleServiceRequest("products-service", req, res, { items: [{ id: "sku-1", name: "APIWatch Pro", price: 49 }] }),
);
app.get("/api/payments/health", (req, res) =>
  handleServiceRequest("payment-service", req, res, { gateway: "stripe-sim", circuit: "closed" }),
);
app.post("/api/payments/charge", (req, res) =>
  handleServiceRequest("payment-service", req, res, { transactionId: "tx_demo_123", captured: true }),
);
app.get("/api/inventory", (req, res) =>
  handleServiceRequest("inventory-service", req, res, { warehouse: "us-east-1", available: 420 }),
);
app.get("/api/checkout", (req, res) =>
  handleServiceRequest("checkout-service", req, res, { cartReady: true }),
);
app.post("/api/checkout", (req, res) =>
  handleServiceRequest("checkout-service", req, res, { checkoutId: "chk_demo_101", status: "confirmed" }),
);
app.get("/api/orders", (req, res) =>
  handleServiceRequest("order-service", req, res, { activeOrders: 18 }),
);
app.get("/api/notifications", (req, res) =>
  handleServiceRequest("notification-service", req, res, { queueDepth: 2 }),
);

// Demo Control Endpoints (isolated under /__demo)
app.get("/__demo/state", (_req, res) => {
  res.json(state);
});

app.post("/__demo/cascade", (req, res) => {
  state.cascadeEnabled = Boolean(req.body?.enabled);
  res.json(state);
});

app.post("/__demo/service/:serviceKey", (req, res) => {
  const { serviceKey } = req.params;
  if (!state.services[serviceKey]) {
    return res.status(404).json({ error: `Unknown demo service: ${serviceKey}` });
  }
  const { mode, statusCode, latencyMs, jitterMs, failureRate } = req.body || {};
  const validModes = ["HEALTHY", "SLOW", "OUTAGE", "TIMEOUT", "INTERMITTENT", "INVALID_JSON"];
  if (mode && !validModes.includes(mode)) {
    return res.status(400).json({ error: `Invalid mode. Use: ${validModes.join(", ")}` });
  }
  state.services[serviceKey] = {
    ...state.services[serviceKey],
    ...(mode ? { mode } : {}),
    ...(statusCode !== undefined ? { statusCode: Number(statusCode) } : {}),
    ...(latencyMs !== undefined ? { latencyMs: Number(latencyMs) } : {}),
    ...(jitterMs !== undefined ? { jitterMs: Number(jitterMs) } : {}),
    ...(failureRate !== undefined ? { failureRate: Number(failureRate) } : {}),
  };
  if (mode === "HEALTHY") {
    state.services[serviceKey] = structuredClone(DEFAULT_SERVICES[serviceKey]);
  }
  return res.json(state);
});

app.post("/__demo/scenario/payment-degradation", (_req, res) => {
  state.services["payment-service"] = {
    mode: "SLOW",
    statusCode: 200,
    latencyMs: 820,
    jitterMs: 80,
    failureRate: 0,
  };
  res.json({ scenario: "payment-degradation", state });
});

app.post("/__demo/scenario/payment-outage", (_req, res) => {
  state.cascadeEnabled = true;
  state.services["payment-service"] = {
    mode: "OUTAGE",
    statusCode: 503,
    latencyMs: 120,
    jitterMs: 20,
    failureRate: 0,
  };
  res.json({ scenario: "payment-outage", state });
});

app.post("/__demo/scenario/db-outage", (_req, res) => {
  state.cascadeEnabled = true;
  state.services["database-health"] = {
    mode: "OUTAGE",
    statusCode: 503,
    latencyMs: 90,
    jitterMs: 20,
    failureRate: 0,
  };
  res.json({ scenario: "db-outage", state });
});

app.post("/__demo/scenario/recover-all", (_req, res) => {
  state.services = structuredClone(DEFAULT_SERVICES);
  res.json({ scenario: "recover-all", state });
});

app.listen(port, () => {
  console.log(`APIWatch Demo API running at http://127.0.0.1:${port}`);
});
