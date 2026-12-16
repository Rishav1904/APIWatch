import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { wsApi } from "../services/api.js";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { formatDateTime } from "../utils/formatters.js";

export function MonitoringHistoryPage() {
  const { activeWorkspaceId } = useAuth();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [status, setStatus] = useState("");
  const [checkType, setCheckType] = useState("");
  const [endpointId, setEndpointId] = useState("");
  const [page, setPage] = useState(0);
  const limit = 30;

  const { data: epData } = useQuery({
    queryKey: ["endpoints", activeWorkspaceId],
    queryFn: () => api.endpoints.list(),
    enabled: Boolean(api),
  });

  const { data, isLoading } = useQuery({
    queryKey: ["monitoring-results", activeWorkspaceId, status, checkType, endpointId, page],
    queryFn: () =>
      api.monitoringResults({
        status: status || undefined,
        checkType: checkType || undefined,
        endpointId: endpointId || undefined,
        limit,
        offset: page * limit,
      }),
    enabled: Boolean(api),
  });

  const items = data?.items || [];
  const total = data?.total || 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Monitoring History</h1>
          <p className="text-xs text-slate-500">Paginated telemetry log across all workspace endpoints.</p>
        </div>
        <button
          type="button"
          onClick={() => api.downloadCsv(api.exportMonitoringUrl({ endpointId: endpointId || "" }), "monitoring-history.csv")}
          className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 self-start"
        >
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>

      <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-3 text-xs">
        <select
          value={endpointId}
          onChange={(e) => {
            setEndpointId(e.target.value);
            setPage(0);
          }}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="">All Endpoints</option>
          {(epData?.endpoints || []).map((e) => (
            <option key={e.id} value={e.id}>{e.name}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(0);
          }}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="">All Outcomes</option>
          <option value="success">Success</option>
          <option value="failure">Failure</option>
          <option value="degraded">Degraded Latency</option>
        </select>
        <select
          value={checkType}
          onChange={(e) => {
            setCheckType(e.target.value);
            setPage(0);
          }}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="">All Check Types</option>
          <option value="scheduled">Scheduled Only</option>
          <option value="manual">Manual Only</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={8} />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-2.5">Checked At</th>
                  <th className="px-4 py-2.5">Endpoint</th>
                  <th className="px-4 py-2.5">Result</th>
                  <th className="px-4 py-2.5">Latency</th>
                  <th className="px-4 py-2.5">Retries</th>
                  <th className="px-4 py-2.5">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{formatDateTime(r.checked_at)}</td>
                    <td className="px-4 py-2.5 font-medium">{r.endpoint_name}</td>
                    <td className="px-4 py-2.5 font-mono">
                      <span className={r.is_success ? "text-emerald-500" : "text-red-500"}>
                        {r.status_code || r.error_category}
                      </span>
                      {r.is_degraded ? <span className="ml-1.5 text-[10px] text-amber-500">SLOW</span> : null}
                      {r.is_manual ? (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 text-[10px] font-semibold">
                          Manual
                        </span>
                      ) : null}
                      {r.is_seeded ? <span className="ml-1.5 text-[10px] text-slate-400">SEED</span> : null}
                    </td>
                    <td className="px-4 py-2.5 font-mono">{r.response_time_ms} ms</td>
                    <td className="px-4 py-2.5">{r.retry_count}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.error_message || "OK"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>Showing {page * limit + 1}–{Math.min((page + 1) * limit, total)} of {total}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={(page + 1) * limit >= total}
                onClick={() => setPage((p) => p + 1)}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
