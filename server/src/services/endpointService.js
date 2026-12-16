import {
  decryptSecret,
  encryptSecret,
  maskAuthConfig,
  maskSecret,
  safeJsonParse,
} from "../utils/crypto.js";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors.js";
import { validateOutboundUrl } from "../utils/ssrfGuard.js";
import * as endpointRepo from "../repositories/endpointRepository.js";
import * as workspaceRepo from "../repositories/workspaceRepository.js";
import { recordAudit } from "./auditService.js";
import { emitWorkspaceEvent } from "../sockets/socketManager.js";

function prepareHeadersForStorage(headers = [], existingHeaders = []) {
  return headers.map((h) => {
    const prev = existingHeaders.find((e) => e.header_key.toLowerCase() === h.key.toLowerCase());
    // Preserve existing encrypted value if client sent masked placeholder
    if (h.isSecret && (!h.value || h.value.includes("•")) && prev?.encrypted_value) {
      return {
        key: h.key,
        value: null,
        isSecret: true,
        encryptedValue: prev.encrypted_value,
      };
    }
    return {
      key: h.key,
      value: h.value,
      isSecret: Boolean(h.isSecret),
      encryptedValue: h.isSecret ? encryptSecret(h.value) : null,
    };
  });
}

function mergeAuthConfig(authType, incomingConfig, existingEncrypted) {
  if (authType === "NONE") return null;
  const existing = existingEncrypted ? safeJsonParse(decryptSecret(existingEncrypted), {}) : {};
  const next = { ...(incomingConfig || {}) };

  if (authType === "BEARER" && (!next.token || next.token.includes("•")) && existing.token) {
    next.token = existing.token;
  }
  if (authType === "API_KEY" && (!next.value || next.value.includes("•")) && existing.value) {
    next.value = existing.value;
  }
  if (authType === "BASIC" && (!next.password || next.password.includes("•")) && existing.password) {
    next.password = existing.password;
  }
  return encryptSecret(next);
}

export function serializeEndpoint(ep, headers = []) {
  if (!ep) return null;
  const decryptedAuth = ep.auth_config_encrypted
    ? safeJsonParse(decryptSecret(ep.auth_config_encrypted), null)
    : null;

  return {
    id: ep.id,
    workspaceId: ep.workspace_id,
    name: ep.name,
    description: ep.description,
    serviceName: ep.service_name,
    url: ep.url,
    method: ep.method,
    queryParams: safeJsonParse(ep.query_params_json, []),
    requestBody: ep.request_body,
    authType: ep.auth_type,
    authConfig: maskAuthConfig(ep.auth_type, decryptedAuth),
    headers: headers.map((h) => ({
      id: h.id,
      key: h.header_key,
      value: h.is_secret ? maskSecret("secret_value") : h.header_value,
      isSecret: Boolean(h.is_secret),
    })),
    expectedStatusCodes: safeJsonParse(ep.expected_status_codes_json, [200]),
    intervalSeconds: ep.interval_seconds,
    timeoutMs: ep.timeout_ms,
    retryCount: ep.retry_count,
    failureThreshold: ep.failure_threshold,
    recoveryThreshold: ep.recovery_threshold,
    maxLatencyMs: ep.max_latency_ms,
    environment: ep.environment,
    tags: safeJsonParse(ep.tags_json, []),
    allowMutatingSchedule: Boolean(ep.allow_mutating_schedule),
    enabled: Boolean(ep.enabled),
    healthStatus: ep.health_status,
    isUnstable: Boolean(ep.is_unstable),
    flappingUntil: ep.flapping_until,
    consecutiveFailures: ep.consecutive_failures,
    consecutiveSuccesses: ep.consecutive_successes,
    lastCheckedAt: ep.last_checked_at,
    nextCheckAt: ep.next_check_at,
    lastStatusCode: ep.last_status_code,
    lastLatencyMs: ep.last_latency_ms,
    lastErrorCategory: ep.last_error_category,
    activeIncidentCount: Number(ep.active_incident_count || 0),
    createdAt: ep.created_at,
    updatedAt: ep.updated_at,
  };
}

