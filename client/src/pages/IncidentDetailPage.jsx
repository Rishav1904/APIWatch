import React, { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Copy,
  FileText,
  GitBranch,
  History,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Waves,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocketEvent } from "../context/SocketContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { workspaceApi, wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { IncidentStatusBadge, SeverityBadge } from "../components/StatusBadge.jsx";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { formatDateTime, formatDuration } from "../utils/formatters.js";

function CitationChips({ citations = [], evidenceMap, onSelectCitation }) {
  if (!citations || citations.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1 ml-1.5 align-middle">
      {citations.map((key) => {
        const ev = evidenceMap.get(key);
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelectCitation(ev || { citation_key: key, title: `Evidence ${key}`, excerpt: "Evidence details" })}
            title={ev ? `${ev.evidence_type}: ${ev.title}` : key}
            className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30 font-mono text-[10px] font-semibold hover:bg-indigo-500/25"
          >
            [{key}]
          </button>
        );
      })}
    </span>
  );
}

export function IncidentDetailPage() {
  const { incidentId } = useParams();
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [commentText, setCommentText] = useState("");
  const [isInvestigationNote, setIsInvestigationNote] = useState(false);
  const [rootCause, setRootCause] = useState("");
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [verifyRootCause, setVerifyRootCause] = useState(true);
  const [diagnosing, setDiagnosing] = useState(false);
  const [selectedDiagnosisIdx, setSelectedDiagnosisIdx] = useState(0);
  const [drawerEvidence, setDrawerEvidence] = useState(null);
  const [actualRootCauseInput, setActualRootCauseInput] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["incident", activeWorkspaceId, incidentId],
    queryFn: async () => {
      const res = await api.incidents.get(incidentId);
      setRootCause((prev) => prev || res.incident.root_cause || "");
      setResolutionNotes((prev) => prev || res.incident.resolution_notes || "");
      return res;
    },
    enabled: Boolean(api),
  });

  const { data: diagListData } = useQuery({
    queryKey: ["incident-diagnoses", activeWorkspaceId, incidentId],
    queryFn: () => api.incidents.diagnoses(incidentId),
    enabled: Boolean(api),
  });

  const { data: membersData } = useQuery({
    queryKey: ["workspace-members", activeWorkspaceId],
    queryFn: () => workspaceApi.members(activeWorkspaceId),
    enabled: Boolean(activeWorkspaceId),
  });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["incident", activeWorkspaceId, incidentId] });
    queryClient.invalidateQueries({ queryKey: ["incident-diagnoses", activeWorkspaceId, incidentId] });
  }, [queryClient, activeWorkspaceId, incidentId]);

  useSocketEvent("incident:updated", refresh);
  useSocketEvent("incident:resolved", refresh);
  useSocketEvent("diagnosis:completed", refresh);

  const handleTransition = async (action, extra = {}) => {
    try {
      await api.incidents.transition(incidentId, { action, ...extra });
      toast({ title: `Incident ${action.toLowerCase()}d`, type: "success" });
      refresh();
    } catch (err) {
      toast({ title: "Transition failed", description: getErrorMessage(err), type: "error" });
    }
  };

  const handleGenerateDiagnosis = async (forceRegenerate = false) => {
    setDiagnosing(true);
    try {
      const res = await api.incidents.diagnose(incidentId, forceRegenerate);
      setSelectedDiagnosisIdx(0);
      toast({
        title: res.diagnosis?.cached ? "Loaded cached diagnosis (unchanged evidence)" : "AI diagnosis generated",
        type: "success",
      });
      refresh();
    } catch (err) {
      toast({ title: "Diagnosis failed", description: getErrorMessage(err), type: "error" });
    } finally {
      setDiagnosing(false);
    }
  };

  if (isLoading) return <LoadingSkeleton rows={8} />;
  const inc = data?.incident;
  if (!inc) return <div className="p-6 text-sm text-red-500">Incident not found.</div>;

  const diagnoses = diagListData?.diagnoses || [];
  const activeDiag = diagnoses[selectedDiagnosisIdx] || null;
  const evidenceMap = new Map((activeDiag?.evidence || []).map((e) => [e.citation_key, e]));
  const relatedResults = data?.relatedResults || [];

  const occurrenceData = [...relatedResults]
    .slice(0, 20)
    .reverse()
    .map((r) => ({
      time: new Date(r.checked_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      failures: r.is_success ? 0 : 1,
      latency: r.response_time_ms,
    }));

  const recoveryTarget = inc.endpoint_recovery_threshold || 2;
  const recoveryPct = Math.min(100, Math.round(((inc.consecutive_successes || 0) / recoveryTarget) * 100));

  return (
    <div className="space-y-6">
      {/* Top Incident Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-slate-400">#{inc.id}</span>
              <h1 className="text-lg font-semibold">{inc.title}</h1>
              <SeverityBadge severity={inc.severity} />
              <IncidentStatusBadge status={inc.status} />
              {inc.is_flapping ? (
                <span className="px-2 py-0.5 text-[10px] rounded-full bg-amber-500/15 text-amber-500 font-semibold">
                  UNSTABLE / FLAPPING
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Endpoint:{" "}
              <Link to={`/app/endpoints/${inc.endpoint_id}`} className="text-indigo-500 hover:underline font-medium">
                {inc.endpoint_name}
              </Link>{" "}
              ({inc.endpoint_method} {inc.endpoint_url}) · Signature: <span className="font-mono">{inc.error_signature}</span>
            </p>
          </div>

          {can("INCIDENT_INVESTIGATE") && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {inc.status === "OPEN" && (
                <button
                  type="button"
                  onClick={() => handleTransition("ACKNOWLEDGE")}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium"
                >
                  Acknowledge
                </button>
              )}
              {(inc.status === "OPEN" || inc.status === "ACKNOWLEDGED") && (
                <button
                  type="button"
                  onClick={() => handleTransition("INVESTIGATE")}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
                >
                  Start Investigation
                </button>
              )}
              {inc.status !== "RESOLVED" ? (
                <button
                  type="button"
                  onClick={() =>
                    handleTransition("RESOLVE", {
                      rootCause: rootCause || undefined,
                      resolutionNotes: resolutionNotes || undefined,
                      verifyRootCause,
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleTransition("REOPEN")}
                  className="px-3 py-1.5 rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10 font-medium inline-flex items-center gap-1"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reopen
                </button>
              )}
              <select
                value={inc.assigned_to || ""}
                disabled={inc.status === "RESOLVED"}
                onChange={(e) => handleTransition("ASSIGN", { assignedTo: e.target.value ? Number(e.target.value) : null })}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50"
              >
                <option value="">Unassigned</option>
                {(membersData?.members || []).map((m) => (
                  <option key={m.user_id} value={m.user_id}>{m.name}</option>
                ))}
              </select>
              {inc.status !== "RESOLVED" && (
                <select
                  aria-label="Severity"
                  value={inc.severity}
                  onChange={(e) => handleTransition("CHANGE_SEVERITY", { severity: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((sev) => (
                    <option key={sev} value={sev}>Severity: {sev}</option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>

        {/* Deduplication & Recovery Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <span className="text-slate-500 text-[11px]">First Detected</span>
            <p className="font-medium mt-0.5">{formatDateTime(inc.first_detected_at)}</p>
          </div>
          <div>
            <span className="text-slate-500 text-[11px]">Last Detected</span>
            <p className="font-medium mt-0.5">{formatDateTime(inc.last_detected_at)}</p>
          </div>
          <div>
            <span className="text-slate-500 text-[11px]">Failure Count</span>
            <p className="font-semibold text-red-500 mt-0.5">{inc.failure_count}</p>
          </div>
          <div>
            <span className="text-slate-500 text-[11px]">Duration</span>
            <p className="font-medium mt-0.5">
              {inc.duration_seconds !== null ? formatDuration(inc.duration_seconds) : "Ongoing"}
            </p>
          </div>
          <div>
            <span className="text-slate-500 text-[11px]">Failure Category</span>
            <p className="font-mono font-medium mt-0.5">{inc.failure_category}</p>
          </div>
          <div>
            <span className="text-slate-500 text-[11px]">Auto-Recovery Progress</span>
            <div className="mt-1 flex items-center gap-2">
              <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-emerald-500 transition-all" style={{ width: `${recoveryPct}%` }} />
              </div>
              <span className="text-[11px] font-mono">
                {inc.consecutive_successes || 0}/{recoveryTarget}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Left (AI Diagnosis + Dependency + Occurrences) / Right (Resolution + Timeline + Comments) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* AI Diagnosis with Evidence Citations Panel */}
          <div className="rounded-xl border border-indigo-500/30 bg-white dark:bg-[#0d121f] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-indigo-600/15 text-indigo-500 flex items-center justify-center">
                  <Bot className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">AI Failure Diagnosis & Evidence Citations</h2>
                  <p className="text-[11px] text-slate-500">
                    Grounded in monitoring telemetry, anomaly baselines, dependency graph, runbooks & past incidents.
                  </p>
                </div>
              </div>
              {can("AI_ACCESS") && (
                <button
                  type="button"
                  disabled={diagnosing}
                  onClick={() => handleGenerateDiagnosis(diagnoses.length > 0)}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
                >
                  {diagnosing ? "Analyzing Evidence..." : diagnoses.length > 0 ? "Regenerate Diagnosis" : "Generate Diagnosis"}
                </button>
              )}
            </div>

            {diagnoses.length > 1 && (
              <div className="flex items-center gap-2 text-xs">
                <History className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-slate-500">Versions:</span>
                {diagnoses.map((d, idx) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDiagnosisIdx(idx)}
                    className={`px-2 py-0.5 rounded border ${
                      selectedDiagnosisIdx === idx
                        ? "border-indigo-500 bg-indigo-500/15 text-indigo-500"
                        : "border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    v{diagnoses.length - idx} ({d.mode === "GEMINI_RAG" ? "Gemini" : "Rules"})
                  </button>
                ))}
              </div>
            )}

            {!activeDiag ? (
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500">
                Click <strong>Generate Diagnosis</strong> to assemble evidence from MySQL + ChromaDB and synthesize cited root causes.
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                {/* Metadata bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 px-3 py-2 border border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded font-medium ${activeDiag.mode === "GEMINI_RAG" ? "bg-indigo-500/15 text-indigo-400" : "bg-amber-500/15 text-amber-500"}`}>
                      {activeDiag.mode === "GEMINI_RAG" ? `Gemini RAG · ${activeDiag.model_name}` : "Rule-Based Fallback (No AI Key/Quota)"}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
                      Confidence: <strong className="uppercase">{activeDiag.confidence_label}</strong>
                    </span>
                    <span className="text-slate-500">{activeDiag.generation_duration_ms} ms</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(JSON.stringify(activeDiag.result, null, 2));
                      toast({ title: "Copied diagnosis JSON", type: "success" });
                    }}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </button>
                </div>

                {/* 1. Summary */}
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1">1. Incident Summary</h3>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{activeDiag.result.summary}</p>
                </div>

                {/* 2. Observed Facts */}
                {(activeDiag.result.observations || []).length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5">2. Observed Facts</h3>
                    <ul className="space-y-1.5 list-disc pl-4">
                      {activeDiag.result.observations.map((obs, idx) => (
                        <li key={idx} className="text-slate-700 dark:text-slate-300">
                          {obs.statement}
                          <CitationChips citations={obs.citations} evidenceMap={evidenceMap} onSelectCitation={setDrawerEvidence} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* 3. Possible Root Causes */}
                {(activeDiag.result.possibleRootCauses || []).length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5">3. Possible Root Causes (Hypotheses)</h3>
                    <div className="space-y-2">
                      {activeDiag.result.possibleRootCauses.map((rc, idx) => (
                        <div key={idx} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{rc.cause}</span>
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-500 uppercase text-[10px] font-semibold">
                              {rc.confidence} confidence
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-400 mt-1">
                            {rc.reasoning}
                            <CitationChips citations={rc.citations} evidenceMap={evidenceMap} onSelectCitation={setDrawerEvidence} />
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. Recommended Troubleshooting Steps */}
                {(activeDiag.result.recommendedActions || []).length > 0 && (
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-1.5">4. Recommended Troubleshooting Steps</h3>
                    <ol className="space-y-2">
                      {activeDiag.result.recommendedActions.map((act, idx) => (
                        <li key={idx} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex gap-2.5">
                          <span className="h-5 w-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {act.priority || idx + 1}
                          </span>
                          <div>
                            <p className="font-medium">
                              {act.action}
                              <CitationChips citations={act.citations} evidenceMap={evidenceMap} onSelectCitation={setDrawerEvidence} />
                            </p>
                            <p className="text-slate-500 mt-0.5">{act.reason}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* 5 & 6. Similar Historical Incidents & Missing Evidence / Limitations */}
                {(activeDiag.result.similarIncidents || []).length > 0 && (
                  <div>
                    <h3 className="font-semibold mb-1.5">5. Similar Historical Incidents</h3>
                    <div className="space-y-1.5">
                      {activeDiag.result.similarIncidents.map((si, idx) => (
                        <div key={idx} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                          <div className="flex items-center justify-between">
                            <span className="font-medium">{si.title}</span>
                            {si.incidentId && (
                              <Link to={`/app/incidents/${si.incidentId}`} className="text-indigo-500 hover:underline">
                                View #{si.incidentId} →
                              </Link>
                            )}
                          </div>
                          <p className="text-slate-500 mt-0.5">
                            {si.resolutionSummary}
                            <CitationChips citations={si.citations} evidenceMap={evidenceMap} onSelectCitation={setDrawerEvidence} />
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 7. Supporting Evidence Registry */}
                <div>
                  <h3 className="font-semibold mb-1.5">6. Supporting Evidence Registry (Click to inspect source)</h3>
                  <div className="flex flex-wrap gap-2">
                    {(activeDiag.evidence || []).map((ev) => (
                      <button
                        key={ev.citation_key}
                        type="button"
                        onClick={() => setDrawerEvidence(ev)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-indigo-500 text-left flex items-center gap-1.5"
                      >
                        <span className="font-mono font-semibold text-indigo-500">[{ev.citation_key}]</span>
                        <span className="truncate max-w-[200px]">{ev.title}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 8 & 9. Missing Information & Limitations */}
                {((activeDiag.result.missingEvidence || []).length > 0 || (activeDiag.result.limitations || []).length > 0) && (
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3 space-y-1 text-[11px] text-slate-500">
                    {(activeDiag.result.missingEvidence || []).map((m, i) => (
                      <p key={`m-${i}`}>• Missing Evidence: {m}</p>
                    ))}
                    {(activeDiag.result.limitations || []).map((l, i) => (
                      <p key={`l-${i}`}>• Limitation: {l}</p>
                    ))}
                  </div>
                )}

                {/* Developer Feedback & Root Cause Verification */}
                {can("INCIDENT_INVESTIGATE") && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">Was this diagnosis accurate?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.incidents.feedback(activeDiag.id, { rating: "HELPFUL" });
                          toast({ title: "Feedback recorded", type: "success" });
                          refresh();
                        }}
                        className="px-2.5 py-1 rounded border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 inline-flex items-center gap-1"
                      >
                        <ThumbsUp className="h-3.5 w-3.5" /> Helpful
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.incidents.feedback(activeDiag.id, { rating: "INCORRECT" });
                          toast({ title: "Feedback recorded", type: "info" });
                          refresh();
                        }}
                        className="px-2.5 py-1 rounded border border-red-500/30 text-red-500 hover:bg-red-500/10 inline-flex items-center gap-1"
                      >
                        <ThumbsDown className="h-3.5 w-3.5" /> Incorrect
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={actualRootCauseInput}
                        onChange={(e) => setActualRootCauseInput(e.target.value)}
                        placeholder="Verify actual root cause..."
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent w-56"
                      />
                      <button
                        type="button"
                        disabled={!actualRootCauseInput.trim()}
                        onClick={async () => {
                          await api.incidents.feedback(activeDiag.id, {
                            rating: "HELPFUL",
                            actualRootCause: actualRootCauseInput,
                            verifyRootCause: true,
                          });
                          setRootCause(actualRootCauseInput);
                          setActualRootCauseInput("");
                          toast({ title: "Root cause verified and queued for KB indexing", type: "success" });
                          refresh();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 text-white font-medium disabled:opacity-40"
                      >
                        Verify Root Cause
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dependency Analysis Card */}
          {(data?.dependencyAnalyses || []).length > 0 && (
            <div className="rounded-xl border border-purple-500/30 bg-white dark:bg-[#0d121f] p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold flex items-center gap-1.5 text-purple-500">
                  <GitBranch className="h-4 w-4" /> Dependency Failure Correlation
                </h3>
                <Link to="/app/dependencies" className="text-indigo-500 hover:underline">Open Service Map →</Link>
              </div>
              {data.dependencyAnalyses.map((da) => (
                <div key={da.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between">
                  <div>
                    <p className="font-medium">
                      Suspected Upstream: <strong>{da.upstream_service_name}</strong>
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      Correlation Score (not causation): <strong>{da.correlation_score}/100</strong>
                    </p>
                  </div>
                  {da.suspected_upstream_endpoint_id && (
                    <Link to={`/app/endpoints/${da.suspected_upstream_endpoint_id}`} className="text-indigo-500 hover:underline">
                      Inspect Upstream →
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Failure Occurrence Chart */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <h3 className="text-sm font-semibold mb-3">Incident Occurrence & Latency Window</h3>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={occurrenceData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="latency" name="Latency (ms)" fill="#6366f1" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Right Column: Resolution Notes + Chronological Timeline + Comments */}
        <div className="space-y-5">
          {/* Root Cause & Resolution Notes */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-500" /> Root Cause & Resolution Knowledge
            </h3>
            <div>
              <label className="block font-medium mb-1">Root Cause</label>
              <textarea
                rows={2}
                disabled={!can("INCIDENT_INVESTIGATE")}
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                placeholder="e.g. Database connection pool exhaustion due to unclosed handles"
                className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Resolution Steps</label>
              <textarea
                rows={3}
                disabled={!can("INCIDENT_INVESTIGATE")}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Steps taken to mitigate and verify recovery..."
                className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
            {can("INCIDENT_INVESTIGATE") && (
              <>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={verifyRootCause}
                    onChange={(e) => setVerifyRootCause(e.target.checked)}
                  />
                  <span>Mark root cause as human-verified for Knowledge Base RAG</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    handleTransition("UPDATE_NOTES", {
                      rootCause,
                      resolutionNotes,
                      verifyRootCause,
                    })
                  }
                  className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-medium hover:bg-slate-800 dark:hover:bg-slate-700"
                >
                  Save Knowledge & Sync Vector DB
                </button>
              </>
            )}
          </div>

          {/* Chronological Timeline */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold">Chronological Timeline</h3>
            <div className="space-y-3 border-l-2 border-slate-200 dark:border-slate-800 pl-3.5 ml-1.5">
              {(data?.events || []).map((ev) => (
                <div key={ev.id} className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-indigo-500 ring-4 ring-white dark:ring-[#0d121f]" />
                  <p className="font-medium text-slate-800 dark:text-slate-200">{ev.message}</p>
                  <p className="text-[10px] text-slate-400">
                    {ev.event_type} · {ev.actor_name || "System"} · {formatDateTime(ev.created_at)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Comments & Investigation Notes */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <MessageSquare className="h-4 w-4 text-slate-400" /> Investigation Comments
            </h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {(data?.comments || []).map((c) => (
                <div key={c.id} className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold">{c.user_name || "Engineer"}</span>
                    <span className="text-slate-400">{formatDateTime(c.created_at)}</span>
                  </div>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{c.comment}</p>
                </div>
              ))}
            </div>
            {can("INCIDENT_INVESTIGATE") && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!commentText.trim()) return;
                  await api.incidents.addComment(incidentId, {
                    comment: commentText,
                    isInvestigationNote,
                  });
                  setCommentText("");
                  refresh();
                }}
                className="space-y-2"
              >
                <textarea
                  rows={2}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add comment or investigation observation..."
                  className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                />
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      checked={isInvestigationNote}
                      onChange={(e) => setIsInvestigationNote(e.target.checked)}
                    />
                    Investigation note
                  </label>
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium"
                  >
                    Post
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Expandable Evidence Source Drawer */}
      {drawerEvidence && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] shadow-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-500 font-mono text-xs font-semibold">
                [{drawerEvidence.citation_key}]
              </span>
              <span className="text-xs font-semibold uppercase text-slate-500">{drawerEvidence.evidence_type}</span>
            </div>
            <button type="button" onClick={() => setDrawerEvidence(null)} className="p-1 text-slate-400 hover:text-slate-600">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 flex-1 overflow-y-auto space-y-4 text-xs">
            <h3 className="text-sm font-semibold">{drawerEvidence.title}</h3>
            <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3.5 leading-relaxed whitespace-pre-wrap">
              {drawerEvidence.excerpt}
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              {drawerEvidence.evidence_type === "DOCUMENT" || drawerEvidence.evidence_type === "RUNBOOK" ? (
                drawerEvidence.source_id && (
                  <button
                    type="button"
                    onClick={() => navigate(`/app/knowledge/documents/${drawerEvidence.source_id}`)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium inline-flex items-center gap-1.5"
                  >
                    <FileText className="h-3.5 w-3.5" /> Open Full Document
                  </button>
                )
              ) : drawerEvidence.evidence_type === "HISTORICAL_INCIDENT" ? (
                drawerEvidence.source_id && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerEvidence(null);
                      navigate(`/app/incidents/${drawerEvidence.source_id}`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium inline-flex items-center gap-1.5"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" /> Open Historical Incident #{drawerEvidence.source_id}
                  </button>
                )
              ) : drawerEvidence.evidence_type === "ANOMALY" ? (
                <button
                  type="button"
                  onClick={() => navigate("/app/anomalies")}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium inline-flex items-center gap-1.5"
                >
                  <Waves className="h-3.5 w-3.5" /> Open Anomaly Chart
                </button>
              ) : drawerEvidence.evidence_type === "DEPENDENCY" ? (
                <button
                  type="button"
                  onClick={() => navigate("/app/dependencies")}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 text-white font-medium inline-flex items-center gap-1.5"
                >
                  <GitBranch className="h-3.5 w-3.5" /> Open Dependency Map
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(`/app/endpoints/${inc.endpoint_id}`)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-medium"
                >
                  Open Endpoint Monitoring
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
