import { query, queryOne } from "../config/database.js";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors.js";

/**
 * Cycle-safe BFS traversal over directed edges where
 * `edge.source_service_id -> edge.target_service_id` means `source` depends on `target`.
 */
export function traverseDependenciesBfs(startServiceId, edges, direction = "upstream") {
  const visited = new Set([startServiceId]);
  const queue = [{ serviceId: startServiceId, depth: 0, path: [startServiceId] }];
  const discovered = [];

  while (queue.length > 0) {
    const { serviceId, depth, path } = queue.shift();
    const neighbors = edges.filter((e) =>
      direction === "upstream"
        ? e.source_service_id === serviceId
        : e.target_service_id === serviceId,
    );

    for (const edge of neighbors) {
      const nextId = direction === "upstream" ? edge.target_service_id : edge.source_service_id;
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      const nextDepth = depth + 1;
      const nextPath = [...path, nextId];
      discovered.push({
        serviceId: nextId,
        depth: nextDepth,
        edge,
        path: nextPath,
      });
      queue.push({ serviceId: nextId, depth: nextDepth, path: nextPath });
    }
  }

  return discovered;
}

/**
 * Cycle-safe DFS path enumeration for tracing all simple dependency chains without infinite loops.
 */
export function traverseDependenciesDfs(startServiceId, edges, direction = "upstream") {
  const visitedOnPath = new Set([startServiceId]);
  const paths = [];

  function dfs(currentId, currentPath) {
    const neighbors = edges.filter((e) =>
      direction === "upstream"
        ? e.source_service_id === currentId
        : e.target_service_id === currentId,
    );
    for (const edge of neighbors) {
      const nextId = direction === "upstream" ? edge.target_service_id : edge.source_service_id;
      if (visitedOnPath.has(nextId)) continue;
      const nextPath = [...currentPath, nextId];
      paths.push(nextPath);
      visitedOnPath.add(nextId);
      dfs(nextId, nextPath);
      visitedOnPath.delete(nextId);
    }
  }

  dfs(startServiceId, [startServiceId]);
  return paths;
}

/**
 * Transparent evidence-based correlation scoring (0-100).
 * Produces a correlation score (never a statistical causation claim).
 */
export function scoreUpstreamCandidate({
  isCurrentlyUnhealthy,
  failedEarlier,
  sharedByMultipleFailingServices,
  isRequiredDependency,
  hasMatchingHistoricalIncident,
}) {
  const breakdown = {
    currentlyUnhealthy: isCurrentlyUnhealthy ? 30 : 0,
    failedEarlier: failedEarlier ? 25 : 0,
    sharedByMultipleFailing: sharedByMultipleFailingServices ? 20 : 0,
    requiredDependency: isRequiredDependency ? 15 : 0,
    matchingHistoricalIncident: hasMatchingHistoricalIncident ? 10 : 0,
  };
  const total = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return {
    score: Math.min(100, total),
    breakdown,
  };
}

export function computeBlastRadius(rootServiceId, servicesById, edges, activeIncidentsByEndpoint) {
  const downstream = traverseDependenciesBfs(rootServiceId, edges, "downstream");
  const direct = [];
  const indirect = [];

  for (const item of downstream) {
    const svc = servicesById.get(item.serviceId);
    if (!svc) continue;
    const isUnhealthy = svc.health_status === "DOWN" || svc.health_status === "DEGRADED";
    const activeInc = svc.endpoint_id ? activeIncidentsByEndpoint.get(svc.endpoint_id) : null;
    const entry = {
      serviceId: svc.id,
      serviceName: svc.name,
      endpointId: svc.endpoint_id,
      healthStatus: svc.health_status || "UNKNOWN",
      depth: item.depth,
      isRequired: Boolean(item.edge.is_required),
      confirmedUnhealthy: isUnhealthy,
      activeIncidentId: activeInc?.id || null,
    };
    if (item.depth === 1) direct.push(entry);
    else indirect.push(entry);
  }

  const allAffected = [...direct, ...indirect];
  return {
    rootServiceId,
    directDependents: direct,
    indirectDependents: indirect,
    totalPotentiallyAffected: allAffected.length,
    confirmedUnhealthyCount: allAffected.filter((a) => a.confirmedUnhealthy).length,
    currentlyHealthyCount: allAffected.filter((a) => !a.confirmedUnhealthy).length,
    maxDepth: allAffected.reduce((m, a) => Math.max(m, a.depth), 0),
    relatedIncidentIds: allAffected.map((a) => a.activeIncidentId).filter(Boolean),
  };
}

