import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkPlus, Copy, History, Play, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { formatBytes, formatRelativeTime } from "../utils/formatters.js";

export function ApiTesterPage() {
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState("http://127.0.0.1:5060/api/payments/health");
  const [timeoutMs, setTimeoutMs] = useState(8000);
  const [reqTab, setReqTab] = useState("params");
  const [queryParams, setQueryParams] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [authType, setAuthType] = useState("NONE");
  const [authConfig, setAuthConfig] = useState({});
  const [bodyMode, setBodyMode] = useState("none");
  const [body, setBody] = useState('{\n  "sample": true\n}');
  const [jsonError, setJsonError] = useState("");
  const [sending, setSending] = useState(false);
  const [response, setResponse] = useState(null);
  const [respTab, setRespTab] = useState("pretty");

  const { data: historyData } = useQuery({
    queryKey: ["tester-history", activeWorkspaceId],
    queryFn: () => api.tester.history(),
    enabled: Boolean(api),
  });

  const validateJsonBody = (val, mode) => {
    if (mode !== "json" || !val.trim()) {
      setJsonError("");
      return true;
    }
    try {
      JSON.parse(val);
      setJsonError("");
      return true;
    } catch (e) {
      setJsonError(e.message);
      return false;
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!["GET", "HEAD"].includes(method) && bodyMode === "json" && !validateJsonBody(body, bodyMode)) {
      toast({ title: "Invalid JSON body", description: jsonError, type: "error" });
      return;
    }
    setSending(true);
    try {
      const res = await api.tester.execute({
        url,
        method,
        timeoutMs: Number(timeoutMs),
        queryParams: queryParams.filter((q) => q.key.trim()),
        headers: headers.filter((h) => h.key.trim()),
        authType,
        authConfig: authType === "NONE" ? null : authConfig,
        bodyMode,
        body: bodyMode === "none" ? null : body,
      });
      setResponse(res);
      queryClient.invalidateQueries({ queryKey: ["tester-history", activeWorkspaceId] });
    } catch (err) {
      toast({ title: "Request failed", description: getErrorMessage(err), type: "error" });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">API Tester</h1>
          <p className="text-xs text-slate-500">
            Test API endpoints safely through SSRF-guarded server proxy and promote requests directly to monitors.
          </p>
        </div>
        {can("ENDPOINT_WRITE") && (
          <button
            type="button"
            onClick={() =>
              navigate("/app/endpoints/new", {
                state: { prefill: { url, method, headers, queryParams, authType, authConfig, body } },
              })
            }
            className="px-3.5 py-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <BookmarkPlus className="h-4 w-4" /> Save as Monitored Endpoint
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          {/* Request Bar */}
          <form onSubmit={handleSend} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-semibold"
              >
                {["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.example.com/v1/health"
                className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
              />
              <input
                type="number"
                min={500}
                max={30000}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(e.target.value)}
                title="Timeout (ms)"
                className="w-24 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <button
                type="submit"
                disabled={sending || !can("API_TEST_RUN")}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> {sending ? "Sending..." : "Send"}
              </button>
            </div>

            {/* Request Sub-tabs */}
            <div className="flex gap-3 border-b border-slate-200 dark:border-slate-800">
              {["params", "headers", "auth", "body"].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setReqTab(t)}
                  className={`pb-2 capitalize font-medium border-b-2 ${
                    reqTab === t ? "border-indigo-500 text-indigo-500" : "border-transparent text-slate-500"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {reqTab === "params" && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setQueryParams([...queryParams, { key: "", value: "" }])}
                  className="text-indigo-500 inline-flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Query Param
                </button>
                {queryParams.map((q, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      value={q.key}
                      onChange={(e) => {
                        const n = [...queryParams];
                        n[i].key = e.target.value;
                        setQueryParams(n);
                      }}
                      placeholder="Key"
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                    <input
                      value={q.value}
                      onChange={(e) => {
                        const n = [...queryParams];
                        n[i].value = e.target.value;
                        setQueryParams(n);
                      }}
                      placeholder="Value"
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                    <button type="button" onClick={() => setQueryParams(queryParams.filter((_, j) => j !== i))} className="text-red-500 p-1">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {reqTab === "headers" && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setHeaders([...headers, { key: "", value: "", isSecret: false }])}
                  className="text-indigo-500 inline-flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Header
                </button>
                {headers.map((h, i) => (
                  <div key={i} className="flex gap-2 items-center">
                    <input
                      value={h.key}
                      onChange={(e) => {
                        const n = [...headers];
                        n[i].key = e.target.value;
                        setHeaders(n);
                      }}
                      placeholder="Header"
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                    <input
                      value={h.value}
                      onChange={(e) => {
                        const n = [...headers];
                        n[i].value = e.target.value;
                        setHeaders(n);
                      }}
                      placeholder="Value"
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                    <button type="button" onClick={() => setHeaders(headers.filter((_, j) => j !== i))} className="text-red-500 p-1">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {reqTab === "auth" && (
              <div className="space-y-2">
                <select
                  value={authType}
                  onChange={(e) => {
                    setAuthType(e.target.value);
                    setAuthConfig({});
                  }}
                  className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="NONE">No Auth</option>
                  <option value="BEARER">Bearer Token</option>
                  <option value="API_KEY">API Key</option>
                  <option value="BASIC">Basic Auth</option>
                </select>
                {authType === "BEARER" && (
                  <input
                    type="password"
                    value={authConfig.token || ""}
                    onChange={(e) => setAuthConfig({ token: e.target.value })}
                    placeholder="Bearer token"
                    className="w-full px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                )}
              </div>
            )}

            {reqTab === "body" && (
              <div className="space-y-2">
                <div className="flex gap-2">
                  {["none", "json", "raw"].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setBodyMode(m);
                        validateJsonBody(body, m);
                      }}
                      className={`px-2.5 py-1 rounded border text-[11px] uppercase ${
                        bodyMode === m ? "border-indigo-500 bg-indigo-500/10 text-indigo-500" : "border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {bodyMode !== "none" && (
                  <>
                    <textarea
                      rows={6}
                      value={body}
                      onChange={(e) => {
                        setBody(e.target.value);
                        validateJsonBody(e.target.value, bodyMode);
                      }}
                      className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono text-xs"
                    />
                    {jsonError && <p className="text-red-500 text-[11px]">JSON Error: {jsonError}</p>}
                  </>
                )}
              </div>
            )}
          </form>

          {/* Response Viewer (never executes returned HTML/JS) */}
          {response && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span
                    className={`px-2 py-0.5 rounded font-mono font-semibold ${
                      response.statusCode >= 200 && response.statusCode < 300
                        ? "bg-emerald-500/15 text-emerald-500"
                        : "bg-red-500/15 text-red-500"
                    }`}
                  >
                    HTTP {response.statusCode ?? "ERR"}
                  </span>
                  <span className="text-slate-500">{response.responseTimeMs} ms</span>
                  <span className="text-slate-500">{formatBytes(response.responseSizeBytes)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(response.formattedJson || response.rawBody || "");
                    toast({ title: "Copied response to clipboard", type: "success" });
                  }}
                  className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1"
                >
                  <Copy className="h-3 w-3" /> Copy
                </button>
              </div>

              {response.errorMessage && (
                <div className="rounded-lg bg-red-500/10 border border-red-500/20 p-2.5 text-red-500">
                  {response.errorCategory}: {response.errorMessage}
                </div>
              )}

              <div className="flex gap-3 border-b border-slate-200 dark:border-slate-800">
                {["pretty", "raw", "headers"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setRespTab(t)}
                    className={`pb-1.5 capitalize font-medium border-b-2 ${
                      respTab === t ? "border-indigo-500 text-indigo-500" : "border-transparent text-slate-500"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <pre className="p-3 rounded-lg bg-slate-950 text-slate-100 overflow-x-auto max-h-80 text-[11px] font-mono whitespace-pre-wrap">
                {respTab === "headers"
                  ? JSON.stringify(response.responseHeaders, null, 2)
                  : respTab === "pretty" && response.formattedJson
                    ? response.formattedJson
                    : response.rawBody || "(empty response)"}
              </pre>
            </div>
          )}
        </div>

        {/* Request History */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <History className="h-4 w-4 text-slate-400" /> History
            </h3>
            {can("API_TEST_RUN") && (
              <button
                type="button"
                onClick={async () => {
                  await api.tester.clearHistory();
                  queryClient.invalidateQueries({ queryKey: ["tester-history", activeWorkspaceId] });
                }}
                className="text-[11px] text-slate-500 hover:text-red-500"
              >
                Clear
              </button>
            )}
          </div>
          <div className="space-y-2 max-h-[500px] overflow-y-auto">
            {(historyData?.items || []).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMethod(item.method);
                  setUrl(item.url);
                }}
                className="w-full text-left rounded-lg border border-slate-100 dark:border-slate-800 p-2.5 text-xs hover:border-indigo-500/40"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-indigo-500">{item.method}</span>
                  <span className={`font-mono ${item.status_code >= 200 && item.status_code < 300 ? "text-emerald-500" : "text-red-500"}`}>
                    {item.status_code || "ERR"} · {item.response_time_ms}ms
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate mt-1">{item.url}</p>
                <p className="text-[10px] text-slate-400 mt-0.5">{formatRelativeTime(item.created_at)}</p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
