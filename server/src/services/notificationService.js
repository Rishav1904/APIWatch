import { query, queryOne } from "../config/database.js";
import { emitUserEvent, emitWorkspaceEvent } from "../sockets/socketManager.js";
import { sendEmail } from "./emailService.js";

const SEVERITY_RANK = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

function meetsMinSeverity(actual, minRequired) {
  return (SEVERITY_RANK[actual] || 1) >= (SEVERITY_RANK[minRequired] || 1);
}

async function isWithinCooldown(workspaceId, endpointId, eventType, cooldownMinutes) {
  if (!endpointId || !cooldownMinutes) return false;
  const row = await queryOne(
    `SELECT id FROM notifications
     WHERE workspace_id = ? AND endpoint_id = ? AND event_type = ?
       AND created_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? MINUTE)
     LIMIT 1`,
    [workspaceId, endpointId, eventType, cooldownMinutes],
  );
  return Boolean(row);
}

export async function createNotification({
  workspaceId,
  userId = null,
  endpointId = null,
  incidentId = null,
  eventType,
  severity = "MEDIUM",
  title,
  message,
  metadata = null,
  sendEmailAlert = true,
}) {
  const res = await query(
    `INSERT INTO notifications (
      workspace_id, user_id, endpoint_id, incident_id, event_type,
      severity, title, message, metadata_json, is_read, email_sent
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
    [
      workspaceId,
      userId,
      endpointId,
      incidentId,
      eventType,
      severity,
      title.slice(0, 255),
      message,
      metadata ? JSON.stringify(metadata) : null,
    ],
  );

  const notification = await queryOne("SELECT * FROM notifications WHERE id = ?", [res.insertId]);

  if (sendEmailAlert && userId) {
    const user = await queryOne("SELECT email, name FROM users WHERE id = ?", [userId]);
    if (user?.email) {
      const emailRes = await sendEmail({
        to: user.email,
        subject: `[APIWatch ${severity}] ${title}`,
        text: `${message}\n\nEvent: ${eventType}\nWorkspace ID: ${workspaceId}`,
        html: `<h3>${title}</h3><p>${message}</p><p><small>Severity: ${severity} | Event: ${eventType}</small></p>`,
      });
      if (emailRes.sent) {
        await query("UPDATE notifications SET email_sent = 1 WHERE id = ?", [notification.id]);
        notification.email_sent = 1;
      }
    }
  }

  if (userId) {
    emitUserEvent(userId, "notification:created", { notification });
  }
  emitWorkspaceEvent(workspaceId, "notification:created", { notification });
  return notification;
}

export async function notifyIncidentEvent({
  workspaceId,
  endpoint,
  incident,
  eventType,
  isCorrelatedChild = false,
  isFlapping = false,
}) {
  // Suppress duplicate alert spam for correlated downstream child incidents or flapping cooldown
  if (isCorrelatedChild) return;

  const members = await query(
    `SELECT wm.user_id, ns.*
     FROM workspace_members wm
     LEFT JOIN notification_settings ns
       ON ns.workspace_id = wm.workspace_id
       AND ns.user_id = wm.user_id
       AND (ns.endpoint_id = ? OR ns.endpoint_id IS NULL)
     WHERE wm.workspace_id = ?`,
    [endpoint.id, workspaceId],
  );

  // Deduplicate per user, preferring endpoint-specific setting over workspace default
  const byUser = new Map();
  for (const row of members) {
    const existing = byUser.get(row.user_id);
    if (!existing || row.endpoint_id === endpoint.id) {
      byUser.set(row.user_id, row);
    }
  }

  for (const [userId, cfg] of byUser.entries()) {
    const minSeverity = cfg.min_severity || "LOW";
    if (!meetsMinSeverity(incident.severity, minSeverity)) continue;

    if (eventType === "INCIDENT_CREATED" && cfg.on_incident_created === 0) continue;
    if (eventType === "CRITICAL_INCIDENT" && cfg.on_critical_incident === 0) continue;
    if (eventType === "INCIDENT_RESOLVED" && cfg.on_incident_resolved === 0) continue;

    const cooldown = isFlapping ? Math.max(10, cfg.cooldown_minutes ?? 5) : (cfg.cooldown_minutes ?? 5);
    if (eventType !== "INCIDENT_RESOLVED") {
      const cooling = await isWithinCooldown(workspaceId, endpoint.id, eventType, cooldown);
      if (cooling) continue;
    }

    if (cfg.in_app_enabled === 0 && cfg.email_enabled === 0) continue;

    const title =
      eventType === "INCIDENT_RESOLVED"
        ? `Resolved: ${endpoint.name} recovered`
        : `${incident.severity}: ${endpoint.name} (${incident.failure_category})`;
    const message =
      eventType === "INCIDENT_RESOLVED"
        ? `Incident #${incident.id} on ${endpoint.name} has been resolved (duration: ${incident.duration_seconds ?? 0}s).`
        : `Incident #${incident.id} detected on ${endpoint.name}: ${incident.last_failure_message || incident.failure_category}.`;

    await createNotification({
      workspaceId,
      userId,
      endpointId: endpoint.id,
      incidentId: incident.id,
      eventType,
      severity: eventType === "INCIDENT_RESOLVED" ? "LOW" : incident.severity,
      title,
      message,
      metadata: { endpointName: endpoint.name, incidentId: incident.id },
      sendEmailAlert: cfg.email_enabled !== 0,
    });
  }
}

