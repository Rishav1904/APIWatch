import { z } from "zod";

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  maxEndpoints: z.number().int().min(1).max(1000).optional(),
  retentionDays: z.number().int().min(1).max(365).optional(),
});

export const deleteWorkspaceSchema = z.object({
  confirmName: z.string().trim().min(1),
});

export const inviteMemberSchema = z.object({
  email: z.string().trim().email().max(255).toLowerCase(),
  role: z.enum(["ADMIN", "DEVELOPER", "VIEWER"]).default("DEVELOPER"),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(["ADMIN", "DEVELOPER", "VIEWER"]),
});

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(10).max(256).optional(),
  invitationId: z.number().int().positive().optional(),
});
