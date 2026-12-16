import { insertAuditLog, listWorkspaceAuditLogs } from "../repositories/auditRepository.js";
import { logger } from "../config/logger.js";

export async function recordAudit(entry) {
  try {
    await insertAuditLog(entry);
  } catch (err) {
    logger.warn({ err, action: entry.action }, "Failed to persist audit log");
  }
}

export async function getAuditLogs(workspaceId, pagination) {
  return listWorkspaceAuditLogs(workspaceId, pagination);
}
