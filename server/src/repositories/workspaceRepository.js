import { query, queryOne } from "../config/database.js";

export async function listWorkspacesForUser(userId) {
  return query(
    `SELECT w.id, w.name, w.slug, w.description, w.owner_id, w.max_endpoints, w.retention_days,
            w.created_at, w.updated_at, wm.role, wm.joined_at,
            (SELECT COUNT(*) FROM endpoints e WHERE e.workspace_id = w.id) AS endpoint_count,
            (SELECT COUNT(*) FROM workspace_members m WHERE m.workspace_id = w.id) AS member_count
     FROM workspace_members wm
     JOIN workspaces w ON w.id = wm.workspace_id
     WHERE wm.user_id = ?
     ORDER BY w.id ASC`,
    [userId],
  );
}

export async function findWorkspaceById(workspaceId) {
  return queryOne("SELECT * FROM workspaces WHERE id = ?", [workspaceId]);
}

export async function createWorkspace(conn, { name, slug, description, ownerId }) {
  const [res] = await conn.execute(
    "INSERT INTO workspaces (name, slug, description, owner_id) VALUES (?, ?, ?, ?)",
    [name, slug, description || null, ownerId],
  );
  const workspaceId = res.insertId;
  await conn.execute(
    "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'ADMIN')",
    [workspaceId, ownerId],
  );
  await conn.execute(
    "INSERT INTO notification_settings (workspace_id, user_id) VALUES (?, ?)",
    [workspaceId, ownerId],
  );
  return workspaceId;
}

export async function updateWorkspace(workspaceId, { name, description, maxEndpoints, retentionDays }) {
  const updates = [];
  const params = [];
  if (name !== undefined) {
    updates.push("name = ?");
    params.push(name);
  }
  if (description !== undefined) {
    updates.push("description = ?");
    params.push(description);
  }
  if (maxEndpoints !== undefined) {
    updates.push("max_endpoints = ?");
    params.push(maxEndpoints);
  }
  if (retentionDays !== undefined) {
    updates.push("retention_days = ?");
    params.push(retentionDays);
  }
  if (updates.length > 0) {
    params.push(workspaceId);
    await query(`UPDATE workspaces SET ${updates.join(", ")} WHERE id = ?`, params);
  }
  return findWorkspaceById(workspaceId);
}

export async function deleteWorkspace(workspaceId) {
  await query("DELETE FROM workspaces WHERE id = ?", [workspaceId]);
}

export async function listMembers(workspaceId) {
  return query(
    `SELECT wm.id, wm.workspace_id, wm.user_id, wm.role, wm.joined_at,
            u.name, u.email, u.avatar_url, u.job_title, u.last_login_at
     FROM workspace_members wm
     JOIN users u ON u.id = wm.user_id
     WHERE wm.workspace_id = ?
     ORDER BY FIELD(wm.role, 'ADMIN', 'DEVELOPER', 'VIEWER'), u.name ASC`,
    [workspaceId],
  );
}

export async function getMember(workspaceId, userId) {
  return queryOne(
    "SELECT * FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
    [workspaceId, userId],
  );
}

export async function countAdmins(workspaceId, conn = null) {
  const sql = "SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND role = 'ADMIN'";
  if (conn) {
    const [rows] = await conn.execute(sql, [workspaceId]);
    return rows[0]?.count || 0;
  }
  const row = await queryOne(sql, [workspaceId]);
  return row?.count || 0;
}

export async function updateMemberRole(workspaceId, userId, role) {
  await query(
    "UPDATE workspace_members SET role = ? WHERE workspace_id = ? AND user_id = ?",
    [role, workspaceId, userId],
  );
}

export async function removeMember(workspaceId, userId) {
  await query(
    "DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
    [workspaceId, userId],
  );
}

export async function createInvitation({ workspaceId, email, role, tokenHash, invitedBy, expiresAt }) {
  const res = await query(
    `INSERT INTO workspace_invitations (workspace_id, email, role, token_hash, invited_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [workspaceId, email, role, tokenHash, invitedBy, expiresAt],
  );
  return res.insertId;
}

export async function listWorkspaceInvitations(workspaceId) {
  return query(
    `SELECT wi.id, wi.workspace_id, wi.email, wi.role, wi.status, wi.expires_at, wi.accepted_at, wi.created_at,
            u.name AS invited_by_name
     FROM workspace_invitations wi
     LEFT JOIN users u ON u.id = wi.invited_by
     WHERE wi.workspace_id = ?
     ORDER BY wi.created_at DESC`,
    [workspaceId],
  );
}

export async function listPendingInvitationsForEmail(email) {
  return query(
    `SELECT wi.id, wi.workspace_id, wi.email, wi.role, wi.status, wi.expires_at, wi.created_at,
            w.name AS workspace_name, w.slug AS workspace_slug, u.name AS invited_by_name
     FROM workspace_invitations wi
     JOIN workspaces w ON w.id = wi.workspace_id
     LEFT JOIN users u ON u.id = wi.invited_by
     WHERE wi.email = ? AND wi.status = 'PENDING' AND wi.expires_at > UTC_TIMESTAMP(3)
     ORDER BY wi.created_at DESC`,
    [email],
  );
}

export async function findInvitationByTokenHash(tokenHash) {
  return queryOne(
    "SELECT * FROM workspace_invitations WHERE token_hash = ?",
    [tokenHash],
  );
}

export async function findInvitationById(invitationId) {
  return queryOne("SELECT * FROM workspace_invitations WHERE id = ?", [invitationId]);
}

export async function revokeInvitation(workspaceId, invitationId) {
  await query(
    "UPDATE workspace_invitations SET status = 'REVOKED' WHERE id = ? AND workspace_id = ? AND status = 'PENDING'",
    [invitationId, workspaceId],
  );
}
