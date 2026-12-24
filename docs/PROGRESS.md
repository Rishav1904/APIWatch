# APIWatch Engineering Audit & Final Progress

## Completed Checklists
- [x] **MySQL 8.4 Migration Compatibility**: Replaced `ADD COLUMN IF NOT EXISTS` / `ADD INDEX IF NOT EXISTS` in `002_hardening_idempotency_and_anomalies.sql` with `INFORMATION_SCHEMA` + `PREPARE/EXECUTE` checks and `INSERT IGNORE` tracking in `migrate.js`.
- [x] **Manual Check Isolation**: Excluded `is_manual = 1` checks from dashboard/analytics/assistant/diagnosis calculations, anomaly baselines, and automatic incident counters; added `Manual` badges and filter in UI.
- [x] **Unprocessed Monitoring Result Recovery**: Added `recoverUnprocessedMonitoringResults()` with bounded retries (`MAX_RECOVERY_ATTEMPTS = 3`), durable `processed_monitoring_results` idempotency, and duplicate-notification suppression.
- [x] **Shared Job Claiming & Concurrency**: Unified manual and scheduled checks on `claimMonitoringJob()`; preserved `next_check_at` on manual checks; returned HTTP `409 Conflict` when a check is already running.
- [x] **Dependency Maintenance**: Upgraded `multer` (`^2.0.2`), `node-cron` (`^4.0.0`), `bcrypt` (`^6.0.0`), `eslint` (`^10.0.0`); updated `package-lock.json` and verified `npm ci`.
- [x] **Regression Tests & Verification**: 7/7 Jest suites (38/38 tests) passing, `npm ci`, `npm run lint`, `npm run build`, `docker compose config --quiet` verified.
- [x] **Release Archive**: Generated `APIWatch-Release.zip` and verified its extracted contents.
