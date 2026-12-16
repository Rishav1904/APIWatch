# Database Design (MySQL 8)

APIWatch uses MySQL 8 (`InnoDB`, `utf8mb4_unicode_ci`, UTC `DATETIME(3)` timestamps) with connection pooling via `mysql2/promise`.

## Core Entity-Relationship Diagram

```mermaid
erDiagram
  users ||--o{ workspace_members : belongs
  workspaces ||--o{ workspace_members : has
  workspaces ||--o{ endpoints : owns
  endpoints ||--o{ endpoint_headers : configures
  endpoints ||--o{ monitoring_results : records
  endpoints ||--o{ incidents : triggers
  incidents ||--o{ incident_events : logs
  incidents ||--o| incident_resolutions : documents
  incidents ||--o{ ai_diagnoses : generates
  ai_diagnoses ||--o{ diagnosis_evidence : cites
  endpoints ||--o| endpoint_baselines : tracks
  endpoints ||--o{ anomaly_events : detects
  workspaces ||--o{ services : models
  services ||--o{ service_dependencies : links
  workspaces ||--o{ documents : stores
  documents ||--o{ document_chunks : embeds
```

## Key Concurrency & Performance Mechanisms

1. **Database-Level Active Incident Uniqueness**:
   `incidents.active_fingerprint` is a MySQL stored generated column:
   ```sql
   active_fingerprint VARCHAR(64) GENERATED ALWAYS AS (
     CASE WHEN status <> 'RESOLVED' THEN fingerprint ELSE NULL END
   ) STORED
   ```
   Combined with `UNIQUE KEY uq_active_incident_fingerprint (workspace_id, endpoint_id, active_fingerprint)`, MySQL allows unlimited historical `RESOLVED` incidents with the same fingerprint while guaranteeing at most **one** active incident per `(workspace_id, endpoint_id, fingerprint)`.
2. **Idempotent Result Processing**:
   `incident_monitoring_results.monitoring_result_id` carries a `UNIQUE` key so a monitoring check can never increment an incident's `failure_count` twice.
3. **Composite Telemetry Indexes**:
   `monitoring_results` is indexed on `(workspace_id, checked_at)`, `(endpoint_id, checked_at)`, `(workspace_id, endpoint_id, checked_at)`, and `(is_seeded, checked_at)`.
4. **Seed vs Live Separation**:
   All seeded telemetry and historical incidents carry `is_seeded = 1`. Statistical latency anomaly baselines explicitly filter `is_seeded = 0`.
