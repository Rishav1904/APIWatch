-- APIWatch Development Seed Data (SQL Reference)
-- Demo Password for all seeded users: Password123!
-- Note: seed.js runs idempotently and populates full demo data + indexing jobs.

SET NAMES utf8mb4;
SET TIME_ZONE = '+00:00';

INSERT IGNORE INTO users (id, name, email, password_hash, job_title, timezone) VALUES
  (1, 'Aarav Sharma', 'admin@apiwatch.dev', '$2b$10$Ao3yoMFFlKTwXHIEgobYB.FrZoKU6hefuKmYl3RRtP6C6TOJmwiMW', 'Staff SRE & Workspace Admin', 'UTC'),
  (2, 'Maya Lin', 'dev@apiwatch.dev', '$2b$10$Ao3yoMFFlKTwXHIEgobYB.FrZoKU6hefuKmYl3RRtP6C6TOJmwiMW', 'Backend Platform Engineer', 'UTC'),
  (3, 'Liam Carter', 'viewer@apiwatch.dev', '$2b$10$Ao3yoMFFlKTwXHIEgobYB.FrZoKU6hefuKmYl3RRtP6C6TOJmwiMW', 'Engineering Manager', 'UTC');

INSERT IGNORE INTO workspaces (id, name, slug, description, owner_id, max_endpoints, retention_days) VALUES
  (1, 'Commerce Platform (Demo)', 'commerce-demo', 'Primary production-like demo workspace monitoring checkout, payments, orders, and database health.', 1, 100, 30),
  (2, 'Internal Sandbox', 'internal-sandbox', 'Isolated secondary workspace for testing multi-tenant isolation.', 1, 50, 14);

INSERT IGNORE INTO workspace_members (workspace_id, user_id, role) VALUES
  (1, 1, 'ADMIN'),
  (1, 2, 'DEVELOPER'),
  (1, 3, 'VIEWER'),
  (2, 1, 'ADMIN');
