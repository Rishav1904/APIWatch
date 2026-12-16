import { apiClient } from "../api/client.js";

export const authApi = {
  register: (data) => apiClient.post("/auth/register", data).then((r) => r.data),
  login: (data) => apiClient.post("/auth/login", data).then((r) => r.data),
  refresh: () => apiClient.post("/auth/refresh").then((r) => r.data),
  logout: () => apiClient.post("/auth/logout").then((r) => r.data),
  logoutAll: () => apiClient.post("/auth/logout-all").then((r) => r.data),
  forgotPassword: (email) => apiClient.post("/auth/forgot-password", { email }).then((r) => r.data),
  resetPassword: (data) => apiClient.post("/auth/reset-password", data).then((r) => r.data),
  changePassword: (data) => apiClient.post("/auth/change-password", data).then((r) => r.data),
  me: () => apiClient.get("/auth/me").then((r) => r.data),
  updateProfile: (data) => apiClient.patch("/auth/profile", data).then((r) => r.data),
};

export const healthApi = {
  status: () => apiClient.get("/health").then((r) => r.data),
  ready: () => apiClient.get("/health/ready").then((r) => r.data),
};

export const workspaceApi = {
  list: () => apiClient.get("/workspaces").then((r) => r.data),
  create: (data) => apiClient.post("/workspaces", data).then((r) => r.data),
  get: (wsId) => apiClient.get(`/workspaces/${wsId}`).then((r) => r.data),
  update: (wsId, data) => apiClient.patch(`/workspaces/${wsId}`, data).then((r) => r.data),
  remove: (wsId, confirmName) =>
    apiClient.delete(`/workspaces/${wsId}`, { data: { confirmName } }).then((r) => r.data),
  members: (wsId) => apiClient.get(`/workspaces/${wsId}/members`).then((r) => r.data),
  invite: (wsId, data) => apiClient.post(`/workspaces/${wsId}/invitations`, data).then((r) => r.data),
  revokeInvite: (wsId, invId) =>
    apiClient.delete(`/workspaces/${wsId}/invitations/${invId}`).then((r) => r.data),
  pendingInvites: () => apiClient.get("/workspaces/invitations/pending").then((r) => r.data),
  acceptInvite: (data) => apiClient.post("/workspaces/invitations/accept", data).then((r) => r.data),
  changeRole: (wsId, userId, role) =>
    apiClient.patch(`/workspaces/${wsId}/members/${userId}/role`, { role }).then((r) => r.data),
  removeMember: (wsId, userId) =>
    apiClient.delete(`/workspaces/${wsId}/members/${userId}`).then((r) => r.data),
  leave: (wsId) => apiClient.post(`/workspaces/${wsId}/leave`).then((r) => r.data),
  activity: (wsId, params) =>
    apiClient.get(`/workspaces/${wsId}/activity`, { params }).then((r) => r.data),
};

