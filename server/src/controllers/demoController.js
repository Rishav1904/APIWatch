import { env } from "../config/env.js";
import { query } from "../config/database.js";
import { runEndpointCheck } from "../scheduler/monitoringScheduler.js";
import { AppError } from "../utils/errors.js";

async function callDemoApi(path, method = "GET", body = null) {
  if (!env.demoMode) {
    throw new AppError("Demo controls are disabled in production mode", 403, "DEMO_DISABLED");
  }
  const url = `${env.demoApiUrl.replace(/\/$/, "")}${path}`;
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new AppError(`Demo API responded with HTTP ${res.status}`, 502, "DEMO_API_ERROR");
  }
  return res.json();
}

export async function getDemoState(_req, res, next) {
  try {
    const state = await callDemoApi("/__demo/state");
    res.json({ demoMode: env.demoMode, demoApiUrl: env.demoApiUrl, state });
  } catch (err) {
    next(err);
  }
}

export async function updateDemoService(req, res, next) {
  try {
    const state = await callDemoApi(
      `/__demo/service/${encodeURIComponent(req.params.serviceKey)}`,
      "POST",
      req.body,
    );
    res.json({ state });
  } catch (err) {
    next(err);
  }
}

export async function triggerDemoScenario(req, res, next) {
  try {
    const { scenario } = req.params;
    const allowed = new Set([
      "payment-degradation",
      "payment-outage",
      "db-outage",
      "recover-all",
    ]);
    if (!allowed.has(scenario)) {
      throw new AppError("Unknown demo scenario", 400, "INVALID_SCENARIO");
    }

    const result = await callDemoApi(`/__demo/scenario/${scenario}`, "POST", {});

    // Optionally run immediate checks on workspace DEMO endpoints when requested for 5-minute demo flow
    if (req.body?.runImmediateChecks && req.workspaceId) {
      const demoEps = await query(
        "SELECT * FROM endpoints WHERE workspace_id = ? AND environment = 'DEMO' AND enabled = 1",
        [req.workspaceId],
      );
      await Promise.allSettled(demoEps.map((ep) => runEndpointCheck(ep, { manual: true })));
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function toggleCascade(req, res, next) {
  try {
    const state = await callDemoApi("/__demo/cascade", "POST", {
      enabled: Boolean(req.body?.enabled),
    });
    res.json({ state });
  } catch (err) {
    next(err);
  }
}
