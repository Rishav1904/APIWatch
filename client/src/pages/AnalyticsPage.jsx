import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download, Info } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { wsApi } from "../services/api.js";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { formatDuration } from "../utils/formatters.js";

export function AnalyticsPage() {
  const { activeWorkspaceId } = useAuth();
  const [range, setRange] = useState("7d");
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const { data, isLoading } = useQuery({
    queryKey: ["analytics", activeWorkspaceId, range],
    queryFn: () => api.dashboard({ range }),
    enabled: Boolean(api),
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;

  const s = data?.summary || {};
  const im = data?.incidentMetrics || {};
  const charts = data?.charts || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">SLA Analytics & Reliability Metrics</h1>
          <p className="text-xs text-slate-500">
            Exact deterministic calculations over real MySQL monitoring results and incident records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 text-xs">
            {["24h", "7d", "30d"].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 rounded-md font-medium ${range === r ? "bg-indigo-600 text-white" : "text-slate-500"}`}
              >
                {r}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => api.downloadCsv(api.exportMonitoringUrl(), "monitoring-analytics.csv")}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1"
          >
            <Download className="h-3.5 w-3.5" /> Monitoring CSV
          </button>
          <button
            type="button"
            onClick={() => api.downloadCsv(api.exportIncidentsUrl(), "incidents-analytics.csv")}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1"
          >
            <Download className="h-3.5 w-3.5" /> Incidents CSV
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        {[
          ["Uptime %", s.overallUptime !== null ? `${s.overallUptime}%` : "No data"],
          ["Error Rate %", s.errorRatePercentage !== null ? `${s.errorRatePercentage}%` : "No data"],
          ["Avg / P50 Latency", s.avgResponseTimeMs !== null ? `${s.avgResponseTimeMs} / ${s.p50LatencyMs ?? "—"} ms` : "—"],
          ["P95 / P99 Latency", s.p95LatencyMs !== null ? `${s.p95LatencyMs} / ${s.p99LatencyMs ?? "—"} ms` : "—"],
          ["MTTR (Mean Resolve)", formatDuration(im.mttrSeconds)],
          ["MTTA (Mean Ack)", formatDuration(im.mttaSeconds)],
          ["MTBF (Between Failures)", formatDuration(im.mtbfSeconds)],
          ["Total Downtime", formatDuration(im.totalDowntimeSeconds)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
            <span className="text-slate-500">{k}</span>
            <p className="mt-1.5 text-xl font-semibold">{v}</p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
          <h3 className="text-sm font-semibold mb-3">Latency Percentile Trend (Avg & P95)</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.trendSeries || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="avgLatencyMs" name="Avg (ms)" stroke="#6366f1" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="p95LatencyMs" name="P95 (ms)" stroke="#a855f7" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4">
          <h3 className="text-sm font-semibold mb-3">Incident Frequency</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.incidentFrequency || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Incidents" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Metric Definitions */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 text-xs space-y-2">
        <h3 className="text-sm font-semibold flex items-center gap-1.5">
          <Info className="h-4 w-4 text-indigo-500" /> Exact Metric Definitions
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-slate-600 dark:text-slate-400">
          <p><strong>Uptime %:</strong> (Successful checks / Total checks) × 100. Displays — when 0 checks exist.</p>
          <p><strong>P50 / P95 / P99 Latency:</strong> Nearest-rank percentile index = ceil((P/100) × N) − 1 across sorted measured responses.</p>
          <p><strong>Total Downtime & MTTR:</strong> Total downtime merges overlapping incident intervals so concurrent outages are never double-counted.</p>
          <p><strong>MTTA / MTBF:</strong> Mean time to acknowledge / mean gap between consecutive incident start times.</p>
        </div>
      </div>
    </div>
  );
}
