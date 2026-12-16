import { z } from "zod";
import * as incidentService from "../services/incidentService.js";
import * as diagnosisService from "../ai/diagnosisService.js";

export const transitionSchema = z.object({
  action: z.enum(["ACKNOWLEDGE", "INVESTIGATE", "ASSIGN", "CHANGE_SEVERITY", "RESOLVE", "REOPEN", "UPDATE_NOTES"]),
  assignedTo: z.number().int().positive().nullable().optional(),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  rootCause: z.string().max(4000).nullable().optional(),
  resolutionNotes: z.string().max(8000).nullable().optional(),
  verifyRootCause: z.boolean().optional(),
});

export const commentSchema = z.object({
  comment: z.string().trim().min(1).max(4000),
  isInvestigationNote: z.boolean().default(false),
});

export const feedbackSchema = z.object({
  rating: z.enum(["HELPFUL", "INCORRECT"]),
  comment: z.string().max(2000).optional().nullable(),
  actualRootCause: z.string().max(4000).optional().nullable(),
  verifyRootCause: z.boolean().default(false),
});

export async function listIncidents(req, res, next) {
  try {
    const data = await incidentService.listIncidents(req.workspaceId, req.query);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function getIncident(req, res, next) {
  try {
    const detail = await incidentService.getIncidentDetail(
      req.workspaceId,
      Number(req.params.incidentId),
    );
    res.json(detail);
  } catch (err) {
    next(err);
  }
}

export async function transitionIncident(req, res, next) {
  try {
    const detail = await incidentService.transitionIncident(
      req.workspaceId,
      Number(req.params.incidentId),
      req.user.id,
      req.body,
    );
    res.json(detail);
  } catch (err) {
    next(err);
  }
}

export async function addComment(req, res, next) {
  try {
    const comment = await incidentService.addIncidentComment(
      req.workspaceId,
      Number(req.params.incidentId),
      req.user.id,
      req.body,
    );
    res.status(201).json({ comment });
  } catch (err) {
    next(err);
  }
}

export async function diagnoseIncident(req, res, next) {
  try {
    const diagnosis = await diagnosisService.generateIncidentDiagnosis(
      req.workspaceId,
      Number(req.params.incidentId),
      req.user.id,
      { forceRegenerate: Boolean(req.body?.forceRegenerate) },
    );
    res.json({ diagnosis });
  } catch (err) {
    next(err);
  }
}

export async function listDiagnoses(req, res, next) {
  try {
    const diagnoses = await diagnosisService.listIncidentDiagnoses(
      req.workspaceId,
      Number(req.params.incidentId),
    );
    res.json({ diagnoses });
  } catch (err) {
    next(err);
  }
}

export async function submitFeedback(req, res, next) {
  try {
    const diagnosis = await diagnosisService.submitDiagnosisFeedback(
      req.workspaceId,
      Number(req.params.diagnosisId),
      req.user.id,
      req.body,
    );
    res.json({ diagnosis });
  } catch (err) {
    next(err);
  }
}
