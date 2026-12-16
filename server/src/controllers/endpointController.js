import * as endpointService from "../services/endpointService.js";
import * as endpointRepo from "../repositories/endpointRepository.js";
import { runEndpointCheck } from "../scheduler/monitoringScheduler.js";
import { ConflictError, NotFoundError } from "../utils/errors.js";

export async function listEndpoints(req, res, next) {
  try {
    const endpoints = await endpointService.listEndpoints(req.workspaceId, req.query);
    res.json({ endpoints });
  } catch (err) {
    next(err);
  }
}

export async function getEndpoint(req, res, next) {
  try {
    const endpoint = await endpointService.getEndpointDetail(
      req.workspaceId,
      Number(req.params.endpointId),
    );
    res.json({ endpoint });
  } catch (err) {
    next(err);
  }
}

export async function createEndpoint(req, res, next) {
  try {
    const endpoint = await endpointService.createEndpoint(
      req.workspaceId,
      req.user.id,
      req.body,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.status(201).json({ endpoint });
  } catch (err) {
    next(err);
  }
}

export async function updateEndpoint(req, res, next) {
  try {
    const endpoint = await endpointService.updateEndpoint(
      req.workspaceId,
      Number(req.params.endpointId),
      req.user.id,
      req.body,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ endpoint });
  } catch (err) {
    next(err);
  }
}

export async function duplicateEndpoint(req, res, next) {
  try {
    const endpoint = await endpointService.duplicateEndpoint(
      req.workspaceId,
      Number(req.params.endpointId),
      req.user.id,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.status(201).json({ endpoint });
  } catch (err) {
    next(err);
  }
}

export async function pauseEndpoint(req, res, next) {
  try {
    const endpoint = await endpointService.setEndpointEnabled(
      req.workspaceId,
      Number(req.params.endpointId),
      req.user.id,
      false,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ endpoint });
  } catch (err) {
    next(err);
  }
}

export async function resumeEndpoint(req, res, next) {
  try {
    const endpoint = await endpointService.setEndpointEnabled(
      req.workspaceId,
      Number(req.params.endpointId),
      req.user.id,
      true,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ endpoint });
  } catch (err) {
    next(err);
  }
}

export async function deleteEndpoint(req, res, next) {
  try {
    await endpointService.deleteEndpoint(
      req.workspaceId,
      Number(req.params.endpointId),
      req.user.id,
      { ipAddress: req.ip, userAgent: req.headers["user-agent"] },
    );
    res.json({ message: "Endpoint deleted" });
  } catch (err) {
    next(err);
  }
}

export async function checkEndpointNow(req, res, next) {
  try {
    const ep = await endpointRepo.findEndpointById(req.workspaceId, Number(req.params.endpointId));
    if (!ep) throw new NotFoundError("Endpoint not found");
    const outcome = await runEndpointCheck(ep, { manual: true });
    if (outcome?.busy) {
      throw new ConflictError(
        "A monitoring check is already in progress for this endpoint. Please wait for it to finish.",
      );
    }
    const endpoint = await endpointService.getEndpointDetail(req.workspaceId, ep.id);
    res.json({ endpoint, check: outcome });
  } catch (err) {
    next(err);
  }
}

export async function listMonitoringResults(req, res, next) {
  try {
    const data = await endpointService.getMonitoringHistory(req.workspaceId, req.query);
    res.json(data);
  } catch (err) {
    next(err);
  }
}
