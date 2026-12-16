# Advanced Engines Deep Dive

## 1. Incident Fingerprinting & DB-Level Deduplication
- **Normalization (`normalizeErrorSignature`)**: Strips UUIDs, ISO timestamps, request/trace IDs, hex pointers, and port numbers; collapses HTTP 4xx/5xx status codes to `http_5xx_503`.
- **Hashing**: `SHA-256("${workspaceId}:${endpointId}:${failureCategory}:${signature}")`.
- **Atomicity**: `incidents.active_fingerprint` is `NULL` when `status = 'RESOLVED'` and equal to `fingerprint` otherwise. `UNIQUE(workspace_id, endpoint_id, active_fingerprint)` prevents race conditions even if two scheduler workers fail simultaneously; the second worker catches `ER_DUP_ENTRY` and increments `failure_count` on the active row.
- **Idempotency**: `incident_monitoring_results.monitoring_result_id` is `UNIQUE`, ensuring retries or duplicate deliveries never double-count failures.

## 2. Rolling Z-Score & EWMA Anomaly Detection
- **Rolling Z-Score**: $Z = \frac{x_t - \mu}{\max(\sigma, 5)}$ over the last $N$ (`window_size = 50`) clean successful, non-seeded, non-retry samples excluding $x_t$ itself. Minimum sample guard (`min_samples = 30`) prevents false positives on new endpoints.
- **EWMA**: $\text{EWMA}_t = \alpha x_t + (1 - \alpha)\text{EWMA}_{t-1}$ ($\alpha = 0.2$) detects gradual sustained drift when $\text{EWMA}_t - \mu \ge \max(100\text{ ms}, 0.5\mu)$.
- **Baseline Protection**: Samples with $Z \ge Z_{\text{high}}$ are excluded from updating the rolling mean/std-dev so extreme spikes cannot poison the baseline.

## 3. BFS Dependency Traversal & Correlation Scoring
- **Graph Direction**: `A -> B` means service `A` depends on upstream `B`.
- **Cycle-Safe Traversal**: Uses a `visited` `Set` in `traverseDependenciesBfs()` to safely handle circular service graphs.
- **Transparent Correlation Score (0–100)**:
  - Upstream currently unhealthy: `+30`
  - Upstream failed earlier than downstream: `+25`
  - Shared by multiple failing downstream services: `+20`
  - Required dependency (`is_required = 1`): `+15`
  - Matching historical failure category on upstream: `+10`
  Displayed strictly as a correlation score (never causation).

## 4. Incremental Vector Indexing & Evidence Citation Validation
- **Content Hashing**: `documents.content_hash` (`SHA-256`) avoids duplicate documents and skips unnecessary embedding regeneration on non-content edits.
- **Server-Side Citation Gate**: Every claim returned by Gemini must cite a key from the server-built `evidenceRegistry` (`[M#]`, `[A#]`, `[S#]`, `[D#]`, `[I#]`). Fabricated keys trigger one corrective retry, followed by deterministic stripping and `limitations` disclosure if still invalid.