export async function getDependencyGraph(workspaceId, { environment } = {}) {
  const conditions = ["s.workspace_id = ?"];
  const params = [workspaceId];
  if (environment) {
    conditions.push("s.environment = ?");
    params.push(environment);
  }

  const services = await query(
    `SELECT s.*, e.name AS endpoint_name, e.url AS endpoint_url, e.method AS endpoint_method,
            e.health_status, e.last_latency_ms, e.last_status_code, e.last_error_category,
            (SELECT COUNT(*) FROM incidents i WHERE i.endpoint_id = s.endpoint_id AND i.status <> 'RESOLVED') AS active_incident_count
     FROM services s
     LEFT JOIN endpoints e ON e.id = s.endpoint_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY s.id ASC`,
    params,
  );

  const serviceIds = new Set(services.map((s) => s.id));
  const allEdges = await query(
    "SELECT * FROM service_dependencies WHERE workspace_id = ? ORDER BY id ASC",
    [workspaceId],
  );
  const edges = allEdges.filter(
    (e) => serviceIds.has(e.source_service_id) && serviceIds.has(e.target_service_id),
  );

  // Only mark services as active suspected upstream causes if they currently have an active incident AND remain unhealthy
  const suspectedRows = await query(
    `SELECT DISTINCT da.suspected_upstream_service_id
     FROM dependency_analysis da
     JOIN incidents i ON i.id = da.incident_id
     LEFT JOIN endpoints ue ON ue.id = da.suspected_upstream_endpoint_id
     WHERE da.workspace_id = ?
       AND i.status <> 'RESOLVED'
       AND da.correlation_score >= 45
       AND (ue.id IS NULL OR ue.health_status IN ('DOWN', 'DEGRADED'))`,
    [workspaceId],
  );
  const suspectedServiceIds = suspectedRows.map((r) => r.suspected_upstream_service_id).filter(Boolean);

  return { services, edges, suspectedServiceIds };
}

export async function createService(workspaceId, { name, description, environment = "PRODUCTION", endpointId = null, serviceType = "INTERNAL" }) {
  if (endpointId) {
    const ep = await queryOne("SELECT id FROM endpoints WHERE id = ? AND workspace_id = ?", [endpointId, workspaceId]);
    if (!ep) throw new NotFoundError("Endpoint does not belong to this workspace");
  }
  try {
    const res = await query(
      `INSERT INTO services (workspace_id, name, description, environment, endpoint_id, service_type)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [workspaceId, name, description || null, environment, endpointId, serviceType],
    );
    return queryOne("SELECT * FROM services WHERE id = ?", [res.insertId]);
  } catch (err) {
    if (err?.code === "ER_DUP_ENTRY") {
      throw new ConflictError("A service with this name already exists in this environment");
    }
    throw err;
  }
}

export async function deleteService(workspaceId, serviceId) {
  const svc = await queryOne("SELECT id FROM services WHERE id = ? AND workspace_id = ?", [serviceId, workspaceId]);
  if (!svc) throw new NotFoundError("Service not found");
  await query("DELETE FROM services WHERE id = ? AND workspace_id = ?", [serviceId, workspaceId]);
}

export async function addDependency(workspaceId, { sourceServiceId, targetServiceId, dependencyType = "INTERNAL", isRequired = true, importance = "HIGH" }) {
  if (sourceServiceId === targetServiceId) {
    throw new ValidationError("A service cannot depend on itself");
  }
  const [src, tgt] = await Promise.all([
    queryOne("SELECT id FROM services WHERE id = ? AND workspace_id = ?", [sourceServiceId, workspaceId]),
    queryOne("SELECT id FROM services WHERE id = ? AND workspace_id = ?", [targetServiceId, workspaceId]),
  ]);
  if (!src || !tgt) {
    throw new NotFoundError("Both source and target services must belong to the same workspace");
  }

  try {
    const res = await query(
      `INSERT INTO service_dependencies (workspace_id, source_service_id, target_service_id, dependency_type, is_required, importance)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [workspaceId, sourceServiceId, targetServiceId, dependencyType, isRequired ? 1 : 0, importance],
    );
    return queryOne("SELECT * FROM service_dependencies WHERE id = ?", [res.insertId]);
  } catch (err) {
    if (err?.code === "ER_DUP_ENTRY") {
      throw new ConflictError("Dependency relationship already exists");
    }
    throw err;
  }
}

