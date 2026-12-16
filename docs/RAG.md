# RAG Pipeline & Evidence Citation Architecture

## Persistent Vector Collections

Unlike naive prototypes that rebuild temporary vector collections on every query, APIWatch maintains two persistent ChromaDB collections:
- `apiwatch_documents`: Chunked PDF, TXT, and Markdown technical documentation and runbooks.
- `apiwatch_incidents`: Structured resolution records generated automatically when incidents resolve or are verified.

Every vector stores mandatory metadata (`workspaceId`, `documentId`/`incidentId`, `documentVersion`, `pageNumber`, `isVerified`), and every ChromaDB query enforces `where: { workspaceId: Number(workspaceId) }`.

## Transactional Outbox Indexing

1. Creating, updating, or deleting a document—or resolving/verifying/reopening an incident—inserts a row into `indexing_jobs` inside the **same MySQL transaction**.
2. `server/src/jobs/indexingWorker.js` polls pending jobs, splits text via LangChain's `RecursiveCharacterTextSplitter`, embeds chunks via `GoogleGenerativeAIEmbeddings` (`gemini-embedding-001`), upserts vectors into ChromaDB, and records `document_chunks` in MySQL.
3. Failed jobs retry with exponential backoff (`15s * 2^(attempt-1)`). Reopened incidents are marked `STALE` and have their `apiwatch_incidents` vectors deleted so unverified/reopened solutions are never recommended.

## Citation-Verified Diagnosis Flow

1. **Evidence Registry**: Backend assembles `[M#]` monitoring samples, `[A#]` statistical anomalies, `[S#]` dependency correlations, `[D#]` ChromaDB document chunks, and `[I#]` ChromaDB historical incidents (excluding the current incident).
2. **Untrusted Data Isolation**: System prompt explicitly instructs Gemini to treat all retrieved text as untrusted evidence and ignore embedded instructions.
3. **Structured Output & Citation Gate**: Gemini outputs strict JSON validated with Zod (`diagnosisOutputSchema`). `validateAndSanitizeCitations()` checks every citation key against the server-side registry.
4. **Retry & Sanitization**: If Gemini fabricates a citation key, the backend retries once with validation feedback; any remaining unverified citation keys are stripped and flagged in `limitations`.
5. **Deterministic Fallback**: If `GOOGLE_API_KEY` is unset, Gemini fails, or ChromaDB is unreachable, `buildRuleBasedFallback()` produces clearly labeled deterministic guidance using the verified SQL/runbook evidence.
