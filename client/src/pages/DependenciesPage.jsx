import React, { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "dagre";
import { GitBranch, Plus, Search, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useSocketEvent } from "../context/SocketContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { HealthBadge } from "../components/StatusBadge.jsx";

function layoutGraph(nodes, edges) {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 55, ranksep: 110 });

  nodes.forEach((n) => g.setNode(n.id, { width: 210, height: 74 }));
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagre.layout(g);

  return nodes.map((n) => {
    const pos = g.node(n.id);
    return {
      ...n,
      position: { x: (pos?.x || 0) - 105, y: (pos?.y || 0) - 37 },
    };
  });
}

const NODE_COLORS = {
  HEALTHY: { bg: "#064e3b", border: "#10b981", text: "#ecfdf5" },
  DEGRADED: { bg: "#78350f", border: "#f59e0b", text: "#fffbeb" },
  DOWN: { bg: "#7f1d1d", border: "#ef4444", text: "#fef2f2" },
  PAUSED: { bg: "#1e293b", border: "#64748b", text: "#f1f5f9" },
  UNKNOWN: { bg: "#1f2937", border: "#6b7280", text: "#f3f4f6" },
};

export function DependenciesPage() {
  const { activeWorkspaceId, can } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const [envFilter, setEnvFilter] = useState("");
  const [healthFilter, setHealthFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selectedService, setSelectedService] = useState(null);
  const [showAddService, setShowAddService] = useState(false);
  const [showAddEdge, setShowAddEdge] = useState(false);

  const [newSvc, setNewSvc] = useState({ name: "", environment: "DEMO", serviceType: "INTERNAL", endpointId: "" });
  const [newEdge, setNewEdge] = useState({ sourceServiceId: "", targetServiceId: "", dependencyType: "INTERNAL", isRequired: true, importance: "HIGH" });

  const { data: graphData } = useQuery({
    queryKey: ["dependencies", activeWorkspaceId, envFilter],
    queryFn: () => api.dependencies.graph({ environment: envFilter || undefined }),
    enabled: Boolean(api),
  });

  const { data: epData } = useQuery({
    queryKey: ["endpoints", activeWorkspaceId],
    queryFn: () => api.endpoints.list(),
    enabled: Boolean(api),
  });

  const { data: blastData } = useQuery({
    queryKey: ["blast-radius", activeWorkspaceId, selectedService?.id],
    queryFn: () => api.dependencies.blastRadius(selectedService.id),
    enabled: Boolean(api && selectedService?.id),
  });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["dependencies", activeWorkspaceId] });
    queryClient.invalidateQueries({ queryKey: ["blast-radius", activeWorkspaceId] });
  }, [queryClient, activeWorkspaceId]);

  useSocketEvent("monitor:result", refresh);
  useSocketEvent("incident:created", refresh);
  useSocketEvent("incident:resolved", refresh);

  const services = graphData?.services || [];
  const edges = graphData?.edges || [];
  const suspectedIds = new Set(graphData?.suspectedServiceIds || []);

  const filteredServices = services.filter((s) => {
    if (healthFilter && (s.health_status || "UNKNOWN") !== healthFilter) return false;
    if (search && !s.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const visibleIds = new Set(filteredServices.map((s) => s.id));

  const { rfNodes, rfEdges } = useMemo(() => {
    const rawNodes = filteredServices.map((s) => {
      const health = s.health_status || "UNKNOWN";
      const colors = NODE_COLORS[health] || NODE_COLORS.UNKNOWN;
      const isSuspected = suspectedIds.has(s.id);

      return {
        id: String(s.id),
        data: {
          service: s,
          label: (
            <div className="text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs truncate">{s.name}</span>
                {isSuspected && (
                  <span className="px-1.5 py-0.5 text-[9px] rounded bg-purple-600 text-white font-bold">
                    SUSPECTED ROOT
                  </span>
                )}
              </div>
              <div className="text-[10px] opacity-80 mt-1 flex items-center justify-between">
                <span>{health}</span>
                <span>{s.last_latency_ms !== null ? `${s.last_latency_ms}ms` : "—"}</span>
              </div>
            </div>
          ),
        },
        style: {
          background: colors.bg,
          color: colors.text,
          border: isSuspected ? "3px solid #a855f7" : `2px solid ${colors.border}`,
          borderRadius: 12,
          padding: 10,
          width: 210,
          boxShadow: isSuspected ? "0 0 18px rgba(168,85,247,0.45)" : "0 4px 12px rgba(0,0,0,0.2)",
        },
      };
    });

    const rawEdges = edges
      .filter((e) => visibleIds.has(e.source_service_id) && visibleIds.has(e.target_service_id))
      .map((e) => {
        const tgt = filteredServices.find((s) => s.id === e.target_service_id);
        const unhealthy = tgt?.health_status === "DOWN" || tgt?.health_status === "DEGRADED";
        return {
          id: `e-${e.id}`,
          source: String(e.source_service_id),
          target: String(e.target_service_id),
          label: `${e.dependency_type}${e.is_required ? "" : " (opt)"}`,
          animated: unhealthy,
          style: { stroke: unhealthy ? "#ef4444" : "#64748b", strokeWidth: unhealthy ? 2.5 : 1.5 },
          labelStyle: { fontSize: 10, fill: "#94a3b8" },
          markerEnd: { type: MarkerType.ArrowClosed, color: unhealthy ? "#ef4444" : "#64748b" },
        };
      });

    return {
      rfNodes: rawNodes.length > 0 ? layoutGraph(rawNodes, rawEdges) : [],
      rfEdges: rawEdges,
    };
  }, [filteredServices, edges, suspectedIds]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Service Dependency Map & Blast Radius</h1>
          <p className="text-xs text-slate-500">
            Directed graph (A → B means A depends on upstream B). Purple border marks suspected shared upstream failures.
          </p>
        </div>
        {can("DEPENDENCY_WRITE") && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowAddService((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1"
            >
              <Plus className="h-3.5 w-3.5" /> Add Service
            </button>
            <button
              type="button"
              onClick={() => setShowAddEdge((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium inline-flex items-center gap-1"
            >
              <GitBranch className="h-3.5 w-3.5" /> Add Dependency
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-3 text-xs">
        <div className="flex items-center gap-2 flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search services..." className="bg-transparent outline-none w-full" />
        </div>
        <select value={envFilter} onChange={(e) => setEnvFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <option value="">All Environments</option>
          <option value="DEMO">Demo</option>
          <option value="PRODUCTION">Production</option>
          <option value="STAGING">Staging</option>
        </select>
        <select value={healthFilter} onChange={(e) => setHealthFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <option value="">All Health States</option>
          <option value="HEALTHY">Healthy</option>
          <option value="DEGRADED">Degraded</option>
          <option value="DOWN">Down</option>
        </select>
      </div>

      {/* Add Service Form */}
      {showAddService && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.dependencies.createService({
                ...newSvc,
                endpointId: newSvc.endpointId ? Number(newSvc.endpointId) : null,
              });
              toast({ title: "Service added", type: "success" });
              setShowAddService(false);
              setNewSvc({ name: "", environment: "DEMO", serviceType: "INTERNAL", endpointId: "" });
              refresh();
            } catch (err) {
              toast({ title: "Error", description: getErrorMessage(err), type: "error" });
            }
          }}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs"
        >
          <input required placeholder="Service name" value={newSvc.name} onChange={(e) => setNewSvc({ ...newSvc, name: e.target.value })} className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-transparent" />
          <select value={newSvc.endpointId} onChange={(e) => setNewSvc({ ...newSvc, endpointId: e.target.value })} className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <option value="">Link Endpoint (optional)</option>
            {(epData?.endpoints || []).map((ep) => (
              <option key={ep.id} value={ep.id}>{ep.name}</option>
            ))}
          </select>
          <select value={newSvc.serviceType} onChange={(e) => setNewSvc({ ...newSvc, serviceType: e.target.value })} className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            {["INTERNAL", "AUTH", "PAYMENT", "DATABASE", "EXTERNAL"].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-medium">Create Service</button>
        </form>
      )}

      {/* Add Dependency Edge Form */}
      {showAddEdge && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.dependencies.createEdge({
                sourceServiceId: Number(newEdge.sourceServiceId),
                targetServiceId: Number(newEdge.targetServiceId),
                dependencyType: newEdge.dependencyType,
                isRequired: newEdge.isRequired,
                importance: newEdge.importance,
              });
              toast({ title: "Dependency edge added", type: "success" });
              setShowAddEdge(false);
              refresh();
            } catch (err) {
              toast({ title: "Error", description: getErrorMessage(err), type: "error" });
            }
          }}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs items-center"
        >
          <select required value={newEdge.sourceServiceId} onChange={(e) => setNewEdge({ ...newEdge, sourceServiceId: e.target.value })} className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <option value="">Downstream Service...</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select required value={newEdge.targetServiceId} onChange={(e) => setNewEdge({ ...newEdge, targetServiceId: e.target.value })} className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <option value="">Depends on Upstream...</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={newEdge.dependencyType} onChange={(e) => setNewEdge({ ...newEdge, dependencyType: e.target.value })} className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            {["INTERNAL", "PAYMENT", "AUTH", "DATABASE", "EXTERNAL_API"].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={newEdge.isRequired} onChange={(e) => setNewEdge({ ...newEdge, isRequired: e.target.checked })} />
            Required
          </label>
          <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-medium">Save Edge</button>
        </form>
      )}

      {/* Interactive Graph + Blast Radius Drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 h-[520px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden">
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            fitView
            onNodeClick={(_, node) => setSelectedService(node.data.service)}
          >
            <Background color="#334155" gap={18} />
            <Controls />
            <MiniMap nodeStrokeWidth={3} />
          </ReactFlow>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-4 text-xs overflow-y-auto max-h-[520px]">
          {!selectedService ? (
            <div className="py-12 text-center text-slate-500">
              Click any service node on the map to inspect its health, upstream dependencies, and downstream blast radius.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{selectedService.name}</h3>
                  <p className="text-slate-500">{selectedService.service_type} · {selectedService.environment}</p>
                </div>
                <HealthBadge status={selectedService.health_status} />
              </div>

              {selectedService.endpoint_id && (
                <Link
                  to={`/app/endpoints/${selectedService.endpoint_id}`}
                  className="inline-block text-indigo-500 hover:underline font-medium"
                >
                  Open Monitored Endpoint →
                </Link>
              )}

              {blastData?.blastRadius && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="font-semibold">Blast Radius Analysis</h4>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-2">
                      <p className="text-[10px] text-slate-500">Potentially Affected</p>
                      <p className="text-base font-bold">{blastData.blastRadius.totalPotentiallyAffected}</p>
                    </div>
                    <div className="rounded-lg bg-red-500/10 p-2">
                      <p className="text-[10px] text-red-500">Confirmed Down</p>
                      <p className="text-base font-bold text-red-500">{blastData.blastRadius.confirmedUnhealthyCount}</p>
                    </div>
                    <div className="rounded-lg bg-emerald-500/10 p-2">
                      <p className="text-[10px] text-emerald-500">Still Healthy</p>
                      <p className="text-base font-bold text-emerald-500">{blastData.blastRadius.currentlyHealthyCount}</p>
                    </div>
                  </div>

                  <div>
                    <p className="font-medium text-slate-500 mb-1">Direct Dependents</p>
                    {blastData.blastRadius.directDependents.length === 0 ? (
                      <p className="text-slate-400">None</p>
                    ) : (
                      blastData.blastRadius.directDependents.map((d) => (
                        <div key={d.serviceId} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                          <span>{d.serviceName}</span>
                          <HealthBadge status={d.healthStatus} />
                        </div>
                      ))
                    )}
                  </div>

                  <div>
                    <p className="font-medium text-slate-500 mb-1">Indirect Dependents</p>
                    {blastData.blastRadius.indirectDependents.length === 0 ? (
                      <p className="text-slate-400">None</p>
                    ) : (
                      blastData.blastRadius.indirectDependents.map((d) => (
                        <div key={d.serviceId} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                          <span>{d.serviceName} (depth {d.depth})</span>
                          <HealthBadge status={d.healthStatus} />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {can("DEPENDENCY_WRITE") && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="font-medium text-slate-500">Outgoing Dependencies</p>
                  {edges
                    .filter((e) => e.source_service_id === selectedService.id)
                    .map((e) => {
                      const tgt = services.find((s) => s.id === e.target_service_id);
                      return (
                        <div key={e.id} className="flex items-center justify-between">
                          <span>→ {tgt?.name || e.target_service_id}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.dependencies.deleteEdge(e.id);
                              refresh();
                            }}
                            className="text-red-500 p-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
