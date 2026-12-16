import { Router } from "express";
import * as wsController from "../controllers/workspaceController.js";
import { authenticate, requireWorkspaceAccess } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { PERMISSIONS } from "../utils/rbac.js";
import {
  acceptInviteSchema,
  createWorkspaceSchema,
  deleteWorkspaceSchema,
  inviteMemberSchema,
  updateMemberRoleSchema,
  updateWorkspaceSchema,
} from "../validators/workspaceValidator.js";

const router = Router();

router.use(authenticate);

router.get("/", wsController.listWorkspaces);
router.post("/", validate(createWorkspaceSchema), wsController.createWorkspace);
router.get("/invitations/pending", wsController.listMyInvitations);
router.post("/invitations/accept", validate(acceptInviteSchema), wsController.acceptInvitation);

router.get(
  "/:workspaceId",
  requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ),
  wsController.getWorkspace,
);
router.patch(
  "/:workspaceId",
  requireWorkspaceAccess(PERMISSIONS.WORKSPACE_MANAGE),
  validate(updateWorkspaceSchema),
  wsController.updateWorkspace,
);
router.delete(
  "/:workspaceId",
  requireWorkspaceAccess(PERMISSIONS.WORKSPACE_MANAGE),
  validate(deleteWorkspaceSchema),
  wsController.deleteWorkspace,
);

router.get(
  "/:workspaceId/members",
  requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ),
  wsController.listMembers,
);
router.post(
  "/:workspaceId/invitations",
  requireWorkspaceAccess(PERMISSIONS.MEMBERS_MANAGE),
  validate(inviteMemberSchema),
  wsController.inviteMember,
);
router.delete(
  "/:workspaceId/invitations/:invitationId",
  requireWorkspaceAccess(PERMISSIONS.MEMBERS_MANAGE),
  wsController.revokeInvitation,
);
router.patch(
  "/:workspaceId/members/:userId/role",
  requireWorkspaceAccess(PERMISSIONS.MEMBERS_MANAGE),
  validate(updateMemberRoleSchema),
  wsController.changeMemberRole,
);
router.delete(
  "/:workspaceId/members/:userId",
  requireWorkspaceAccess(PERMISSIONS.MEMBERS_MANAGE),
  wsController.removeMember,
);
router.post(
  "/:workspaceId/leave",
  requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ),
  wsController.leaveWorkspace,
);
router.get(
  "/:workspaceId/activity",
  requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ),
  wsController.getActivityLogs,
);

export default router;
