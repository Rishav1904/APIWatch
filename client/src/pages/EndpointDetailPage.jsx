import React, { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Bot,
  Download,
  Edit,
  Pause,
  Play,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { HealthBadge, IncidentStatusBadge, SeverityBadge } from "../components/StatusBadge.jsx";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { formatDateTime, formatDuration, formatRelativeTime } from "../utils/formatters.js";

const TABS = ["Overview", "Monitoring History", "Incidents", "Analytics", "AI Diagnosis", "Configuration"];

export function EndpointDetailPage() {
  const { endpointId } = useParams();
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("Overview");
  const [checking, setChecking] = useState(false);

  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const { data: epData, isLoading } = useQuery({
    queryKey: ["endpoint", activeWorkspaceId, endpointId],
    queryFn: () => api.endpoints.get(endpointId),
    enabled: Boolean(api),
  });

  const { data: dashData } = useQuery({
    queryKey: ["dashboard", activeWorkspaceId, "ep", endpointId],
    queryFn: () => api.dashboard({ range: "24h", endpointId }),
    enabled: Boolean(api),
  });

  const { data: historyData } = useQuery({
    queryKey: ["monitoring-history", activeWorkspaceId, endpointId],
    queryFn: () => api.monitoringResults({ endpointId, limit: 100 }),
    enabled: Boolean(api),
  });

  const { data: incData } = useQuery({
    queryKey: ["incidents", activeWorkspaceId, "ep", endpointId],
    queryFn: () => api.incidents.list({ endpointId, limit: 50 }),
    enabled: Boolean(api),
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ["endpoint", activeWorkspaceId, endpointId] });
    queryClient.invalidateQueries({ queryKey: ["dashboard", activeWorkspaceId] });
    queryClient.invalidateQueries({ queryKey: ["monitoring-history", activeWorkspaceId, endpointId] });
    queryClient.invalidateQueries({ queryKey: ["incidents", activeWorkspaceId] });
  };

  if (isLoading) return <LoadingSkeleton rows={6} />;
  const ep = epData?.endpoint;
  if (!ep) return <div className="p-6 text-sm text-red-500">Endpoint not found.</div>;

  const epRow = dashData?.endpointHealthTable?.find((e) => e.id === ep.id) || {};
  const results = historyData?.items || [];
  const incidents = incData?.items || [];
  const latencyChart = [...results].reverse().map((r) => ({
    time: new Date(r.checked_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    latency: r.response_time_ms,
    status: r.status_code || 0,
  }));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold">{ep.name}</h1>
            <HealthBadge status={ep.healthStatus} />
            {ep.isUnstable && (
              <span className="px-2 py-0.5 text-[11px] rounded-full bg-amber-500/15 text-amber-500 font-semibold">
                UNSTABLE / FLAPPING
              </span>
            )}
            <span className="px-2 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-slate-800">{ep.environment}</span>
          </div>
          <p className="text-xs text-slate-500 font-mono">
            <span className="font-semibold text-indigo-500">{ep.method}</span> {ep.url}
          </p>
          <p className="text-[11px] text-slate-400">
            Last checked: {formatRelativeTime(ep.lastCheckedAt)} · Next check: {formatDateTime(ep.nextCheckAt)} · Interval: {ep.intervalSeconds}s
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {can("ENDPOINT_WRITE") && (
            <>
              <button
                type="button"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  try {
                    await api.endpoints.checkNow(ep.id);
                    toast({ title: "Manual check executed", type: "success" });
                    refreshAll();
                  } catch (err) {
                    toast({ title: "Check failed", description: getErrorMessage(err), type: "error" });
                  } finally {
                    setChecking(false);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} /> Check Now
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    if (ep.enabled) await api.endpoints.pause(ep.id);
                    else await api.endpoints.resume(ep.id);
                    toast({ title: ep.enabled ? "Paused" : "Resumed", type: "info" });
                    refreshAll();
                  } catch (err) {
                    toast({ title: "Error", description: getErrorMessage(err), type: "error" });
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
              >
                {ep.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {ep.enabled ? "Pause" : "Resume"}
              </button>
              <Link
                to={`/app/endpoints/${ep.id}/edit`}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Edit className="h-3.5 w-3.5" /> Edit
              </Link>
            </>
          )}
          <button
            type="button"
            onClick={() => api.downloadCsv(api.exportMonitoringUrl({ endpointId: ep.id }), `endpoint-${ep.id}-history.csv`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        {[
          ["Latest Status", ep.lastStatusCode ?? ep.lastErrorCategory ?? "—"],
          ["Latest Latency", ep.lastLatencyMs !== null ? `${ep.lastLatencyMs} ms` : "—"],
          ["Uptime (24h)", epRow.uptimePercentage !== null && epRow.uptimePercentage !== undefined ? `${epRow.uptimePercentage}%` : "—"],
          ["P95 / P99", epRow.p95LatencyMs ? `${epRow.p95LatencyMs} / ${epRow.p99LatencyMs ?? "—"} ms` : "—"],
          ["Avg Latency", epRow.avgResponseTimeMs ? `${epRow.avgResponseTimeMs} ms` : "—"],
          ["Active Incidents", ep.activeIncidentCount ?? 0],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-3.5">
            <span className="text-slate-500 text-[11px]">{k}</span>
            <p className="mt-1 text-lg font-semibold">{v}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3.5 py-2 text-xs font-medium border-b-2 whitespace-nowrap ${
              tab === t
                ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <h3 className="text-sm font-semibold mb-3">Latency History (ms)</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={latencyChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="latency" name="Latency (ms)" stroke="#6366f1" fill="#6366f1" fillOpacity={0.2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-4">
            <h3 className="text-sm font-semibold">Availability Bars (Recent Checks)</h3>
            <div className="flex items-center gap-1 h-8">
              {[...results].slice(0, 40).reverse().map((r) => (
                <div
                  key={r.id}
                  title={`${formatDateTime(r.checked_at)} · ${r.status_code || r.error_category} · ${r.response_time_ms}ms`}
                  className={`h-8 flex-1 rounded-xs ${
                    !r.is_success ? "bg-red-500" : r.is_degraded ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                />
              ))}
            </div>
            <h4 className="text-xs font-semibold pt-2">Status Code Distribution</h4>
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dashData?.charts?.statusCodeChart || []}>
                  <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {tab === "Monitoring History" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Latency</th>
                <th className="px-4 py-2.5">Retries</th>
                <th className="px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5">{formatDateTime(r.checked_at)}</td>
                  <td className="px-4 py-2.5">
                    <span className={`font-mono font-semibold ${r.is_success ? "text-emerald-500" : "text-red-500"}`}>
                      {r.status_code || r.error_category}
                    </span>
                    {r.is_manual ? (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 font-semibold">
                        Manual
                      </span>
                    ) : null}
                    {r.is_seeded ? <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">SEEDED</span> : null}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{r.response_time_ms} ms</td>
                  <td className="px-4 py-2.5">{r.retry_count}</td>
                  <td className="px-4 py-2.5 text-slate-500">{r.error_message || (r.is_degraded ? "Degraded latency" : "OK")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "Incidents" && (
        <div className="space-y-3">
          {incidents.length === 0 ? (
            <p className="text-xs text-slate-500 p-6 text-center rounded-xl border border-slate-200 dark:border-slate-800">
              No incidents recorded for this endpoint.
            </p>
          ) : (
            incidents.map((inc) => (
              <Link
                key={inc.id}
                to={`/app/incidents/${inc.id}`}
                className="block rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 hover:border-indigo-500/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">#{inc.id} · {inc.title}</span>
                  <div className="flex items-center gap-2">
                    <SeverityBadge severity={inc.severity} />
                    <IncidentStatusBadge status={inc.status} />
                  </div>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {inc.failure_count} failures · Duration {formatDuration(inc.duration_seconds)} · {formatDateTime(inc.first_detected_at)}
                </p>
              </Link>
            ))
          )}
        </div>
      )}

      {tab === "Analytics" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <span className="text-slate-500">Total Failures (Window)</span>
            <p className="text-2xl font-semibold mt-1 text-red-500">{epRow.failedChecks ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <span className="text-slate-500">MTTR</span>
            <p className="text-2xl font-semibold mt-1">{formatDuration(dashData?.incidentMetrics?.mttrSeconds)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <span className="text-slate-500">MTTA</span>
            <p className="text-2xl font-semibold mt-1">{formatDuration(dashData?.incidentMetrics?.mttaSeconds)}</p>
          </div>
        </div>
      )}

      {tab === "AI Diagnosis" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 text-xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Bot className="h-4 w-4 text-indigo-500" /> AI Incident Diagnostics
            </h3>
            <Link
              to="/app/assistant"
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium"
            >
              Ask AI Assistant about this Endpoint
            </Link>
          </div>
          {incidents.length === 0 ? (
            <p className="text-slate-500">No incidents available to diagnose for this endpoint yet.</p>
          ) : (
            <div className="space-y-2">
              {incidents.slice(0, 5).map((inc) => (
                <div key={inc.id} className="flex items-center justify-between border border-slate-100 dark:border-slate-800 rounded-lg p-3">
                  <div>
                    <p className="font-medium">#{inc.id} · {inc.title}</p>
                    <p className="text-slate-500">{inc.root_cause || "Open incident details to generate citation-verified AI diagnosis"}</p>
                  </div>
                  <Link to={`/app/incidents/${inc.id}`} className="text-indigo-500 hover:underline font-medium">
                    Open Diagnosis →
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "Configuration" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 text-xs grid grid-cols-2 md:grid-cols-3 gap-4">
          {[
            ["Method", ep.method],
            ["Auth Type", ep.authType],
            ["Expected Status", (ep.expectedStatusCodes || [200]).join(", ")],
            ["Check Interval", `${ep.intervalSeconds}s`],
            ["Timeout", `${ep.timeoutMs} ms`],
            ["Max Acceptable Latency", `${ep.maxLatencyMs} ms`],
            ["Retries", ep.retryCount],
            ["Failure Threshold", ep.failureThreshold],
            ["Recovery Threshold", ep.recoveryThreshold],
          ].map(([k, v]) => (
            <div key={k}>
              <span className="text-slate-500">{k}</span>
              <p className="font-medium mt-0.5">{v}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
