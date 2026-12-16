import * as wsService from "../services/workspaceService.js";
import * as auditService from "../services/auditService.js";

export async function listWorkspaces(req, res, next) {
  try {
    const workspaces = await wsService.getUserWorkspaces(req.user.id);
    res.json({ workspaces });
  } catch (err) {
    next(err);
  }
}

export async function createWorkspace(req, res, next) {
  try {
    const workspace = await wsService.createWorkspace(req.user.id, req.body, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    res.status(201).json({ workspace });
  } catch (err) {
    next(err);
  }
}

export async function getWorkspace(req, res, next) {
  try {
    res.json({ workspace: req.workspace, role: req.workspaceRole });
  } catch (err) {
    next(err);
  }
}

export async function updateWorkspace(req, res, next) {
  try {
    const workspace = await wsService.updateWorkspace(
      req.workspaceId,
      req.user.id,
      req.body,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ workspace });
  } catch (err) {
    next(err);
  }
}

export async function deleteWorkspace(req, res, next) {
  try {
    await wsService.deleteWorkspace(
      req.workspaceId,
      req.user.id,
      req.body.confirmName,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ message: "Workspace deleted successfully" });
  } catch (err) {
    next(err);
  }
}

export async function listMembers(req, res, next) {
  try {
    const data = await wsService.listMembersAndInvitations(req.workspaceId);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function inviteMember(req, res, next) {
  try {
    const invitation = await wsService.inviteMember(
      req.workspaceId,
      req.user,
      req.body,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.status(201).json({ invitation });
  } catch (err) {
    next(err);
  }
}

export async function listMyInvitations(req, res, next) {
  try {
    const invitations = await wsService.listMyPendingInvitations(req.user.email);
    res.json({ invitations });
  } catch (err) {
    next(err);
  }
}

export async function acceptInvitation(req, res, next) {
  try {
    const workspace = await wsService.acceptInvitation(req.user, req.body, {
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
    });
    res.json({ workspace });
  } catch (err) {
    next(err);
  }
}

export async function revokeInvitation(req, res, next) {
  try {
    await wsService.revokeInvitation(
      req.workspaceId,
      req.user.id,
      Number(req.params.invitationId),
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ message: "Invitation revoked" });
  } catch (err) {
    next(err);
  }
}

export async function changeMemberRole(req, res, next) {
  try {
    await wsService.changeMemberRole(
      req.workspaceId,
      req.user.id,
      Number(req.params.userId),
      req.body.role,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ message: "Member role updated" });
  } catch (err) {
    next(err);
  }
}

export async function removeMember(req, res, next) {
  try {
    await wsService.removeMember(
      req.workspaceId,
      req.user.id,
      Number(req.params.userId),
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ message: "Member removed from workspace" });
  } catch (err) {
    next(err);
  }
}

export async function leaveWorkspace(req, res, next) {
  try {
    await wsService.removeMember(
      req.workspaceId,
      req.user.id,
      req.user.id,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ message: "Left workspace successfully" });
  } catch (err) {
    next(err);
  }
}

export async function getActivityLogs(req, res, next) {
  try {
    const result = await auditService.getAuditLogs(req.workspaceId, {
      limit: req.query.limit,
      offset: req.query.offset,
      action: req.query.action || null,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}
