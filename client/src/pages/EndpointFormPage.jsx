import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Plus, Save, ShieldAlert, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";

export function EndpointFormPage() {
  const { endpointId } = useParams();
  const isEdit = Boolean(endpointId);
  const { activeWorkspaceId } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const prefill = location.state?.prefill || null;

  const [form, setForm] = useState({
    name: prefill?.name || "",
    description: "",
    serviceName: "",
    url: prefill?.url || "",
    method: prefill?.method || "GET",
    headers: prefill?.headers || [],
    queryParams: prefill?.queryParams || [],
    requestBody: prefill?.body || "",
    authType: prefill?.authType || "NONE",
    authConfig: prefill?.authConfig || {},
    expectedStatusCodesText: "200",
    intervalSeconds: 60,
    timeoutMs: 5000,
    retryCount: 1,
    failureThreshold: 2,
    recoveryThreshold: 2,
    maxLatencyMs: 1500,
    environment: "PRODUCTION",
    tagsText: "",
    allowMutatingSchedule: false,
    enabled: true,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isEdit || !api) return;
    api.endpoints.get(endpointId).then(({ endpoint }) => {
      setForm({
        name: endpoint.name || "",
        description: endpoint.description || "",
        serviceName: endpoint.serviceName || "",
        url: endpoint.url || "",
        method: endpoint.method || "GET",
        headers: endpoint.headers || [],
        queryParams: endpoint.queryParams || [],
        requestBody: endpoint.requestBody || "",
        authType: endpoint.authType || "NONE",
        authConfig: endpoint.authConfig || {},
        expectedStatusCodesText: (endpoint.expectedStatusCodes || [200]).join(", "),
        intervalSeconds: endpoint.intervalSeconds ?? 60,
        timeoutMs: endpoint.timeoutMs ?? 5000,
        retryCount: endpoint.retryCount ?? 1,
        failureThreshold: endpoint.failureThreshold ?? 2,
        recoveryThreshold: endpoint.recoveryThreshold ?? 2,
        maxLatencyMs: endpoint.maxLatencyMs ?? 1500,
        environment: endpoint.environment || "PRODUCTION",
        tagsText: (endpoint.tags || []).join(", "),
        allowMutatingSchedule: Boolean(endpoint.allowMutatingSchedule),
        enabled: Boolean(endpoint.enabled),
      });
    });
  }, [isEdit, endpointId, api]);

  const isMutatingMethod = ["POST", "PUT", "PATCH", "DELETE"].includes(form.method);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const expectedStatusCodes = form.expectedStatusCodesText
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599);

      const payload = {
        name: form.name,
        description: form.description || null,
        serviceName: form.serviceName || null,
        url: form.url,
        method: form.method,
        headers: form.headers.filter((h) => h.key.trim()),
        queryParams: form.queryParams.filter((q) => q.key.trim()),
        requestBody: form.requestBody || null,
        authType: form.authType,
        authConfig: form.authType === "NONE" ? null : form.authConfig,
        expectedStatusCodes: expectedStatusCodes.length ? expectedStatusCodes : [200],
        intervalSeconds: Number(form.intervalSeconds),
        timeoutMs: Number(form.timeoutMs),
        retryCount: Number(form.retryCount),
        failureThreshold: Number(form.failureThreshold),
        recoveryThreshold: Number(form.recoveryThreshold),
        maxLatencyMs: Number(form.maxLatencyMs),
        environment: form.environment,
        tags: form.tagsText.split(",").map((t) => t.trim()).filter(Boolean),
        allowMutatingSchedule: Boolean(form.allowMutatingSchedule),
        enabled: Boolean(form.enabled),
      };

      const res = isEdit
        ? await api.endpoints.update(endpointId, payload)
        : await api.endpoints.create(payload);

      toast({ title: isEdit ? "Endpoint updated" : "Endpoint created", type: "success" });
      navigate(`/app/endpoints/${res.endpoint.id}`);
    } catch (err) {
      toast({ title: "Validation error", description: getErrorMessage(err), type: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-semibold">{isEdit ? "Edit Endpoint" : "Create Monitored Endpoint"}</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          All outbound requests are SSRF-validated and sensitive credentials are encrypted with AES-256-GCM at rest.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-6 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium mb-1">Endpoint Name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Payment Gateway Health"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Service Name</label>
            <input
              value={form.serviceName}
              onChange={(e) => setForm({ ...form, serviceName: e.target.value })}
              placeholder="payment-service"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="block font-medium mb-1">Method</label>
            <select
              value={form.method}
              onChange={(e) => setForm({ ...form, method: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block font-medium mb-1">Target URL (HTTP/HTTPS) *</label>
            <input
              required
              type="url"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
              placeholder="https://api.example.com/health"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
        </div>

        {isMutatingMethod && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 flex items-start gap-2.5 text-amber-800 dark:text-amber-200">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <p className="font-medium">Mutating HTTP method selected ({form.method})</p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.allowMutatingSchedule}
                  onChange={(e) => setForm({ ...form, allowMutatingSchedule: e.target.checked })}
                />
                <span>I explicitly confirm scheduling {form.method} checks is safe for this endpoint.</span>
              </label>
            </div>
          </div>
        )}

        <div>
          <label className="block font-medium mb-1">Description</label>
          <textarea
            rows={2}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Critical payment authorization endpoint..."
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
          />
        </div>

        {/* Authentication */}
        <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
          <div className="flex items-center justify-between">
            <label className="font-medium">Authentication</label>
            <select
              value={form.authType}
              onChange={(e) => setForm({ ...form, authType: e.target.value, authConfig: {} })}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="NONE">No Auth</option>
              <option value="BEARER">Bearer Token</option>
              <option value="API_KEY">API Key</option>
              <option value="BASIC">Basic Auth</option>
            </select>
          </div>
          {form.authType === "BEARER" && (
            <input
              type="password"
              value={form.authConfig?.token || ""}
              onChange={(e) => setForm({ ...form, authConfig: { token: e.target.value } })}
              placeholder="Bearer token (encrypted at rest)"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          )}
          {form.authType === "API_KEY" && (
            <div className="grid grid-cols-3 gap-2">
              <select
                value={form.authConfig?.in || "header"}
                onChange={(e) => setForm({ ...form, authConfig: { ...form.authConfig, in: e.target.value } })}
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="header">Header</option>
                <option value="query">Query Param</option>
              </select>
              <input
                value={form.authConfig?.key || ""}
                onChange={(e) => setForm({ ...form, authConfig: { ...form.authConfig, key: e.target.value } })}
                placeholder="X-API-Key"
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <input
                type="password"
                value={form.authConfig?.value || ""}
                onChange={(e) => setForm({ ...form, authConfig: { ...form.authConfig, value: e.target.value } })}
                placeholder="Secret value"
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
          )}
          {form.authType === "BASIC" && (
            <div className="grid grid-cols-2 gap-2">
              <input
                value={form.authConfig?.username || ""}
                onChange={(e) => setForm({ ...form, authConfig: { ...form.authConfig, username: e.target.value } })}
                placeholder="Username"
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <input
                type="password"
                value={form.authConfig?.password || ""}
                onChange={(e) => setForm({ ...form, authConfig: { ...form.authConfig, password: e.target.value } })}
                placeholder="Password"
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
          )}
        </div>

        {/* Headers */}
        <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-4">
          <div className="flex items-center justify-between">
            <span className="font-medium">Request Headers</span>
            <button
              type="button"
              onClick={() => setForm({ ...form, headers: [...form.headers, { key: "", value: "", isSecret: false }] })}
              className="text-indigo-500 hover:underline inline-flex items-center gap-1"
            >
              <Plus className="h-3.5 w-3.5" /> Add Header
            </button>
          </div>
          {form.headers.map((h, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                value={h.key}
                onChange={(e) => {
                  const next = [...form.headers];
                  next[idx].key = e.target.value;
                  setForm({ ...form, headers: next });
                }}
                placeholder="Header Name"
                className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <input
                type={h.isSecret ? "password" : "text"}
                value={h.value}
                onChange={(e) => {
                  const next = [...form.headers];
                  next[idx].value = e.target.value;
                  setForm({ ...form, headers: next });
                }}
                placeholder="Value"
                className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <label className="flex items-center gap-1 text-[11px]">
                <input
                  type="checkbox"
                  checked={h.isSecret}
                  onChange={(e) => {
                    const next = [...form.headers];
                    next[idx].isSecret = e.target.checked;
                    setForm({ ...form, headers: next });
                  }}
                />
                Secret
              </label>
              <button
                type="button"
                onClick={() => setForm({ ...form, headers: form.headers.filter((_, i) => i !== idx) })}
                className="p-1 text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Monitoring Thresholds */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-slate-200 dark:border-slate-800 pt-4">
          <div>
            <label className="block font-medium mb-1">Expected Status Codes</label>
            <input
              value={form.expectedStatusCodesText}
              onChange={(e) => setForm({ ...form, expectedStatusCodesText: e.target.value })}
              placeholder="200, 201"
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Interval (seconds)</label>
            <input
              type="number"
              min={5}
              max={3600}
              value={form.intervalSeconds}
              onChange={(e) => setForm({ ...form, intervalSeconds: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Timeout (ms)</label>
            <input
              type="number"
              min={500}
              max={30000}
              value={form.timeoutMs}
              onChange={(e) => setForm({ ...form, timeoutMs: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Max Latency (ms)</label>
            <input
              type="number"
              min={50}
              max={30000}
              value={form.maxLatencyMs}
              onChange={(e) => setForm({ ...form, maxLatencyMs: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Failure Threshold</label>
            <input
              type="number"
              min={1}
              max={10}
              value={form.failureThreshold}
              onChange={(e) => setForm({ ...form, failureThreshold: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Recovery Threshold</label>
            <input
              type="number"
              min={1}
              max={10}
              value={form.recoveryThreshold}
              onChange={(e) => setForm({ ...form, recoveryThreshold: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Retries</label>
            <input
              type="number"
              min={0}
              max={5}
              value={form.retryCount}
              onChange={(e) => setForm({ ...form, retryCount: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Environment</label>
            <select
              value={form.environment}
              onChange={(e) => setForm({ ...form, environment: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="PRODUCTION">PRODUCTION</option>
              <option value="STAGING">STAGING</option>
              <option value="DEVELOPMENT">DEVELOPMENT</option>
              <option value="DEMO">DEMO</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">Tags (comma-separated)</label>
            <input
              value={form.tagsText}
              onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
              placeholder="payments, tier-0"
              className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 pt-2">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
          />
          <span>Enable scheduled monitoring immediately</span>
        </label>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : isEdit ? "Update Endpoint" : "Create Endpoint"}
          </button>
        </div>
      </form>
    </div>
  );
}
