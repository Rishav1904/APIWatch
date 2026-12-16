import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";

export function NotificationSettingsPage() {
  const { activeWorkspaceId } = useAuth();
  const { toast } = useToast();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [form, setForm] = useState({
    emailEnabled: true,
    inAppEnabled: true,
    onDown: true,
    onDegraded: true,
    onRecovery: true,
    onIncidentCreated: true,
    onCriticalIncident: true,
    onIncidentAssigned: true,
    onIncidentResolved: true,
    minSeverity: "LOW",
    cooldownMinutes: 5,
  });

  const { data } = useQuery({
    queryKey: ["notif-settings", activeWorkspaceId],
    queryFn: () => api.notifications.getSettings(),
    enabled: Boolean(api),
  });

  useEffect(() => {
    if (data?.settings) {
      const s = data.settings;
      setForm({
        emailEnabled: Boolean(s.email_enabled),
        inAppEnabled: Boolean(s.in_app_enabled),
        onDown: Boolean(s.on_down),
        onDegraded: Boolean(s.on_degraded),
        onRecovery: Boolean(s.on_recovery),
        onIncidentCreated: Boolean(s.on_incident_created),
        onCriticalIncident: Boolean(s.on_critical_incident),
        onIncidentAssigned: Boolean(s.on_incident_assigned),
        onIncidentResolved: Boolean(s.on_incident_resolved),
        minSeverity: s.min_severity || "LOW",
        cooldownMinutes: s.cooldown_minutes ?? 5,
      });
    }
  }, [data]);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Notification Preferences</h1>
        <p className="text-xs text-slate-500">Configure alert channels, severity thresholds, and alert cooldown windows.</p>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.notifications.updateSettings({
              ...form,
              cooldownMinutes: Number(form.cooldownMinutes),
            });
            toast({ title: "Notification preferences saved", type: "success" });
          } catch (err) {
            toast({ title: "Error", description: getErrorMessage(err), type: "error" });
          }
        }}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-6 space-y-4 text-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            ["emailEnabled", "Email Notifications (SMTP)"],
            ["inAppEnabled", "In-App Real-Time Alerts"],
            ["onDown", "Endpoint Goes Down"],
            ["onDegraded", "Endpoint Degraded / Anomaly"],
            ["onRecovery", "Endpoint Recovers"],
            ["onIncidentCreated", "Incident Created"],
            ["onCriticalIncident", "Critical Incident Detected"],
            ["onIncidentAssigned", "Incident Assigned to Me"],
            ["onIncidentResolved", "Incident Resolved"],
          ].map(([key, label]) => (
            <label key={key} className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
              <input
                type="checkbox"
                checked={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="block font-medium mb-1">Minimum Severity</label>
            <select
              value={form.minSeverity}
              onChange={(e) => setForm({ ...form, minSeverity: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="LOW">LOW (All Alerts)</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL Only</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">Alert Cooldown (minutes)</label>
            <input
              type="number"
              min={0}
              max={1440}
              value={form.cooldownMinutes}
              onChange={(e) => setForm({ ...form, cooldownMinutes: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
        </div>

        <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium inline-flex items-center gap-1.5">
          <Save className="h-3.5 w-3.5" /> Save Preferences
        </button>
      </form>
    </div>
  );
}
