import { Router } from "express";
import multer from "multer";
import { env } from "../config/env.js";
import { authenticate, requireWorkspaceAccess } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { aiRateLimiter } from "../middleware/rateLimiter.js";
import { PERMISSIONS } from "../utils/rbac.js";

import {
  apiTestRequestSchema,
  createEndpointSchema,
  updateEndpointSchema,
} from "../validators/endpointValidator.js";
import * as dashboardCtrl from "../controllers/dashboardController.js";
import * as endpointCtrl from "../controllers/endpointController.js";
import * as testerCtrl from "../controllers/testerController.js";
import * as incidentCtrl from "../controllers/incidentController.js";
import * as anomalyCtrl from "../controllers/anomalyController.js";
import * as depCtrl from "../controllers/dependencyController.js";
import * as kbCtrl from "../controllers/knowledgeBaseController.js";
import * as assistantCtrl from "../controllers/assistantController.js";
import * as notifCtrl from "../controllers/notificationController.js";
import * as demoCtrl from "../controllers/demoController.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const router = Router({ mergeParams: true });

router.use(authenticate);

// Dashboard & Analytics
router.get("/dashboard", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), dashboardCtrl.getDashboard);
router.get("/analytics/export/monitoring", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), dashboardCtrl.exportMonitoring);
router.get("/analytics/export/incidents", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), dashboardCtrl.exportIncidents);

// Endpoints & Monitoring Results
router.get("/endpoints", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_READ), endpointCtrl.listEndpoints);
router.post("/endpoints", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), validate(createEndpointSchema), endpointCtrl.createEndpoint);
router.get("/endpoints/:endpointId", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_READ), endpointCtrl.getEndpoint);
router.patch("/endpoints/:endpointId", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), validate(updateEndpointSchema), endpointCtrl.updateEndpoint);
router.delete("/endpoints/:endpointId", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_DELETE), endpointCtrl.deleteEndpoint);
router.post("/endpoints/:endpointId/duplicate", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), endpointCtrl.duplicateEndpoint);
router.post("/endpoints/:endpointId/pause", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), endpointCtrl.pauseEndpoint);
router.post("/endpoints/:endpointId/resume", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), endpointCtrl.resumeEndpoint);
router.post("/endpoints/:endpointId/check", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), endpointCtrl.checkEndpointNow);
router.get("/monitoring/results", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_READ), endpointCtrl.listMonitoringResults);

// API Tester
router.post("/tester/execute", requireWorkspaceAccess(PERMISSIONS.API_TEST_RUN), validate(apiTestRequestSchema), testerCtrl.executeTestRequest);
router.get("/tester/history", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_READ), testerCtrl.listTestHistory);
router.delete("/tester/history", requireWorkspaceAccess(PERMISSIONS.API_TEST_RUN), testerCtrl.clearTestHistory);

// Incidents & AI Diagnosis
router.get("/incidents", requireWorkspaceAccess(PERMISSIONS.INCIDENT_READ), incidentCtrl.listIncidents);
router.get("/incidents/:incidentId", requireWorkspaceAccess(PERMISSIONS.INCIDENT_READ), incidentCtrl.getIncident);
router.post("/incidents/:incidentId/transition", requireWorkspaceAccess(PERMISSIONS.INCIDENT_INVESTIGATE), validate(incidentCtrl.transitionSchema), incidentCtrl.transitionIncident);
router.post("/incidents/:incidentId/comments", requireWorkspaceAccess(PERMISSIONS.INCIDENT_INVESTIGATE), validate(incidentCtrl.commentSchema), incidentCtrl.addComment);
router.post("/incidents/:incidentId/diagnose", requireWorkspaceAccess(PERMISSIONS.AI_ACCESS), aiRateLimiter, incidentCtrl.diagnoseIncident);
router.get("/incidents/:incidentId/diagnoses", requireWorkspaceAccess(PERMISSIONS.INCIDENT_READ), incidentCtrl.listDiagnoses);
router.post("/diagnoses/:diagnosisId/feedback", requireWorkspaceAccess(PERMISSIONS.INCIDENT_INVESTIGATE), validate(incidentCtrl.feedbackSchema), incidentCtrl.submitFeedback);

// Anomaly Detection
router.get("/anomalies", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_READ), anomalyCtrl.listAnomalies);
router.patch("/anomalies/config/:endpointId", requireWorkspaceAccess(PERMISSIONS.MONITOR_CONFIG), validate(anomalyCtrl.anomalyConfigSchema), anomalyCtrl.updateConfig);

