import { z } from "zod";
import * as anomalyService from "../services/anomalyService.js";
import { NotFoundError } from "../utils/errors.js";

export const anomalyConfigSchema = z.object({
  enabled: z.boolean().default(true),
  windowSize: z.number().int().min(10).max(500).default(50),
  minSamples: z.number().int().min(5).max(200).default(30),
  zWarning: z.number().min(1).max(10).default(2.0),
  zHigh: z.number().min(1.5).max(15).default(3.0),
  zCritical: z.number().min(2).max(20).default(5.0),
  ewmaAlpha: z.number().min(0.05).max(0.95).default(0.2),
  ewmaPctThreshold: z.number().min(10).max(500).default(50),
  ewmaAbsThresholdMs: z.number().int().min(10).max(10000).default(100),
  consecutiveRequired: z.number().int().min(1).max(10).default(2),
  recoveryConsecutive: z.number().int().min(1).max(10).default(3),
});

export async function listAnomalies(req, res, next) {
  try {
    const data = await anomalyService.listAnomalies(req.workspaceId, req.query);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function updateConfig(req, res, next) {
  try {
    const config = await anomalyService.updateAnomalyConfig(
      req.workspaceId,
      Number(req.params.endpointId),
      req.body,
    );
    if (!config) throw new NotFoundError("Endpoint not found");
    res.json({ config });
  } catch (err) {
    next(err);
  }
}
