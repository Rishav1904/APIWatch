# APIWatch — AI-Powered API Monitoring, Incident Management & Failure Diagnosis

APIWatch is a production-grade, multi-tenant SRE observability and context-aware failure diagnosis platform. It monitors API availability and latency continuously, detects statistical performance anomalies, correlates cascading failures across a directed service dependency graph, deduplicates outage storms atomically in MySQL 8, and synthesizes **citation-verified** troubleshooting guidance using **LangChain.js, Google Gemini, and persistent ChromaDB**.

---

## Key Capabilities

- **MySQL 8.4 Migration Compatibility**: Idempotent `INFORMATION_SCHEMA` + `PREPARE/EXECUTE` migrations ([002_hardening_idempotency_and_anomalies.sql](server/database/migrations/002_hardening_idempotency_and_anomalies.sql)).
- **Centralized Bounded Monitoring Scheduler**: Shared DB-backed job locking (`monitoring_jobs`) across both scheduled and manual checks (manual checks return `409 Conflict` if a check is already running and never shift `next_check_at`), automatic recovery of unprocessed `monitoring_results` (`processed_at IS NULL`) with bounded retries, exponential backoff retries, `node-cron` retention cleanup, and graceful shutdown.
- **Manual Check Separation**: Manual "Check Now" probes are clearly badged `Manual` in Monitoring History and are excluded from scheduled uptime, latency, error rate, anomaly baselines, and automatic incident counters.
- **Atomic Incident Deduplication & Flapping Detection**: Deterministic SHA-256 failure fingerprinting + MySQL 8 generated `active_fingerprint` unique constraint prevents duplicate active incidents under concurrent workers, tracks consecutive recovery checks, and flags unstable flapping endpoints.
- **Intelligent Latency Anomaly Detection**: Deterministic **Rolling Z-Score** and **EWMA** statistical detectors identify HTTP 200 performance drift and spikes while protecting baselines from contamination.
- **Dependency Failure Correlation & Blast Radius**: Directed service graph (`@xyflow/react` + `dagre`), cycle-safe BFS traversal, transparent correlation scoring (0–100), parent-child incident grouping, and live blast radius computation.
- **Self-Updating Knowledge Base (RAG)**: Supports PDF (with page extraction), TXT, and Markdown runbooks plus automatic indexing of verified incident resolutions via a transactional `indexing_jobs` outbox into persistent ChromaDB collections.
- **Citation-Aware AI Diagnosis & Hybrid Assistant**: Every AI claim cites verifiable evidence keys (`[M1]`, `[A1]`, `[S1]`, `[D1]`, `[I1]`) validated against a server-side Evidence Registry, with automatic retry on invalid citations and deterministic rule-based fallback when Gemini or ChromaDB is unavailable.
- **Enterprise Auth, RBAC & SSRF Security**: Short-lived JWT access tokens, HTTP-only refresh token rotation with reuse detection, CSRF protection, `ADMIN`/`DEVELOPER`/`VIEWER` workspace isolation, AES-256-GCM encrypted endpoint secrets, and strict SSRF IP/DNS rebinding protection.
- **Postman-Style API Tester & SLA Analytics**: Safe server-proxied HTTP tester, nearest-rank P95/P99, Uptime %, MTTR, MTTA, MTBF, real-time Socket.IO workspace rooms, Nodemailer SMTP alerts, and CSV exports.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite 6, Tailwind CSS v4, React Router v7, TanStack Query v5, Axios, Recharts, `@xyflow/react` + `dagre`, Lucide React, Socket.IO Client, DOMPurify + Marked |
| **Backend** | Node.js 22, Express 5, Socket.IO, MySQL 8 (`mysql2/promise` pool), JWT, bcrypt, Zod, node-cron, Nodemailer, Pino, Multer, `pdf-parse` |
| **AI & RAG** | Google Gemini API (`gemini-2.5-flash`), Gemini Embeddings (`gemini-embedding-001`), LangChain.js (`@langchain/core`, `@langchain/google-genai`, `@langchain/textsplitters`), ChromaDB v2 |
| **Testing & Infra** | Jest, Supertest, Playwright, ESLint, Docker & Docker Compose |

---

## System Architecture

```mermaid
flowchart LR
  UI["React + Vite Client<br/>(Recharts, React Flow, Socket.IO)"] -->|REST + JWT + Cookies| API["Express 5 API Server<br/>(RBAC, SSRF Guard, Zod)"]
  UI <-->|Authenticated Rooms| WS["Socket.IO Server"]
  API --> DB[("MySQL 8<br/>(35 Normalized Tables)")]
  SCHED["Centralized Scheduler<br/>(Bounded Worker Pool)"] -->|HTTP Probes| TARGETS["Monitored APIs & Demo API"]
  SCHED --> DB
  SCHED --> ANOM["Anomaly Engine<br/>(Z-Score & EWMA)"]
  SCHED --> INC["Incident Deduplicator<br/>(SHA-256 + Tx Lock)"]
  INC --> DEP["Dependency Correlator<br/>(BFS + Blast Radius)"]
  INC -->|Transactional Outbox| IDX["Indexing Worker<br/>(LangChain Splitters)"]
  IDX -->|Embeddings| GEM["Google Gemini API"]
  IDX -->|Persistent Vectors| CHROMA[("ChromaDB")]
  API -->|Evidence Registry + RAG| DIAG["Citation-Verified Diagnosis"]
  DIAG --> DB
  DIAG --> CHROMA
  DIAG --> GEM
```

