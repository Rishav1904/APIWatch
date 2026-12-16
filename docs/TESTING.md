# Testing Strategy & Verification

## Test Suites

1. **Unit Tests (`server/tests/unit/`)**:
   - `metrics.test.js`: Uptime %, error rate, nearest-rank P95/P99, MTTR/MTTA/MTBF, empty-data `null` handling, timeout vs measured latency separation, CSV escaping.
   - `ssrfAndValidation.test.js`: Private/loopback/metadata/IPv6 blocking, DNS rebinding protection, fail-closed DNS, RBAC matrix, mutating HTTP method opt-in validation, AES-256-GCM encryption & masking.
   - `anomalyAndIncident.test.js`: SHA-256 fingerprinting & dynamic token normalization, Rolling Z-score & EWMA detection, zero-StdDev & <30 sample guards, cycle-safe BFS traversal, correlation scoring, blast radius, document chunking with page metadata, and AI citation validation/stripping.

2. **API Integration Tests (`server/tests/integration/`)**:
   - `api.integration.test.js`: Supertest against Express `createApp()` covering registration, login, refresh token rotation + reuse revocation, workspace isolation (403), RBAC denial (403), SSRF blocking (400), credential masking, and duplicate KB document prevention (409).
   - `aiPipeline.test.js`: Citation-aware RAG diagnosis with ChromaDB + Gemini mocks verifying fabricated-citation retry, ChromaDB outage resilience, and invalid-JSON fallback to `RULE_BASED_FALLBACK`.

3. **Concurrency Tests (`server/tests/concurrency/`)**:
   - `concurrency.test.js`: 100 simultaneous identical failures collapsing into 1 active incident (`failure_count = 100`), idempotent duplicate `monitoring_result_id` skipping, auto-recovery + recurrence creating a fresh incident, and simultaneous AI diagnosis request deduplication.

4. **Live Infrastructure Tests (`server/tests/live/`)**:
   - `live.test.js`: Verifies live MySQL 8 and ChromaDB connectivity when `RUN_LIVE_AI_TESTS=true`.

5. **Playwright E2E (`server/tests/e2e/apiwatch.spec.js`)**:
   - Full browser flow: login → trigger cascading Payment 503 outage → verify incident creation → acknowledge & investigate → generate AI diagnosis → recover services.
