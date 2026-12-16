import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Edit, RefreshCw, Save, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { MarkdownRenderer } from "../components/MarkdownRenderer.jsx";
import { ConfirmDialog } from "../components/ConfirmDialog.jsx";
import { formatDateTime } from "../utils/formatters.js";

export function DocumentViewerPage() {
  const { documentId } = useParams();
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["kb-doc", activeWorkspaceId, documentId],
    queryFn: async () => {
      const res = await api.knowledge.getDocument(documentId);
      setTitle(res.document.title);
      setContent(res.document.content);
      return res;
    },
    enabled: Boolean(api),
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  const doc = data?.document;
  if (!doc) return <div className="p-6 text-sm text-red-500">Document not found.</div>;

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">{doc.title}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {doc.doc_type} · {doc.source_format} · v{doc.version} · Indexing: <strong>{doc.indexing_status}</strong> · Updated {formatDateTime(doc.updated_at)}
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          {can("DOC_WRITE") && (
            <>
              <button
                type="button"
                onClick={async () => {
                  await api.knowledge.reindexDocument(doc.id);
                  toast({ title: "Queued for reindexing", type: "info" });
                  queryClient.invalidateQueries({ queryKey: ["kb-doc", activeWorkspaceId, documentId] });
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reindex
              </button>
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1"
              >
                <Edit className="h-3.5 w-3.5" /> {editing ? "Cancel" : "Edit"}
              </button>
            </>
          )}
          {can("DOC_DELETE") && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="px-3 py-1.5 rounded-lg border border-red-500/30 text-red-500 inline-flex items-center gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.knowledge.updateDocument(doc.id, { title, content });
              toast({ title: "Document updated & reindexing queued", type: "success" });
              setEditing(false);
              queryClient.invalidateQueries({ queryKey: ["kb-doc", activeWorkspaceId, documentId] });
            } catch (err) {
              toast({ title: "Update failed", description: getErrorMessage(err), type: "error" });
            }
          }}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs"
        >
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-medium" />
          <textarea rows={14} value={content} onChange={(e) => setContent(e.target.value)} className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono" />
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium inline-flex items-center gap-1.5">
              <Save className="h-3.5 w-3.5" /> Save Changes
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-6">
          <MarkdownRenderer content={doc.content} />
        </div>
      )}

      {/* Vector Chunks Inspector */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs">
        <h3 className="text-sm font-semibold">Indexed Vector Chunks ({data?.chunks?.length || 0})</h3>
        {(data?.chunks || []).length === 0 ? (
          <p className="text-slate-500">Chunks will appear here once ChromaDB indexing completes.</p>
        ) : (
          <div className="space-y-2">
            {data.chunks.map((c) => (
              <div key={c.id} className="rounded-lg border border-slate-100 dark:border-slate-800 p-3">
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span className="font-mono">{c.vector_id}</span>
                  <span>Model: {c.embedding_model} {c.page_number ? `· Page ${c.page_number}` : ""}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{c.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        danger
        title="Delete Document"
        message="Delete this document and remove all its vector embeddings from ChromaDB?"
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await api.knowledge.deleteDocument(doc.id);
          toast({ title: "Document deleted", type: "info" });
          navigate("/app/knowledge");
        }}
      />
    </div>
  );
}
