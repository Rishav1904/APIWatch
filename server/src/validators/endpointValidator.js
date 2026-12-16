import { z } from "zod";

const headerItemSchema = z.object({
  key: z.string().trim().min(1).max(128),
  value: z.string().max(1000).default(""),
  isSecret: z.boolean().default(false),
});

const queryParamSchema = z.object({
  key: z.string().trim().min(1).max(128),
  value: z.string().max(500).default(""),
});

const authConfigSchema = z
  .object({
    token: z.string().max(2000).optional(),
    in: z.enum(["header", "query"]).optional(),
    key: z.string().max(128).optional(),
    value: z.string().max(2000).optional(),
    username: z.string().max(255).optional(),
    password: z.string().max(500).optional(),
  })
  .optional()
  .nullable();

export const createEndpointSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).optional().nullable(),
    serviceName: z.string().trim().max(120).optional().nullable(),
    url: z.string().trim().url().max(1000),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).default("GET"),
    headers: z.array(headerItemSchema).max(30).default([]),
    queryParams: z.array(queryParamSchema).max(30).default([]),
    requestBody: z.string().max(65000).optional().nullable(),
    authType: z.enum(["NONE", "API_KEY", "BEARER", "BASIC"]).default("NONE"),
    authConfig: authConfigSchema,
    expectedStatusCodes: z.array(z.number().int().min(100).max(599)).min(1).max(20).default([200]),
    intervalSeconds: z.number().int().min(5).max(3600).default(60),
    timeoutMs: z.number().int().min(500).max(30000).default(5000),
    retryCount: z.number().int().min(0).max(5).default(1),
    failureThreshold: z.number().int().min(1).max(10).default(2),
    recoveryThreshold: z.number().int().min(1).max(10).default(2),
    maxLatencyMs: z.number().int().min(50).max(30000).default(1500),
    environment: z.enum(["PRODUCTION", "STAGING", "DEVELOPMENT", "DEMO"]).default("PRODUCTION"),
    tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
    allowMutatingSchedule: z.boolean().default(false),
    enabled: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    const mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(val.method);
    if (mutating && val.enabled && !val.allowMutatingSchedule) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allowMutatingSchedule"],
        message:
          "Scheduling mutating HTTP methods (POST/PUT/PATCH/DELETE) requires explicit opt-in (allowMutatingSchedule: true).",
      });
    }
  });

export const updateEndpointSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  serviceName: z.string().trim().max(120).optional().nullable(),
  url: z.string().trim().url().max(1000).optional(),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).optional(),
  headers: z.array(headerItemSchema).max(30).optional(),
  queryParams: z.array(queryParamSchema).max(30).optional(),
  requestBody: z.string().max(65000).optional().nullable(),
  authType: z.enum(["NONE", "API_KEY", "BEARER", "BASIC"]).optional(),
  authConfig: authConfigSchema,
  expectedStatusCodes: z.array(z.number().int().min(100).max(599)).min(1).max(20).optional(),
  intervalSeconds: z.number().int().min(5).max(3600).optional(),
  timeoutMs: z.number().int().min(500).max(30000).optional(),
  retryCount: z.number().int().min(0).max(5).optional(),
  failureThreshold: z.number().int().min(1).max(10).optional(),
  recoveryThreshold: z.number().int().min(1).max(10).optional(),
  maxLatencyMs: z.number().int().min(50).max(30000).optional(),
  environment: z.enum(["PRODUCTION", "STAGING", "DEVELOPMENT", "DEMO"]).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  allowMutatingSchedule: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export const apiTestRequestSchema = z.object({
  url: z.string().trim().url().max(1000),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).default("GET"),
  headers: z.array(headerItemSchema).max(30).default([]),
  queryParams: z.array(queryParamSchema).max(30).default([]),
  body: z.string().max(65000).optional().nullable(),
  bodyMode: z.enum(["json", "raw", "none"]).default("none"),
  authType: z.enum(["NONE", "API_KEY", "BEARER", "BASIC"]).default("NONE"),
  authConfig: authConfigSchema,
  timeoutMs: z.number().int().min(500).max(30000).default(8000),
});
