import { env } from "../config/env.js";

export const COLLECTIONS = {
  DOCUMENTS: env.ai.chromaDocsCollection,
  INCIDENTS: env.ai.chromaIncidentsCollection,
};

const collectionIdCache = new Map();

function baseCollectionsUrl() {
  const root = env.ai.chromaUrl.replace(/\/$/, "");
  return `${root}/api/v2/tenants/${env.ai.chromaTenant}/databases/${env.ai.chromaDatabase}/collections`;
}

async function chromaFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    signal: options.signal || AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`ChromaDB error ${res.status}: ${errText.slice(0, 200)}`);
  }
  return res.json();
}

export async function checkChromaHealth() {
  try {
    const root = env.ai.chromaUrl.replace(/\/$/, "");
    const res = await fetch(`${root}/api/v2/heartbeat`, {
      signal: AbortSignal.timeout(3000),
    });
    return { ok: res.ok };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function getOrCreateCollectionId(collectionName) {
  if (collectionIdCache.has(collectionName)) {
    return collectionIdCache.get(collectionName);
  }
  const url = baseCollectionsUrl();
  try {
    const existing = await chromaFetch(`${url}/${encodeURIComponent(collectionName)}`, {
      method: "GET",
    });
    if (existing?.id) {
      collectionIdCache.set(collectionName, existing.id);
      return existing.id;
    }
  } catch {
    // Fall through to create
  }

  const created = await chromaFetch(url, {
    method: "POST",
    body: JSON.stringify({
      name: collectionName,
      get_or_create: true,
      metadata: { "hnsw:space": "cosine" },
    }),
  });
  collectionIdCache.set(collectionName, created.id);
  return created.id;
}

export async function upsertVectors(collectionName, { ids, embeddings, documents, metadatas }) {
  if (!ids || ids.length === 0) return;
  const colId = await getOrCreateCollectionId(collectionName);
  await chromaFetch(`${baseCollectionsUrl()}/${colId}/upsert`, {
    method: "POST",
    body: JSON.stringify({ ids, embeddings, documents, metadatas }),
  });
}

export async function deleteVectorsByFilter(collectionName, where) {
  try {
    const colId = await getOrCreateCollectionId(collectionName);
    await chromaFetch(`${baseCollectionsUrl()}/${colId}/delete`, {
      method: "POST",
      body: JSON.stringify({ where }),
    });
  } catch (err) {
    collectionIdCache.delete(collectionName);
    throw err;
  }
}

export async function getVectorsByFilter(collectionName, where, limit = 100) {
  const colId = await getOrCreateCollectionId(collectionName);
  return chromaFetch(`${baseCollectionsUrl()}/${colId}/get`, {
    method: "POST",
    body: JSON.stringify({
      where,
      limit,
      include: ["metadatas", "documents"],
    }),
  });
}

export async function deleteCollection(collectionName) {
  collectionIdCache.delete(collectionName);
  return chromaFetch(`${baseCollectionsUrl()}/${encodeURIComponent(collectionName)}`, {
    method: "DELETE",
  });
}

export async function queryVectors(collectionName, { queryEmbedding, nResults = 5, where }) {
  const colId = await getOrCreateCollectionId(collectionName);
  const res = await chromaFetch(`${baseCollectionsUrl()}/${colId}/query`, {
    method: "POST",
    body: JSON.stringify({
      query_embeddings: [queryEmbedding],
      n_results: nResults,
      where,
      include: ["documents", "metadatas", "distances"],
    }),
  });

  const ids = res.ids?.[0] || [];
  const docs = res.documents?.[0] || [];
  const metas = res.metadatas?.[0] || [];
  const distances = res.distances?.[0] || [];

  return ids.map((id, idx) => ({
    id,
    document: docs[idx] || "",
    metadata: metas[idx] || {},
    distance: distances[idx] ?? 1,
    similarity: Math.max(0, Math.min(1, 1 - (distances[idx] ?? 1))),
  }));
}

export function clearCollectionCache() {
  collectionIdCache.clear();
}
