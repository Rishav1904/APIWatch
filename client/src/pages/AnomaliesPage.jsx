import React, { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CartesianGrid,
  Line,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Settings2, Waves } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocketEvent } from "../context/SocketContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { SeverityBadge } from "../components/StatusBadge.jsx";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { EmptyState } from "../components/EmptyState.jsx";
import { formatDateTime } from "../utils/formatters.js";

export function AnomaliesPage() {
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [selectedEndpointId, setSelectedEndpointId] = useState("");
  const [configOpen, setConfigOpen] = useState(false);
  const [cfgForm, setCfgForm] = useState({
    minSamples: 30,
    zWarning: 2.0,
    zHigh: 3.0,
    zCritical: 5.0,
    ewmaAlpha: 0.2,
    ewmaPctThreshold: 50,
    ewmaAbsThresholdMs: 100,
    consecutiveRequired: 2,
    recoveryConsecutive: 3,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["anomalies", activeWorkspaceId, selectedEndpointId],
    queryFn: () => api.anomalies.list({ endpointId: selectedEndpointId || undefined }),
    enabled: Boolean(api),
  });

  const chartEpId = selectedEndpointId || data?.baselines?.[0]?.endpoint_id || data?.events?.[0]?.endpoint_id || "";

  const { data: epResultsData } = useQuery({
    queryKey: ["monitoring-results", activeWorkspaceId, "anom-chart", chartEpId],
    queryFn: () => api.monitoringResults({ endpointId: chartEpId, limit: 60, includeSeeded: false }),
    enabled: Boolean(api && chartEpId),
  });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["anomalies", activeWorkspaceId] });
    queryClient.invalidateQueries({ queryKey: ["monitoring-results", activeWorkspaceId] });
  }, [queryClient, activeWorkspaceId]);

  useSocketEvent("anomaly:detected", refresh);
  useSocketEvent("anomaly:updated", refresh);
  useSocketEvent("anomaly:resolved", refresh);

  const events = data?.events || [];
  const baselines = data?.baselines || [];
  const activeBaseline = baselines.find((b) => String(b.endpoint_id) === String(chartEpId));

  const chartData = useMemo(() => {
    const rows = [...(epResultsData?.items || [])].reverse();
    const mean = activeBaseline?.mean_ms || null;
    const upperThreshold = activeBaseline
      ? Math.round(activeBaseline.mean_ms + (activeBaseline.z_warning || 2) * Math.max(activeBaseline.std_dev_ms || 0, 5))
      : null;

    let ewma = mean;
    const alpha = activeBaseline?.ewma_alpha || 0.2;

    return rows.map((r) => {
      const ms = Number(r.response_time_ms);
      ewma = ewma === null ? ms : alpha * ms + (1 - alpha) * ewma;
      const isSpike = upperThreshold !== null && ms > upperThreshold;
      return {
        time: new Date(r.checked_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        observed: ms,
        baseline: mean !== null ? Math.round(mean) : null,
        upperThreshold,
        ewma: Math.round(ewma),
        anomalyMarker: isSpike ? ms : null,
      };
    });
  }, [epResultsData, activeBaseline]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Intelligent Latency Anomaly Detection</h1>
          <p className="text-xs text-slate-500">
            Deterministic Rolling Z-Score & EWMA latency drift detection against clean, contamination-protected baselines.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={chartEpId}
            onChange={(e) => setSelectedEndpointId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="">Select Endpoint Baseline</option>
            {baselines.map((b) => (
              <option key={b.endpoint_id} value={b.endpoint_id}>{b.endpoint_name}</option>
            ))}
          </select>
          {can("MONITOR_CONFIG") && chartEpId && (
            <button
              type="button"
              onClick={() => {
                if (activeBaseline) {
                  setCfgForm({
                    minSamples: activeBaseline.min_samples || 30,
                    zWarning: activeBaseline.z_warning || 2.0,
                    zHigh: activeBaseline.z_high || 3.0,
                    zCritical: activeBaseline.z_critical || 5.0,
                    ewmaAlpha: activeBaseline.ewma_alpha || 0.2,
                    ewmaPctThreshold: 50,
                    ewmaAbsThresholdMs: 100,
                    consecutiveRequired: 2,
                    recoveryConsecutive: 3,
                  });
                }
                setConfigOpen((v) => !v);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Settings2 className="h-3.5 w-3.5" /> Thresholds
            </button>
          )}
        </div>
      </div>

      {configOpen && chartEpId && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.anomalies.updateConfig(chartEpId, {
                enabled: true,
                minSamples: Number(cfgForm.minSamples),
                zWarning: Number(cfgForm.zWarning),
                zHigh: Number(cfgForm.zHigh),
                zCritical: Number(cfgForm.zCritical),
                ewmaAlpha: Number(cfgForm.ewmaAlpha),
                ewmaPctThreshold: Number(cfgForm.ewmaPctThreshold),
                ewmaAbsThresholdMs: Number(cfgForm.ewmaAbsThresholdMs),
                consecutiveRequired: Number(cfgForm.consecutiveRequired),
                recoveryConsecutive: Number(cfgForm.recoveryConsecutive),
              });
              toast({ title: "Anomaly configuration saved", type: "success" });
              setConfigOpen(false);
              refresh();
            } catch (err) {
              toast({ title: "Failed to save config", description: getErrorMessage(err), type: "error" });
            }
          }}
          className="rounded-xl border border-indigo-500/30 bg-white dark:bg-[#0d121f] p-4 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs"
        >
          {[
            ["Min Samples", "minSamples"],
            ["Z Warning", "zWarning"],
            ["Z High", "zHigh"],
            ["Z Critical", "zCritical"],
            ["EWMA Alpha", "ewmaAlpha"],
          ].map(([label, key]) => (
            <div key={key}>
              <label className="block text-[11px] text-slate-500 mb-1">{label}</label>
              <input
                type="number"
                step="0.05"
                value={cfgForm[key]}
                onChange={(e) => setCfgForm({ ...cfgForm, [key]: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
          ))}
          <div className="col-span-full flex justify-end gap-2">
            <button type="button" onClick={() => setConfigOpen(false)} className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700">
              Cancel
            </button>
            <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-medium">
              Save Thresholds
            </button>
          </div>
        </form>
      )}

      {/* Interactive Baseline vs Observed vs EWMA Chart */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold">
              Latency vs Historical Baseline & Upper Z-Threshold
              {activeBaseline ? ` — ${activeBaseline.endpoint_name}` : ""}
            </h2>
            {activeBaseline && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Baseline Mean: {activeBaseline.mean_ms} ms · StdDev: {activeBaseline.std_dev_ms} ms · EWMA: {Math.round(activeBaseline.ewma_ms)} ms · Samples: {activeBaseline.sample_count}
              </p>
            )}
          </div>
        </div>
        <div className="h-64">
          {chartData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">
              Run checks on an endpoint to visualize live Z-score & EWMA baselines.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                {activeBaseline?.mean_ms ? (
                  <ReferenceLine y={activeBaseline.mean_ms} stroke="#10b981" strokeDasharray="4 4" label="Baseline" />
                ) : null}
                <Line type="monotone" dataKey="observed" name="Observed (ms)" stroke="#6366f1" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="ewma" name="EWMA Trend (ms)" stroke="#f59e0b" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="upperThreshold" name="Warning Threshold" stroke="#ef4444" strokeDasharray="3 3" dot={false} />
                <Scatter dataKey="anomalyMarker" name="Anomaly Spike" fill="#ef4444" />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Anomaly Events Table */}
      {isLoading ? (
        <LoadingSkeleton rows={5} />
      ) : events.length === 0 ? (
        <EmptyState
          icon={Waves}
          title="No latency anomalies detected yet"
          description="Anomalies trigger automatically after 30 baseline samples when latency spikes (Z >= 2.0) or EWMA drifts significantly."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {events.map((ev) => (
            <div
              key={ev.id}
              className={`rounded-xl border p-4 text-xs ${
                ev.status === "ACTIVE"
                  ? "border-amber-500/40 bg-amber-500/5"
                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <Link to={`/app/endpoints/${ev.endpoint_id}`} className="text-sm font-semibold hover:text-indigo-500">
                  {ev.endpoint_name}
                </Link>
                <div className="flex items-center gap-1.5">
                  <SeverityBadge severity={ev.severity} />
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${ev.status === "ACTIVE" ? "bg-amber-500/20 text-amber-500" : "bg-emerald-500/15 text-emerald-500"}`}>
                    {ev.status}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-3">
                <div>
                  <span className="text-slate-500 text-[10px]">Expected</span>
                  <p className="font-mono font-semibold">{Math.round(ev.expected_latency_ms)} ms</p>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px]">Observed</span>
                  <p className="font-mono font-semibold text-amber-500">{Math.round(ev.observed_latency_ms)} ms (+{ev.deviation_pct}%)</p>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px]">Z-Score / Method</span>
                  <p className="font-mono font-semibold">{ev.z_score} · {ev.detection_method}</p>
                </div>
              </div>
              <p className="text-[11px] text-slate-400 mt-2.5">
                Detected {formatDateTime(ev.detected_at)} {ev.resolved_at ? `· Resolved ${formatDateTime(ev.resolved_at)}` : ""}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
