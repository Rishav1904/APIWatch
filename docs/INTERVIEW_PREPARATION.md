# Technical Interview Preparation Guide

This guide explains the architectural decisions and trade-offs directly implemented in APIWatch.

1. **Why was APIWatch built & how does it differ from Postman/traditional uptime tools?**
   Traditional uptime checkers only ping URLs and send generic "down" emails; Postman tests requests manually. APIWatch unifies continuous scheduled monitoring, statistical latency drift detection, dependency blast-radius correlation, and a citation-grounded RAG engine that retrieves your team's runbooks and past verified fixes during an active outage.

2. **Why MySQL 8 over MongoDB or SQLite?**
   Incident deduplication, RBAC membership checks, financial-style audit trails, and transactional outbox indexing (`indexing_jobs`) require ACID transactions, `SELECT ... FOR UPDATE` row locks, foreign key integrity, and stored generated unique constraints (`active_fingerprint`). SQLite cannot handle concurrent multi-worker row locks cleanly, and MongoDB lacks relational joins and normalized foreign keys for multi-tenant analytics.

3. **Why ChromaDB + LangChain.js?**
   ChromaDB provides lightweight, self-hosted persistent vector collections with native metadata filtering (`where: { workspaceId }`), ideal for isolating tenant runbooks and resolved incident chunks. LangChain.js (`@langchain/google-genai`, `@langchain/textsplitters`) standardizes document chunking, embedding generation, and structured prompt templates.

4. **How does the RAG pipeline work and reduce hallucinations?**
   Instead of sending raw user questions to Gemini, the backend builds a bounded **Evidence Registry** (`[M#]`, `[A#]`, `[S#]`, `[D#]`, `[I#]`) from MySQL telemetry and ChromaDB similarity search. Gemini must output strict JSON validated by **Zod** and cite exact registry keys. `validateAndSanitizeCitations()` verifies every citation key server-side, retries once if Gemini fabricates a key, strips unverified claims, and falls back to deterministic rule-based guidance if Gemini is unavailable.

5. **How is scheduled monitoring implemented without timer leaks?**
   Rather than spawning a `setInterval` per endpoint, a single centralized scheduler polls due endpoints (`next_check_at <= UTC_TIMESTAMP(3)`), acquires exclusive `monitoring_jobs` locks in MySQL, enforces a bounded concurrency pool (`MAX_CONCURRENT_MONITORS`), recovers stale locks on restart, and drains in-flight checks on `SIGTERM`.

6. **How are duplicate incidents prevented under concurrency?**
   Each failed check computes a normalized SHA-256 fingerprint. Inside a MySQL transaction (`FOR UPDATE`), `incidents.active_fingerprint` (a stored generated column that is `NULL` when `status = 'RESOLVED'`) enforces `UNIQUE(workspace_id, endpoint_id, active_fingerprint)`. Simultaneous workers colliding on insert catch `ER_DUP_ENTRY` and atomically increment `failure_count` on the existing active incident. `incident_monitoring_results.monitoring_result_id` is also `UNIQUE` to guarantee idempotent processing.

7. **How does Socket.IO deliver real-time workspace-isolated updates?**
   Clients authenticate the WebSocket handshake with their JWT access token. When joining a workspace (`workspace:join`), the server verifies `workspace_members` in MySQL and isolates emissions to `io.to("workspace:" + workspaceId)`.

8. **How is P95 latency calculated?**
   Using the deterministic nearest-rank percentile formula on sorted measured latencies: $\text{index} = \lceil 0.95 \times N \rceil - 1$.

9. **How does authentication & refresh token rotation work?**
   Passwords are hashed with `bcrypt`. Logins issue a 15-minute JWT access token in memory plus a 7-day opaque refresh token in an `httpOnly` cookie stored as a SHA-256 hash in MySQL `refresh_tokens`. Refreshing rotates the token inside a transaction; if a revoked token is replayed, the entire `family_id` is immediately revoked.

10. **How are SSRF risks mitigated?**
    `ssrfGuard.js` restricts protocols to HTTP/HTTPS, blocks embedded credentials and unsafe ports, disables HTTP redirects (`redirect: "manual"`), resolves DNS prior to dialing, blocks private/loopback/link-local/metadata IPv4 and IPv6 ranges (including `::ffff:` mapped addresses), and fails closed if DNS fails. Only the isolated `DEMO_API_URL` `/api/*` paths are permitted when `DEMO_MODE=true`.

11. **How can APIWatch scale horizontally?**
    Because job locks (`monitoring_jobs`), rate/incident state (`active_fingerprint`), and vector sync (`indexing_jobs`) live in MySQL + ChromaDB rather than process memory, multiple stateless Express/scheduler instances can run behind a load balancer (adding Redis adapter for Socket.IO multi-node fanout and partitioning `monitoring_results` by month).
