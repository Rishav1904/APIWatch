-- APIWatch MySQL 8 Normalized Schema (UTC DATETIME(3))
-- Engine: InnoDB, Charset: utf8mb4

SET NAMES utf8mb4;
SET TIME_ZONE = '+00:00';

CREATE TABLE IF NOT EXISTS schema_migrations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  version VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_schema_migrations_version (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 1. Users & Auth
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  avatar_url VARCHAR(500) NULL,
  job_title VARCHAR(120) NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  family_id CHAR(36) NOT NULL,
  device_info VARCHAR(255) NULL,
  ip_address VARCHAR(64) NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  replaced_by_token_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_refresh_tokens_hash (token_hash),
  KEY idx_refresh_tokens_user_family (user_id, family_id),
  KEY idx_refresh_tokens_expires (expires_at),
  CONSTRAINT fk_refresh_tokens_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_password_reset_hash (token_hash),
  KEY idx_password_reset_user (user_id),
  CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Workspaces & RBAC
CREATE TABLE IF NOT EXISTS workspaces (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(140) NOT NULL,
  description VARCHAR(500) NULL,
  owner_id BIGINT UNSIGNED NULL,
  max_endpoints INT UNSIGNED NOT NULL DEFAULT 100,
  retention_days INT UNSIGNED NOT NULL DEFAULT 30,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_workspaces_slug (slug),
  KEY idx_workspaces_owner (owner_id),
  CONSTRAINT fk_workspaces_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workspace_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role ENUM('ADMIN', 'DEVELOPER', 'VIEWER') NOT NULL DEFAULT 'DEVELOPER',
  joined_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_workspace_members (workspace_id, user_id),
  KEY idx_workspace_members_user (user_id),
  CONSTRAINT fk_workspace_members_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_workspace_members_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workspace_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(255) NOT NULL,
  role ENUM('ADMIN', 'DEVELOPER', 'VIEWER') NOT NULL DEFAULT 'DEVELOPER',
  token_hash CHAR(64) NOT NULL,
  invited_by BIGINT UNSIGNED NULL,
  status ENUM('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED') NOT NULL DEFAULT 'PENDING',
  expires_at DATETIME(3) NOT NULL,
  accepted_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_workspace_invitations_token (token_hash),
  KEY idx_workspace_invitations_ws_email (workspace_id, email, status),
  CONSTRAINT fk_workspace_invitations_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_workspace_invitations_by FOREIGN KEY (invited_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Endpoints & Monitoring
CREATE TABLE IF NOT EXISTS endpoints (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(1000) NULL,
  service_name VARCHAR(120) NULL,
  url VARCHAR(1000) NOT NULL,
  method ENUM('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD') NOT NULL DEFAULT 'GET',
  query_params_json JSON NULL,
  request_body MEDIUMTEXT NULL,
  auth_type ENUM('NONE', 'API_KEY', 'BEARER', 'BASIC') NOT NULL DEFAULT 'NONE',
  auth_config_encrypted TEXT NULL,
  expected_status_codes_json JSON NOT NULL,
  interval_seconds INT UNSIGNED NOT NULL DEFAULT 60,
  timeout_ms INT UNSIGNED NOT NULL DEFAULT 5000,
  retry_count TINYINT UNSIGNED NOT NULL DEFAULT 1,
  failure_threshold TINYINT UNSIGNED NOT NULL DEFAULT 2,
  recovery_threshold TINYINT UNSIGNED NOT NULL DEFAULT 2,
  max_latency_ms INT UNSIGNED NOT NULL DEFAULT 1500,
  environment ENUM('PRODUCTION', 'STAGING', 'DEVELOPMENT', 'DEMO') NOT NULL DEFAULT 'PRODUCTION',
  tags_json JSON NULL,
  allow_mutating_schedule TINYINT(1) NOT NULL DEFAULT 0,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  health_status ENUM('HEALTHY', 'DEGRADED', 'DOWN', 'UNKNOWN', 'PAUSED') NOT NULL DEFAULT 'UNKNOWN',
  is_unstable TINYINT(1) NOT NULL DEFAULT 0,
  flapping_until DATETIME(3) NULL,
  consecutive_failures INT UNSIGNED NOT NULL DEFAULT 0,
  consecutive_successes INT UNSIGNED NOT NULL DEFAULT 0,
  last_checked_at DATETIME(3) NULL,
  next_check_at DATETIME(3) NULL,
  last_status_code INT NULL,
  last_latency_ms INT NULL,
  last_error_category VARCHAR(64) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_endpoints_ws_enabled_next (workspace_id, enabled, next_check_at),
  KEY idx_endpoints_scheduler (enabled, next_check_at),
  KEY idx_endpoints_ws_health (workspace_id, health_status),
  CONSTRAINT fk_endpoints_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_endpoints_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS endpoint_headers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  header_key VARCHAR(128) NOT NULL,
  header_value VARCHAR(1000) NULL,
  is_secret TINYINT(1) NOT NULL DEFAULT 0,
  encrypted_value TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_endpoint_headers_ep (endpoint_id),
  CONSTRAINT fk_endpoint_headers_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS monitoring_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  status ENUM('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'QUEUED',
  locked_by VARCHAR(128) NULL,
  locked_at DATETIME(3) NULL,
  scheduled_for DATETIME(3) NOT NULL,
  started_at DATETIME(3) NULL,
  finished_at DATETIME(3) NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  error_message VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_monitoring_jobs_ep_status (endpoint_id, status),
  KEY idx_monitoring_jobs_ws_created (workspace_id, created_at),
  CONSTRAINT fk_monitoring_jobs_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_monitoring_jobs_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS monitoring_results (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  job_id BIGINT UNSIGNED NULL,
  status_code INT NULL,
  response_time_ms INT UNSIGNED NOT NULL,
  response_size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  is_success TINYINT(1) NOT NULL,
  is_degraded TINYINT(1) NOT NULL DEFAULT 0,
  error_category VARCHAR(64) NULL,
  error_message VARCHAR(500) NULL,
  retry_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  is_seeded TINYINT(1) NOT NULL DEFAULT 0,
  is_manual TINYINT(1) NOT NULL DEFAULT 0,
  is_anomaly_outlier TINYINT(1) NOT NULL DEFAULT 0,
  checked_at DATETIME(3) NOT NULL,
  processed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_results_ws_checked (workspace_id, checked_at),
  KEY idx_results_ep_checked (endpoint_id, checked_at),
  KEY idx_results_ws_ep_checked (workspace_id, endpoint_id, checked_at),
  KEY idx_results_seeded (is_seeded, checked_at),
  KEY idx_results_unprocessed (processed_at, is_manual, is_seeded, checked_at),
  CONSTRAINT fk_results_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_results_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE,
  CONSTRAINT fk_results_job FOREIGN KEY (job_id) REFERENCES monitoring_jobs (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS processed_monitoring_results (
  monitoring_result_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  outcome VARCHAR(64) NOT NULL,
  processed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (monitoring_result_id),
  KEY idx_pmr_ws_ep (workspace_id, endpoint_id, processed_at),
  CONSTRAINT fk_pmr_result FOREIGN KEY (monitoring_result_id) REFERENCES monitoring_results (id) ON DELETE CASCADE,
  CONSTRAINT fk_pmr_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_pmr_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Incident Management & Deduplication
CREATE TABLE IF NOT EXISTS incidents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  parent_incident_id BIGINT UNSIGNED NULL,
  fingerprint CHAR(64) NOT NULL,
  active_fingerprint VARCHAR(64) GENERATED ALWAYS AS (CASE WHEN status <> 'RESOLVED' THEN fingerprint ELSE NULL END) STORED,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  failure_category VARCHAR(64) NOT NULL,
  error_signature VARCHAR(255) NOT NULL,
  last_failure_message VARCHAR(500) NULL,
  severity ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'MEDIUM',
  status ENUM('OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
  assigned_to BIGINT UNSIGNED NULL,
  first_detected_at DATETIME(3) NOT NULL,
  last_detected_at DATETIME(3) NOT NULL,
  acknowledged_at DATETIME(3) NULL,
  investigating_at DATETIME(3) NULL,
  resolved_at DATETIME(3) NULL,
  duration_seconds INT UNSIGNED NULL,
  failure_count INT UNSIGNED NOT NULL DEFAULT 1,
  consecutive_failures INT UNSIGNED NOT NULL DEFAULT 1,
  consecutive_successes INT UNSIGNED NOT NULL DEFAULT 0,
  is_flapping TINYINT(1) NOT NULL DEFAULT 0,
  root_cause TEXT NULL,
  root_cause_verified TINYINT(1) NOT NULL DEFAULT 0,
  resolution_notes TEXT NULL,
  is_reopened TINYINT(1) NOT NULL DEFAULT 0,
  is_seeded TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_active_incident_fingerprint (workspace_id, endpoint_id, active_fingerprint),
  KEY idx_incidents_ws_status (workspace_id, status, last_detected_at),
  KEY idx_incidents_ep_status (endpoint_id, status),
  KEY idx_incidents_parent (parent_incident_id),
  KEY idx_incidents_fingerprint (fingerprint),
  CONSTRAINT fk_incidents_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_incidents_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE,
  CONSTRAINT fk_incidents_parent FOREIGN KEY (parent_incident_id) REFERENCES incidents (id) ON DELETE SET NULL,
  CONSTRAINT fk_incidents_assigned FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS incident_monitoring_results (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  incident_id BIGINT UNSIGNED NOT NULL,
  monitoring_result_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_imr_result (monitoring_result_id),
  KEY idx_imr_incident (incident_id),
  CONSTRAINT fk_imr_incident FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_imr_result FOREIGN KEY (monitoring_result_id) REFERENCES monitoring_results (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS incident_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  incident_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NULL,
  event_type VARCHAR(64) NOT NULL,
  from_status VARCHAR(32) NULL,
  to_status VARCHAR(32) NULL,
  message VARCHAR(500) NOT NULL,
  metadata_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_incident_events_inc (incident_id, created_at),
  KEY idx_incident_events_ws (workspace_id, created_at),
  CONSTRAINT fk_incident_events_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_events_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_events_actor FOREIGN KEY (actor_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS incident_comments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  incident_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  comment TEXT NOT NULL,
  is_investigation_note TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_incident_comments_inc (incident_id, created_at),
  CONSTRAINT fk_incident_comments_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_comments_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_comments_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS incident_resolutions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  incident_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  resolved_by BIGINT UNSIGNED NULL,
  resolution_type ENUM('MANUAL', 'AUTO_RECOVERY') NOT NULL DEFAULT 'AUTO_RECOVERY',
  root_cause TEXT NULL,
  resolution_steps TEXT NULL,
  investigation_summary TEXT NULL,
  recovery_verification VARCHAR(500) NULL,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  verified_by BIGINT UNSIGNED NULL,
  verified_at DATETIME(3) NULL,
  indexing_status ENUM('PENDING', 'PROCESSING', 'INDEXED', 'FAILED', 'STALE') NOT NULL DEFAULT 'PENDING',
  content_hash CHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_incident_resolutions_inc (incident_id),
  KEY idx_incident_resolutions_ws_verified (workspace_id, is_verified, indexing_status),
  CONSTRAINT fk_incident_resolutions_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_resolutions_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_resolutions_by FOREIGN KEY (resolved_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_incident_resolutions_verifier FOREIGN KEY (verified_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Knowledge Base & Vector Indexing Outbox
CREATE TABLE IF NOT EXISTS documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  doc_type ENUM('RUNBOOK', 'TECHNICAL_DOC', 'INCIDENT_KNOWLEDGE') NOT NULL DEFAULT 'RUNBOOK',
  source_format ENUM('PDF', 'TXT', 'MARKDOWN', 'MANUAL') NOT NULL DEFAULT 'MANUAL',
  file_name VARCHAR(255) NULL,
  content MEDIUMTEXT NOT NULL,
  content_hash CHAR(64) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  indexing_status ENUM('PENDING', 'PROCESSING', 'INDEXED', 'FAILED', 'STALE') NOT NULL DEFAULT 'PENDING',
  indexing_error VARCHAR(500) NULL,
  chunk_count INT UNSIGNED NOT NULL DEFAULT 0,
  last_indexed_at DATETIME(3) NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_documents_ws_type_status (workspace_id, doc_type, indexing_status),
  KEY idx_documents_ws_hash (workspace_id, content_hash),
  CONSTRAINT fk_documents_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_documents_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_documents_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS document_chunks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  document_id BIGINT UNSIGNED NULL,
  incident_id BIGINT UNSIGNED NULL,
  chunk_index INT UNSIGNED NOT NULL,
  vector_id VARCHAR(128) NOT NULL,
  collection_name VARCHAR(128) NOT NULL,
  content TEXT NOT NULL,
  content_hash CHAR(64) NOT NULL,
  page_number INT UNSIGNED NULL,
  embedding_model VARCHAR(128) NULL,
  document_version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_document_chunks_vector (collection_name, vector_id),
  KEY idx_document_chunks_doc (document_id),
  KEY idx_document_chunks_inc (incident_id),
  KEY idx_document_chunks_ws (workspace_id),
  CONSTRAINT fk_document_chunks_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_document_chunks_doc FOREIGN KEY (document_id) REFERENCES documents (id) ON DELETE CASCADE,
  CONSTRAINT fk_document_chunks_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS indexing_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  target_type ENUM('DOCUMENT', 'INCIDENT_RESOLUTION') NOT NULL,
  target_id BIGINT UNSIGNED NOT NULL,
  action ENUM('UPSERT', 'DELETE') NOT NULL DEFAULT 'UPSERT',
  status ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts INT UNSIGNED NOT NULL DEFAULT 5,
  next_retry_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_error VARCHAR(500) NULL,
  content_hash CHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_indexing_jobs_status_retry (status, next_retry_at),
  KEY idx_indexing_jobs_ws_target (workspace_id, target_type, target_id),
  CONSTRAINT fk_indexing_jobs_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Latency Anomaly Detection
CREATE TABLE IF NOT EXISTS endpoint_baselines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  sample_count INT UNSIGNED NOT NULL DEFAULT 0,
  mean_ms DOUBLE NOT NULL DEFAULT 0,
  std_dev_ms DOUBLE NOT NULL DEFAULT 0,
  ewma_ms DOUBLE NOT NULL DEFAULT 0,
  min_ms INT UNSIGNED NOT NULL DEFAULT 0,
  max_ms INT UNSIGNED NOT NULL DEFAULT 0,
  hourly_baselines_json JSON NULL,
  last_sample_id BIGINT UNSIGNED NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_endpoint_baselines_ep (endpoint_id),
  KEY idx_endpoint_baselines_ws (workspace_id),
  CONSTRAINT fk_endpoint_baselines_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_endpoint_baselines_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS anomaly_configurations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  window_size INT UNSIGNED NOT NULL DEFAULT 50,
  min_samples INT UNSIGNED NOT NULL DEFAULT 30,
  z_warning DOUBLE NOT NULL DEFAULT 2.0,
  z_high DOUBLE NOT NULL DEFAULT 3.0,
  z_critical DOUBLE NOT NULL DEFAULT 5.0,
  ewma_alpha DOUBLE NOT NULL DEFAULT 0.2,
  ewma_pct_threshold DOUBLE NOT NULL DEFAULT 50.0,
  ewma_abs_threshold_ms INT UNSIGNED NOT NULL DEFAULT 100,
  consecutive_required INT UNSIGNED NOT NULL DEFAULT 2,
  recovery_consecutive INT UNSIGNED NOT NULL DEFAULT 3,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_anomaly_config_ep (endpoint_id),
  KEY idx_anomaly_config_ws (workspace_id),
  CONSTRAINT fk_anomaly_config_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_anomaly_config_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS anomaly_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  monitoring_result_id BIGINT UNSIGNED NULL,
  detection_method ENUM('Z_SCORE', 'EWMA', 'COMBINED') NOT NULL,
  severity ENUM('WARNING', 'HIGH', 'CRITICAL') NOT NULL,
  status ENUM('ACTIVE', 'RESOLVED') NOT NULL DEFAULT 'ACTIVE',
  observed_latency_ms DOUBLE NOT NULL,
  expected_latency_ms DOUBLE NOT NULL,
  std_dev_ms DOUBLE NOT NULL,
  ewma_ms DOUBLE NOT NULL,
  z_score DOUBLE NOT NULL,
  deviation_pct DOUBLE NOT NULL,
  baseline_sample_count INT UNSIGNED NOT NULL,
  consecutive_count INT UNSIGNED NOT NULL DEFAULT 1,
  consecutive_normal_count INT UNSIGNED NOT NULL DEFAULT 0,
  detected_at DATETIME(3) NOT NULL,
  resolved_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_anomaly_events_ws_status (workspace_id, status, detected_at),
  KEY idx_anomaly_events_ep_status (endpoint_id, status, detected_at),
  CONSTRAINT fk_anomaly_events_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_anomaly_events_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE,
  CONSTRAINT fk_anomaly_events_res FOREIGN KEY (monitoring_result_id) REFERENCES monitoring_results (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Service Dependency Graph & Failure Correlation
CREATE TABLE IF NOT EXISTS services (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  environment ENUM('PRODUCTION', 'STAGING', 'DEVELOPMENT', 'DEMO') NOT NULL DEFAULT 'PRODUCTION',
  endpoint_id BIGINT UNSIGNED NULL,
  service_type ENUM('INTERNAL', 'AUTH', 'PAYMENT', 'DATABASE', 'EXTERNAL') NOT NULL DEFAULT 'INTERNAL',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_services_ws_name_env (workspace_id, name, environment),
  KEY idx_services_endpoint (endpoint_id),
  CONSTRAINT fk_services_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_services_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Direction: source_service_id -> target_service_id means source depends on target
CREATE TABLE IF NOT EXISTS service_dependencies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  source_service_id BIGINT UNSIGNED NOT NULL,
  target_service_id BIGINT UNSIGNED NOT NULL,
  dependency_type ENUM('AUTH', 'PAYMENT', 'DATABASE', 'EXTERNAL_API', 'INTERNAL') NOT NULL DEFAULT 'INTERNAL',
  is_required TINYINT(1) NOT NULL DEFAULT 1,
  importance ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'HIGH',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_service_dep_edge (workspace_id, source_service_id, target_service_id),
  KEY idx_service_dep_source (source_service_id),
  KEY idx_service_dep_target (target_service_id),
  CONSTRAINT fk_service_dep_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_service_dep_src FOREIGN KEY (source_service_id) REFERENCES services (id) ON DELETE CASCADE,
  CONSTRAINT fk_service_dep_tgt FOREIGN KEY (target_service_id) REFERENCES services (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS dependency_analysis (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  incident_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  suspected_upstream_service_id BIGINT UNSIGNED NULL,
  suspected_upstream_endpoint_id BIGINT UNSIGNED NULL,
  correlation_score DOUBLE NOT NULL DEFAULT 0,
  score_breakdown_json JSON NULL,
  blast_radius_json JSON NULL,
  analyzed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_dep_analysis_inc_svc (incident_id, suspected_upstream_service_id),
  KEY idx_dep_analysis_inc (incident_id),
  KEY idx_dep_analysis_ws (workspace_id, analyzed_at),
  CONSTRAINT fk_dep_analysis_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_dep_analysis_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_dep_analysis_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE,
  CONSTRAINT fk_dep_analysis_svc FOREIGN KEY (suspected_upstream_service_id) REFERENCES services (id) ON DELETE SET NULL,
  CONSTRAINT fk_dep_analysis_up_ep FOREIGN KEY (suspected_upstream_endpoint_id) REFERENCES endpoints (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS incident_correlations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  parent_incident_id BIGINT UNSIGNED NOT NULL,
  child_incident_id BIGINT UNSIGNED NOT NULL,
  shared_service_id BIGINT UNSIGNED NULL,
  correlation_score DOUBLE NOT NULL DEFAULT 0,
  reason VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_incident_corr_pair (parent_incident_id, child_incident_id),
  KEY idx_incident_corr_ws (workspace_id),
  CONSTRAINT fk_incident_corr_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_corr_parent FOREIGN KEY (parent_incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_corr_child FOREIGN KEY (child_incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_incident_corr_svc FOREIGN KEY (shared_service_id) REFERENCES services (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. AI Diagnosis, Evidence Citations & Assistant
CREATE TABLE IF NOT EXISTS ai_diagnoses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  incident_id BIGINT UNSIGNED NOT NULL,
  endpoint_id BIGINT UNSIGNED NOT NULL,
  requested_by BIGINT UNSIGNED NULL,
  mode ENUM('GEMINI_RAG', 'RULE_BASED_FALLBACK') NOT NULL,
  model_name VARCHAR(128) NOT NULL,
  prompt_version VARCHAR(32) NOT NULL DEFAULT 'v2.0',
  evidence_hash CHAR(64) NULL,
  summary TEXT NOT NULL,
  result_json JSON NOT NULL,
  confidence_label ENUM('low', 'medium', 'high') NOT NULL DEFAULT 'low',
  generation_duration_ms INT UNSIGNED NOT NULL DEFAULT 0,
  is_verified_root_cause TINYINT(1) NOT NULL DEFAULT 0,
  verified_by BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_ai_diagnoses_inc (incident_id, created_at),
  KEY idx_ai_diagnoses_ws (workspace_id, created_at),
  KEY idx_ai_diagnoses_cache (workspace_id, incident_id, evidence_hash),
  CONSTRAINT fk_ai_diagnoses_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_diagnoses_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_diagnoses_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_diagnoses_user FOREIGN KEY (requested_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_ai_diagnoses_verifier FOREIGN KEY (verified_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS diagnosis_evidence (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  diagnosis_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  citation_key VARCHAR(16) NOT NULL,
  evidence_type ENUM('MONITORING_RESULT', 'DOCUMENT', 'RUNBOOK', 'HISTORICAL_INCIDENT', 'ANOMALY', 'DEPENDENCY') NOT NULL,
  source_id BIGINT UNSIGNED NULL,
  chunk_id BIGINT UNSIGNED NULL,
  title VARCHAR(255) NOT NULL,
  excerpt TEXT NOT NULL,
  metadata_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_diagnosis_evidence_key (diagnosis_id, citation_key),
  KEY idx_diagnosis_evidence_ws (workspace_id),
  CONSTRAINT fk_diagnosis_evidence_diag FOREIGN KEY (diagnosis_id) REFERENCES ai_diagnoses (id) ON DELETE CASCADE,
  CONSTRAINT fk_diagnosis_evidence_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS diagnosis_feedback (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  diagnosis_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  rating ENUM('HELPFUL', 'INCORRECT') NOT NULL,
  comment TEXT NULL,
  actual_root_cause TEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_diagnosis_feedback_diag (diagnosis_id),
  CONSTRAINT fk_diagnosis_feedback_diag FOREIGN KEY (diagnosis_id) REFERENCES ai_diagnoses (id) ON DELETE CASCADE,
  CONSTRAINT fk_diagnosis_feedback_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_diagnosis_feedback_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS diagnosis_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  diagnosis_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  version_number INT UNSIGNED NOT NULL DEFAULT 1,
  prompt_version VARCHAR(32) NOT NULL,
  model_name VARCHAR(128) NOT NULL,
  evidence_snapshot_json JSON NOT NULL,
  retrieved_refs_json JSON NOT NULL,
  result_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_diagnosis_versions_diag (diagnosis_id),
  CONSTRAINT fk_diagnosis_versions_diag FOREIGN KEY (diagnosis_id) REFERENCES ai_diagnoses (id) ON DELETE CASCADE,
  CONSTRAINT fk_diagnosis_versions_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_conversations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  endpoint_id BIGINT UNSIGNED NULL,
  incident_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_ai_conversations_ws_user (workspace_id, user_id, updated_at),
  CONSTRAINT fk_ai_conversations_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_conversations_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_conversations_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE SET NULL,
  CONSTRAINT fk_ai_conversations_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id BIGINT UNSIGNED NOT NULL,
  workspace_id BIGINT UNSIGNED NOT NULL,
  role ENUM('USER', 'ASSISTANT', 'SYSTEM') NOT NULL,
  content MEDIUMTEXT NOT NULL,
  references_json JSON NULL,
  structured_data_json JSON NULL,
  model_name VARCHAR(128) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_ai_messages_conv (conversation_id, created_at),
  CONSTRAINT fk_ai_messages_conv FOREIGN KEY (conversation_id) REFERENCES ai_conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_messages_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Notifications, Audit Logs & API Tester History
CREATE TABLE IF NOT EXISTS notification_settings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  endpoint_id BIGINT UNSIGNED NULL,
  email_enabled TINYINT(1) NOT NULL DEFAULT 1,
  in_app_enabled TINYINT(1) NOT NULL DEFAULT 1,
  on_down TINYINT(1) NOT NULL DEFAULT 1,
  on_degraded TINYINT(1) NOT NULL DEFAULT 1,
  on_recovery TINYINT(1) NOT NULL DEFAULT 1,
  on_incident_created TINYINT(1) NOT NULL DEFAULT 1,
  on_critical_incident TINYINT(1) NOT NULL DEFAULT 1,
  on_incident_assigned TINYINT(1) NOT NULL DEFAULT 1,
  on_incident_resolved TINYINT(1) NOT NULL DEFAULT 1,
  min_severity ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'LOW',
  cooldown_minutes INT UNSIGNED NOT NULL DEFAULT 5,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_notification_settings_ws_user (workspace_id, user_id, endpoint_id),
  CONSTRAINT fk_notification_settings_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_settings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_settings_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  endpoint_id BIGINT UNSIGNED NULL,
  incident_id BIGINT UNSIGNED NULL,
  event_type VARCHAR(64) NOT NULL,
  severity ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'MEDIUM',
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  metadata_json JSON NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  read_at DATETIME(3) NULL,
  email_sent TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_notifications_ws_user_read (workspace_id, user_id, is_read, created_at),
  KEY idx_notifications_ep_event (endpoint_id, event_type, created_at),
  CONSTRAINT fk_notifications_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_ep FOREIGN KEY (endpoint_id) REFERENCES endpoints (id) ON DELETE SET NULL,
  CONSTRAINT fk_notifications_inc FOREIGN KEY (incident_id) REFERENCES incidents (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(120) NOT NULL,
  resource_type VARCHAR(64) NOT NULL,
  resource_id VARCHAR(64) NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  details_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_audit_logs_ws_created (workspace_id, created_at),
  KEY idx_audit_logs_user (user_id, created_at),
  CONSTRAINT fk_audit_logs_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_audit_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS api_test_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  method ENUM('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD') NOT NULL,
  url VARCHAR(1000) NOT NULL,
  headers_json JSON NULL,
  query_params_json JSON NULL,
  body MEDIUMTEXT NULL,
  auth_type ENUM('NONE', 'API_KEY', 'BEARER', 'BASIC') NOT NULL DEFAULT 'NONE',
  status_code INT NULL,
  response_time_ms INT UNSIGNED NULL,
  response_size_bytes INT UNSIGNED NULL,
  error_message VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_api_test_history_ws_user (workspace_id, user_id, created_at),
  CONSTRAINT fk_api_test_history_ws FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_api_test_history_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
