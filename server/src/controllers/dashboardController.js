import * as analyticsService from "../services/analyticsService.js";

export async function getDashboard(req, res, next) {
  try {
    const data = await analyticsService.getDashboardData(req.workspaceId, {
      range: req.query.range || "24h",
      from: req.query.from,
      to: req.query.to,
      endpointId: req.query.endpointId || null,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function exportMonitoring(req, res, next) {
  try {
    const csv = await analyticsService.exportMonitoringCsv(req.workspaceId, {
      endpointId: req.query.endpointId,
      from: req.query.from,
      to: req.query.to,
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="apiwatch-monitoring-${req.workspaceId}.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
}

export async function exportIncidents(req, res, next) {
  try {
    const csv = await analyticsService.exportIncidentsCsv(req.workspaceId);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="apiwatch-incidents-${req.workspaceId}.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
}
