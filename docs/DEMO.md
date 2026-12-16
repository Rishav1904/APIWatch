# 5-Minute Guided Demonstration

This walkthrough demonstrates all five core differentiating engines working together in the isolated demo environment.

## Prerequisites
1. Start MySQL & ChromaDB: `docker compose up -d mysql chromadb`
2. Initialize DB: `npm run db:init`
3. Start the stack: `npm run dev`
4. Open `http://localhost:5173` and click **Admin** (`admin@apiwatch.dev` / `Password123!`) on the Login page.

## Step-by-Step Script

1. **Baseline Healthy State (0:00 – 0:45)**:
   - On **Dashboard**, observe the 8 seeded Demo APIs (`Database Health API`, `Payment Gateway API`, `Checkout API`, `Order Service`, etc.) reporting `HEALTHY` at ~140–220 ms.
   - Open **Service Map** (`/app/dependencies`) to inspect the directed topology (`Checkout -> Payment -> Database`).

2. **Latency Degradation & Anomaly Detection (0:45 – 1:45)**:
   - On **Dashboard**, click **Slow Payment** in the Demo Scenario Simulator. (If baseline samples < 30 real checks, click Check Now or wait ~2 minutes with 10s intervals, or view **Anomalies** `/app/anomalies` to inspect the Rolling Z-Score & EWMA baseline chart).
   - Observe latency rise to ~820 ms while still returning HTTP 200.

3. **Cascading Outage & Atomic Incident Deduplication (1:45 – 2:45)**:
   - Click **Payment 503 Cascade** on the Dashboard (executes immediate checks).
   - Open **Incidents** (`/app/incidents`): notice only **one** active incident is created per failing endpoint/signature even across repeated checks, and `Checkout API` / `Order Service` are grouped as correlated downstream incidents under `Payment Gateway API`.
   - Open **Service Map**: `Payment Gateway API` is highlighted with a **purple suspected root cause border**, and clicking it displays its live Blast Radius.

4. **Citation-Verified AI Diagnosis (2:45 – 3:45)**:
   - Open the `Payment Gateway API` incident (`/app/incidents/:id`).
   - Click **Acknowledge**, **Start Investigation**, and then **Generate Diagnosis**.
   - Inspect the structured diagnosis with clickable evidence chips (`[M1]`, `[D1]`, `[I1]`, `[S1]`). Click any citation chip to open the **Evidence Source Drawer** showing the matched runbook and the previously resolved historical Payment 503 incident!

5. **Resolution & Self-Updating Knowledge Base (3:45 – 5:00)**:
   - Enter a verified root cause (e.g., *"PgBouncer pool saturation under burst checkout traffic"*) and resolution steps, check **Mark root cause as human-verified**, and click **Save Knowledge & Sync Vector DB**.
   - Click **Recover All** on the Dashboard. After 2 consecutive healthy checks (`recovery_threshold = 2`), the incident automatically transitions to `RESOLVED` and queues an `indexing_jobs` entry in **Knowledge Base → Indexing Activity**.
   - Open **AI Assistant** (`/app/assistant`) and ask: *"How was the previous HTTP 503 incident resolved?"* to see hybrid SQL + RAG retrieval in action!
