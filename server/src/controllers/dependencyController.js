import { z } from "zod";
import * as dependencyService from "../services/dependencyService.js";

export const createServiceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  environment: z.enum(["PRODUCTION", "STAGING", "DEVELOPMENT", "DEMO"]).default("PRODUCTION"),
  endpointId: z.number().int().positive().nullable().optional(),
  serviceType: z.enum(["INTERNAL", "AUTH", "PAYMENT", "DATABASE", "EXTERNAL"]).default("INTERNAL"),
});

export const createEdgeSchema = z.object({
  sourceServiceId: z.number().int().positive(),
  targetServiceId: z.number().int().positive(),
  dependencyType: z.enum(["AUTH", "PAYMENT", "DATABASE", "EXTERNAL_API", "INTERNAL"]).default("INTERNAL"),
  isRequired: z.boolean().default(true),
  importance: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
});

export async function getGraph(req, res, next) {
  try {
    const graph = await dependencyService.getDependencyGraph(req.workspaceId, {
      environment: req.query.environment,
    });
    res.json(graph);
  } catch (err) {
    next(err);
  }
}

export async function createService(req, res, next) {
  try {
    const service = await dependencyService.createService(req.workspaceId, req.body);
    res.status(201).json({ service });
  } catch (err) {
    next(err);
  }
}

export async function deleteService(req, res, next) {
  try {
    await dependencyService.deleteService(req.workspaceId, Number(req.params.serviceId));
    res.json({ message: "Service deleted" });
  } catch (err) {
    next(err);
  }
}

export async function createEdge(req, res, next) {
  try {
    const edge = await dependencyService.addDependency(req.workspaceId, req.body);
    res.status(201).json({ edge });
  } catch (err) {
    next(err);
  }
}

export async function deleteEdge(req, res, next) {
  try {
    await dependencyService.removeDependency(req.workspaceId, Number(req.params.edgeId));
    res.json({ message: "Dependency removed" });
  } catch (err) {
    next(err);
  }
}

export async function getBlastRadius(req, res, next) {
  try {
    const blastRadius = await dependencyService.getServiceBlastRadius(
      req.workspaceId,
      Number(req.params.serviceId),
    );
    res.json({ blastRadius });
  } catch (err) {
    next(err);
  }
}
