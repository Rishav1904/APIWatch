import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Mail, Plus, Shield, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { workspaceApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";

export function WorkspacesPage() {
  const { workspaces, activeWorkspace, activeWorkspaceId, selectWorkspace, refreshWorkspaces, can } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [newWs, setNewWs] = useState({ name: "", description: "" });
  const [editWs, setEditWs] = useState({ name: "", description: "", retentionDays: 30 });
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [showDelete, setShowDelete] = useState(false);

  const { data: pendingData } = useQuery({
    queryKey: ["my-pending-invitations"],
    queryFn: () => workspaceApi.pendingInvites(),
  });

  useEffect(() => {
    if (activeWorkspace) {
      setEditWs({
        name: activeWorkspace.name || "",
        description: activeWorkspace.description || "",
        retentionDays: activeWorkspace.retention_days || 30,
      });
    }
  }, [activeWorkspace]);

  useEffect(() => {
    const token = searchParams.get("inviteToken");
    if (token) {
      workspaceApi
        .acceptInvite({ token })
        .then(async (res) => {
          toast({ title: `Joined ${res.workspace.name}`, type: "success" });
          await refreshWorkspaces();
          selectWorkspace(res.workspace.id);
        })
        .catch((err) => toast({ title: "Invite error", description: getErrorMessage(err), type: "error" }));
    }
  }, [searchParams, refreshWorkspaces, selectWorkspace, toast]);

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-xl font-semibold">Workspace Management</h1>
        <p className="text-xs text-slate-500">Create isolated workspaces, switch active context, or accept team invitations.</p>
      </div>

      {/* Pending Invitations */}
      {(pendingData?.invitations || []).length > 0 && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-2 text-xs">
          <h3 className="font-semibold flex items-center gap-1.5 text-indigo-500">
            <Mail className="h-4 w-4" /> Pending Workspace Invitations
          </h3>
          {pendingData.invitations.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between bg-white dark:bg-slate-900 rounded-lg p-3 border border-slate-200 dark:border-slate-800">
              <div>
                <p className="font-medium">{inv.workspace_name} (Role: {inv.role})</p>
                <p className="text-slate-500">Invited by {inv.invited_by_name}</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await workspaceApi.acceptInvite({ invitationId: inv.id });
                  toast({ title: `Joined ${res.workspace.name}`, type: "success" });
                  await refreshWorkspaces();
                  queryClient.invalidateQueries({ queryKey: ["my-pending-invitations"] });
                  selectWorkspace(res.workspace.id);
                }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-medium"
              >
                Accept
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Workspace List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {workspaces.map((ws) => (
          <div
            key={ws.id}
            className={`rounded-xl border p-4 text-xs space-y-2 ${
              ws.id === activeWorkspaceId
                ? "border-indigo-500 bg-indigo-500/5"
                : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f]"
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-indigo-500" />
                <span className="text-sm font-semibold">{ws.name}</span>
              </div>
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-medium">{ws.role}</span>
            </div>
            <p className="text-slate-500">{ws.description || "No description"}</p>
            <div className="flex items-center justify-between pt-2">
              <span className="text-slate-400">{ws.endpoint_count ?? 0} endpoints · {ws.member_count ?? 1} members</span>
              {ws.id === activeWorkspaceId ? (
                <span className="text-indigo-500 font-medium inline-flex items-center gap-1">
                  <Check className="h-3.5 w-3.5" /> Active
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => selectWorkspace(ws.id)}
                  className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                >
                  Switch
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Create Workspace */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const res = await workspaceApi.create(newWs);
            await refreshWorkspaces();
            selectWorkspace(res.workspace.id);
            setNewWs({ name: "", description: "" });
            toast({ title: "Workspace created", type: "success" });
          } catch (err) {
            toast({ title: "Error", description: getErrorMessage(err), type: "error" });
          }
        }}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs"
      >
        <h3 className="text-sm font-semibold flex items-center gap-1.5">
          <Plus className="h-4 w-4 text-indigo-500" /> Create New Workspace
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            required
            value={newWs.name}
            onChange={(e) => setNewWs({ ...newWs, name: e.target.value })}
            placeholder="Workspace name"
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
          />
          <input
            value={newWs.description}
            onChange={(e) => setNewWs({ ...newWs, description: e.target.value })}
            placeholder="Description (optional)"
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
          />
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium">
          Create Workspace
        </button>
      </form>

      {/* Edit / Delete Active Workspace (ADMIN only) */}
      {activeWorkspace && can("WORKSPACE_MANAGE") && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-4 text-xs">
          <h3 className="text-sm font-semibold">Active Workspace Settings ({activeWorkspace.name})</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={editWs.name}
              onChange={(e) => setEditWs({ ...editWs, name: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
            <input
              value={editWs.description}
              onChange={(e) => setEditWs({ ...editWs, description: e.target.value })}
              placeholder="Description"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
            <input
              type="number"
              min={1}
              max={365}
              value={editWs.retentionDays}
              onChange={(e) => setEditWs({ ...editWs, retentionDays: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
            />
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={async () => {
                await workspaceApi.update(activeWorkspaceId, {
                  name: editWs.name,
                  description: editWs.description,
                  retentionDays: Number(editWs.retentionDays),
                });
                await refreshWorkspaces();
                toast({ title: "Workspace updated", type: "success" });
              }}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-medium"
            >
              Save Changes
            </button>
            <button
              type="button"
              onClick={() => setShowDelete((v) => !v)}
              className="px-3 py-2 rounded-lg border border-red-500/30 text-red-500 inline-flex items-center gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete Workspace
            </button>
          </div>
          {showDelete && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 space-y-2">
              <p className="text-red-500 font-medium">
                Type <strong>{activeWorkspace.name}</strong> to permanently delete this workspace:
              </p>
              <div className="flex gap-2">
                <input
                  value={deleteConfirmName}
                  onChange={(e) => setDeleteConfirmName(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded border border-red-500/30 bg-transparent"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await workspaceApi.remove(activeWorkspaceId, deleteConfirmName);
                      setShowDelete(false);
                      setDeleteConfirmName("");
                      await refreshWorkspaces();
                      toast({ title: "Workspace deleted", type: "info" });
                    } catch (err) {
                      toast({ title: "Error", description: getErrorMessage(err), type: "error" });
                    }
                  }}
                  className="px-3 py-1.5 rounded bg-red-600 text-white font-medium"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
