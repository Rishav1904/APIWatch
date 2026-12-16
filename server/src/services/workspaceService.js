import crypto from "node:crypto";
import { env } from "../config/env.js";
import { withTransaction } from "../config/database.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../utils/errors.js";
import { generateOpaqueToken, sha256 } from "../utils/crypto.js";
import * as wsRepo from "../repositories/workspaceRepository.js";
import * as authRepo from "../repositories/authRepository.js";
import { sendEmail } from "./emailService.js";
import { recordAudit } from "./auditService.js";
import { evictUserFromWorkspaceRoom } from "../sockets/socketManager.js";

function makeSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return `${base || "workspace"}-${crypto.randomBytes(3).toString("hex")}`;
}

export async function getUserWorkspaces(userId) {
  return wsRepo.listWorkspacesForUser(userId);
}

export async function createWorkspace(userId, { name, description }, meta = {}) {
  const slug = makeSlug(name);
  const workspaceId = await withTransaction((conn) =>
    wsRepo.createWorkspace(conn, { name, slug, description, ownerId: userId }),
  );
  await recordAudit({
    workspaceId,
    userId,
    action: "WORKSPACE_CREATED",
    resourceType: "WORKSPACE",
    resourceId: workspaceId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { name },
  });
  return wsRepo.findWorkspaceById(workspaceId);
}

export async function updateWorkspace(workspaceId, userId, payload, meta = {}) {
  const updated = await wsRepo.updateWorkspace(workspaceId, payload);
  await recordAudit({
    workspaceId,
    userId,
    action: "WORKSPACE_UPDATED",
    resourceType: "WORKSPACE",
    resourceId: workspaceId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: payload,
  });
  return updated;
}

export async function deleteWorkspace(workspaceId, userId, confirmName, meta = {}) {
  const ws = await wsRepo.findWorkspaceById(workspaceId);
  if (!ws) throw new NotFoundError("Workspace not found");
  if (ws.name !== confirmName) {
    throw new ValidationError("Confirmation workspace name does not match");
  }
  await recordAudit({
    workspaceId: null,
    userId,
    action: "WORKSPACE_DELETED",
    resourceType: "WORKSPACE",
    resourceId: workspaceId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { name: ws.name },
  });
  await wsRepo.deleteWorkspace(workspaceId);
}

export async function listMembersAndInvitations(workspaceId) {
  const [members, invitations] = await Promise.all([
    wsRepo.listMembers(workspaceId),
    wsRepo.listWorkspaceInvitations(workspaceId),
  ]);
  return { members, invitations };
}

export async function inviteMember(workspaceId, inviterUser, { email, role }, meta = {}) {
  const existingUser = await authRepo.findUserByEmail(email);
  if (existingUser) {
    const existingMember = await wsRepo.getMember(workspaceId, existingUser.id);
    if (existingMember) {
      throw new ConflictError("User is already a member of this workspace");
    }
  }

  const ws = await wsRepo.findWorkspaceById(workspaceId);
  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + 7 * 86400 * 1000);
  const invitationId = await wsRepo.createInvitation({
    workspaceId,
    email,
    role,
    tokenHash: sha256(rawToken),
    invitedBy: inviterUser.id,
    expiresAt,
  });

  const acceptUrl = `${env.clientUrl}/workspaces?inviteToken=${rawToken}`;
  await sendEmail({
    to: email,
    subject: `Invitation to join ${ws.name} on APIWatch`,
    text: `${inviterUser.name} invited you to join "${ws.name}" as ${role}. Accept here: ${acceptUrl}`,
    html: `<p><strong>${inviterUser.name}</strong> invited you to join <strong>${ws.name}</strong> as <strong>${role}</strong>.</p><p><a href="${acceptUrl}">Accept Invitation</a></p>`,
  });

  // Also create an in-app notification if the invitee already has an account
  if (existingUser) {
    const { createNotification } = await import("./notificationService.js");
    await createNotification({
      workspaceId,
      userId: existingUser.id,
      eventType: "WORKSPACE_INVITATION",
      severity: "LOW",
      title: `Invited to ${ws.name}`,
      message: `${inviterUser.name} invited you to join workspace "${ws.name}" as ${role}.`,
      metadata: { invitationId, role },
      sendEmailAlert: false,
    });
  }

  await recordAudit({
    workspaceId,
    userId: inviterUser.id,
    action: "MEMBER_INVITED",
    resourceType: "WORKSPACE_INVITATION",
    resourceId: invitationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { email, role },
  });

  return {
    invitationId,
    email,
    role,
    expiresAt,
    ...(env.isTest ? { testInviteToken: rawToken } : {}),
  };
}

