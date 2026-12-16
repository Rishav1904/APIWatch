import {
  checkChromaHealth,
  deleteCollection,
  deleteVectorsByFilter,
  queryVectors,
  upsertVectors,
} from "../../src/ai/chromaClient.js";

describe("Real ChromaDB Vector Collection Integration", () => {
  const testCol = `apiwatch_test_${Date.now()}`;

  afterAll(async () => {
    await deleteCollection(testCol).catch(() => {});
  });

  test("connects, upserts, filters by workspaceId, updates, deletes, and persists vectors", async () => {
    const health = await checkChromaHealth();
    expect(health.ok).toBe(true);

    const embA = [0.9, 0.1, 0.0, 0.0];
    const embB = [0.85, 0.15, 0.0, 0.0];

    await upsertVectors(testCol, {
      ids: ["ws1_doc1", "ws2_doc1"],
      embeddings: [embA, embB],
      documents: ["Payment gateway HTTP 503 pool exhausted", "Workspace 2 private runbook"],
      metadatas: [
        { workspaceId: 1, documentId: 10 },
        { workspaceId: 2, documentId: 20 },
      ],
    });

    const hitsWs1 = await queryVectors(testCol, {
      queryEmbedding: embA,
      nResults: 5,
      where: { workspaceId: 1 },
    });
    expect(hitsWs1.length).toBe(1);
    expect(hitsWs1[0].id).toBe("ws1_doc1");

    // Update vector content
    await upsertVectors(testCol, {
      ids: ["ws1_doc1"],
      embeddings: [embA],
      documents: ["Payment gateway HTTP 503 updated resolution"],
      metadatas: [{ workspaceId: 1, documentId: 10 }],
    });

    const updatedHits = await queryVectors(testCol, {
      queryEmbedding: embA,
      nResults: 5,
      where: { workspaceId: 1 },
    });
    expect(updatedHits[0].document).toContain("updated resolution");

    // Delete vector
    await deleteVectorsByFilter(testCol, { documentId: 10 });
    const afterDelete = await queryVectors(testCol, {
      queryEmbedding: embA,
      nResults: 5,
      where: { workspaceId: 1 },
    });
    expect(afterDelete.length).toBe(0);
  });
});
