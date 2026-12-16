import { query } from "../config/database.js";

export async function insertAuditLog({
  workspaceId = null,
  userId = null,
  action,
  resourceType,
  resourceId = null,
  ipAddress = null,
  userAgent = null,
  details = null,
}) {
  await query(
    `INSERT INTO audit_logs (workspace_id, user_id, action, resource_type, resource_id, ip_address, user_agent, details_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      workspaceId,
      userId,
      action,
      resourceType,
      resourceId !== null ? String(resourceId) : null,
      ipAddress,
      userAgent ? String(userAgent).slice(0, 255) : null,
      details ? JSON.stringify(details) : null,
    ],
  );
}

export async function listWorkspaceAuditLogs(workspaceId, { limit = 50, offset = 0, action = null } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const conditions = ["al.workspace_id = ?"];
  const params = [workspaceId];

  if (action) {
    conditions.push("al.action = ?");
    params.push(action);
  }

  const rows = await query(
    `SELECT al.*, u.name AS user_name, u.email AS user_email
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.user_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY al.created_at DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  );

  const [countRow] = await query(
    `SELECT COUNT(*) AS total FROM audit_logs al WHERE ${conditions.join(" AND ")}`,
    params,
  );

  return { items: rows, total: countRow?.total || 0 };
}
