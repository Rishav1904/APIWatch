import React, { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Clock,
  FlaskConical,
  Gauge,
  Play,
  RotateCcw,
  Server,
  ShieldAlert,
  Waves,
  XCircle,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocketEvent } from "../context/SocketContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { healthApi, wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { HealthBadge, SeverityBadge, IncidentStatusBadge } from "../components/StatusBadge.jsx";
import { CardGridSkeleton, LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { formatDuration, formatRelativeTime } from "../utils/formatters.js";

const RANGES = [
  { id: "1h", label: "1h" },
  { id: "6h", label: "6h" },
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
];

export function DashboardPage() {
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [range, setRange] = useState("24h");
  const [customRange, setCustomRange] = useState({ from: "", to: "" });
  const [showCustom, setShowCustom] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const { data: sysHealth } = useQuery({
    queryKey: ["system-health"],
    queryFn: () => healthApi.status(),
    staleTime: 60000,
  });

  const queryParams = showCustom && customRange.from && customRange.to
    ? { from: new Date(customRange.from).toISOString(), to: new Date(customRange.to).toISOString(), range: "custom" }
    : { range };

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard", activeWorkspaceId, queryParams],
    queryFn: () => api.dashboard(queryParams),
    enabled: Boolean(api),
  });

  const debounceRef = useRef(null);
  const refreshDashboard = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: ["dashboard", activeWorkspaceId] });
    }, 300);
  }, [queryClient, activeWorkspaceId]);

  useSocketEvent("monitor:result", refreshDashboard);
  useSocketEvent("incident:created", refreshDashboard);
  useSocketEvent("incident:updated", refreshDashboard);
  useSocketEvent("incident:resolved", refreshDashboard);
  useSocketEvent("anomaly:detected", refreshDashboard);
  useSocketEvent("diagnosis:completed", refreshDashboard);

  const runDemoScenario = async (scenario, label) => {
    setDemoBusy(true);
    try {
      await api.demo.runScenario(scenario, true);
      toast({ title: `Demo: ${label}`, description: "Immediate checks executed across DEMO endpoints.", type: "info" });
      refreshDashboard();
    } catch (err) {
      toast({ title: "Demo scenario failed", description: getErrorMessage(err), type: "error" });
    } finally {
      setDemoBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <CardGridSkeleton cards={8} />
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-sm text-red-600 dark:text-red-400">
        Failed to load dashboard: {getErrorMessage(error)}
      </div>
    );
  }

  const s = data?.summary || {};
  const charts = data?.charts || {};

  const summaryCards = [
    { label: "Total Endpoints", value: s.totalEndpoints ?? 0, icon: Server, tone: "text-slate-600 dark:text-slate-300" },
    { label: "Healthy", value: s.healthyEndpoints ?? 0, icon: CheckCircle2, tone: "text-emerald-500" },
    { label: "Degraded", value: s.degradedEndpoints ?? 0, icon: AlertTriangle, tone: "text-amber-500" },
    { label: "Down", value: s.downEndpoints ?? 0, icon: XCircle, tone: "text-red-500" },
    { label: "Overall Uptime", value: s.overallUptime !== null && s.overallUptime !== undefined ? `${s.overallUptime}%` : "—", icon: Activity, tone: "text-emerald-500" },
    { label: "Avg Response Time", value: s.avgResponseTimeMs !== null && s.avgResponseTimeMs !== undefined ? `${s.avgResponseTimeMs} ms` : "—", icon: Clock, tone: "text-indigo-500" },
    { label: "P50 / P95 Latency", value: s.p95LatencyMs !== null && s.p95LatencyMs !== undefined ? `${s.p50LatencyMs ?? "—"} / ${s.p95LatencyMs} ms` : "—", icon: Gauge, tone: "text-violet-500" },
    { label: "Active Incidents", value: s.activeIncidents ?? 0, icon: ShieldAlert, tone: s.activeIncidents > 0 ? "text-red-500" : "text-slate-400" },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Time Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Monitoring Overview</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time service telemetry, anomaly warnings, and active incident posture ({s.totalChecks ?? 0} checks in window)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setShowCustom(false);
                  setRange(r.id);
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  !showCustom && range === r.id
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {r.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowCustom((v) => !v)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                showCustom ? "bg-indigo-600 text-white" : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Custom
            </button>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Refresh
          </button>
        </div>
      </div>

      {showCustom && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs">
          <label className="flex items-center gap-2">
            <span className="text-slate-500">From:</span>
            <input
              type="datetime-local"
              value={customRange.from}
              onChange={(e) => setCustomRange((p) => ({ ...p, from: e.target.value }))}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-slate-500">To:</span>
            <input
              type="datetime-local"
              value={customRange.to}
              onChange={(e) => setCustomRange((p) => ({ ...p, to: e.target.value }))}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </label>
        </div>
      )}

      {/* Controlled Demo Control Bar (Development Mode Only) */}
      {sysHealth?.demoMode && can("ENDPOINT_WRITE") && (
        <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <FlaskConical className="h-4 w-4 text-indigo-500 shrink-0" />
            <div>
              <span className="font-semibold text-indigo-700 dark:text-indigo-300">Demo Scenario Simulator</span>
              <span className="text-slate-600 dark:text-slate-400 ml-2">
                Simulate latency drift, cascading HTTP 503 outages, and automatic recovery across the local Demo API.
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => runDemoScenario("payment-degradation", "Payment Latency Drift (820ms)")}
              className="px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-medium hover:bg-amber-500/20 disabled:opacity-50 inline-flex items-center gap-1"
            >
              <Waves className="h-3.5 w-3.5" /> Slow Payment
            </button>
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => runDemoScenario("payment-outage", "Payment 503 + Cascade")}
              className="px-2.5 py-1.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 text-xs font-medium hover:bg-red-500/20 disabled:opacity-50 inline-flex items-center gap-1"
            >
              <Play className="h-3.5 w-3.5" /> Payment 503 Cascade
            </button>
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => runDemoScenario("db-outage", "Database Health 503")}
              className="px-2.5 py-1.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 text-xs font-medium hover:bg-red-500/20 disabled:opacity-50"
            >
              DB 503 Outage
            </button>
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => runDemoScenario("recover-all", "Recover All Services")}
              className="px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-500/20 disabled:opacity-50 inline-flex items-center gap-1"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Recover All
            </button>
          </div>
        </div>
      )}

      {/* 8 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</span>
                <Icon className={`h-4 w-4 ${card.tone}`} />
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight">{card.value}</p>
            </div>
          );
        })}
      </div>

      {/* Active Anomalies Banner */}
      {(data?.activeAnomalies || []).length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Waves className="h-5 w-5 text-amber-500 shrink-0" />
            <div className="text-xs">
              <p className="font-semibold text-amber-800 dark:text-amber-200">
                {data.activeAnomalies.length} Active Latency Anomal{data.activeAnomalies.length === 1 ? "y" : "ies"} Detected
              </p>
              <p className="text-amber-700/80 dark:text-amber-300/80 mt-0.5">
                {data.activeAnomalies[0].endpoint_name}: Observed {Math.round(data.activeAnomalies[0].observed_latency_ms)} ms vs expected{" "}
                {Math.round(data.activeAnomalies[0].expected_latency_ms)} ms (Z-score {data.activeAnomalies[0].z_score}, +{data.activeAnomalies[0].deviation_pct}%)
              </p>
            </div>
          </div>
          <Link
            to="/app/anomalies"
            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium shrink-0 hover:bg-amber-500"
          >
            Inspect Anomalies
          </Link>
        </div>
      )}

      {/* Primary Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Response Time Trend */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
          <h3 className="text-sm font-semibold mb-3">Response Time Trend (Avg & P95 ms)</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.trendSeries || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="avgLatencyMs" name="Avg (ms)" stroke="#6366f1" fill="#6366f1" fillOpacity={0.18} />
                <Area type="monotone" dataKey="p95LatencyMs" name="P95 (ms)" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.08} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Success vs Failure */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
          <h3 className="text-sm font-semibold mb-3">Request Success vs Failure</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.trendSeries || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="successCount" name="Success" stackId="a" fill="#10b981" radius={[2, 2, 0, 0]} />
                <Bar dataKey="failureCount" name="Failure" stackId="a" fill="#ef4444" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Uptime Trend */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
          <h3 className="text-sm font-semibold mb-3">Availability / Uptime Trend (%)</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.trendSeries || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="uptimePercentage" name="Uptime %" stroke="#10b981" strokeWidth={2} dot={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Status Codes & Health Distribution */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <h3 className="text-sm font-semibold mb-3">HTTP Status Distribution</h3>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.statusCodeChart || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Checks" fill="#6366f1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <h3 className="text-sm font-semibold mb-3">Endpoint Health</h3>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={charts.healthDistribution || []}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={42}
                    outerRadius={70}
                    paddingAngle={3}
                  >
                    {(charts.healthDistribution || []).map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Endpoint Health Table with Availability History Bars */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Endpoint Health & Availability History</h3>
          <Link to="/app/endpoints" className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1">
            All endpoints <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
              <tr>
                <th className="px-4 py-2.5">Endpoint</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Uptime</th>
                <th className="px-4 py-2.5">P95</th>
                <th className="px-4 py-2.5">Recent Checks (Last 30)</th>
                <th className="px-4 py-2.5 text-right">Last Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {(data?.endpointHealthTable || []).map((ep) => (
                <tr key={ep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <Link to={`/app/endpoints/${ep.id}`} className="font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-500">
                      {ep.name}
                    </Link>
                    <p className="text-[11px] text-slate-500 truncate max-w-xs">{ep.method} {ep.url}</p>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <HealthBadge status={ep.healthStatus} />
                      {ep.isUnstable && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/15 text-amber-500 font-semibold">
                          UNSTABLE
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {ep.uptimePercentage !== null ? `${ep.uptimePercentage}%` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {ep.p95LatencyMs !== null ? `${ep.p95LatencyMs} ms` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-0.5 h-5 w-44">
                      {ep.recentBars.length === 0 ? (
                        <span className="text-slate-400">No checks yet</span>
                      ) : (
                        ep.recentBars.map((b) => (
                          <span
                            key={b.id}
                            title={`${b.code || "ERR"} · ${b.ms}ms`}
                            className={`h-5 flex-1 rounded-[2px] ${
                              !b.ok ? "bg-red-500" : b.degraded ? "bg-amber-500" : "bg-emerald-500"
                            }`}
                          />
                        ))
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-500">
                    {ep.lastLatencyMs !== null ? `${ep.lastLatencyMs}ms · ` : ""}
                    {formatRelativeTime(ep.lastCheckedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Grid: Recent Incidents, Slowest/Failing, AI Summaries, Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Incidents */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold">Recent Incidents</h3>
            <Link to="/app/incidents" className="text-xs text-indigo-500 hover:underline">View all</Link>
          </div>
          {(data?.recentIncidents || []).length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No incidents recorded in this period.</p>
          ) : (
            <div className="space-y-2.5">
              {data.recentIncidents.map((inc) => (
                <Link
                  key={inc.id}
                  to={`/app/incidents/${inc.id}`}
                  className="block rounded-lg border border-slate-100 dark:border-slate-800 p-3 hover:border-indigo-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">#{inc.id} · {inc.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <SeverityBadge severity={inc.severity} />
                      <IncidentStatusBadge status={inc.status} />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {inc.endpoint_name} · {inc.failure_count} failures · {inc.status === "RESOLVED" ? `Resolved in ${formatDuration(inc.duration_seconds)}` : `Started ${formatRelativeTime(inc.first_detected_at)}`}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* AI Diagnosis Summaries & Performance Comparison */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Bot className="h-4 w-4 text-indigo-500" /> Recent AI Incident Diagnoses
              </h3>
              <Link to="/app/assistant" className="text-xs text-indigo-500 hover:underline">Open AI Assistant</Link>
            </div>
            {(data?.recentDiagnoses || []).length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No diagnoses generated yet. Open an incident and click Generate Diagnosis.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.recentDiagnoses.map((d) => (
                  <Link
                    key={d.id}
                    to={`/app/incidents/${d.incident_id}`}
                    className="block rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{d.endpoint_name} · Incident #{d.incident_id}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400">
                        {d.mode} · {d.confidence_label}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">{d.summary}</p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Slowest Endpoints Comparison */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <h3 className="text-sm font-semibold mb-3">Slowest & Most Failing Endpoints</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-[11px] font-medium text-slate-500 mb-2">Highest Avg Latency</p>
                {(charts.slowestEndpoints || []).slice(0, 4).map((e) => (
                  <div key={e.id} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/70">
                    <span className="truncate">{e.name}</span>
                    <span className="font-mono font-medium">{e.avgResponseTimeMs} ms</span>
                  </div>
                ))}
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500 mb-2">Most Failures</p>
                {(charts.mostFailingEndpoints || []).length === 0 ? (
                  <p className="text-slate-400">0 failed checks</p>
                ) : (
                  charts.mostFailingEndpoints.slice(0, 4).map((e) => (
                    <div key={e.id} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/70">
                      <span className="truncate">{e.name}</span>
                      <span className="font-mono text-red-500 font-medium">{e.failedChecks}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Monitoring Activity */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold">Recent Monitoring Activity</h3>
          <Link to="/app/monitoring" className="text-xs text-indigo-500 hover:underline">Full History</Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {(data?.recentActivity || []).slice(0, 9).map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="font-medium truncate">{r.endpoint_name}</p>
                <p className="text-[11px] text-slate-500">{formatRelativeTime(r.checked_at)}</p>
              </div>
              <div className="text-right shrink-0 ml-2">
                <span className={`font-mono font-semibold ${r.is_success ? "text-emerald-500" : "text-red-500"}`}>
                  {r.status_code || r.error_category || "ERR"}
                </span>
                <p className="text-[11px] text-slate-500">{r.response_time_ms} ms</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
