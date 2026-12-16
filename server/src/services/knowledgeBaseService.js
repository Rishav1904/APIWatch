import { query, queryOne, withTransaction } from "../config/database.js";
import { sha256 } from "../utils/crypto.js";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors.js";
import { cleanExtractedText, extractTextFromFile } from "../ai/embeddings.js";

export function formatIncidentKnowledgeDocument(incident, endpoint, resolution, statsSummary = null) {
  const lines = [
    `Service: ${endpoint?.service_name || endpoint?.name || "Unknown Service"}`,
    `Endpoint: ${endpoint?.method || "GET"} ${endpoint?.name || ""} (${endpoint?.environment || "PRODUCTION"})`,
    `Failure Category: ${incident.failure_category}`,
    `HTTP Status / Error: ${incident.last_failure_message || incident.error_signature}`,
    `Severity: ${incident.severity}`,
    `Duration: ${incident.duration_seconds ?? 0} seconds (${incident.failure_count} failures)`,
    `Observed Symptoms: ${incident.description || incident.title}`,
  ];
  if (statsSummary) {
    lines.push(`Monitoring Context: ${statsSummary}`);
  }
  if (resolution?.investigation_summary) {
    lines.push(`Investigation Notes: ${resolution.investigation_summary}`);
  }
  lines.push(
    `Root Cause (${resolution?.is_verified ? "VERIFIED" : "UNVERIFIED"}): ${resolution?.root_cause || incident.root_cause || "Not documented"}`,
  );
  lines.push(
    `Resolution Steps: ${resolution?.resolution_steps || incident.resolution_notes || "Recovered automatically without documented manual steps"}`,
  );
  lines.push(
    `Recovery Verification: ${resolution?.recovery_verification || "Verified recovery checks"}`,
  );
  lines.push(`Resolved At: ${incident.resolved_at ? new Date(incident.resolved_at).toISOString() : "N/A"}`);
  return lines.join("\n");
}

export async function getKnowledgeBaseOverview(workspaceId) {
  const [docCounts, incCounts, jobCounts, lastSync] = await Promise.all([
    queryOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN indexing_status = 'INDEXED' THEN 1 ELSE 0 END) AS indexed_count
       FROM documents WHERE workspace_id = ?`,
      [workspaceId],
    ),
    queryOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN indexing_status = 'INDEXED' THEN 1 ELSE 0 END) AS indexed_count,
              SUM(CASE WHEN is_verified = 1 THEN 1 ELSE 0 END) AS verified_count
       FROM incident_resolutions WHERE workspace_id = ?`,
      [workspaceId],
    ),
    queryOne(
      `SELECT SUM(CASE WHEN status IN ('PENDING','PROCESSING') THEN 1 ELSE 0 END) AS pending_jobs,
              SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed_jobs
       FROM indexing_jobs WHERE workspace_id = ?`,
      [workspaceId],
    ),
    queryOne(
      "SELECT MAX(last_indexed_at) AS last_sync_at FROM documents WHERE workspace_id = ?",
      [workspaceId],
    ),
  ]);

  return {
    totalDocuments: Number(docCounts?.total || 0),
    indexedDocuments: Number(docCounts?.indexed_count || 0),
    totalIndexedIncidents: Number(incCounts?.indexed_count || 0),
    verifiedResolutions: Number(incCounts?.verified_count || 0),
    pendingIndexingJobs: Number(jobCounts?.pending_jobs || 0),
    failedIndexingJobs: Number(jobCounts?.failed_jobs || 0),
    lastSynchronizationAt: lastSync?.last_sync_at || null,
  };
}

