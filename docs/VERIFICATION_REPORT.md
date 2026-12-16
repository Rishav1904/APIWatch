# Engineering Audit & Verification Report

## 1. Issues Discovered & Fixed (Including Final Bug-Fixing Round)

| Area | Issue Found | Fix Implemented | Files Modified |
| :--- | :--- | :--- | :--- |
| **MySQL 8.4 Migrations** | `002_hardening_idempotency_and_anomalies.sql` used `ADD COLUMN IF NOT EXISTS` / `ADD INDEX IF NOT EXISTS` (unsupported MariaDB syntax in MySQL 8.4). | Replaced with standard MySQL 8.4 `INFORMATION_SCHEMA.COLUMNS` / `STATISTICS` checks + dynamic `PREPARE/EXECUTE` statements and `INSERT IGNORE INTO schema_migrations` for partial-migration safety. | `server/database/migrations/002_hardening_idempotency_and_anomalies.sql`, `server/database/migrate.js`, `server/database/schema.sql` |
| **Manual Checks Isolation** | Manual "Check Now" probes were included in dashboard/analytics calculations, anomaly baselines, and automatic incident counters. | Added `AND is_manual = 0` to dashboard/analytics/assistant/diagnosis scheduled queries; excluded `is_manual = 1` from `processMonitoringResultForIncident` and `processLatencyAnomaly`; added `Manual` badge and Scheduled/Manual filter in UI. | `server/src/services/analyticsService.js`, `server/src/services/incidentService.js`, `server/src/services/anomalyService.js`, `server/src/ai/diagnosisService.js`, `server/src/ai/assistantService.js`, `server/src/repositories/endpointRepository.js`, `client/src/pages/MonitoringHistoryPage.jsx`, `client/src/pages/EndpointDetailPage.jsx` |
| **Unprocessed Result Recovery** | Scheduled `monitoring_results` left with `processed_at IS NULL` after an interruption had no background recovery mechanism. | Added `recoverUnprocessedMonitoringResults()` with bounded retries (`MAX_RECOVERY_ATTEMPTS = 3`), transactional `processed_monitoring_results` idempotency, and duplicate-notification suppression (`suppressNotifications: true`). | `server/src/scheduler/monitoringScheduler.js` |
| **Manual vs Scheduled Concurrency** | Manual checks bypassed `claimMonitoringJob()`, allowing simultaneous overlapping checks on the same endpoint. | Unified both scheduled and manual checks onto `claimMonitoringJob(endpointId, { manual })`; manual checks preserve `next_check_at`, and overlapping requests return HTTP `409 Conflict`. | `server/src/scheduler/monitoringScheduler.js`, `server/src/controllers/endpointController.js` |
| **Deprecated Dependencies** | `multer@1.4.5-lts.2`, `node-cron@3` (`uuid@8`), `bcrypt@5` (`tar@6`), and `eslint@9` triggered deprecation warnings. | Safely upgraded to `multer@^2.0.2`, `node-cron@^4.0.0`, `bcrypt@^6.0.0`, and `eslint@^10.0.0`; regenerated `package-lock.json` and verified `npm ci` cleanly. | `server/package.json`, `client/package.json`, `package-lock.json` |
| **Environment & Docker** | Missing `.env.example` variables for Chroma collections, lease/poll intervals, and frontend/backend URLs. | Expanded `.env.example`, updated `env.js` validation, and aligned `docker-compose.yml`. | `.env.example`, `server/src/config/env.js`, `server/src/ai/chromaClient.js`, `docker-compose.yml` |
| **AI Citations & ChromaDB** | Unsupported zero-citation claims remained; no numerical verification; un-cleared 25s timeout; stale `PROCESSING` indexing jobs. | Enforced `stripUnsupported: true`, numerical checks, `evidence_hash` caching, `clearTimeout` in `finally`, and `recoverStaleIndexingJobs()`. | `server/src/ai/diagnosisService.js`, `server/src/jobs/indexingWorker.js` |
| **Analytics, Socket.IO & Bundle** | Missing P50 latency; double-counted overlapping downtime; removed members retained Socket rooms; monolithic 1.59 MB JS bundle. | Added P50 + merged interval downtime (`mergeDowntimeIntervalsSeconds`), `evictUserFromWorkspaceRoom`, `React.lazy`, and Vite `manualChunks`. | `server/src/utils/metrics.js`, `server/src/sockets/socketManager.js`, `client/src/App.jsx`, `client/vite.config.js` |

---

## 2. Frontend Bundle Optimization (Measured)
- **Before Optimization**: Single monolithic JS bundle `dist/assets/index-*.js` = **1,590.80 kB** (`471.74 kB` gzip) with Vite chunk-size warning.
- **After Optimization (`React.lazy` + `Suspense` + `manualChunks`)**:
  - Initial app entry `index-*.js` = **38.84 kB** (`10.95 kB` gzip) — **97.5% reduction**
  - Largest lazy vendor chunk (`vendor-charts`) = **442.03 kB** (`121.30 kB` gzip)
  - **0 Vite chunk-size warnings, 0 circular chunk warnings.**

---

## 3. Executed Verification Results (After Final Code Edits)

| Command | Scope | Suites | Passed | Failed | Skipped | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `npm ci` | Clean install from `package-lock.json` | — | — | 0 | — | Exit 0 (`627` packages, macOS arm64 Node v22.20.0) |
| `npm run lint` | ESLint 10 (`server/src`, `server/tests`, `client/src`) | — | — | 0 | — | Exit 0, 0 errors, 0 warnings |
| `npm test` | Jest Unit + Mocked Integration + Concurrency/Recovery | 7 | 38 | 0 | 0 | Exit 0 in 2.068 s |
| `npm run build` | Vite production bundle | — | — | 0 | — | Exit 0 in 2.04 s |
| `docker compose config --quiet` | Docker Compose YAML validation | — | — | 0 | — | Exit 0 (`DOCKER_COMPOSE_OK`) |
| `npx playwright test` | Playwright browser E2E suite | 1 | 0 | 0 | 1 | Skipped (`RUN_E2E` unset; Docker daemon not running) |

### Live Integration Suites Not Executed (External Infrastructure Unavailable)
Because Docker Desktop daemon was not running in this environment (`DOCKER_NOT_RUNNING`) and `GOOGLE_API_KEY` was unset, the following live suites were **not executed** against live services:
1. `npm run test:mysql` (`server/tests/mysql/mysql.integration.test.js` — clean MySQL 8.4 migration & concurrency suite)
2. `npm run test:chroma` (`server/tests/chroma/chroma.integration.test.js` — live ChromaDB vector CRUD & isolation suite)
3. `npm run test:ai` (`server/tests/ai/gemini.integration.test.js` — live Gemini API embeddings & citation diagnosis)
4. `RUN_E2E=true npm run test:e2e` (`server/tests/e2e/apiwatch.spec.js` — full browser E2E suite)
