import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { wsApi } from "../services/api.js";
import { SeverityBadge } from "../components/StatusBadge.jsx";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { EmptyState } from "../components/EmptyState.jsx";
import { formatDateTime } from "../utils/formatters.js";

export function NotificationsPage() {
  const { activeWorkspaceId } = useAuth();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const { data, isLoading } = useQuery({
    queryKey: ["notifications", activeWorkspaceId, "all"],
    queryFn: () => api.notifications.list({ limit: 100 }),
    enabled: Boolean(api),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["notifications", activeWorkspaceId] });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  const items = data?.items || [];

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Notifications</h1>
          <p className="text-xs text-slate-500">Real-time incident, anomaly, recovery, and workspace alerts.</p>
        </div>
        <div className="flex gap-2">
          <Link to="/app/settings/notifications" className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium">
            Alert Settings
          </Link>
          <button
            type="button"
            onClick={async () => {
              await api.notifications.markAllRead();
              refresh();
            }}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium inline-flex items-center gap-1"
          >
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={Bell} title="All caught up" description="No notifications in this workspace yet." />
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-4 text-xs flex items-start justify-between gap-4 ${
                n.is_read
                  ? "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f]"
                  : "border-indigo-500/30 bg-indigo-500/5"
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <SeverityBadge severity={n.severity} />
                  <span className="font-semibold text-sm">{n.title}</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{n.message}</p>
                <p className="text-[11px] text-slate-400">
                  {n.event_type} · {formatDateTime(n.created_at)} {n.email_sent ? "· Email sent" : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {n.incident_id && (
                  <Link to={`/app/incidents/${n.incident_id}`} className="text-indigo-500 hover:underline">
                    Incident →
                  </Link>
                )}
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api.notifications.markRead(n.id);
                      refresh();
                    }}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