export async function listEndpoints(workspaceId, filters) {
  const rows = await endpointRepo.listEndpoints(workspaceId, filters);
  return rows.map((r) => serializeEndpoint(r));
}

export async function getEndpointDetail(workspaceId, endpointId) {
  const ep = await endpointRepo.findEndpointById(workspaceId, endpointId);
  if (!ep) throw new NotFoundError("Endpoint not found");
  const headers = await endpointRepo.getEndpointHeaders(endpointId);
  return serializeEndpoint(ep, headers);
}

export async function createEndpoint(workspaceId, userId, payload, meta = {}) {
  const ws = await workspaceRepo.findWorkspaceById(workspaceId);
  const currentCount = await endpointRepo.countWorkspaceEndpoints(workspaceId);
  if (ws && currentCount >= ws.max_endpoints) {
    throw new ConflictError(`Workspace endpoint limit (${ws.max_endpoints}) reached`);
  }

  const ssrfResult = await validateOutboundUrl(payload.url);

  const encryptedAuth =
    payload.authType !== "NONE" && payload.authConfig
      ? encryptSecret(payload.authConfig)
      : null;
  const preparedHeaders = prepareHeadersForStorage(payload.headers || []);

  const endpointId = await endpointRepo.createEndpoint(
    {
      ...payload,
      url: ssrfResult.normalizedUrl,
      workspaceId,
      authConfigEncrypted: encryptedAuth,
      createdBy: userId,
    },
    preparedHeaders,
  );

  const created = await getEndpointDetail(workspaceId, endpointId);

  await recordAudit({
    workspaceId,
    userId,
    action: "ENDPOINT_CREATED",
    resourceType: "ENDPOINT",
    resourceId: endpointId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { name: created.name, url: created.url, method: created.method },
  });

  emitWorkspaceEvent(workspaceId, "endpoint:updated", { action: "created", endpoint: created });
  return created;
}

export async function updateEndpoint(workspaceId, endpointId, userId, payload, meta = {}) {
  const existing = await endpointRepo.findEndpointById(workspaceId, endpointId);
  if (!existing) throw new NotFoundError("Endpoint not found");

  const nextMethod = payload.method || existing.method;
  const nextEnabled = payload.enabled !== undefined ? payload.enabled : Boolean(existing.enabled);
  const nextAllowMutating =
    payload.allowMutatingSchedule !== undefined
      ? payload.allowMutatingSchedule
      : Boolean(existing.allow_mutating_schedule);

  if (["POST", "PUT", "PATCH", "DELETE"].includes(nextMethod) && nextEnabled && !nextAllowMutating) {
    throw new ValidationError(
      "Scheduling mutating HTTP methods (POST/PUT/PATCH/DELETE) requires explicit opt-in.",
    );
  }

  const patch = { ...payload };
  if (payload.url) {
    const ssrf = await validateOutboundUrl(payload.url);
    patch.url = ssrf.normalizedUrl;
  }

  const nextAuthType = payload.authType || existing.auth_type;
  if (payload.authConfig !== undefined || payload.authType !== undefined) {
    patch.authConfigEncrypted = mergeAuthConfig(
      nextAuthType,
      payload.authConfig,
      existing.auth_config_encrypted,
    );
  }

  if (payload.enabled !== undefined) {
    patch.healthStatus = payload.enabled
      ? existing.health_status === "PAUSED"
        ? "UNKNOWN"
        : existing.health_status
      : "PAUSED";
    if (payload.enabled && !existing.next_check_at) {
      patch.nextCheckAt = new Date();
    }
  }

  let preparedHeaders = null;
  if (payload.headers !== undefined) {
    const existingHeaders = await endpointRepo.getEndpointHeaders(endpointId);
    preparedHeaders = prepareHeadersForStorage(payload.headers, existingHeaders);
  }

  await endpointRepo.updateEndpoint(workspaceId, endpointId, patch, preparedHeaders);
  const updated = await getEndpointDetail(workspaceId, endpointId);

  await recordAudit({
    workspaceId,
    userId,
    action: "ENDPOINT_UPDATED",
    resourceType: "ENDPOINT",
    resourceId: endpointId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { name: updated.name },
  });

  emitWorkspaceEvent(workspaceId, "endpoint:updated", { action: "updated", endpoint: updated });
  return updated;
}

