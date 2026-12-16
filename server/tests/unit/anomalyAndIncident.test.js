import {
  computeIncidentFingerprint,
  normalizeErrorSignature,
} from "../../src/services/incidentService.js";
import {
  computeEwma,
  computeZScore,
  evaluateLatencySample,
} from "../../src/services/anomalyService.js";
import {
  computeBlastRadius,
  scoreUpstreamCandidate,
  traverseDependenciesBfs,
  traverseDependenciesDfs,
} from "../../src/services/dependencyService.js";
import {
  diagnosisOutputSchema,
  validateAndSanitizeCitations,
} from "../../src/ai/diagnosisService.js";
import { chunkDocumentPages } from "../../src/ai/embeddings.js";

describe("Advanced Features Unit Tests", () => {
  describe("Incident Fingerprinting & Normalization", () => {
    test("produces identical SHA-256 fingerprint across dynamic IDs/timestamps", () => {
      const a = computeIncidentFingerprint({
        workspaceId: 1,
        endpointId: 10,
        failureCategory: "CONNECTION_FAILURE",
        errorMessage: "connect ECONNREFUSED 10.0.0.1:5432 req_abc12345 at 2026-12-15T10:00:00Z",
      });
      const b = computeIncidentFingerprint({
        workspaceId: 1,
        endpointId: 10,
        failureCategory: "CONNECTION_FAILURE",
        errorMessage: "connect ECONNREFUSED 10.0.0.1:5432 req_xyz98765 at 2026-12-15T10:05:00Z",
      });
      expect(a.fingerprint).toBe(b.fingerprint);
      expect(a.errorSignature).toBe(b.errorSignature);
    });

    test("separates fingerprints across endpoints, workspaces, and HTTP status codes", () => {
      const f1 = computeIncidentFingerprint({ workspaceId: 1, endpointId: 1, failureCategory: "HTTP_5XX", statusCode: 503 });
      const f2 = computeIncidentFingerprint({ workspaceId: 1, endpointId: 2, failureCategory: "HTTP_5XX", statusCode: 503 });
      const f3 = computeIncidentFingerprint({ workspaceId: 2, endpointId: 1, failureCategory: "HTTP_5XX", statusCode: 503 });
      const f4 = computeIncidentFingerprint({ workspaceId: 1, endpointId: 1, failureCategory: "HTTP_5XX", statusCode: 500 });
      expect(new Set([f1.fingerprint, f2.fingerprint, f3.fingerprint, f4.fingerprint]).size).toBe(4);
      expect(normalizeErrorSignature("HTTP_5XX", 503)).toBe("http_5xx_503");
    });
  });

  describe("Latency Anomaly Detection (Rolling Z-Score & EWMA)", () => {
    test("suppresses anomaly when historical samples < minSamples", () => {
      const res = evaluateLatencySample({
        currentLatency: 900,
        historicalLatencies: Array(15).fill(200),
        previousEwma: 200,
        config: { minSamples: 30 },
      });
      expect(res.sufficientSamples).toBe(false);
      expect(res.isAnomaly).toBe(false);
    });

    test("handles zero standard deviation safely without division by zero", () => {
      const zMinor = computeZScore(202, 200, 0);
      expect(zMinor).toBeLessThan(1);
      const zSpike = computeZScore(500, 200, 0);
      expect(zSpike).toBeGreaterThanOrEqual(5);
    });

    test("detects sudden latency spike via Z-score and gradual drift via EWMA", () => {
      const baseline = Array.from({ length: 35 }, (_, i) => 180 + (i % 5) * 10);
      const spike = evaluateLatencySample({
        currentLatency: 720,
        historicalLatencies: baseline,
        previousEwma: 200,
        config: { minSamples: 30, zWarning: 2, zHigh: 3, zCritical: 5, ewmaAlpha: 0.2 },
      });
      expect(spike.isAnomaly).toBe(true);
      expect(spike.severity).toBe("CRITICAL");
      expect(spike.zScore).toBeGreaterThan(5);

      // Gradual sustained degradation triggers EWMA
      let ewma = 200;
      for (let i = 0; i < 10; i++) ewma = computeEwma(360, ewma, 0.2);
      const drift = evaluateLatencySample({
        currentLatency: 360,
        historicalLatencies: baseline,
        previousEwma: ewma,
        config: {
          minSamples: 30,
          zWarning: 20,
          zHigh: 25,
          zCritical: 30,
          ewmaAlpha: 0.2,
          ewmaPctThreshold: 50,
          ewmaAbsThresholdMs: 100,
        },
      });
      expect(drift.isAnomaly).toBe(true);
      expect(drift.method).toBe("EWMA");
    });
  });

  describe("Dependency Graph Traversal, Correlation & Blast Radius", () => {
    const edges = [
      { source_service_id: 2, target_service_id: 1, is_required: 1 }, // Checkout -> Payment
      { source_service_id: 3, target_service_id: 1, is_required: 1 }, // Order -> Payment
      { source_service_id: 1, target_service_id: 4, is_required: 1 }, // Payment -> DB
      { source_service_id: 4, target_service_id: 2, is_required: 0 }, // Cycle guard test
    ];

    test("handles direct, indirect, and circular dependencies safely (BFS & DFS)", () => {
      const up = traverseDependenciesBfs(2, edges, "upstream");
      const ids = up.map((u) => u.serviceId);
      expect(ids).toEqual([1, 4]); // Stops cleanly without infinite cycle

      const dfsPaths = traverseDependenciesDfs(2, edges, "upstream");
      expect(dfsPaths).toEqual([
        [2, 1],
        [2, 1, 4],
      ]);
    });

    test("scores upstream correlation transparently and computes blast radius", () => {
      const { score, breakdown } = scoreUpstreamCandidate({
        isCurrentlyUnhealthy: true,
        failedEarlier: true,
        sharedByMultipleFailingServices: true,
        isRequiredDependency: true,
        hasMatchingHistoricalIncident: false,
      });
      expect(score).toBe(90);
      expect(breakdown.currentlyUnhealthy).toBe(30);

      const servicesById = new Map([
        [1, { id: 1, name: "Payment", endpoint_id: 101, health_status: "DOWN" }],
        [2, { id: 2, name: "Checkout", endpoint_id: 102, health_status: "DOWN" }],
        [3, { id: 3, name: "Order", endpoint_id: 103, health_status: "HEALTHY" }],
        [4, { id: 4, name: "DB", endpoint_id: 104, health_status: "DOWN" }],
      ]);
      const blast = computeBlastRadius(1, servicesById, edges, new Map([[102, { id: 9 }]]));
      expect(blast.directDependents.length).toBe(2);
      expect(blast.indirectDependents.length).toBe(1);
      expect(blast.confirmedUnhealthyCount).toBe(2);
      expect(blast.currentlyHealthyCount).toBe(1);
    });
  });

  describe("Document Chunking & AI Citation Validation", () => {
    test("splits document pages while preserving page numbers", async () => {
      const chunks = await chunkDocumentPages(
        [
          { pageNumber: 1, text: "A".repeat(400) },
          { pageNumber: 2, text: "B".repeat(400) },
        ],
        { chunkSize: 250, chunkOverlap: 50 },
      );
      expect(chunks.length).toBeGreaterThanOrEqual(4);
      expect(chunks[0].pageNumber).toBe(1);
      expect(chunks[chunks.length - 1].pageNumber).toBe(2);
    });

    test("validates structured diagnosis JSON, strips fabricated citations, and removes unsupported claims", () => {
      const registry = [
        { citationKey: "M1" },
        { citationKey: "D1" },
      ];
      const modelJson = diagnosisOutputSchema.parse({
        summary: "Payment API failing with HTTP 503 and 99.9% uptime.",
        observations: [
          { statement: "Observed 503", citations: ["M1", "FAKE99"] },
          { statement: "Unsupported hallucinated claim", citations: ["FAKE1"] },
        ],
        possibleRootCauses: [
          {
            cause: "Pool exhausted",
            confidence: "medium",
            reasoning: "Runbook match",
            citations: ["[D1]", "I999"],
          },
        ],
        recommendedActions: [],
      });

      const check = validateAndSanitizeCitations(modelJson, registry, {
        stripUnsupported: true,
        metrics: { uptimePercentage: 60 },
        incident: { failure_count: 5 },
      });
      expect(check.valid).toBe(false);
      expect(check.invalidKeys).toEqual(["FAKE99", "FAKE1", "I999"]);
      expect(check.sanitized.observations.length).toBe(1);
      expect(check.sanitized.observations[0].citations).toEqual(["M1"]);
      expect(check.sanitized.possibleRootCauses[0].citations).toEqual(["D1"]);
      expect(check.sanitized.limitations.some((l) => l.includes("Removed 1 unsupported claim"))).toBe(true);
      expect(check.sanitized.limitations.some((l) => l.includes("Numerical claim check"))).toBe(true);
    });
  });
});