export async function removeDependency(workspaceId, edgeId) {
  const edge = await queryOne("SELECT id FROM service_dependencies WHERE id = ? AND workspace_id = ?", [edgeId, workspaceId]);
  if (!edge) throw new NotFoundError("Dependency edge not found");
  await query("DELETE FROM service_dependencies WHERE id = ? AND workspace_id = ?", [edgeId, workspaceId]);
}

export async function getServiceBlastRadius(workspaceId, serviceId) {
  const { services, edges } = await getDependencyGraph(workspaceId);
  const servicesById = new Map(services.map((s) => [s.id, s]));
  if (!servicesById.has(serviceId)) throw new NotFoundError("Service not found");

  const activeIncidents = await query(
    "SELECT id, endpoint_id, status, severity FROM incidents WHERE workspace_id = ? AND status <> 'RESOLVED'",
    [workspaceId],
  );
  const activeByEp = new Map(activeIncidents.map((i) => [i.endpoint_id, i]));
  return computeBlastRadius(serviceId, servicesById, edges, activeByEp);
}

/**
 * Clears stale upstream suspect links when an upstream incident resolves so resolved
 * dependencies do not remain marked as active suspects.
 */
export async function clearResolvedUpstreamCorrelations(workspaceId, resolvedIncidentId) {
  const inc = await queryOne(
    "SELECT endpoint_id FROM incidents WHERE id = ? AND workspace_id = ?",
    [resolvedIncidentId, workspaceId],
  );
  if (!inc) return;

  await query(
    `DELETE da FROM dependency_analysis da
     JOIN incidents i ON i.id = da.incident_id
     WHERE da.workspace_id = ? AND da.suspected_upstream_endpoint_id = ? AND i.status <> 'RESOLVED'`,
    [workspaceId, inc.endpoint_id],
  );

  // Detach child links that are still unresolved if their parent already resolved
  await query(
    `UPDATE incidents
     SET parent_incident_id = NULL
     WHERE workspace_id = ? AND parent_incident_id = ? AND status <> 'RESOLVED'`,
    [workspaceId, resolvedIncidentId],
  );
}

