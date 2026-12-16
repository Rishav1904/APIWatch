import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, MessageSquarePlus, Send, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { MarkdownRenderer } from "../components/MarkdownRenderer.jsx";
import { safeJsonParseFallback } from "../utils/safeJson.js";

const SUGGESTED_PROMPTS = [
  "Which APIs have uptime below 99%?",
  "Summarize all critical incidents from the last seven days.",
  "Why is my checkout API failing?",
  "What is causing the increase in response time?",
  "How was the previous HTTP 503 incident resolved?",
];

export function AiAssistantPage() {
  const { activeWorkspaceId } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [activeConvId, setActiveConvId] = useState(null);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [scopeEp, setScopeEp] = useState("");

  const { data: convsData } = useQuery({
    queryKey: ["assistant-convs", activeWorkspaceId],
    queryFn: async () => {
      const res = await api.assistant.conversations();
      if (!activeConvId && res.conversations?.length > 0) {
        setActiveConvId(res.conversations[0].id);
      }
      return res;
    },
    enabled: Boolean(api),
  });

  const { data: epData } = useQuery({
    queryKey: ["endpoints", activeWorkspaceId],
    queryFn: () => api.endpoints.list(),
    enabled: Boolean(api),
  });

  const { data: messagesData } = useQuery({
    queryKey: ["assistant-conv", activeWorkspaceId, activeConvId],
    queryFn: () => api.assistant.getConversation(activeConvId),
    enabled: Boolean(api && activeConvId),
  });

  const startNewConversation = async () => {
    const res = await api.assistant.createConversation({
      title: "New Assistant Session",
      endpointId: scopeEp ? Number(scopeEp) : null,
    });
    setActiveConvId(res.conversation.id);
    queryClient.invalidateQueries({ queryKey: ["assistant-convs", activeWorkspaceId] });
    return res.conversation.id;
  };

  const handleSend = async (promptText) => {
    const text = (promptText ?? question).trim();
    if (!text) return;
    setSending(true);
    try {
      let convId = activeConvId;
      if (!convId) convId = await startNewConversation();
      setQuestion("");
      await api.assistant.sendMessage(convId, text);
      queryClient.invalidateQueries({ queryKey: ["assistant-conv", activeWorkspaceId, convId] });
      queryClient.invalidateQueries({ queryKey: ["assistant-convs", activeWorkspaceId] });
    } catch (err) {
      toast({ title: "Assistant error", description: getErrorMessage(err), type: "error" });
    } finally {
      setSending(false);
    }
  };

  const conversations = convsData?.conversations || [];
  const messages = messagesData?.messages || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 h-[calc(100vh-8rem)] min-h-[540px]">
      {/* Conversation Sidebar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-3 flex flex-col gap-3">
        <button
          type="button"
          onClick={startNewConversation}
          className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
        >
          <MessageSquarePlus className="h-4 w-4" /> New Conversation
        </button>

        <select
          value={scopeEp}
          onChange={(e) => setScopeEp(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
        >
          <option value="">Workspace-wide context</option>
          {(epData?.endpoints || []).map((ep) => (
            <option key={ep.id} value={ep.id}>Scope: {ep.name}</option>
          ))}
        </select>

        <div className="flex-1 overflow-y-auto space-y-1.5">
          {conversations.map((c) => (
            <div
              key={c.id}
              onClick={() => setActiveConvId(c.id)}
              className={`flex items-center justify-between px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                activeConvId === c.id
                  ? "bg-indigo-500/15 text-indigo-500 font-medium"
                  : "hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-600 dark:text-slate-400"
              }`}
            >
              <span className="truncate">{c.title}</span>
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  await api.assistant.deleteConversation(c.id);
                  if (activeConvId === c.id) setActiveConvId(null);
                  queryClient.invalidateQueries({ queryKey: ["assistant-convs", activeWorkspaceId] });
                }}
                className="text-slate-400 hover:text-red-500 p-0.5"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Chat Area */}
      <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Bot className="h-4 w-4 text-indigo-500" />
          <span className="text-sm font-semibold">APIWatch SRE AI Assistant</span>
          <span className="text-[11px] text-slate-500 ml-auto">Hybrid SQL Analytics + ChromaDB RAG</span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="py-10 text-center space-y-4">
              <p className="text-xs text-slate-500">
                Ask questions grounded in your workspace&apos;s live MySQL monitoring data, runbooks, and historical incidents:
              </p>
              <div className="flex flex-wrap justify-center gap-2 max-w-xl mx-auto">
                {SUGGESTED_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleSend(p)}
                    className="px-3 py-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/5 text-indigo-600 dark:text-indigo-300 text-xs hover:bg-indigo-500/15"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => {
              const refs = safeJsonParseFallback(m.references_json, []);
              return (
                <div
                  key={m.id}
                  className={`flex ${m.role === "USER" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-2xl rounded-xl p-3.5 text-xs ${
                      m.role === "USER"
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {m.role === "USER" ? (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    ) : (
                      <div className="space-y-3">
                        <MarkdownRenderer content={m.content} />
                        {refs.length > 0 && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                            <p className="text-[10px] font-semibold uppercase text-slate-400">Retrieved Sources</p>
                            {refs.slice(0, 4).map((r, idx) => (
                              <p key={idx} className="text-[11px] text-slate-500">
                                • <strong>{r.title}</strong> ({r.type}{r.similarity ? ` · sim ${r.similarity}` : ""})
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2"
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about failing endpoints, latency spikes, or past 503 incidents..."
            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={sending || !question.trim()}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" /> {sending ? "Thinking..." : "Send"}
          </button>
        </form>
      </div>
    </div>
  );
}
