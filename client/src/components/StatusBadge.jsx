import React from "react";
import { HEALTH_STYLES, INCIDENT_STATUS_STYLES, SEVERITY_STYLES } from "../utils/formatters.js";

export function HealthBadge({ status }) {
  const key = status || "UNKNOWN";
  const dot = {
    HEALTHY: "bg-emerald-500",
    DEGRADED: "bg-amber-500",
    DOWN: "bg-red-500",
    PAUSED: "bg-slate-400",
    UNKNOWN: "bg-neutral-400",
  }[key] || "bg-neutral-400";

  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-full border ${HEALTH_STYLES[key] || HEALTH_STYLES.UNKNOWN}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {key}
    </span>
  );
}

export function SeverityBadge({ severity }) {
  const key = severity || "MEDIUM";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full border ${SEVERITY_STYLES[key] || SEVERITY_STYLES.MEDIUM}`}>
      {key}
    </span>
  );
}

export function IncidentStatusBadge({ status }) {
  const key = status || "OPEN";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full border ${INCIDENT_STATUS_STYLES[key] || INCIDENT_STATUS_STYLES.OPEN}`}>
      {key}
    </span>
  );
}
