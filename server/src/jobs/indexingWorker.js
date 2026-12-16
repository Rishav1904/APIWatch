import { env } from "../config/env.js";
import { query, queryOne, withTransaction } from "../config/database.js";
import { logger } from "../config/logger.js";
import { sha256 } from "../utils/crypto.js";
import { chunkDocumentPages, createEmbeddingModel } from "../ai/embeddings.js";
import { COLLECTIONS, deleteVectorsByFilter, upsertVectors } from "../ai/chromaClient.js";
import { formatIncidentKnowledgeDocument } from "../services/knowledgeBaseService.js";

let workerTimer = null;
let isRunning = false;
let shuttingDown = false;

/**
 * Recovers stale PROCESSING jobs whose worker lease expired (e.g., server crash mid-embedding).
 */
export async function recoverStaleIndexingJobs() {
  const res = await query(
    `UPDATE indexing_jobs
     SET status = 'PENDING', next_retry_at = UTC_TIMESTAMP(3),
         last_error = 'Recovered stale PROCESSING indexing job on startup'
     WHERE status = 'PROCESSING'
       AND updated_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? SECOND)`,
    [env.jobs.indexingLeaseSeconds],
  );
  if (res.affectedRows > 0) {
    logger.warn({ recovered: res.affectedRows }, "Recovered stale indexing jobs");
  }
}

export async function processSingleIndexingJob(job, deps = {}) {
  const embedModel = deps.embedModel ?? createEmbeddingModel();
  const upsertFn = deps.upsertVectors ?? upsertVectors;
  const deleteFn = deps.deleteVectorsByFilter ?? deleteVectorsByFilter;

  if (job.action === "DELETE") {
    const col = job.target_type === "DOCUMENT" ? COLLECTIONS.DOCUMENTS : COLLECTIONS.INCIDENTS;
    const where =
      job.target_type === "DOCUMENT"
        ? { documentId: Number(job.target_id) }
        : { incidentId: Number(job.target_id) };

    await deleteFn(col, where);
    if (job.target_type === "DOCUMENT") {
      await query("DELETE FROM document_chunks WHERE document_id = ?", [job.target_id]);
    } else {
      await query("DELETE FROM document_chunks WHERE incident_id = ?", [job.target_id]);
    }
    return { action: "DELETE", chunks: 0 };
  }

  if (!embedModel) {
    throw new Error("GOOGLE_API_KEY not configured for vector embedding");
  }

  if (job.target_type === "DOCUMENT") {
    const doc = await queryOne("SELECT * FROM documents WHERE id = ? AND workspace_id = ?", [
      job.target_id,
      job.workspace_id,
    ]);
    if (!doc) {
      await deleteFn(COLLECTIONS.DOCUMENTS, { documentId: Number(job.target_id) }).catch(() => {});
      return { action: "SKIPPED_MISSING", chunks: 0 };
    }

    // Stale job guard: never let an older job overwrite a newer document version
    if (job.content_hash && doc.content_hash !== job.content_hash) {
      logger.info({ jobId: job.id, documentId: doc.id }, "Skipping superseded document indexing job");
      return { action: "SKIPPED_SUPERSEDED", chunks: 0 };
    }

    await query("UPDATE documents SET indexing_status = 'PROCESSING' WHERE id = ?", [doc.id]);

    const chunks = await chunkDocumentPages([{ pageNumber: null, text: doc.content }]);
    if (chunks.length === 0) {
      await query(
        "UPDATE documents SET indexing_status = 'INDEXED', chunk_count = 0, last_indexed_at = UTC_TIMESTAMP(3) WHERE id = ?",
        [doc.id],
      );
      return { action: "UPSERT", chunks: 0 };
    }

    await deleteFn(COLLECTIONS.DOCUMENTS, { documentId: Number(doc.id) }).catch(() => {});

    const texts = chunks.map((c) => `${doc.title} | ${c.content}`);
    const embeddings = await embedModel.embedDocuments(texts);
    const ids = chunks.map((c) => `doc_${doc.id}_v${doc.version}_${c.chunkIndex}`);
    const metadatas = chunks.map((c) => ({
      workspaceId: Number(doc.workspace_id),
      documentId: Number(doc.id),
      documentName: doc.title,
      docType: doc.doc_type,
      sourceType: doc.source_format,
      chunkIndex: c.chunkIndex,
      pageNumber: c.pageNumber || 0,
      documentVersion: doc.version,
      createdAt: new Date(doc.created_at).toISOString(),
    }));

    await upsertFn(COLLECTIONS.DOCUMENTS, { ids, embeddings, documents: texts, metadatas });

    await withTransaction(async (conn) => {
      await conn.execute("DELETE FROM document_chunks WHERE document_id = ?", [doc.id]);
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        await conn.execute(
          `INSERT INTO document_chunks (
            workspace_id, document_id, chunk_index, vector_id, collection_name,
            content, content_hash, page_number, embedding_model, document_version
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            doc.workspace_id,
            doc.id,
            c.chunkIndex,
            ids[i],
            COLLECTIONS.DOCUMENTS,
            c.content,
            c.contentHash,
            c.pageNumber,
            env.ai.embedModel,
            doc.version,
          ],
        );
      }
      await conn.execute(
        `UPDATE documents
         SET indexing_status = 'INDEXED', indexing_error = NULL,
             chunk_count = ?, last_indexed_at = UTC_TIMESTAMP(3)
         WHERE id = ?`,
        [chunks.length, doc.id],
      );
    });

    return { action: "UPSERT", chunks: chunks.length };
  }

  // INCIDENT_RESOLUTION indexing
  const inc = await queryOne(
    "SELECT * FROM incidents WHERE id = ? AND workspace_id = ?",
    [job.target_id, job.workspace_id],
  );
  if (!inc || inc.status !== "RESOLVED" || inc.is_reopened) {
    await deleteFn(COLLECTIONS.INCIDENTS, { incidentId: Number(job.target_id) }).catch(() => {});
    await query("DELETE FROM document_chunks WHERE incident_id = ?", [job.target_id]);
    return { action: "REMOVED_UNELIGIBLE", chunks: 0 };
  }

  const [endpoint, resolution] = await Promise.all([
    queryOne("SELECT * FROM endpoints WHERE id = ?", [inc.endpoint_id]),
    queryOne("SELECT * FROM incident_resolutions WHERE incident_id = ?", [inc.id]),
  ]);

  if (job.content_hash && resolution?.content_hash && resolution.content_hash !== job.content_hash) {
    return { action: "SKIPPED_SUPERSEDED", chunks: 0 };
  }

  if (resolution) {
    await query("UPDATE incident_resolutions SET indexing_status = 'PROCESSING' WHERE id = ?", [
      resolution.id,
    ]);
  }

  const docText = formatIncidentKnowledgeDocument(inc, endpoint, resolution);
  const chunks = await chunkDocumentPages([{ pageNumber: null, text: docText }]);
  await deleteFn(COLLECTIONS.INCIDENTS, { incidentId: Number(inc.id) }).catch(() => {});

  const texts = chunks.map((c) => c.content);
  const embeddings = await embedModel.embedDocuments(texts);
  const ids = chunks.map((c) => `inc_${inc.id}_${c.chunkIndex}`);
  const metadatas = chunks.map((c) => ({
    workspaceId: Number(inc.workspace_id),
    incidentId: Number(inc.id),
    endpointId: Number(inc.endpoint_id),
    endpointName: endpoint?.name || "",
    serviceName: endpoint?.service_name || "",
    failureCategory: inc.failure_category,
    isVerified: Boolean(resolution?.is_verified || inc.root_cause_verified),
    chunkIndex: c.chunkIndex,
    createdAt: new Date(inc.resolved_at || inc.updated_at).toISOString(),
  }));

  await upsertFn(COLLECTIONS.INCIDENTS, { ids, embeddings, documents: texts, metadatas });

  await withTransaction(async (conn) => {
    await conn.execute("DELETE FROM document_chunks WHERE incident_id = ?", [inc.id]);
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      await conn.execute(
        `INSERT INTO document_chunks (
          workspace_id, incident_id, chunk_index, vector_id, collection_name,
          content, content_hash, embedding_model, document_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          inc.workspace_id,
          inc.id,
          c.chunkIndex,
          ids[i],
          COLLECTIONS.INCIDENTS,
          c.content,
          sha256(c.content),
          env.ai.embedModel,
        ],
      );
    }
    if (resolution) {
      await conn.execute(
        "UPDATE incident_resolutions SET indexing_status = 'INDEXED' WHERE id = ?",
        [resolution.id],
      );
    }
  });

  return { action: "UPSERT_INCIDENT", chunks: chunks.length };
}