export const wsApi = (wsId) => ({
  dashboard: (params) => apiClient.get(`/workspaces/${wsId}/dashboard`, { params }).then((r) => r.data),
  exportMonitoringUrl: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return `/api/workspaces/${wsId}/analytics/export/monitoring${qs ? `?${qs}` : ""}`;
  },
  exportIncidentsUrl: () => `/api/workspaces/${wsId}/analytics/export/incidents`,
  downloadCsv: async (path, filename) => {
    const res = await apiClient.get(path.replace(/^\/api/, ""), { responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },

  endpoints: {
    list: (params) => apiClient.get(`/workspaces/${wsId}/endpoints`, { params }).then((r) => r.data),
    get: (id) => apiClient.get(`/workspaces/${wsId}/endpoints/${id}`).then((r) => r.data),
    create: (data) => apiClient.post(`/workspaces/${wsId}/endpoints`, data).then((r) => r.data),
    update: (id, data) => apiClient.patch(`/workspaces/${wsId}/endpoints/${id}`, data).then((r) => r.data),
    remove: (id) => apiClient.delete(`/workspaces/${wsId}/endpoints/${id}`).then((r) => r.data),
    duplicate: (id) => apiClient.post(`/workspaces/${wsId}/endpoints/${id}/duplicate`).then((r) => r.data),
    pause: (id) => apiClient.post(`/workspaces/${wsId}/endpoints/${id}/pause`).then((r) => r.data),
    resume: (id) => apiClient.post(`/workspaces/${wsId}/endpoints/${id}/resume`).then((r) => r.data),
    checkNow: (id) => apiClient.post(`/workspaces/${wsId}/endpoints/${id}/check`).then((r) => r.data),
  },

  monitoringResults: (params) =>
    apiClient.get(`/workspaces/${wsId}/monitoring/results`, { params }).then((r) => r.data),

  tester: {
    execute: (data) => apiClient.post(`/workspaces/${wsId}/tester/execute`, data).then((r) => r.data),
    history: () => apiClient.get(`/workspaces/${wsId}/tester/history`).then((r) => r.data),
    clearHistory: () => apiClient.delete(`/workspaces/${wsId}/tester/history`).then((r) => r.data),
  },

  incidents: {
    list: (params) => apiClient.get(`/workspaces/${wsId}/incidents`, { params }).then((r) => r.data),
    get: (id) => apiClient.get(`/workspaces/${wsId}/incidents/${id}`).then((r) => r.data),
    transition: (id, data) =>
      apiClient.post(`/workspaces/${wsId}/incidents/${id}/transition`, data).then((r) => r.data),
    addComment: (id, data) =>
      apiClient.post(`/workspaces/${wsId}/incidents/${id}/comments`, data).then((r) => r.data),
    diagnose: (id, forceRegenerate = false) =>
      apiClient.post(`/workspaces/${wsId}/incidents/${id}/diagnose`, { forceRegenerate }).then((r) => r.data),
    diagnoses: (id) =>
      apiClient.get(`/workspaces/${wsId}/incidents/${id}/diagnoses`).then((r) => r.data),
    feedback: (diagId, data) =>
      apiClient.post(`/workspaces/${wsId}/diagnoses/${diagId}/feedback`, data).then((r) => r.data),
  },

  anomalies: {
    list: (params) => apiClient.get(`/workspaces/${wsId}/anomalies`, { params }).then((r) => r.data),
    updateConfig: (epId, data) =>
      apiClient.patch(`/workspaces/${wsId}/anomalies/config/${epId}`, data).then((r) => r.data),
  },

  dependencies: {
    graph: (params) =>
      apiClient.get(`/workspaces/${wsId}/dependencies/graph`, { params }).then((r) => r.data),
    createService: (data) =>
      apiClient.post(`/workspaces/${wsId}/dependencies/services`, data).then((r) => r.data),
    deleteService: (id) =>
      apiClient.delete(`/workspaces/${wsId}/dependencies/services/${id}`).then((r) => r.data),
    createEdge: (data) =>
      apiClient.post(`/workspaces/${wsId}/dependencies/edges`, data).then((r) => r.data),
    deleteEdge: (id) =>
      apiClient.delete(`/workspaces/${wsId}/dependencies/edges/${id}`).then((r) => r.data),
    blastRadius: (serviceId) =>
      apiClient.get(`/workspaces/${wsId}/dependencies/services/${serviceId}/blast-radius`).then((r) => r.data),
  },

  knowledge: {
    overview: () => apiClient.get(`/workspaces/${wsId}/knowledge/overview`).then((r) => r.data),
    documents: (params) =>
      apiClient.get(`/workspaces/${wsId}/knowledge/documents`, { params }).then((r) => r.data),
    getDocument: (id) =>
      apiClient.get(`/workspaces/${wsId}/knowledge/documents/${id}`).then((r) => r.data),
    createDocument: (data) =>
      apiClient.post(`/workspaces/${wsId}/knowledge/documents`, data).then((r) => r.data),
    uploadDocument: (formData) =>
      apiClient
        .post(`/workspaces/${wsId}/knowledge/documents/upload`, formData, {
          headers: { "Content-Type": "multipart/form-data" },
        })
        .then((r) => r.data),
    updateDocument: (id, data) =>
      apiClient.patch(`/workspaces/${wsId}/knowledge/documents/${id}`, data).then((r) => r.data),
    deleteDocument: (id) =>
      apiClient.delete(`/workspaces/${wsId}/knowledge/documents/${id}`).then((r) => r.data),
    reindexDocument: (id) =>
      apiClient.post(`/workspaces/${wsId}/knowledge/documents/${id}/reindex`).then((r) => r.data),
    historicalIncidents: (params) =>
      apiClient.get(`/workspaces/${wsId}/knowledge/incidents`, { params }).then((r) => r.data),
    reindexIncident: (id) =>
      apiClient.post(`/workspaces/${wsId}/knowledge/incidents/${id}/reindex`).then((r) => r.data),
    jobs: () => apiClient.get(`/workspaces/${wsId}/knowledge/jobs`).then((r) => r.data),
    retryJob: (jobId) =>
      apiClient.post(`/workspaces/${wsId}/knowledge/jobs/${jobId}/retry`).then((r) => r.data),
  },

  assistant: {
    conversations: () =>
      apiClient.get(`/workspaces/${wsId}/assistant/conversations`).then((r) => r.data),
    createConversation: (data) =>
      apiClient.post(`/workspaces/${wsId}/assistant/conversations`, data).then((r) => r.data),
    getConversation: (id) =>
      apiClient.get(`/workspaces/${wsId}/assistant/conversations/${id}`).then((r) => r.data),
    deleteConversation: (id) =>
      apiClient.delete(`/workspaces/${wsId}/assistant/conversations/${id}`).then((r) => r.data),
    sendMessage: (id, question) =>
      apiClient
        .post(`/workspaces/${wsId}/assistant/conversations/${id}/messages`, { question })
        .then((r) => r.data),
  },

  notifications: {
    list: (params) => apiClient.get(`/workspaces/${wsId}/notifications`, { params }).then((r) => r.data),
    markRead: (id) =>
      apiClient.post(`/workspaces/${wsId}/notifications/${id}/read`).then((r) => r.data),
    markAllRead: () =>
      apiClient.post(`/workspaces/${wsId}/notifications/read-all`).then((r) => r.data),
    getSettings: (params) =>
      apiClient.get(`/workspaces/${wsId}/notifications/settings`, { params }).then((r) => r.data),
    updateSettings: (data) =>
      apiClient.put(`/workspaces/${wsId}/notifications/settings`, data).then((r) => r.data),
  },

  demo: {
    state: () => apiClient.get(`/workspaces/${wsId}/demo/state`).then((r) => r.data),
    toggleCascade: (enabled) =>
      apiClient.post(`/workspaces/${wsId}/demo/cascade`, { enabled }).then((r) => r.data),
    updateService: (serviceKey, data) =>
      apiClient.post(`/workspaces/${wsId}/demo/service/${serviceKey}`, data).then((r) => r.data),
    runScenario: (scenario, runImmediateChecks = true) =>
      apiClient
        .post(`/workspaces/${wsId}/demo/scenario/${scenario}`, { runImmediateChecks })
        .then((r) => r.data),
  },
});