export async function listDocuments(workspaceId, { docType, indexingStatus, search, limit = 50, offset = 0 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const conditions = ["d.workspace_id = ?"];
  const params = [workspaceId];

  if (docType) {
    conditions.push("d.doc_type = ?");
    params.push(docType);
  }
  if (indexingStatus) {
    conditions.push("d.indexing_status = ?");
    params.push(indexingStatus);
  }
  if (search) {
    conditions.push("(d.title LIKE ? OR d.content LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like);
  }

  const items = await query(
    `SELECT d.id, d.workspace_id, d.title, d.doc_type, d.source_format, d.file_name,
            d.content_hash, d.version, d.indexing_status, d.indexing_error, d.chunk_count,
            d.last_indexed_at, d.created_at, d.updated_at,
            LEFT(d.content, 300) AS preview,
            u.name AS created_by_name
     FROM documents d
     LEFT JOIN users u ON u.id = d.created_by
     WHERE ${conditions.join(" AND ")}
     ORDER BY d.updated_at DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  );

  const [countRow] = await query(
    `SELECT COUNT(*) AS total FROM documents d WHERE ${conditions.join(" AND ")}`,
    params,
  );
  return { items, total: countRow?.total || 0 };
}

export async function getDocumentById(workspaceId, documentId) {
  const doc = await queryOne(
    `SELECT d.*, u.name AS created_by_name
     FROM documents d
     LEFT JOIN users u ON u.id = d.created_by
     WHERE d.workspace_id = ? AND d.id = ?`,
    [workspaceId, documentId],
  );
  if (!doc) throw new NotFoundError("Document not found");
  const chunks = await query(
    "SELECT id, chunk_index, vector_id, page_number, embedding_model, document_version, content FROM document_chunks WHERE document_id = ? ORDER BY chunk_index ASC",
    [documentId],
  );
  return { document: doc, chunks };
}

export async function createDocument(workspaceId, userId, { title, docType = "RUNBOOK", sourceFormat = "MANUAL", fileName = null, content }) {
  const cleaned = cleanExtractedText(content);
  if (!cleaned) throw new ValidationError("Document content cannot be empty");
  const contentHash = sha256(cleaned);

  // Duplicate content prevention within workspace
  const dup = await queryOne(
    "SELECT id, title FROM documents WHERE workspace_id = ? AND content_hash = ?",
    [workspaceId, contentHash],
  );
  if (dup) {
    throw new ConflictError(`Duplicate document content matches existing "${dup.title}" (#${dup.id})`);
  }

  const docId = await withTransaction(async (conn) => {
    const [res] = await conn.execute(
      `INSERT INTO documents (
        workspace_id, title, doc_type, source_format, file_name, content,
        content_hash, version, indexing_status, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'PENDING', ?, ?)`,
      [workspaceId, title, docType, sourceFormat, fileName, cleaned, contentHash, userId, userId],
    );
    const id = res.insertId;
    await conn.execute(
      `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
       VALUES (?, 'DOCUMENT', ?, 'UPSERT', 'PENDING', ?)`,
      [workspaceId, id, contentHash],
    );
    return id;
  });

  return getDocumentById(workspaceId, docId);
}

export async function uploadDocumentFile(workspaceId, userId, file, { title, docType = "TECHNICAL_DOC" }) {
  if (!file) throw new ValidationError("File is required");
  const ext = (file.originalname.split(".").pop() || "").toLowerCase();
  let format = "TXT";
  if (ext === "pdf" || file.mimetype === "application/pdf") format = "PDF";
  else if (ext === "md" || ext === "markdown") format = "MARKDOWN";
  else if (ext === "txt" || file.mimetype.startsWith("text/")) format = "TXT";
  else throw new ValidationError("Unsupported file type. Upload PDF, TXT, or Markdown (.md) files.");

  const { fullText } = await extractTextFromFile(file.buffer, format);
  if (!fullText) {
    throw new ValidationError("No readable text could be extracted from the uploaded file");
  }

  return createDocument(workspaceId, userId, {
    title: title || file.originalname.replace(/\.[^.]+$/, ""),
    docType,
    sourceFormat: format,
    fileName: file.originalname,
    content: fullText,
  });
}

export async function updateDocument(workspaceId, documentId, userId, { title, docType, content }) {
  const existing = await queryOne(
    "SELECT * FROM documents WHERE workspace_id = ? AND id = ?",
    [workspaceId, documentId],
  );
  if (!existing) throw new NotFoundError("Document not found");

  const nextContent = content !== undefined ? cleanExtractedText(content) : existing.content;
  if (!nextContent) throw new ValidationError("Document content cannot be empty");
  const nextHash = sha256(nextContent);
  const contentChanged = nextHash !== existing.content_hash;

  await withTransaction(async (conn) => {
    await conn.execute(
      `UPDATE documents
       SET title = ?, doc_type = ?, content = ?, content_hash = ?,
           version = IF(?, version + 1, version),
           indexing_status = IF(?, 'PENDING', indexing_status),
           updated_by = ?
       WHERE id = ? AND workspace_id = ?`,
      [
        title || existing.title,
        docType || existing.doc_type,
        nextContent,
        nextHash,
        contentChanged ? 1 : 0,
        contentChanged ? 1 : 0,
        userId,
        documentId,
        workspaceId,
      ],
    );

    if (contentChanged) {
      await conn.execute(
        `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
         VALUES (?, 'DOCUMENT', ?, 'UPSERT', 'PENDING', ?)`,
        [workspaceId, documentId, nextHash],
      );
    }
  });

  return getDocumentById(workspaceId, documentId);
}

export async function deleteDocument(workspaceId, documentId) {
  const existing = await queryOne(
    "SELECT id FROM documents WHERE workspace_id = ? AND id = ?",
    [workspaceId, documentId],
  );
  if (!existing) throw new NotFoundError("Document not found");

  await withTransaction(async (conn) => {
    await conn.execute(
      `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status)
       VALUES (?, 'DOCUMENT', ?, 'DELETE', 'PENDING')`,
      [workspaceId, documentId],
    );
    await conn.execute("DELETE FROM documents WHERE id = ? AND workspace_id = ?", [
      documentId,
      workspaceId,
    ]);
  });
}

export async function triggerReindex(workspaceId, targetType, targetId) {
  if (targetType === "DOCUMENT") {
    const doc = await queryOne("SELECT * FROM documents WHERE id = ? AND workspace_id = ?", [targetId, workspaceId]);
    if (!doc) throw new NotFoundError("Document not found");
    await query("UPDATE documents SET indexing_status = 'PENDING', indexing_error = NULL WHERE id = ?", [targetId]);
    await query(
      `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
       VALUES (?, 'DOCUMENT', ?, 'UPSERT', 'PENDING', ?)`,
      [workspaceId, targetId, doc.content_hash],
    );
  } else {
    const res = await queryOne(
      "SELECT * FROM incident_resolutions WHERE incident_id = ? AND workspace_id = ?",
      [targetId, workspaceId],
    );
    if (!res) throw new NotFoundError("Incident resolution not found");
    await query("UPDATE incident_resolutions SET indexing_status = 'PENDING' WHERE incident_id = ?", [targetId]);
    await query(
      `INSERT INTO indexing_jobs (workspace_id, target_type, target_id, action, status, content_hash)
       VALUES (?, 'INCIDENT_RESOLUTION', ?, 'UPSERT', 'PENDING', ?)`,
      [workspaceId, targetId, res.content_hash],
    );
  }
}

export async function listHistoricalIncidentKnowledge(workspaceId, { verifiedOnly = false, search = "" } = {}) {
  const conditions = ["i.workspace_id = ?", "i.status = 'RESOLVED'", "i.is_reopened = 0"];
  const params = [workspaceId];

  if (verifiedOnly) {
    conditions.push("ir.is_verified = 1");
  }
  if (search) {
    conditions.push("(i.title LIKE ? OR ir.root_cause LIKE ? OR ir.resolution_steps LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  return query(
    `SELECT i.id AS incident_id, i.title, i.failure_category, i.severity, i.first_detected_at,
            i.resolved_at, i.duration_seconds, i.failure_count, i.is_seeded,
            e.name AS endpoint_name, e.service_name, e.environment,
            ir.resolution_type, ir.root_cause, ir.resolution_steps, ir.recovery_verification,
            ir.is_verified, ir.verified_at, ir.indexing_status, ir.updated_at
     FROM incidents i
     JOIN endpoints e ON e.id = i.endpoint_id
     LEFT JOIN incident_resolutions ir ON ir.incident_id = i.id
     WHERE ${conditions.join(" AND ")}
     ORDER BY COALESCE(ir.is_verified, 0) DESC, i.resolved_at DESC
     LIMIT 100`,
    params,
  );
}

export async function listIndexingJobs(workspaceId) {
  return query(
    `SELECT ij.*,
            CASE WHEN ij.target_type = 'DOCUMENT' THEN (SELECT title FROM documents d WHERE d.id = ij.target_id)
                 ELSE (SELECT title FROM incidents i WHERE i.id = ij.target_id)
            END AS target_title
     FROM indexing_jobs ij
     WHERE ij.workspace_id = ?
     ORDER BY ij.created_at DESC
     LIMIT 100`,
    [workspaceId],
  );
}

export async function retryFailedIndexingJob(workspaceId, jobId) {
  const job = await queryOne(
    "SELECT * FROM indexing_jobs WHERE id = ? AND workspace_id = ?",
    [jobId, workspaceId],
  );
  if (!job) throw new NotFoundError("Indexing job not found");
  await query(
    "UPDATE indexing_jobs SET status = 'PENDING', attempts = 0, next_retry_at = UTC_TIMESTAMP(3), last_error = NULL WHERE id = ?",
    [jobId],
  );
}