---

## Folder Structure

```text
APIWatch/
  client/                 # React + Vite + Tailwind v4 SPA
    src/
      api/                # Axios instance with JWT refresh rotation
      components/         # Reusable badges, skeletons, dialogs, markdown
      context/            # Auth, Theme, Toast, Socket.IO contexts
      layouts/            # Collapsible SaaS shell & navigation
      pages/              # 27 full pages (Dashboard, Incidents, Map, KB, AI, etc.)
      services/           # Typed API wrapper functions
      utils/              # Formatting, safe JSON, Markdown sanitization
  server/                 # Express 5 + MySQL 8 + LangChain + Chroma backend
    database/
      schema.sql          # Complete MySQL 8 schema
      seed.sql            # SQL reference seed
      seed.js             # Idempotent Node seed script
      migrate.js          # Migration runner tracking schema_migrations
      init.js             # Migrate + seed entry point
      migrations/         # Versioned SQL migrations
    src/
      ai/                 # ChromaDB client, embeddings, Diagnosis & Assistant RAG
      config/             # Env validation, MySQL pool, Pino logger
      controllers/        # Lightweight HTTP controllers
      jobs/               # Outbox indexing worker
      middleware/         # JWT auth, workspace RBAC, CSRF, rate limiters, errors
      repositories/       # Parameterized MySQL queries
      routes/             # Modular Express routers
      scheduler/          # Centralized bounded scheduler & HTTP probe
      services/           # Business logic (incident, anomaly, dependency, KB, alerts)
      sockets/            # Authenticated Socket.IO workspace rooms
      utils/              # AES-256-GCM crypto, SSRF guard, SLA metrics, RBAC
      validators/         # Zod request schemas
    tests/                # Jest unit, Supertest integration, concurrency, live, E2E
  demo-api/               # Isolated controlled microservice simulator (port 5060)
  docs/                   # Deep-dive technical, API, security, RAG & interview docs
  docker-compose.yml      # Dual-mode compose (infra-only or full stack)
  .env.example            # Complete documented environment template
```

---

## Setup & Running on macOS (Apple Silicon Compatible)

### Prerequisites
- **Node.js 22.x** (tested on Node v22.20.0 Apple Silicon arm64) and **npm 10+**
- **Docker Desktop** (for MySQL 8.4 & ChromaDB 1.0.20)

### Option 1: Local Development (MySQL + ChromaDB in Docker, App Locally)

```bash
# 1. Copy environment variables
cp .env.example .env
# (Optional) Add your GOOGLE_API_KEY in .env for live Gemini + ChromaDB RAG

# 2. Start MySQL 8 and ChromaDB
docker compose up -d mysql chromadb

# 3. Clean install dependencies across all workspaces
npm ci

# 4. Initialize MySQL schema & realistic demo seed data
npm run db:init

# 5. Start Backend (5050), Vite Frontend (5173), and Demo API (5060)
npm run dev
```
Open **http://localhost:5173** in your browser.

### Option 2: Complete Docker Compose Stack

```bash
cp .env.example .env
docker compose --profile full up -d --build
```
- Frontend: **http://localhost:5173**
- Backend API: **http://localhost:5050**
- Demo API: **http://localhost:5060**
- ChromaDB: **http://localhost:8000**

---

## Development Demo Credentials

Seeded via `npm run seed` / `npm run db:init`:

| Role | Email | Password | Permissions |
| :--- | :--- | :--- | :--- |
| **ADMIN** | `admin@apiwatch.dev` | `Password123!` | Full workspace, members, endpoints, incidents, KB, AI, settings |
| **DEVELOPER** | `dev@apiwatch.dev` | `Password123!` | Endpoints, API Tester, incidents, notes, KB uploads, AI |
| **VIEWER** | `viewer@apiwatch.dev` | `Password123!` | Read-only dashboards, history, incidents, analytics, KB |

---

## Running Tests & Linting

```bash
# Run Unit, Supertest Integration, and Concurrency tests
npm test

# Run specific suites
npm run test:unit
npm run test:integration
npm run test:concurrency

# Lint backend & frontend
npm run lint

# Production build of React frontend
npm run build

# Real MySQL 8 integration & concurrency suite (requires MySQL running)
npm run test:mysql

# Real ChromaDB vector collection suite (requires ChromaDB running)
npm run test:chroma

# Live Google Gemini embedding & diagnosis test (requires GOOGLE_API_KEY)
npm run test:ai

# Playwright E2E (requires full running stack)
RUN_E2E=true npm run test:e2e
```

---

## Documentation Index

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Database Schema & Indexing](docs/DATABASE.md)
- [REST API Reference](docs/API.md)
- [RAG Pipeline & Citation Verification](docs/RAG.md)
- [Advanced Engines Deep Dive](docs/ADVANCED_ENGINES.md)
- [Security & SSRF Architecture](docs/SECURITY.md)
- [Testing Strategy](docs/TESTING.md)
- [5-Minute Guided Demo Walkthrough](docs/DEMO.md)
- [Interview Preparation Guide](docs/INTERVIEW_PREPARATION.md)
- [Known Limitations](docs/KNOWN_LIMITATIONS.md)
- [Engineering Audit & Verification Report](docs/VERIFICATION_REPORT.md)
