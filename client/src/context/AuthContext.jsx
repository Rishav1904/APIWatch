import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi, workspaceApi } from "../services/api.js";
import { setAccessToken, setAuthFailureHandler } from "../api/client.js";

const ROLE_PERMISSIONS = {
  ADMIN: new Set([
    "WORKSPACE_READ", "WORKSPACE_MANAGE", "MEMBERS_MANAGE", "ENDPOINT_READ",
    "ENDPOINT_WRITE", "ENDPOINT_DELETE", "MONITOR_CONFIG", "API_TEST_RUN",
    "INCIDENT_READ", "INCIDENT_MANAGE", "INCIDENT_INVESTIGATE", "DOC_READ",
    "DOC_WRITE", "DOC_DELETE", "AI_ACCESS", "NOTIFICATION_CONFIG", "DEPENDENCY_WRITE",
  ]),
  DEVELOPER: new Set([
    "WORKSPACE_READ", "ENDPOINT_READ", "ENDPOINT_WRITE", "API_TEST_RUN",
    "INCIDENT_READ", "INCIDENT_MANAGE", "INCIDENT_INVESTIGATE", "DOC_READ",
    "DOC_WRITE", "AI_ACCESS", "DEPENDENCY_WRITE",
  ]),
  VIEWER: new Set([
    "WORKSPACE_READ", "ENDPOINT_READ", "INCIDENT_READ", "DOC_READ",
  ]),
};

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [workspaces, setWorkspaces] = useState([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(() => {
    const saved = localStorage.getItem("apiwatch_workspace_id");
    return saved ? Number(saved) : null;
  });
  const [loading, setLoading] = useState(true);

  const syncSession = useCallback((data) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    const wsList = data.workspaces || [];
    setWorkspaces(wsList);
    setActiveWorkspaceId((prev) => {
      const saved = prev || Number(localStorage.getItem("apiwatch_workspace_id"));
      const valid = wsList.find((w) => w.id === saved);
      const nextId = valid ? valid.id : wsList[0]?.id || null;
      if (nextId) localStorage.setItem("apiwatch_workspace_id", String(nextId));
      return nextId;
    });
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setWorkspaces([]);
  }, []);

  useEffect(() => {
    setAuthFailureHandler(clearSession);
    let mounted = true;
    (async () => {
      try {
        const data = await authApi.refresh();
        if (mounted) syncSession(data);
      } catch {
        if (mounted) clearSession();
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [syncSession, clearSession]);

  const login = async (credentials) => {
    const data = await authApi.login(credentials);
    syncSession(data);
    return data;
  };

  const register = async (payload) => {
    const data = await authApi.register(payload);
    syncSession(data);
    return data;
  };

  const logout = async () => {
    try {
      await authApi.logout();
    } finally {
      clearSession();
    }
  };

  const logoutAll = async () => {
    try {
      await authApi.logoutAll();
    } finally {
      clearSession();
    }
  };

  const refreshWorkspaces = useCallback(async () => {
    const data = await workspaceApi.list();
    const wsList = data.workspaces || [];
    setWorkspaces(wsList);
    setActiveWorkspaceId((prev) => {
      const valid = wsList.find((w) => w.id === prev);
      const nextId = valid ? valid.id : wsList[0]?.id || null;
      if (nextId) localStorage.setItem("apiwatch_workspace_id", String(nextId));
      return nextId;
    });
    return wsList;
  }, []);

  const selectWorkspace = useCallback((wsId) => {
    const id = Number(wsId);
    setActiveWorkspaceId(id);
    localStorage.setItem("apiwatch_workspace_id", String(id));
  }, []);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0] || null,
    [workspaces, activeWorkspaceId],
  );

  const role = activeWorkspace?.role || "VIEWER";

  const can = useCallback(
    (permission) => Boolean(ROLE_PERMISSIONS[role]?.has(permission)),
    [role],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        workspaces,
        activeWorkspace,
        activeWorkspaceId: activeWorkspace?.id || null,
        role,
        can,
        loading,
        login,
        register,
        logout,
        logoutAll,
        selectWorkspace,
        refreshWorkspaces,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
