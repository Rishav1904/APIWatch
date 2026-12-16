import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { authApi } from "../services/api.js";
import { getErrorMessage } from "../api/client.js";

export function ProfilePage() {
  const { user, setUser, logoutAll } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [profile, setProfile] = useState({
    name: user?.name || "",
    jobTitle: user?.jobTitle || "",
    timezone: user?.timezone || "UTC",
  });
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "" });

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <div>
        <h1 className="text-xl font-semibold">Profile & Account Security</h1>
        <p className="text-xs text-slate-500">{user?.email}</p>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const res = await authApi.updateProfile(profile);
            setUser(res.user);
            toast({ title: "Profile updated", type: "success" });
          } catch (err) {
            toast({ title: "Error", description: getErrorMessage(err), type: "error" });
          }
        }}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs"
      >
        <h3 className="text-sm font-semibold">Profile Information</h3>
        <div>
          <label className="block mb-1 font-medium">Name</label>
          <input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent" />
        </div>
        <div>
          <label className="block mb-1 font-medium">Job Title</label>
          <input value={profile.jobTitle} onChange={(e) => setProfile({ ...profile, jobTitle: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent" />
        </div>
        <div>
          <label className="block mb-1 font-medium">Timezone</label>
          <input value={profile.timezone} onChange={(e) => setProfile({ ...profile, timezone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent" />
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium">Save Profile</button>
      </form>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await authApi.changePassword(passwords);
            toast({ title: "Password changed. Please sign in again.", type: "success" });
            navigate("/login");
          } catch (err) {
            toast({ title: "Error", description: getErrorMessage(err), type: "error" });
          }
        }}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d121f] p-5 space-y-3 text-xs"
      >
        <h3 className="text-sm font-semibold">Change Password</h3>
        <input
          type="password"
          required
          value={passwords.currentPassword}
          onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
          placeholder="Current password"
          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
        />
        <input
          type="password"
          required
          minLength={8}
          value={passwords.newPassword}
          onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
          placeholder="New password (min 8 chars, letters + numbers)"
          className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
        />
        <div className="flex items-center justify-between pt-1">
          <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-medium">
            Update Password
          </button>
          <button
            type="button"
            onClick={async () => {
              await logoutAll();
              navigate("/login");
            }}
            className="text-red-500 hover:underline font-medium"
          >
            Log out from all devices
          </button>
        </div>
      </form>
    </div>
  );
}
