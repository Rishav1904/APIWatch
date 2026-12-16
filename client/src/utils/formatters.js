import { marked } from "marked";
import DOMPurify from "dompurify";

export function formatDateTime(ts) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatRelativeTime(ts) {
  if (!ts) return "—";
  const diff = Math.round((Date.now() - new Date(ts).getTime()) / 1000);
  if (diff < 5) return "just now";
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return "—";
  const s = Math.max(0, Math.round(Number(seconds)));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins < 60) return `${mins}m ${rem}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function renderSafeMarkdown(markdownText) {
  const html = marked.parse(String(markdownText || ""), { breaks: true });
  return DOMPurify.sanitize(html);
}

export const HEALTH_STYLES = {
  HEALTHY: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  DEGRADED: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  DOWN: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  PAUSED: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20",
  UNKNOWN: "bg-neutral-500/10 text-neutral-600 dark:text-neutral-400 border-neutral-500/20",
};

export const SEVERITY_STYLES = {
  LOW: "bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20",
  MEDIUM: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  HIGH: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
  CRITICAL: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  WARNING: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
};

export const INCIDENT_STATUS_STYLES = {
  OPEN: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  ACKNOWLEDGED: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  INVESTIGATING: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
  RESOLVED: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
};
