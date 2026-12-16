import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { queryOne } from "../config/database.js";
import { ForbiddenError, UnauthorizedError } from "../utils/errors.js";
import { hasPermission } from "../utils/rbac.js";

export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    if (!token) {
      throw new UnauthorizedError("Access token is required");
    }

    let payload;
    try {
      payload = jwt.verify(token, env.auth.jwtAccessSecret);
    } catch {
      throw new UnauthorizedError("Invalid or expired access token");
    }

    const user = await queryOne(
      "SELECT id, name, email, avatar_url, job_title, timezone, is_active FROM users WHERE id = ?",
      [payload.sub],
    );
    if (!user || !user.is_active) {
      throw new UnauthorizedError("Account is inactive or no longer exists");
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Ensures the authenticated user is a member of the requested workspace
 * and attaches `req.workspace` + `req.workspaceRole`.
 * Workspace isolation: never trusts client-supplied role; always queries DB.
 */
export function requireWorkspaceAccess(requiredPermission = null) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        throw new UnauthorizedError("Authentication required");
      }

      const rawWsId =
        req.params.workspaceId ||
        req.headers["x-workspace-id"] ||
        req.query.workspaceId ||
        req.body?.workspaceId;

      const workspaceId = Number(rawWsId);
      if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
        throw new ForbiddenError("Valid workspace ID is required");
      }

      const membership = await queryOne(
        `SELECT wm.role, w.id, w.name, w.slug, w.description, w.owner_id, w.max_endpoints, w.retention_days
         FROM workspace_members wm
         JOIN workspaces w ON w.id = wm.workspace_id
         WHERE wm.workspace_id = ? AND wm.user_id = ?`,
        [workspaceId, req.user.id],
      );

      if (!membership) {
        throw new ForbiddenError("You do not have access to this workspace");
      }

      req.workspaceId = workspaceId;
      req.workspace = {
        id: membership.id,
        name: membership.name,
        slug: membership.slug,
        description: membership.description,
        owner_id: membership.owner_id,
        max_endpoints: membership.max_endpoints,
        retention_days: membership.retention_days,
      };
      req.workspaceRole = membership.role;

      if (requiredPermission && !hasPermission(membership.role, requiredPermission)) {
        throw new ForbiddenError(
          `Role ${membership.role} does not have permission: ${requiredPermission}`,
        );
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