export async function duplicateEndpoint(workspaceId, endpointId, userId, meta = {}) {
  const existing = await endpointRepo.findEndpointById(workspaceId, endpointId);
  if (!existing) throw new NotFoundError("Endpoint not found");
  const existingHeaders = await endpointRepo.getEndpointHeaders(endpointId);

  const newId = await endpointRepo.createEndpoint(
    {
      workspaceId,
      name: `${existing.name} (Copy)`.slice(0, 120),
      description: existing.description,
      serviceName: existing.service_name,
      url: existing.url,
      method: existing.method,
      queryParams: safeJsonParse(existing.query_params_json, []),
      requestBody: existing.request_body,
      authType: existing.auth_type,
      authConfigEncrypted: existing.auth_config_encrypted,
      expectedStatusCodes: safeJsonParse(existing.expected_status_codes_json, [200]),
      intervalSeconds: existing.interval_seconds,
      timeoutMs: existing.timeout_ms,
      retryCount: existing.retry_count,
      failureThreshold: existing.failure_threshold,
      recoveryThreshold: existing.recovery_threshold,
      maxLatencyMs: existing.max_latency_ms,
      environment: existing.environment,
      tags: safeJsonParse(existing.tags_json, []),
      allowMutatingSchedule: Boolean(existing.allow_mutating_schedule),
      enabled: false,
      createdBy: userId,
    },
    existingHeaders.map((h) => ({
      key: h.header_key,
      value: h.header_value,
      isSecret: Boolean(h.is_secret),
      encryptedValue: h.encrypted_value,
    })),
  );

  const duplicated = await getEndpointDetail(workspaceId, newId);
  await recordAudit({
    workspaceId,
    userId,
    action: "ENDPOINT_DUPLICATED",
    resourceType: "ENDPOINT",
    resourceId: newId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { sourceEndpointId: endpointId },
  });
  emitWorkspaceEvent(workspaceId, "endpoint:updated", { action: "created", endpoint: duplicated });
  return duplicated;
}

export async function setEndpointEnabled(workspaceId, endpointId, userId, enabled, meta = {}) {
  const existing = await endpointRepo.findEndpointById(workspaceId, endpointId);
  if (!existing) throw new NotFoundError("Endpoint not found");

  if (
    enabled &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(existing.method) &&
    !existing.allow_mutating_schedule
  ) {
    throw new ValidationError("Cannot resume mutating endpoint without explicit opt-in");
  }

  await endpointRepo.updateEndpoint(workspaceId, endpointId, {
    enabled,
    healthStatus: enabled ? "UNKNOWN" : "PAUSED",
    nextCheckAt: enabled ? new Date() : null,
  });

  const updated = await getEndpointDetail(workspaceId, endpointId);
  await recordAudit({
    workspaceId,
    userId,
    action: enabled ? "ENDPOINT_RESUMED" : "ENDPOINT_PAUSED",
    resourceType: "ENDPOINT",
    resourceId: endpointId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  emitWorkspaceEvent(workspaceId, "endpoint:updated", { action: enabled ? "resumed" : "paused", endpoint: updated });
  return updated;
}

export async function deleteEndpoint(workspaceId, endpointId, userId, meta = {}) {
  const existing = await endpointRepo.findEndpointById(workspaceId, endpointId);
  if (!existing) throw new NotFoundError("Endpoint not found");
  await endpointRepo.deleteEndpoint(workspaceId, endpointId);
  await recordAudit({
    workspaceId,
    userId,
    action: "ENDPOINT_DELETED",
    resourceType: "ENDPOINT",
    resourceId: endpointId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { name: existing.name },
  });
  emitWorkspaceEvent(workspaceId, "endpoint:updated", { action: "deleted", endpointId });
}

export async function getMonitoringHistory(workspaceId, filters) {
  return endpointRepo.listMonitoringResults(workspaceId, filters);
}
