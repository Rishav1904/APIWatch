import { query, queryOne } from "../config/database.js";

const SAFE_USER_COLS =
  "id, name, email, avatar_url, job_title, timezone, is_active, last_login_at, created_at, updated_at";

export async function findUserByEmail(email) {
  return queryOne(
    `SELECT ${SAFE_USER_COLS}, password_hash FROM users WHERE email = ?`,
    [email],
  );
}

export async function findUserById(id) {
  return queryOne(`SELECT ${SAFE_USER_COLS} FROM users WHERE id = ?`, [id]);
}

export async function createUserWithDefaultWorkspace(conn, { name, email, passwordHash, workspaceName, slug }) {
  const [userRes] = await conn.execute(
    "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
    [name, email, passwordHash],
  );
  const userId = userRes.insertId;

  const [wsRes] = await conn.execute(
    "INSERT INTO workspaces (name, slug, description, owner_id) VALUES (?, ?, ?, ?)",
    [workspaceName, slug, "Default workspace", userId],
  );
  const workspaceId = wsRes.insertId;

  await conn.execute(
    "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, 'ADMIN')",
    [workspaceId, userId],
  );

  await conn.execute(
    "INSERT INTO notification_settings (workspace_id, user_id) VALUES (?, ?)",
    [workspaceId, userId],
  );

  return { userId, workspaceId };
}

export async function updateLastLogin(userId) {
  await query("UPDATE users SET last_login_at = UTC_TIMESTAMP(3) WHERE id = ?", [userId]);
}

export async function updateUserProfile(userId, { name, jobTitle, timezone, avatarUrl }) {
  const updates = [];
  const params = [];
  if (name !== undefined) {
    updates.push("name = ?");
    params.push(name);
  }
  if (jobTitle !== undefined) {
    updates.push("job_title = ?");
    params.push(jobTitle || null);
  }
  if (timezone !== undefined) {
    updates.push("timezone = ?");
    params.push(timezone);
  }
  if (avatarUrl !== undefined) {
    updates.push("avatar_url = ?");
    params.push(avatarUrl || null);
  }
  if (updates.length === 0) return findUserById(userId);
  params.push(userId);
  await query(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`, params);
  return findUserById(userId);
}

export async function updateUserPassword(userId, passwordHash) {
  await query("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, userId]);
}

export async function storeRefreshToken(connOrNull, { userId, tokenHash, familyId, deviceInfo, ipAddress, expiresAt }) {
  const exec = connOrNull
    ? (sql, args) => connOrNull.execute(sql, args).then(([r]) => r)
    : query;
  const res = await exec(
    `INSERT INTO refresh_tokens (user_id, token_hash, family_id, device_info, ip_address, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, tokenHash, familyId, deviceInfo, ipAddress, expiresAt],
  );
  return res.insertId;
}

export async function findRefreshTokenByHash(tokenHash) {
  return queryOne("SELECT * FROM refresh_tokens WHERE token_hash = ?", [tokenHash]);
}

export async function markRefreshTokenReplaced(conn, tokenId, replacedByTokenId) {
  await conn.execute(
    "UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3), replaced_by_token_id = ? WHERE id = ?",
    [replacedByTokenId, tokenId],
  );
}

export async function revokeTokenFamily(familyId) {
  await query(
    "UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE family_id = ? AND revoked_at IS NULL",
    [familyId],
  );
}

export async function revokeRefreshTokenByHash(tokenHash) {
  await query(
    "UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE token_hash = ? AND revoked_at IS NULL",
    [tokenHash],
  );
}

export async function revokeAllUserRefreshTokens(userId) {
  await query(
    "UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL",
    [userId],
  );
}

export async function createPasswordResetToken(userId, tokenHash, expiresAt) {
  await query(
    "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
    [userId, tokenHash, expiresAt],
  );
}

export async function findValidPasswordResetToken(tokenHash) {
  return queryOne(
    `SELECT * FROM password_reset_tokens
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)`,
    [tokenHash],
  );
}

export async function consumePasswordResetToken(conn, tokenId) {
  await conn.execute(
    "UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [tokenId],
  );
}
