# APIWatch Architecture

## Design Philosophy

APIWatch follows a modular, layered monolith architecture designed for clarity, transactional safety, and operational reliability without unnecessary microservice overhead:

- **Controllers (`server/src/controllers/`)**: Parse validated inputs, invoke services, and serialize HTTP responses.
- **Services (`server/src/services/` & `server/src/ai/`)**: Hold domain logic (incident deduplication, anomaly statistics, dependency correlation, RAG orchestration, notifications).
- **Repositories (`server/src/repositories/`)**: Encapsulate parameterized MySQL queries and row transformations.
- **Scheduler (`server/src/scheduler/`)**: Executes periodic probes using a bounded concurrency pool and DB job locking.
- **Outbox Worker (`server/src/jobs/`)**: Asynchronous vector synchronization worker decoupling ChromaDB/Gemini latency from core monitoring and incident transactions.

## Request & Telemetry Flows

```mermaid
sequenceDiagram
  participant S as Scheduler
  participant P as SSRF-Guarded Probe
  participant DB as MySQL 8
  participant INC as Incident Engine
  participant ANOM as Anomaly Engine
  participant IO as Socket.IO Room

  S->>DB: Claim job lock in monitoring_jobs & update next_check_at
  S->>P: Execute HTTP probe with retries & timeout
  P-->>S: Status code, measured latency, error category
  S->>DB: Insert monitoring_results row
  S->>INC: processMonitoringResultForIncident()
  INC->>DB: Transaction FOR UPDATE + active_fingerprint upsert
  INC-->>IO: Emit incident:created / updated / resolved
  S->>ANOM: processLatencyAnomaly()
  ANOM->>DB: Evaluate Rolling Z-Score & EWMA vs endpoint_baselines
  ANOM-->>IO: Emit anomaly:detected / resolved
  S-->>IO: Emit monitor:result
```

## Real-Time Workspace Isolation (Socket.IO)

Clients connect with their short-lived JWT access token (`socket.handshake.auth.token`). Upon `workspace:join`, the server queries `workspace_members` in MySQL before joining `workspace:{id}` and leaves any previously joined workspace rooms, guaranteeing cross-tenant real-time isolation.
