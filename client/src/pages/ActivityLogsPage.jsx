import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../context/AuthContext.jsx";
import { workspaceApi } from "../services/api.js";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";
import { formatDateTime } from "../utils/formatters.js";

export function ActivityLogsPage() {
  const { activeWorkspaceId } = useAuth();
  const [page, setPage] = useState(0);
  const limit = 30;

  const { data, isLoading } = useQuery({
    queryKey: ["activity-logs", activeWorkspaceId, page],
    queryFn: () => workspaceApi.activity(activeWorkspaceId, { limit, offset: page * limit }),
    enabled: Boolean(activeWorkspaceId),
  });

  if (isLoading) return <LoadingSkeleton rows={6} />;
  const items = data?.items || [];
  const total = data?.total || 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Workspace Activity & Audit Logs</h1>
        <p className="text-xs text-slate-500">Immutable record of workspace actions, endpoint changes, and membership updates.</p>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] overflow-hidden">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
            <tr>
              <th className="px-4 py-2.5">Timestamp</th>
              <th className="px-4 py-2.5">Actor</th>
              <th className="px-4 py-2.5">Action</th>
              <th className="px-4 py-2.5">Resource</th>
              <th className="px-4 py-2.5">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((log) => (
              <tr key={log.id}>
                <td className="px-4 py-2.5 whitespace-nowrap">{formatDateTime(log.created_at)}</td>
                <td className="px-4 py-2.5">{log.user_name || log.user_email || "System"}</td>
                <td className="px-4 py-2.5 font-mono font-medium text-indigo-500">{log.action}</td>
                <td className="px-4 py-2.5">{log.resource_type} #{log.resource_id || "—"}</td>
                <td className="px-4 py-2.5 text-slate-500">{log.ip_address || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>{total} events</span>
          <div className="flex gap-2">
            <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40">Prev</button>
            <button type="button" disabled={(page + 1) * limit >= total} onClick={() => setPage((p) => p + 1)} className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
}
