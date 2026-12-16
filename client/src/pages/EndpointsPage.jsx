import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  Edit,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { HealthBadge } from "../components/StatusBadge.jsx";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { EmptyState } from "../components/EmptyState.jsx";
import { ConfirmDialog } from "../components/ConfirmDialog.jsx";
import { formatRelativeTime } from "../utils/formatters.js";
import { useDebounce } from "../hooks/useDebounce.js";

export function EndpointsPage() {
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [healthStatus, setHealthStatus] = useState("");
  const [environment, setEnvironment] = useState("");
  const [sort, setSort] = useState("created_at");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const { data, isLoading } = useQuery({
    queryKey: ["endpoints", activeWorkspaceId, debouncedSearch, healthStatus, environment, sort],
    queryFn: () =>
      api.endpoints.list({
        search: debouncedSearch || undefined,
        healthStatus: healthStatus || undefined,
        environment: environment || undefined,
        sort,
        order: sort === "name" ? "ASC" : "DESC",
      }),
    enabled: Boolean(api),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["endpoints", activeWorkspaceId] });
    queryClient.invalidateQueries({ queryKey: ["dashboard", activeWorkspaceId] });
  };

  const runAction = async (id, label, fn) => {
    setBusyId(id);
    try {
      await fn();
      toast({ title: label, type: "success" });
      invalidate();
    } catch (err) {
      toast({ title: "Action failed", description: getErrorMessage(err), type: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const endpoints = data?.endpoints || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Monitored Endpoints</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure automated health checks, latency SLAs, encrypted auth headers, and failure thresholds.
          </p>
        </div>
        {can("ENDPOINT_WRITE") && (
          <Link
            to="/app/endpoints/new"
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 self-start"
          >
            <Plus className="h-4 w-4" /> New Endpoint
          </Link>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-3">
        <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, URL, or service..."
            className="bg-transparent text-xs outline-none w-full"
          />
        </div>
        <select
          value={healthStatus}
          onChange={(e) => setHealthStatus(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
        >
          <option value="">All Health States</option>
          <option value="HEALTHY">Healthy</option>
          <option value="DEGRADED">Degraded</option>
          <option value="DOWN">Down</option>
          <option value="PAUSED">Paused</option>
          <option value="UNKNOWN">Unknown</option>
        </select>
        <select
          value={environment}
          onChange={(e) => setEnvironment(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
        >
          <option value="">All Environments</option>
          <option value="PRODUCTION">Production</option>
          <option value="STAGING">Staging</option>
          <option value="DEVELOPMENT">Development</option>
          <option value="DEMO">Demo</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
        >
          <option value="created_at">Newest</option>
          <option value="name">Name (A-Z)</option>
          <option value="last_latency_ms">Latency</option>
          <option value="last_checked_at">Last Checked</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : endpoints.length === 0 ? (
        <EmptyState
          icon={Server}
          title="No endpoints match your filter"
          description="Create an API monitor or adjust your search filters."
          action={
            can("ENDPOINT_WRITE") && (
              <Link
                to="/app/endpoints/new"
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium"
              >
                + Create Endpoint
              </Link>
            )
          }
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-2.5">Endpoint</th>
                  <th className="px-4 py-2.5">Health</th>
                  <th className="px-4 py-2.5">Environment</th>
                  <th className="px-4 py-2.5">Interval</th>
                  <th className="px-4 py-2.5">Last Result</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {endpoints.map((ep) => (
                  <tr key={ep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <Link to={`/app/endpoints/${ep.id}`} className="font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-500">
                        {ep.name}
                      </Link>
                      <p className="text-[11px] text-slate-500 truncate max-w-sm">
                        <span className="font-mono font-semibold text-indigo-500">{ep.method}</span> {ep.url}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <HealthBadge status={ep.healthStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                        {ep.environment}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{ep.intervalSeconds}s</td>
                    <td className="px-4 py-3">
                      <span className="font-mono">{ep.lastStatusCode || ep.lastErrorCategory || "—"}</span>
                      {ep.lastLatencyMs !== null && <span className="text-slate-500"> · {ep.lastLatencyMs}ms</span>}
                      <p className="text-[11px] text-slate-400">{formatRelativeTime(ep.lastCheckedAt)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {can("ENDPOINT_WRITE") && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === ep.id}
                              onClick={() => runAction(ep.id, "Check completed", () => api.endpoints.checkNow(ep.id))}
                              title="Run immediate check"
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <RefreshCw className={`h-3.5 w-3.5 ${busyId === ep.id ? "animate-spin" : ""}`} />
                            </button>
                            <button
                              type="button"
                              disabled={busyId === ep.id}
                              onClick={() =>
                                runAction(
                                  ep.id,
                                  ep.enabled ? "Monitoring paused" : "Monitoring resumed",
                                  () => (ep.enabled ? api.endpoints.pause(ep.id) : api.endpoints.resume(ep.id)),
                                )
                              }
                              title={ep.enabled ? "Pause monitoring" : "Resume monitoring"}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {ep.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => runAction(ep.id, "Endpoint duplicated", () => api.endpoints.duplicate(ep.id))}
                              title="Duplicate endpoint"
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <Link
                              to={`/app/endpoints/${ep.id}/edit`}
                              title="Edit endpoint"
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Edit className="h-3.5 w-3.5" />
                            </Link>
                          </>
                        )}
                        {can("ENDPOINT_DELETE") && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ep)}
                            title="Delete endpoint"
                            className="p-1.5 rounded-md border border-red-500/30 text-red-500 hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        danger
        title="Delete Endpoint"
        message={`Delete "${deleteTarget?.name}" and all its monitoring history? This action cannot be undone.`}
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const target = deleteTarget;
          setDeleteTarget(null);
          await runAction(target.id, "Endpoint deleted", () => api.endpoints.remove(target.id));
        }}
      />
    </div>
  );
}
