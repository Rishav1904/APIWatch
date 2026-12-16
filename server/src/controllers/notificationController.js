import { z } from "zod";
import * as notificationService from "../services/notificationService.js";

export const notificationSettingsSchema = z.object({
  endpointId: z.number().int().positive().nullable().optional(),
  emailEnabled: z.boolean().default(true),
  inAppEnabled: z.boolean().default(true),
  onDown: z.boolean().default(true),
  onDegraded: z.boolean().default(true),
  onRecovery: z.boolean().default(true),
  onIncidentCreated: z.boolean().default(true),
  onCriticalIncident: z.boolean().default(true),
  onIncidentAssigned: z.boolean().default(true),
  onIncidentResolved: z.boolean().default(true),
  minSeverity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("LOW"),
  cooldownMinutes: z.number().int().min(0).max(1440).default(5),
});

export async function listNotifications(req, res, next) {
  try {
    const data = await notificationService.listNotifications(req.workspaceId, req.user.id, {
      unreadOnly: req.query.unreadOnly === "true",
      limit: req.query.limit,
      offset: req.query.offset,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function markRead(req, res, next) {
  try {
    await notificationService.markNotificationRead(
      req.workspaceId,
      req.user.id,
      Number(req.params.notificationId),
    );
    res.json({ message: "Notification marked as read" });
  } catch (err) {
    next(err);
  }
}

export async function markAllRead(req, res, next) {
  try {
    await notificationService.markAllNotificationsRead(req.workspaceId, req.user.id);
    res.json({ message: "All notifications marked as read" });
  } catch (err) {
    next(err);
  }
}

export async function getSettings(req, res, next) {
  try {
    const settings = await notificationService.getNotificationSettings(
      req.workspaceId,
      req.user.id,
      req.query.endpointId ? Number(req.query.endpointId) : null,
    );
    res.json({ settings });
  } catch (err) {
    next(err);
  }
}

export async function updateSettings(req, res, next) {
  try {
    const settings = await notificationService.upsertNotificationSettings(
      req.workspaceId,
      req.user.id,
      req.body,
    );
    res.json({ settings });
  } catch (err) {
    next(err);
  }
}