export async function listMyPendingInvitations(email) {
  return wsRepo.listPendingInvitationsForEmail(email);
}

export async function acceptInvitation(user, { token, invitationId }, meta = {}) {
  const invite = token
    ? await wsRepo.findInvitationByTokenHash(sha256(token))
    : invitationId
      ? await wsRepo.findInvitationById(invitationId)
      : null;

  if (!invite) throw new NotFoundError("Invitation not found");
  if (invite.status !== "PENDING") {
    throw new ValidationError(`Invitation is already ${invite.status.toLowerCase()}`);
  }
  if (new Date(invite.expires_at).getTime() <= Date.now()) {
    throw new ValidationError("Invitation has expired");
  }
  if (invite.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new ForbiddenError("This invitation was issued for a different email address");
  }

  await withTransaction(async (conn) => {
    await conn.execute(
      `INSERT INTO workspace_members (workspace_id, user_id, role)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE role = VALUES(role)`,
      [invite.workspace_id, user.id, invite.role],
    );
    await conn.execute(
      "UPDATE workspace_invitations SET status = 'ACCEPTED', accepted_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [invite.id],
    );
    await conn.execute(
      `INSERT INTO notification_settings (workspace_id, user_id)
       SELECT ?, ? FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM notification_settings WHERE workspace_id = ? AND user_id = ?)`,
      [invite.workspace_id, user.id, invite.workspace_id, user.id],
    );
  });

  await recordAudit({
    workspaceId: invite.workspace_id,
    userId: user.id,
    action: "INVITATION_ACCEPTED",
    resourceType: "WORKSPACE_INVITATION",
    resourceId: invite.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return wsRepo.findWorkspaceById(invite.workspace_id);
}

export async function revokeInvitation(workspaceId, userId, invitationId, meta = {}) {
  await wsRepo.revokeInvitation(workspaceId, invitationId);
  await recordAudit({
    workspaceId,
    userId,
    action: "INVITATION_REVOKED",
    resourceType: "WORKSPACE_INVITATION",
    resourceId: invitationId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function changeMemberRole(workspaceId, actorId, targetUserId, newRole, meta = {}) {
  await withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ? FOR UPDATE",
      [workspaceId, targetUserId],
    );
    const member = rows[0];
    if (!member) throw new NotFoundError("Workspace member not found");

    if (member.role === "ADMIN" && newRole !== "ADMIN") {
      const adminCount = await wsRepo.countAdmins(workspaceId, conn);
      if (adminCount <= 1) {
        throw new ValidationError("Cannot demote the final workspace administrator");
      }
    }

    await conn.execute(
      "UPDATE workspace_members SET role = ? WHERE workspace_id = ? AND user_id = ?",
      [newRole, workspaceId, targetUserId],
    );
  });

  await recordAudit({
    workspaceId,
    userId: actorId,
    action: "MEMBER_ROLE_CHANGED",
    resourceType: "WORKSPACE_MEMBER",
    resourceId: targetUserId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    details: { targetUserId, newRole },
  });
}

export async function removeMember(workspaceId, actorId, targetUserId, meta = {}) {
  await withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ? FOR UPDATE",
      [workspaceId, targetUserId],
    );
    const member = rows[0];
    if (!member) throw new NotFoundError("Workspace member not found");

    if (member.role === "ADMIN") {
      const adminCount = await wsRepo.countAdmins(workspaceId, conn);
      if (adminCount <= 1) {
        throw new ValidationError("Cannot remove the final workspace administrator");
      }
    }

    await conn.execute(
      "DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
      [workspaceId, targetUserId],
    );
  });

  await evictUserFromWorkspaceRoom(targetUserId, workspaceId);

  await recordAudit({
    workspaceId,
    userId: actorId,
    action: actorId === targetUserId ? "MEMBER_LEFT_WORKSPACE" : "MEMBER_REMOVED",
    resourceType: "WORKSPACE_MEMBER",
    resourceId: targetUserId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}
