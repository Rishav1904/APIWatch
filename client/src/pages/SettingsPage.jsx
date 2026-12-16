import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FlaskConical, Moon, Sun, XCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { healthApi, wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";

export function SettingsPage() {
  const { activeWorkspaceId, can } = useAuth();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);
  const [busy, setBusy] = useState(false);

  const { data: readyData } = useQuery({
    queryKey: ["system-ready"],
    queryFn: () => healthApi.ready(),
    refetchInterval: 30000,
  });

  const { data: demoData } = useQuery({
    queryKey: ["demo-state", activeWorkspaceId],
    queryFn: () => api.demo.state(),
    enabled: Boolean(api),
    retry: false,
  });

  const deps = readyData?.dependencies || {};

  const triggerService = async (serviceKey, body) => {
    setBusy(true);
    try {
      await api.demo.updateService(serviceKey, body);
      toast({ title: `Updated ${serviceKey}`, type: "info" });
      queryClient.invalidateQueries({ queryKey: ["demo-state", activeWorkspaceId] });
    } catch (err) {
      toast({ title: "Demo error", description: getErrorMessage(err), type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-xl font-semibold">Application Settings & Demo Control Panel</h1>
        <p className="text-xs text-slate-500">Appearance, infrastructure readiness, and isolated demo simulation controls.</p>
      </div>

      {/* Appearance & Links */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div>
          <h3 className="text-sm font-semibold">Color Theme</h3>
          <p className="text-slate-500">Switch between light and dark developer themes.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTheme("light")}
            className={`px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5 ${
              theme === "light" ? "border-indigo-500 bg-indigo-500/10 text-indigo-500" : "border-slate-200 dark:border-slate-700"
            }`}
          >
            <Sun className="h-3.5 w-3.5" /> Light
          </button>
          <button
            type="button"
            onClick={() => setTheme("dark")}
            className={`px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5 ${
              theme === "dark" ? "border-indigo-500 bg-indigo-500/10 text-indigo-500" : "border-slate-200 dark:border-slate-700"
            }`}
          >
            <Moon className="h-3.5 w-3.5" /> Dark
          </button>
          <Link to="/app/settings/notifications" className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
            Notification Settings →
          </Link>
        </div>
      </div>

      {/* Infrastructure Health */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs">
        <h3 className="text-sm font-semibold">Infrastructure & AI Readiness</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ["MySQL 8", deps.mysql?.ok],
            ["ChromaDB", deps.chromadb?.ok],
            ["Gemini API Key", deps.geminiConfigured],
            ["SMTP Email", deps.smtpConfigured],
          ].map(([name, ok]) => (
            <div key={name} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between">
              <span className="font-medium">{name}</span>
              {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <XCircle className="h-4 w-4 text-slate-400" />}
            </div>
          ))}
        </div>
      </div>

      {/* Development Demo Control Panel */}
      {demoData?.demoMode && can("ENDPOINT_WRITE") && (
        <div className="rounded-xl border border-indigo-500/30 bg-white dark:bg-[#0d121f] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-1.5 text-indigo-500">
                <FlaskConical className="h-4 w-4" /> Isolated Demo API Control Panel
              </h3>
              <p className="text-slate-500 mt-0.5">
                Controlled fault injection against {demoData.demoApiUrl} (disabled in production).
              </p>
            </div>
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={Boolean(demoData.state?.cascadeEnabled)}
                onChange={async (e) => {
                  await api.demo.toggleCascade(e.target.checked);
                  queryClient.invalidateQueries({ queryKey: ["demo-state", activeWorkspaceId] });
                }}
              />
              Cascade Upstream Failures
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Object.entries(demoData.state?.services || {}).map(([svcKey, cfg]) => (
              <div key={svcKey} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{svcKey}</p>
                  <p className="text-[11px] text-slate-500">
                    Mode: <strong>{cfg.mode}</strong> · HTTP {cfg.statusCode} · {cfg.latencyMs}ms
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy} onClick={() => triggerService(svcKey, { mode: "HEALTHY" })} className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-500 font-medium">
                    200 OK
                  </button>
                  <button type="button" disabled={busy} onClick={() => triggerService(svcKey, { mode: "SLOW", latencyMs: 850 })} className="px-2 py-1 rounded bg-amber-500/15 text-amber-500 font-medium">
                    Slow
                  </button>
                  <button type="button" disabled={busy} onClick={() => triggerService(svcKey, { mode: "OUTAGE", statusCode: 503 })} className="px-2 py-1 rounded bg-red-500/15 text-red-500 font-medium">
                    503
                  </button>
                  <button type="button" disabled={busy} onClick={() => triggerService(svcKey, { mode: "TIMEOUT" })} className="px-2 py-1 rounded bg-red-500/15 text-red-500 font-medium">
                    Timeout
                  </button>
                  <button type="button" disabled={busy} onClick={() => triggerService(svcKey, { mode: "INVALID_JSON" })} className="px-2 py-1 rounded bg-slate-500/15 text-slate-400 font-medium">
                    Bad JSON
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