export async function notifyEndpointDegraded({ workspaceId, endpoint, anomaly }) {
  const members = await query(
    `SELECT wm.user_id, ns.email_enabled, ns.in_app_enabled, ns.on_degraded, ns.cooldown_minutes
     FROM workspace_members wm
     LEFT JOIN notification_settings ns
       ON ns.workspace_id = wm.workspace_id AND ns.user_id = wm.user_id AND ns.endpoint_id IS NULL
     WHERE wm.workspace_id = ?`,
    [workspaceId],
  );

  for (const m of members) {
    if (m.on_degraded === 0) continue;
    const cooling = await isWithinCooldown(workspaceId, endpoint.id, "ENDPOINT_DEGRADED", m.cooldown_minutes ?? 5);
    if (cooling) continue;

    await createNotification({
      workspaceId,
      userId: m.user_id,
      endpointId: endpoint.id,
      eventType: "ENDPOINT_DEGRADED",
      severity: anomaly.severity === "CRITICAL" ? "HIGH" : "MEDIUM",
      title: `Latency Anomaly on ${endpoint.name}`,
      message: `Observed ${Math.round(anomaly.observed_latency_ms)}ms vs expected ${Math.round(anomaly.expected_latency_ms)}ms (Z-score ${anomaly.z_score}, +${anomaly.deviation_pct}%).`,
      metadata: { anomalyId: anomaly.id, zScore: anomaly.z_score },
      sendEmailAlert: m.email_enabled !== 0,
    });
  }
}

export async function notifyIncidentAssigned({ workspaceId, incident, assignedUserId }) {
  await createNotification({
    workspaceId,
    userId: assignedUserId,
    endpointId: incident.endpoint_id,
    incidentId: incident.id,
    eventType: "INCIDENT_ASSIGNED",
    severity: incident.severity,
    title: `Assigned Incident #${incident.id}`,
    message: `You were assigned incident "${incident.title}".`,
    metadata: { incidentId: incident.id },
    sendEmailAlert: true,
  });
}

