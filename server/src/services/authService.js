import crypto from "node:crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { withTransaction } from "../config/database.js";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "../utils/errors.js";
import { generateOpaqueToken, sha256 } from "../utils/crypto.js";
import * as authRepo from "../repositories/authRepository.js";
import * as workspaceRepo from "../repositories/workspaceRepository.js";
import { sendEmail } from "./emailService.js";
import { recordAudit } from "./auditService.js";
import { logger } from "../config/logger.js";

function issueAccessToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email },
    env.auth.jwtAccessSecret,
    { expiresIn: env.auth.accessExpiresIn },
  );
}

function makeSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return `${base || "workspace"}-${crypto.randomBytes(3).toString("hex")}`;
}

export function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    avatarUrl: u.avatar_url,
    jobTitle: u.job_title,
    timezone: u.timezone,
    isActive: Boolean(u.is_active),
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
  };
}

export async function register({ name, email, password, workspaceName }, meta = {}) {
  const existing = await authRepo.findUserByEmail(email);
  if (existing) {
    throw new ConflictError("An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const wsTitle = workspaceName || `${name.split(" ")[0]}'s Workspace`;
  const slug = makeSlug(wsTitle);

  const { userId, workspaceId } = await withTransaction((conn) =>
    authRepo.createUserWithDefaultWorkspace(conn, {
      name,
      email,
      passwordHash,
      workspaceName: wsTitle,
      slug,
    }),
  );

  const user = await authRepo.findUserById(userId);
  const accessToken = issueAccessToken(user);
  const rawRefresh = generateOpaqueToken(48);
  const familyId = crypto.randomUUID();
  const expiresAt = new Date(
    Date.now() + env.auth.refreshExpiresDays * 86400 * 1000,
  );

  await authRepo.storeRefreshToken(null, {
    userId,
    tokenHash: sha256(rawRefresh),
    familyId,
    deviceInfo: meta.userAgent?.slice(0, 255) || null,
    ipAddress: meta.ipAddress || null,
    expiresAt,
  });

  await recordAudit({
    workspaceId,
    userId,
    action: "USER_REGISTERED",
    resourceType: "USER",
    resourceId: userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  const workspaces = await workspaceRepo.listWorkspacesForUser(userId);
  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken: rawRefresh,
    workspaces,
  };
}

export async function login({ email, password }, meta = {}) {
  const userRow = await authRepo.findUserByEmail(email);
  if (!userRow) {
    throw new UnauthorizedError("Invalid email or password");
  }
  if (!userRow.is_active) {
    throw new UnauthorizedError("Account is disabled");
  }

  const ok = await bcrypt.compare(password, userRow.password_hash);
  if (!ok) {
    throw new UnauthorizedError("Invalid email or password");
  }

  await authRepo.updateLastLogin(userRow.id);
  const user = await authRepo.findUserById(userRow.id);
  const accessToken = issueAccessToken(user);
  const rawRefresh = generateOpaqueToken(48);
  const familyId = crypto.randomUUID();
  const expiresAt = new Date(
    Date.now() + env.auth.refreshExpiresDays * 86400 * 1000,
  );

  await authRepo.storeRefreshToken(null, {
    userId: user.id,
    tokenHash: sha256(rawRefresh),
    familyId,
    deviceInfo: meta.userAgent?.slice(0, 255) || null,
    ipAddress: meta.ipAddress || null,
    expiresAt,
  });

  const workspaces = await workspaceRepo.listWorkspacesForUser(user.id);
  await recordAudit({
    workspaceId: workspaces[0]?.id || null,
    userId: user.id,
    action: "USER_LOGIN",
    resourceType: "USER",
    resourceId: user.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken: rawRefresh,
    workspaces,
  };
}

export async function rotateRefreshToken(rawRefreshToken, meta = {}) {
  if (!rawRefreshToken) {
    throw new UnauthorizedError("Refresh token missing");
  }
  const tokenHash = sha256(rawRefreshToken);
  const record = await authRepo.findRefreshTokenByHash(tokenHash);

  if (!record) {
    throw new UnauthorizedError("Invalid refresh token");
  }

  // Reuse detection: if a revoked token is presented, revoke the entire token family
  if (record.revoked_at) {
    logger.warn(
      { userId: record.user_id, familyId: record.family_id },
      "Refresh token reuse detected; revoking token family",
    );
    await authRepo.revokeTokenFamily(record.family_id);
    throw new UnauthorizedError("Refresh token reuse detected; session revoked");
  }

  if (new Date(record.expires_at).getTime() <= Date.now()) {
    await authRepo.revokeRefreshTokenByHash(tokenHash);
    throw new UnauthorizedError("Refresh token expired");
  }

  const user = await authRepo.findUserById(record.user_id);
  if (!user || !user.is_active) {
    throw new UnauthorizedError("Account unavailable");
  }

  const nextRawRefresh = generateOpaqueToken(48);
  const nextExpiresAt = new Date(
    Date.now() + env.auth.refreshExpiresDays * 86400 * 1000,
  );

  await withTransaction(async (conn) => {
    const newId = await authRepo.storeRefreshToken(conn, {
      userId: user.id,
      tokenHash: sha256(nextRawRefresh),
      familyId: record.family_id,
      deviceInfo: meta.userAgent?.slice(0, 255) || null,
      ipAddress: meta.ipAddress || null,
      expiresAt: nextExpiresAt,
    });
    await authRepo.markRefreshTokenReplaced(conn, record.id, newId);
  });

  const accessToken = issueAccessToken(user);
  const workspaces = await workspaceRepo.listWorkspacesForUser(user.id);

  return {
    user: sanitizeUser(user),
    accessToken,
    refreshToken: nextRawRefresh,
    workspaces,
  };
}

export async function logout(rawRefreshToken) {
  if (rawRefreshToken) {
    await authRepo.revokeRefreshTokenByHash(sha256(rawRefreshToken));
  }
}

export async function logoutAll(userId, meta = {}) {
  await authRepo.revokeAllUserRefreshTokens(userId);
  await recordAudit({
    userId,
    action: "USER_LOGOUT_ALL",
    resourceType: "USER",
    resourceId: userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function forgotPassword(email) {
  const user = await authRepo.findUserByEmail(email);
  if (!user) {
    // Prevent email enumeration
    return { message: "If an account exists for that email, a reset link has been sent." };
  }

  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  await authRepo.createPasswordResetToken(user.id, sha256(rawToken), expiresAt);

  const resetUrl = `${env.clientUrl}/reset-password?token=${rawToken}`;
  await sendEmail({
    to: user.email,
    subject: "APIWatch Password Reset",
    text: `Reset your APIWatch password using this link (valid for 30 minutes): ${resetUrl}`,
    html: `<p>Reset your APIWatch password using the link below (valid for 30 minutes):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
  });

  return {
    message: "If an account exists for that email, a reset link has been sent.",
    ...(env.isTest ? { testResetToken: rawToken } : {}),
  };
}

export async function resetPassword(rawToken, newPassword) {
  const tokenHash = sha256(rawToken);
  const record = await authRepo.findValidPasswordResetToken(tokenHash);
  if (!record) {
    throw new ValidationError("Reset token is invalid or has expired");
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await withTransaction(async (conn) => {
    await conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", [
      passwordHash,
      record.user_id,
    ]);
    await authRepo.consumePasswordResetToken(conn, record.id);
    await conn.execute(
      "UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND revoked_at IS NULL",
      [record.user_id],
    );
  });
}

export async function changePassword(userId, currentPassword, newPassword, meta = {}) {
  const user = await authRepo.findUserById(userId);
  if (!user) throw new NotFoundError("User not found");

  const fullUser = await authRepo.findUserByEmail(user.email);
  const ok = await bcrypt.compare(currentPassword, fullUser.password_hash);
  if (!ok) {
    throw new UnauthorizedError("Current password is incorrect");
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await authRepo.updateUserPassword(userId, passwordHash);
  await authRepo.revokeAllUserRefreshTokens(userId);

  await recordAudit({
    userId,
    action: "PASSWORD_CHANGED",
    resourceType: "USER",
    resourceId: userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function getProfile(userId) {
  const user = await authRepo.findUserById(userId);
  if (!user) throw new NotFoundError("User not found");
  const workspaces = await workspaceRepo.listWorkspacesForUser(userId);
  return { user: sanitizeUser(user), workspaces };
}

export async function updateProfile(userId, data) {
  const updated = await authRepo.updateUserProfile(userId, data);
  return sanitizeUser(updated);
}
