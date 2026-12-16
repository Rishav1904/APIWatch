import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, Trash2, UserPlus } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { workspaceApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";
import { LoadingSkeleton } from "../components/LoadingSkeleton.jsx";

export function TeamMembersPage() {
  const { user, activeWorkspaceId, can, refreshWorkspaces } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("DEVELOPER");

  const { data, isLoading } = useQuery({
    queryKey: ["workspace-members", activeWorkspaceId],
    queryFn: () => workspaceApi.members(activeWorkspaceId),
    enabled: Boolean(activeWorkspaceId),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["workspace-members", activeWorkspaceId] });

  if (isLoading) return <LoadingSkeleton rows={5} />;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Team Members & RBAC</h1>
          <p className="text-xs text-slate-500">
            Manage workspace roles (ADMIN, DEVELOPER, VIEWER) and email invitations.
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            try {
              await workspaceApi.leave(activeWorkspaceId);
              await refreshWorkspaces();
              toast({ title: "Left workspace", type: "info" });
            } catch (err) {
              toast({ title: "Cannot leave workspace", description: getErrorMessage(err), type: "error" });
            }
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1"
        >
          <LogOut className="h-3.5 w-3.5" /> Leave Workspace
        </button>
      </div>

      {can("MEMBERS_MANAGE") && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await workspaceApi.invite(activeWorkspaceId, { email: inviteEmail, role: inviteRole });
              setInviteEmail("");
              toast({ title: "Invitation sent", type: "success" });
              refresh();
            } catch (err) {
              toast({ title: "Invite failed", description: getErrorMessage(err), type: "error" });
            }
          }}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 flex flex-wrap gap-3 text-xs"
        >
          <input
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
          />
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="ADMIN">ADMIN</option>
            <option value="DEVELOPER">DEVELOPER</option>
            <option value="VIEWER">VIEWER</option>
          </select>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium inline-flex items-center gap-1.5"
          >
            <UserPlus className="h-3.5 w-3.5" /> Invite Member
          </button>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] overflow-hidden">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[11px]">
            <tr>
              <th className="px-4 py-2.5">Member</th>
              <th className="px-4 py-2.5">Job Title</th>
              <th className="px-4 py-2.5">Role</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.members || []).map((m) => (
              <tr key={m.user_id}>
                <td className="px-4 py-3">
                  <p className="font-medium">{m.name} {m.user_id === user?.id ? "(You)" : ""}</p>
                  <p className="text-slate-500">{m.email}</p>
                </td>
                <td className="px-4 py-3 text-slate-500">{m.job_title || "—"}</td>
                <td className="px-4 py-3">
                  {can("MEMBERS_MANAGE") ? (
                    <select
                      value={m.role}
                      onChange={async (e) => {
                        try {
                          await workspaceApi.changeRole(activeWorkspaceId, m.user_id, e.target.value);
                          toast({ title: "Role updated", type: "success" });
                          refresh();
                        } catch (err) {
                          toast({ title: "Cannot change role", description: getErrorMessage(err), type: "error" });
                        }
                      }}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="ADMIN">ADMIN</option>
                      <option value="DEVELOPER">DEVELOPER</option>
                      <option value="VIEWER">VIEWER</option>
                    </select>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-medium">{m.role}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  {can("MEMBERS_MANAGE") && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await workspaceApi.removeMember(activeWorkspaceId, m.user_id);
                          toast({ title: "Member removed", type: "info" });
                          refresh();
                        } catch (err) {
                          toast({ title: "Cannot remove member", description: getErrorMessage(err), type: "error" });
                        }
                      }}
                      className="text-red-500 p-1 hover:bg-red-500/10 rounded"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(data?.invitations || []).length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-4 space-y-2 text-xs">
          <h3 className="font-semibold">Workspace Invitations</h3>
          {data.invitations.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span>{inv.email} · {inv.role} · <strong>{inv.status}</strong></span>
              {inv.status === "PENDING" && can("MEMBERS_MANAGE") && (
                <button
                  type="button"
                  onClick={async () => {
                    await workspaceApi.revokeInvite(activeWorkspaceId, inv.id);
                    refresh();
                  }}
                  className="text-red-500 hover:underline"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