export async function listNotifications(workspaceId, userId, { unreadOnly = false, limit = 50, offset = 0 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const conditions = ["workspace_id = ?", "(user_id = ? OR user_id IS NULL)"];
  const params = [workspaceId, userId];
  if (unreadOnly) conditions.push("is_read = 0");

  const items = await query(
    `SELECT * FROM notifications
     WHERE ${conditions.join(" AND ")}
     ORDER BY created_at DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  );

  const [unreadRow] = await query(
    `SELECT COUNT(*) AS count FROM notifications
     WHERE workspace_id = ? AND (user_id = ? OR user_id IS NULL) AND is_read = 0`,
    [workspaceId, userId],
  );

  return { items, unreadCount: unreadRow?.count || 0 };
}

export async function markNotificationRead(workspaceId, userId, notificationId) {
  await query(
    `UPDATE notifications SET is_read = 1, read_at = UTC_TIMESTAMP(3)
     WHERE id = ? AND workspace_id = ? AND (user_id = ? OR user_id IS NULL)`,
    [notificationId, workspaceId, userId],
  );
}

export async function markAllNotificationsRead(workspaceId, userId) {
  await query(
    `UPDATE notifications SET is_read = 1, read_at = UTC_TIMESTAMP(3)
     WHERE workspace_id = ? AND (user_id = ? OR user_id IS NULL) AND is_read = 0`,
    [workspaceId, userId],
  );
}

export async function getNotificationSettings(workspaceId, userId, endpointId = null) {
  const row = await queryOne(
    `SELECT * FROM notification_settings
     WHERE workspace_id = ? AND user_id = ? AND ${endpointId ? "endpoint_id = ?" : "endpoint_id IS NULL"}`,
    endpointId ? [workspaceId, userId, endpointId] : [workspaceId, userId],
  );
  return (
    row || {
      workspace_id: workspaceId,
      user_id: userId,
      endpoint_id: endpointId,
      email_enabled: 1,
      in_app_enabled: 1,
      on_down: 1,
      on_degraded: 1,
      on_recovery: 1,
      on_incident_created: 1,
      on_critical_incident: 1,
      on_incident_assigned: 1,
      on_incident_resolved: 1,
      min_severity: "LOW",
      cooldown_minutes: 5,
    }
  );
}

export async function upsertNotificationSettings(workspaceId, userId, patch) {
  const endpointId = patch.endpointId || null;
  const existing = await queryOne(
    `SELECT id FROM notification_settings
     WHERE workspace_id = ? AND user_id = ? AND ${endpointId ? "endpoint_id = ?" : "endpoint_id IS NULL"}`,
    endpointId ? [workspaceId, userId, endpointId] : [workspaceId, userId],
  );

  if (existing) {
    await query(
      `UPDATE notification_settings SET
        email_enabled = ?, in_app_enabled = ?, on_down = ?, on_degraded = ?,
        on_recovery = ?, on_incident_created = ?, on_critical_incident = ?,
        on_incident_assigned = ?, on_incident_resolved = ?, min_severity = ?, cooldown_minutes = ?
       WHERE id = ?`,
      [
        patch.emailEnabled ? 1 : 0,
        patch.inAppEnabled ? 1 : 0,
        patch.onDown ? 1 : 0,
        patch.onDegraded ? 1 : 0,
        patch.onRecovery ? 1 : 0,
        patch.onIncidentCreated ? 1 : 0,
        patch.onCriticalIncident ? 1 : 0,
        patch.onIncidentAssigned ? 1 : 0,
        patch.onIncidentResolved ? 1 : 0,
        patch.minSeverity || "LOW",
        patch.cooldownMinutes ?? 5,
        existing.id,
      ],
    );
  } else {
    await query(
      `INSERT INTO notification_settings (
        workspace_id, user_id, endpoint_id, email_enabled, in_app_enabled,
        on_down, on_degraded, on_recovery, on_incident_created, on_critical_incident,
        on_incident_assigned, on_incident_resolved, min_severity, cooldown_minutes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        workspaceId,
        userId,
        endpointId,
        patch.emailEnabled ? 1 : 0,
        patch.inAppEnabled ? 1 : 0,
        patch.onDown ? 1 : 0,
        patch.onDegraded ? 1 : 0,
        patch.onRecovery ? 1 : 0,
        patch.onIncidentCreated ? 1 : 0,
        patch.onCriticalIncident ? 1 : 0,
        patch.onIncidentAssigned ? 1 : 0,
        patch.onIncidentResolved ? 1 : 0,
        patch.minSeverity || "LOW",
        patch.cooldownMinutes ?? 5,
      ],
    );
  }
  return getNotificationSettings(workspaceId, userId, endpointId);
}
