import { z } from "zod";
import * as kbService from "../services/knowledgeBaseService.js";
import { runPendingIndexingJobs } from "../jobs/indexingWorker.js";

export const createDocumentSchema = z.object({
  title: z.string().trim().min(2).max(255),
  docType: z.enum(["RUNBOOK", "TECHNICAL_DOC", "INCIDENT_KNOWLEDGE"]).default("RUNBOOK"),
  sourceFormat: z.enum(["PDF", "TXT", "MARKDOWN", "MANUAL"]).default("MANUAL"),
  content: z.string().trim().min(10).max(200000),
});

export const updateDocumentSchema = z.object({
  title: z.string().trim().min(2).max(255).optional(),
  docType: z.enum(["RUNBOOK", "TECHNICAL_DOC", "INCIDENT_KNOWLEDGE"]).optional(),
  content: z.string().trim().min(10).max(200000).optional(),
});

export async function getOverview(req, res, next) {
  try {
    const overview = await kbService.getKnowledgeBaseOverview(req.workspaceId);
    res.json(overview);
  } catch (err) {
    next(err);
  }
}

export async function listDocuments(req, res, next) {
  try {
    const data = await kbService.listDocuments(req.workspaceId, req.query);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function getDocument(req, res, next) {
  try {
    const data = await kbService.getDocumentById(req.workspaceId, Number(req.params.documentId));
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function createDocument(req, res, next) {
  try {
    const data = await kbService.createDocument(req.workspaceId, req.user.id, req.body);
    runPendingIndexingJobs().catch(() => {});
    res.status(201).json(data);
  } catch (err) {
    next(err);
  }
}

export async function uploadDocument(req, res, next) {
  try {
    const data = await kbService.uploadDocumentFile(req.workspaceId, req.user.id, req.file, {
      title: req.body?.title,
      docType: req.body?.docType || "TECHNICAL_DOC",
    });
    runPendingIndexingJobs().catch(() => {});
    res.status(201).json(data);
  } catch (err) {
    next(err);
  }
}

export async function updateDocument(req, res, next) {
  try {
    const data = await kbService.updateDocument(
      req.workspaceId,
      Number(req.params.documentId),
      req.user.id,
      req.body,
    );
    runPendingIndexingJobs().catch(() => {});
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function deleteDocument(req, res, next) {
  try {
    await kbService.deleteDocument(req.workspaceId, Number(req.params.documentId));
    runPendingIndexingJobs().catch(() => {});
    res.json({ message: "Document deleted" });
  } catch (err) {
    next(err);
  }
}

export async function reindexDocument(req, res, next) {
  try {
    await kbService.triggerReindex(req.workspaceId, "DOCUMENT", Number(req.params.documentId));
    runPendingIndexingJobs().catch(() => {});
    res.json({ message: "Document queued for reindexing" });
  } catch (err) {
    next(err);
  }
}

export async function listHistoricalIncidents(req, res, next) {
  try {
    const items = await kbService.listHistoricalIncidentKnowledge(req.workspaceId, {
      verifiedOnly: req.query.verifiedOnly === "true",
      search: req.query.search || "",
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
}

export async function reindexIncidentKnowledge(req, res, next) {
  try {
    await kbService.triggerReindex(
      req.workspaceId,
      "INCIDENT_RESOLUTION",
      Number(req.params.incidentId),
    );
    runPendingIndexingJobs().catch(() => {});
    res.json({ message: "Incident knowledge queued for reindexing" });
  } catch (err) {
    next(err);
  }
}

export async function listJobs(req, res, next) {
  try {
    const items = await kbService.listIndexingJobs(req.workspaceId);
    res.json({ items });
  } catch (err) {
    next(err);
  }
}

export async function retryJob(req, res, next) {
  try {
    await kbService.retryFailedIndexingJob(req.workspaceId, Number(req.params.jobId));
    runPendingIndexingJobs().catch(() => {});
    res.json({ message: "Indexing job queued for retry" });
  } catch (err) {
    next(err);
  }
}
