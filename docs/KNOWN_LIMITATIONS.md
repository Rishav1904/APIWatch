# Known Limitations

1. **Single-Node Socket.IO Adapter**:
   `server/src/sockets/socketManager.js` uses Socket.IO's default in-memory room adapter. Running multiple horizontal backend replicas requires attaching `@socket.io/redis-adapter` (or sticky sessions) so real-time room broadcasts reach clients connected to other replicas.
2. **Time-Series Partitioning on High-Volume Telemetry**:
   `monitoring_results` uses composite B-Tree indexes and scheduled hourly retention deletion (`purgeExpiredMonitoringData`), which scales cleanly for small-to-medium teams. Very high check volumes (millions of rows/day) would benefit from MySQL range partitioning by month.
3. **DNS-to-Socket Pinning Window**:
   `ssrfGuard.js` resolves DNS and validates every returned IPv4/IPv6 address immediately prior to invoking Node `fetch()`. While this blocks private/reserved DNS records at probe time, ultra-short TTL DNS rebinding between `dns.lookup` and `fetch` socket connect would require a custom `undici` dispatcher that binds directly to the validated IP.
4. **Anomaly Baseline Cold Start**:
   Endpoints require `min_samples` (default 30) clean successful non-seeded samples before Z-score and EWMA anomaly alerts activate. Seeded demo data (`is_seeded = 1`) is excluded from real baselines by design.
5. **External Infrastructure Verification Scope**:
   Live MySQL 8, ChromaDB, Google Gemini, SMTP, and full Playwright browser execution could not be executed in an environment where Docker Desktop and external API keys are absent; those suites are implemented behind explicit opt-in runners (`npm run test:mysql`, `npm run test:chroma`, `npm run test:ai`, `RUN_E2E=true npm run test:e2e`).