export async function runPendingIndexingJobs() {
  if (shuttingDown || isRunning) return;
  if (!env.ai.googleApiKey) return;

  isRunning = true;
  try {
    const jobs = await query(
      `SELECT * FROM indexing_jobs
       WHERE status = 'PENDING' AND next_retry_at <= UTC_TIMESTAMP(3)
       ORDER BY created_at ASC
       LIMIT 5`,
    );

    for (const job of jobs) {
      if (shuttingDown) break;
      const claim = await query(
        "UPDATE indexing_jobs SET status = 'PROCESSING', attempts = attempts + 1 WHERE id = ? AND status = 'PENDING'",
        [job.id],
      );
      if (claim.affectedRows === 0) continue;

      try {
        await processSingleIndexingJob(job);
        await query("UPDATE indexing_jobs SET status = 'COMPLETED', last_error = NULL WHERE id = ?", [
          job.id,
        ]);
      } catch (err) {
        const nextAttempt = job.attempts + 1;
        const exhausted = nextAttempt >= (job.max_attempts || 5);
        const backoffSec = Math.min(600, 15 * 2 ** (nextAttempt - 1));
        const nextRetry = new Date(Date.now() + backoffSec * 1000);
        const msg = err.message?.slice(0, 500) || "Indexing error";

        await query(
          `UPDATE indexing_jobs
           SET status = ?, next_retry_at = ?, last_error = ?
           WHERE id = ?`,
          [exhausted ? "FAILED" : "PENDING", nextRetry, msg, job.id],
        );

        if (job.target_type === "DOCUMENT" && job.action === "UPSERT") {
          await query("UPDATE documents SET indexing_status = 'FAILED', indexing_error = ? WHERE id = ?", [
            msg,
            job.target_id,
          ]).catch(() => {});
        } else if (job.target_type === "INCIDENT_RESOLUTION" && job.action === "UPSERT") {
          await query("UPDATE incident_resolutions SET indexing_status = 'FAILED' WHERE incident_id = ?", [
            job.target_id,
          ]).catch(() => {});
        }

        logger.warn({ err: msg, jobId: job.id, attempt: nextAttempt }, "Indexing job failed");
      }
    }
  } catch (err) {
    logger.warn({ err }, "Indexing worker poll error");
  } finally {
    isRunning = false;
  }
}

export function startIndexingWorker() {
  shuttingDown = false;
  recoverStaleIndexingJobs().catch(() => {});
  workerTimer = setInterval(() => {
    runPendingIndexingJobs().catch(() => {});
  }, env.jobs.indexingPollMs);
  runPendingIndexingJobs().catch(() => {});
}

export function stopIndexingWorker() {
  shuttingDown = true;
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
