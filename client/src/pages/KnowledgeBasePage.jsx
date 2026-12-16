import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  CheckCircle2,
  FilePlus2,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { formatDateTime } from "../utils/formatters.js";
import { useDebounce } from "../hooks/useDebounce.js";

const TABS = [
  "Technical Documents",
  "Runbooks",
  "Historical Incidents",
  "Verified Solutions",
  "Indexing Activity",
];

export function KnowledgeBasePage() {
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [tab, setTab] = useState("Technical Documents");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [showCreate, setShowCreate] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [docForm, setDocForm] = useState({ title: "", docType: "RUNBOOK", content: "" });
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadDocType, setUploadDocType] = useState("TECHNICAL_DOC");
  const [submitting, setSubmitting] = useState(false);

  const { data: overview } = useQuery({
    queryKey: ["kb-overview", activeWorkspaceId],
    queryFn: () => api.knowledge.overview(),
    enabled: Boolean(api),
  });

  const { data: docsData, isLoading: docsLoading } = useQuery({
    queryKey: ["kb-docs", activeWorkspaceId, tab, debouncedSearch],
    queryFn: () =>
      api.knowledge.documents({
        docType: tab === "Runbooks" ? "RUNBOOK" : tab === "Technical Documents" ? "TECHNICAL_DOC" : undefined,
        search: debouncedSearch || undefined,
      }),
    enabled: Boolean(api && (tab === "Technical Documents" || tab === "Runbooks")),
  });

  const { data: histData, isLoading: histLoading } = useQuery({
    queryKey: ["kb-incidents", activeWorkspaceId, tab, debouncedSearch],
    queryFn: () =>
      api.knowledge.historicalIncidents({
        verifiedOnly: tab === "Verified Solutions",
        search: debouncedSearch || undefined,
      }),
    enabled: Boolean(api && (tab === "Historical Incidents" || tab === "Verified Solutions")),
  });

  const { data: jobsData, isLoading: jobsLoading } = useQuery({
    queryKey: ["kb-jobs", activeWorkspaceId],
    queryFn: () => api.knowledge.jobs(),
    enabled: Boolean(api && tab === "Indexing Activity"),
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ["kb-overview", activeWorkspaceId] });
    queryClient.invalidateQueries({ queryKey: ["kb-docs", activeWorkspaceId] });
    queryClient.invalidateQueries({ queryKey: ["kb-incidents", activeWorkspaceId] });
    queryClient.invalidateQueries({ queryKey: ["kb-jobs", activeWorkspaceId] });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Self-Updating Knowledge Base</h1>
          <p className="text-xs text-slate-500">
            Runbooks, technical PDFs/Markdown, and automatically indexed incident resolutions for RAG diagnosis.
          </p>
        </div>
        {can("DOC_WRITE") && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setShowUpload((v) => !v);
                setShowCreate(false);
              }}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Upload className="h-3.5 w-3.5" /> Upload File
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCreate((v) => !v);
                setShowUpload(false);
              }}
              className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> New Runbook
            </button>
          </div>
        )}
      </div>

      {/* Overview Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        {[
          ["Indexed Docs", `${overview?.indexedDocuments ?? 0}/${overview?.totalDocuments ?? 0}`],
          ["Indexed Incidents", overview?.totalIndexedIncidents ?? 0],
          ["Verified Solutions", overview?.verifiedResolutions ?? 0],
          ["Pending Jobs", overview?.pendingIndexingJobs ?? 0],
          ["Failed Jobs", overview?.failedIndexingJobs ?? 0],
          ["Last Sync", overview?.lastSynchronizationAt ? formatDateTime(overview.lastSynchronizationAt) : "Pending"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-3.5">
            <span className="text-slate-500 text-[11px]">{k}</span>
            <p className="mt-1 text-base font-semibold truncate">{v}</p>
          </div>
        ))}
      </div>

      {/* Create Runbook Form */}
      {showCreate && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSubmitting(true);
            try {
              await api.knowledge.createDocument({
                title: docForm.title,
                docType: docForm.docType,
                sourceFormat: "MARKDOWN",
                content: docForm.content,
              });
              toast({ title: "Document created and queued for ChromaDB indexing", type: "success" });
              setDocForm({ title: "", docType: "RUNBOOK", content: "" });
              setShowCreate(false);
              refreshAll();
            } catch (err) {
              toast({ title: "Create failed", description: getErrorMessage(err), type: "error" });
            } finally {
              setSubmitting(false);
            }
          }}
          className="rounded-xl border border-indigo-500/30 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={docForm.title}
              onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
              placeholder="Document Title"
              className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
            <select
              value={docForm.docType}
              onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="RUNBOOK">Runbook</option>
              <option value="TECHNICAL_DOC">Technical Document</option>
            </select>
          </div>
          <textarea
            required
            minLength={10}
            rows={6}
            value={docForm.content}
            onChange={(e) => setDocForm({ ...docForm, content: e.target.value })}
            placeholder="Write symptoms, verification commands, and safe recovery steps (Markdown supported). Omit secrets."
            className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-1.5 rounded bg-indigo-600 text-white font-medium">
              {submitting ? "Saving..." : "Save & Index"}
            </button>
          </div>
        </form>
      )}

      {/* Upload File Form */}
      {showUpload && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!uploadFile) return;
            setSubmitting(true);
            try {
              const fd = new FormData();
              fd.append("file", uploadFile);
              if (uploadTitle) fd.append("title", uploadTitle);
              fd.append("docType", uploadDocType);
              await api.knowledge.uploadDocument(fd);
              toast({ title: "File uploaded and queued for chunking & embedding", type: "success" });
              setUploadFile(null);
              setUploadTitle("");
              setShowUpload(false);
              refreshAll();
            } catch (err) {
              toast({ title: "Upload failed", description: getErrorMessage(err), type: "error" });
            } finally {
              setSubmitting(false);
            }
          }}
          className="rounded-xl border border-indigo-500/30 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs"
        >
          <p className="font-medium">Upload PDF, TXT, or Markdown (.md) file (Max 10 MB)</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="file"
              required
              accept=".pdf,.txt,.md,.markdown"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
            />
            <input
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="Title (optional)"
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
            <select
              value={uploadDocType}
              onChange={(e) => setUploadDocType(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="TECHNICAL_DOC">Technical Document</option>
              <option value="RUNBOOK">Runbook</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowUpload(false)} className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-1.5 rounded bg-indigo-600 text-white font-medium">
              {submitting ? "Uploading..." : "Upload & Index"}
            </button>
          </div>
        </form>
      )}

      {/* Tabs & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-2">
        <div className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                tab === t ? "bg-indigo-600 text-white" : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs w-64">
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search knowledge..." className="bg-transparent outline-none w-full" />
        </div>
      </div>

      {/* Tab Content */}
      {(tab === "Technical Documents" || tab === "Runbooks") && (
        docsLoading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(docsData?.items || []).map((doc) => (
              <div key={doc.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 text-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/app/knowledge/documents/${doc.id}`} className="text-sm font-semibold hover:text-indigo-500 flex items-center gap-1.5">
                    <BookOpen className="h-4 w-4 text-indigo-500 shrink-0" />
                    <span>{doc.title}</span>
                  </Link>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      doc.indexing_status === "INDEXED"
                        ? "bg-emerald-500/15 text-emerald-500"
                        : doc.indexing_status === "FAILED"
                          ? "bg-red-500/15 text-red-500"
                          : "bg-amber-500/15 text-amber-500"
                    }`}
                  >
                    {doc.indexing_status}
                  </span>
                </div>
                <p className="text-slate-500 line-clamp-2">{doc.preview}</p>
                <div className="flex items-center justify-between pt-2 text-[11px] text-slate-400">
                  <span>{doc.source_format} · v{doc.version} · {doc.chunk_count} chunks</span>
                  <div className="flex items-center gap-2">
                    {can("DOC_WRITE") && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.knowledge.reindexDocument(doc.id);
                          toast({ title: "Queued for reindexing", type: "info" });
                          refreshAll();
                        }}
                        className="text-indigo-500 hover:underline inline-flex items-center gap-1"
                      >
                        <RefreshCw className="h-3 w-3" /> Reindex
                      </button>
                    )}
                    <Link to={`/app/knowledge/documents/${doc.id}`} className="text-slate-600 dark:text-slate-300 hover:underline">
                      View →
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {(tab === "Historical Incidents" || tab === "Verified Solutions") && (
        histLoading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <div className="space-y-3">
            {(histData?.items || []).map((item) => (
              <div key={item.incident_id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to={`/app/incidents/${item.incident_id}`} className="text-sm font-semibold hover:text-indigo-500">
                    Incident #{item.incident_id} · {item.title}
                  </Link>
                  <div className="flex items-center gap-2">
                    {item.is_verified ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Verified Solution
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-500/15 text-slate-400 text-[10px]">
                        Unverified ({item.resolution_type || "AUTO"})
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-400 text-[10px]">
                      {item.indexing_status || "PENDING"}
                    </span>
                  </div>
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  <strong>Root Cause:</strong> {item.root_cause || "Not documented yet"}
                </p>
                <p className="text-slate-500 whitespace-pre-wrap">
                  <strong>Resolution:</strong> {item.resolution_steps || "Auto-recovered without manual steps"}
                </p>
                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                  <span>{item.endpoint_name} · {item.failure_category} · Resolved {formatDateTime(item.resolved_at)}</span>
                  <div className="flex gap-3">
                    {can("DOC_WRITE") && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.knowledge.reindexIncident(item.incident_id);
                          toast({ title: "Incident queued for vector reindex", type: "info" });
                          refreshAll();
                        }}
                        className="text-indigo-500 hover:underline"
                      >
                        Reindex
                      </button>
                    )}
                    <Link to={`/app/incidents/${item.incident_id}`} className="text-indigo-500 hover:underline">
                      Edit / Verify →
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {tab === "Indexing Activity" && (
        jobsLoading ? (
          <LoadingSkeleton rows={4} />
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-2.5">Job</th>
                  <th className="px-4 py-2.5">Target</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Attempts</th>
                  <th className="px-4 py-2.5">Error</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(jobsData?.items || []).map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-2.5 font-mono">#{j.id}</td>
                    <td className="px-4 py-2.5">{j.target_type} · {j.target_title || `#${j.target_id}`}</td>
                    <td className="px-4 py-2.5 font-mono">{j.action}</td>
                    <td className="px-4 py-2.5">{j.status}</td>
                    <td className="px-4 py-2.5">{j.attempts}/{j.max_attempts}</td>
                    <td className="px-4 py-2.5 text-red-500 max-w-xs truncate">{j.last_error || "—"}</td>
                    <td className="px-4 py-2.5 text-right">
                      {j.status === "FAILED" && can("DOC_WRITE") && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.knowledge.retryJob(j.id);
                            toast({ title: "Job queued for retry", type: "info" });
                            refreshAll();
                          }}
                          className="text-indigo-500 hover:underline"
                        >
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}