export async function analyzeIncidentCorrelation(workspaceId, incident) {
  const { services, edges } = await getDependencyGraph(workspaceId);
  const rootService = services.find((s) => s.endpoint_id === incident.endpoint_id);
  if (!rootService) return null;

  const servicesById = new Map(services.map((s) => [s.id, s]));
  const activeIncidents = await query(
    "SELECT * FROM incidents WHERE workspace_id = ? AND status <> 'RESOLVED'",
    [workspaceId],
  );
  const activeByEp = new Map(activeIncidents.map((i) => [i.endpoint_id, i]));

  const upstreamDeps = traverseDependenciesBfs(rootService.id, edges, "upstream");
  if (upstreamDeps.length === 0) return null;

  const failingServiceIds = new Set(
    services
      .filter((s) => s.health_status === "DOWN" || (s.endpoint_id && activeByEp.has(s.endpoint_id)))
      .map((s) => s.id),
  );

  const sharedCounts = new Map();
  for (const fId of failingServiceIds) {
    const fUps = traverseDependenciesBfs(fId, edges, "upstream");
    for (const u of fUps) {
      sharedCounts.set(u.serviceId, (sharedCounts.get(u.serviceId) || 0) + 1);
    }
  }

  const candidates = [];
  for (const up of upstreamDeps) {
    const upSvc = servicesById.get(up.serviceId);
    if (!upSvc) continue;

    const upInc = upSvc.endpoint_id ? activeByEp.get(upSvc.endpoint_id) : null;
    const isCurrentlyUnhealthy =
      upSvc.health_status === "DOWN" || upSvc.health_status === "DEGRADED" || Boolean(upInc);

    if (!isCurrentlyUnhealthy) continue;

    const failedEarlier = Boolean(
      upInc &&
        new Date(upInc.first_detected_at).getTime() <= new Date(incident.first_detected_at).getTime(),
    );
    const sharedByMultipleFailingServices = (sharedCounts.get(upSvc.id) || 0) >= 2;

    const pastMatch = upSvc.endpoint_id
      ? await queryOne(
          `SELECT id FROM incidents
           WHERE workspace_id = ? AND endpoint_id = ? AND status = 'RESOLVED' AND failure_category = ?
           LIMIT 1`,
          [workspaceId, upSvc.endpoint_id, upInc?.failure_category || incident.failure_category],
        )
      : null;

    const { score, breakdown } = scoreUpstreamCandidate({
      isCurrentlyUnhealthy,
      failedEarlier,
      sharedByMultipleFailingServices,
      isRequiredDependency: Boolean(up.edge.is_required),
      hasMatchingHistoricalIncident: Boolean(pastMatch),
    });

    const blastRadius = computeBlastRadius(upSvc.id, servicesById, edges, activeByEp);

    await query(
      `INSERT INTO dependency_analysis (
        workspace_id, incident_id, endpoint_id, suspected_upstream_service_id,
        suspected_upstream_endpoint_id, correlation_score, score_breakdown_json, blast_radius_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        correlation_score = VALUES(correlation_score),
        score_breakdown_json = VALUES(score_breakdown_json),
        blast_radius_json = VALUES(blast_radius_json),
        analyzed_at = UTC_TIMESTAMP(3)`,
      [
        workspaceId,
        incident.id,
        incident.endpoint_id,
        upSvc.id,
        upSvc.endpoint_id || null,
        score,
        JSON.stringify(breakdown),
        JSON.stringify(blastRadius),
      ],
    );

    candidates.push({
      upstreamService: upSvc,
      upstreamIncident: upInc,
      score,
      breakdown,
      blastRadius,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];

  if (top?.upstreamIncident && top.upstreamIncident.id !== incident.id && top.score >= 45) {
    await query(
      `INSERT IGNORE INTO incident_correlations (workspace_id, parent_incident_id, child_incident_id, shared_service_id, correlation_score, reason)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        workspaceId,
        top.upstreamIncident.id,
        incident.id,
        top.upstreamService.id,
        top.score,
        `${rootService.name} depends on ${top.upstreamService.name} (correlation score ${top.score}/100).`,
      ],
    );
    return { parentIncidentId: top.upstreamIncident.id, candidates };
  }

  const downstreamDeps = traverseDependenciesBfs(rootService.id, edges, "downstream");
  for (const down of downstreamDeps) {
    const downSvc = servicesById.get(down.serviceId);
    const downInc = downSvc?.endpoint_id ? activeByEp.get(downSvc.endpoint_id) : null;
    if (downInc && downInc.id !== incident.id && !downInc.parent_incident_id) {
      await query("UPDATE incidents SET parent_incident_id = ? WHERE id = ?", [incident.id, downInc.id]);
      await query(
        `INSERT IGNORE INTO incident_correlations (workspace_id, parent_incident_id, child_incident_id, shared_service_id, correlation_score, reason)
         VALUES (?, ?, ?, ?, 75, ?)`,
        [
          workspaceId,
          incident.id,
          downInc.id,
          rootService.id,
          `${downSvc.name} depends on upstream ${rootService.name}.`,
        ],
      );
    }
  }

  return { parentIncidentId: null, candidates };
}