// Service Dependencies & Blast Radius
router.get("/dependencies/graph", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), depCtrl.getGraph);
router.post("/dependencies/services", requireWorkspaceAccess(PERMISSIONS.DEPENDENCY_WRITE), validate(depCtrl.createServiceSchema), depCtrl.createService);
router.delete("/dependencies/services/:serviceId", requireWorkspaceAccess(PERMISSIONS.DEPENDENCY_WRITE), depCtrl.deleteService);
router.post("/dependencies/edges", requireWorkspaceAccess(PERMISSIONS.DEPENDENCY_WRITE), validate(depCtrl.createEdgeSchema), depCtrl.createEdge);
router.delete("/dependencies/edges/:edgeId", requireWorkspaceAccess(PERMISSIONS.DEPENDENCY_WRITE), depCtrl.deleteEdge);
router.get("/dependencies/services/:serviceId/blast-radius", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), depCtrl.getBlastRadius);

// Knowledge Base
router.get("/knowledge/overview", requireWorkspaceAccess(PERMISSIONS.DOC_READ), kbCtrl.getOverview);
router.get("/knowledge/documents", requireWorkspaceAccess(PERMISSIONS.DOC_READ), kbCtrl.listDocuments);
router.post("/knowledge/documents", requireWorkspaceAccess(PERMISSIONS.DOC_WRITE), validate(kbCtrl.createDocumentSchema), kbCtrl.createDocument);
router.post("/knowledge/documents/upload", requireWorkspaceAccess(PERMISSIONS.DOC_WRITE), upload.single("file"), kbCtrl.uploadDocument);
router.get("/knowledge/documents/:documentId", requireWorkspaceAccess(PERMISSIONS.DOC_READ), kbCtrl.getDocument);
router.patch("/knowledge/documents/:documentId", requireWorkspaceAccess(PERMISSIONS.DOC_WRITE), validate(kbCtrl.updateDocumentSchema), kbCtrl.updateDocument);
router.delete("/knowledge/documents/:documentId", requireWorkspaceAccess(PERMISSIONS.DOC_DELETE), kbCtrl.deleteDocument);
router.post("/knowledge/documents/:documentId/reindex", requireWorkspaceAccess(PERMISSIONS.DOC_WRITE), kbCtrl.reindexDocument);
router.get("/knowledge/incidents", requireWorkspaceAccess(PERMISSIONS.DOC_READ), kbCtrl.listHistoricalIncidents);
router.post("/knowledge/incidents/:incidentId/reindex", requireWorkspaceAccess(PERMISSIONS.DOC_WRITE), kbCtrl.reindexIncidentKnowledge);
router.get("/knowledge/jobs", requireWorkspaceAccess(PERMISSIONS.DOC_READ), kbCtrl.listJobs);
router.post("/knowledge/jobs/:jobId/retry", requireWorkspaceAccess(PERMISSIONS.DOC_WRITE), kbCtrl.retryJob);

// AI Assistant
router.get("/assistant/conversations", requireWorkspaceAccess(PERMISSIONS.AI_ACCESS), assistantCtrl.listConversations);
router.post("/assistant/conversations", requireWorkspaceAccess(PERMISSIONS.AI_ACCESS), validate(assistantCtrl.createConversationSchema), assistantCtrl.createConversation);
router.get("/assistant/conversations/:conversationId", requireWorkspaceAccess(PERMISSIONS.AI_ACCESS), assistantCtrl.getConversation);
router.delete("/assistant/conversations/:conversationId", requireWorkspaceAccess(PERMISSIONS.AI_ACCESS), assistantCtrl.deleteConversation);
router.post("/assistant/conversations/:conversationId/messages", requireWorkspaceAccess(PERMISSIONS.AI_ACCESS), aiRateLimiter, validate(assistantCtrl.sendMessageSchema), assistantCtrl.sendMessage);

// Notifications & Settings
router.get("/notifications", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), notifCtrl.listNotifications);
router.post("/notifications/:notificationId/read", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), notifCtrl.markRead);
router.post("/notifications/read-all", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), notifCtrl.markAllRead);
router.get("/notifications/settings", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), notifCtrl.getSettings);
router.put("/notifications/settings", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), validate(notifCtrl.notificationSettingsSchema), notifCtrl.updateSettings);

// Development-only Demo Controls (strictly disabled in production)
if (env.demoMode) {
  router.get("/demo/state", requireWorkspaceAccess(PERMISSIONS.WORKSPACE_READ), demoCtrl.getDemoState);
  router.post("/demo/cascade", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), demoCtrl.toggleCascade);
  router.post("/demo/service/:serviceKey", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), demoCtrl.updateDemoService);
  router.post("/demo/scenario/:scenario", requireWorkspaceAccess(PERMISSIONS.ENDPOINT_WRITE), demoCtrl.triggerDemoScenario);
}

export default router;
