import React, { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronRight, Download, GitMerge, Search } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocketEvent } from "../context/SocketContext.jsx";
import { wsApi } from "../services/api.js";
import { IncidentStatusBadge, SeverityBadge } from "../components/StatusBadge.jsx";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { EmptyState } from "../components/EmptyState.jsx";
import { formatDateTime, formatDuration, formatRelativeTime } from "../utils/formatters.js";

export function IncidentsPage() {
  const { activeWorkspaceId } = useAuth();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [search, setSearch] = useState("");
  const [expandedParents, setExpandedParents] = useState({});

  const { data, isLoading } = useQuery({
    queryKey: ["incidents", activeWorkspaceId, status, severity, search],
    queryFn: () =>
      api.incidents.list({
        status: status || undefined,
        severity: severity || undefined,
        search: search || undefined,
        limit: 100,
      }),
    enabled: Boolean(api),
  });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["incidents", activeWorkspaceId] });
  }, [queryClient, activeWorkspaceId]);

  useSocketEvent("incident:created", refresh);
  useSocketEvent("incident:updated", refresh);
  useSocketEvent("incident:resolved", refresh);

  const items = data?.items || [];

  // Group child incidents under parent incidents when correlated
  const byId = new Map(items.map((i) => [i.id, i]));
  const topLevel = items.filter((i) => !i.parent_incident_id || !byId.has(i.parent_incident_id));
  const childrenMap = new Map();
  for (const i of items) {
    if (i.parent_incident_id && byId.has(i.parent_incident_id)) {
      const list = childrenMap.get(i.parent_incident_id) || [];
      list.push(i);
      childrenMap.set(i.parent_incident_id, list);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Incidents</h1>
          <p className="text-xs text-slate-500">
            Deduplicated incident groups with failure counts, flapping detection, and upstream correlation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => api.downloadCsv(api.exportIncidentsUrl(), "incidents-report.csv")}
          className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 self-start"
        >
          <Download className="h-4 w-4" /> Export Incidents CSV
        </button>
      </div>

      <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-3 text-xs">
        <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search incidents..."
            className="bg-transparent outline-none w-full"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active (Open/Ack/Investigating)</option>
          <option value="OPEN">Open</option>
          <option value="ACKNOWLEDGED">Acknowledged</option>
          <option value="INVESTIGATING">Investigating</option>
          <option value="RESOLVED">Resolved</option>
        </select>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          <option value="">All Severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : topLevel.length === 0 ? (
        <EmptyState
          icon={AlertTriangle}
          title="No incidents found"
          description="Healthy endpoints produce zero active incidents. Use the Demo Simulator on the Dashboard to trigger an outage."
        />
      ) : (
        <div className="space-y-3">
          {topLevel.map((inc) => {
            const children = childrenMap.get(inc.id) || [];
            const isExpanded = Boolean(expandedParents[inc.id]);
            return (
              <div
                key={inc.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {children.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setExpandedParents((p) => ({ ...p, [inc.id]: !p[inc.id] }))}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                    )}
                    <Link
                      to={`/app/incidents/${inc.id}`}
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-500 truncate"
                    >
                      #{inc.id} · {inc.title}
                    </Link>
                    {inc.is_flapping ? (
                      <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/15 text-amber-500 font-semibold shrink-0">
                        FLAPPING
                      </span>
                    ) : null}
                    {children.length > 0 && (
                      <span className="px-2 py-0.5 text-[10px] rounded-full bg-purple-500/15 text-purple-400 font-medium inline-flex items-center gap-1 shrink-0">
                        <GitMerge className="h-3 w-3" /> +{children.length} correlated
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <SeverityBadge severity={inc.severity} />
                    <IncidentStatusBadge status={inc.status} />
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>Endpoint: <strong className="text-slate-700 dark:text-slate-300">{inc.endpoint_name}</strong></span>
                  <span>Category: <span className="font-mono">{inc.failure_category}</span></span>
                  <span>Failures: <strong>{inc.failure_count}</strong></span>
                  <span>First detected: {formatDateTime(inc.first_detected_at)}</span>
                  <span>Last detected: {formatRelativeTime(inc.last_detected_at)}</span>
                  {inc.duration_seconds !== null && <span>Duration: {formatDuration(inc.duration_seconds)}</span>}
                </div>

                {isExpanded && children.length > 0 && (
                  <div className="mt-3 pl-6 border-l-2 border-purple-500/30 space-y-2">
                    <p className="text-[11px] font-medium text-purple-400">
                      Correlated Downstream Incidents
                    </p>
                    {children.map((child) => (
                      <Link
                        key={child.id}
                        to={`/app/incidents/${child.id}`}
                        className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800 p-2.5 text-xs hover:border-indigo-500/40"
                      >
                        <span>#{child.id} · {child.endpoint_name} ({child.failure_category})</span>
                        <div className="flex items-center gap-2">
                          <span>{child.failure_count} failures</span>
                          <IncidentStatusBadge status={child.status} />
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
