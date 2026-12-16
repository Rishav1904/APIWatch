-- Migration 002: MySQL 8.4-Compatible Idempotent Schema Hardening
-- Uses INFORMATION_SCHEMA checks + dynamic PREPARE/EXECUTE (no MariaDB-only IF NOT EXISTS on ALTER)

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'monitoring_results' AND COLUMN_NAME = 'is_manual'
    ),
    'SELECT 1',
    'ALTER TABLE monitoring_results ADD COLUMN is_manual TINYINT(1) NOT NULL DEFAULT 0 AFTER is_seeded'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'monitoring_results' AND COLUMN_NAME = 'is_anomaly_outlier'
    ),
    'SELECT 1',
    'ALTER TABLE monitoring_results ADD COLUMN is_anomaly_outlier TINYINT(1) NOT NULL DEFAULT 0 AFTER is_manual'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'monitoring_results' AND COLUMN_NAME = 'processed_at'
    ),
    'SELECT 1',
    'ALTER TABLE monitoring_results ADD COLUMN processed_at DATETIME(3) NULL AFTER checked_at'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'monitoring_results' AND INDEX_NAME = 'idx_results_unprocessed'
    ),
    'SELECT 1',
    'ALTER TABLE monitoring_results ADD INDEX idx_results_unprocessed (processed_at, is_manual, is_seeded, checked_at)'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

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

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_diagnoses' AND COLUMN_NAME = 'evidence_hash'
    ),
    'SELECT 1',
    'ALTER TABLE ai_diagnoses ADD COLUMN evidence_hash CHAR(64) NULL AFTER prompt_version'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ai_diagnoses' AND INDEX_NAME = 'idx_ai_diagnoses_cache'
    ),
    'SELECT 1',
    'ALTER TABLE ai_diagnoses ADD INDEX idx_ai_diagnoses_cache (workspace_id, incident_id, evidence_hash)'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Deduplicate dependency_analysis rows before adding unique key
DELETE da1 FROM dependency_analysis da1
INNER JOIN dependency_analysis da2
  ON da1.incident_id = da2.incident_id
  AND da1.suspected_upstream_service_id = da2.suspected_upstream_service_id
  AND da1.id < da2.id;

SET @sql = (
  SELECT IF(
    EXISTS(
      SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dependency_analysis' AND INDEX_NAME = 'uq_dep_analysis_inc_svc'
    ),
    'SELECT 1',
    'ALTER TABLE dependency_analysis ADD UNIQUE KEY uq_dep_analysis_inc_svc (incident_id, suspected_upstream_service_id)'
  )
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
