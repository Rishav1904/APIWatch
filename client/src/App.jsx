import React, { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./context/AuthContext.jsx";
import { AppLayout } from "./layouts/AppLayout.jsx";

const LandingPage = lazy(() => import("./pages/LandingPage.jsx").then((m) => ({ default: m.LandingPage })));
const LoginPage = lazy(() => import("./pages/LoginPage.jsx").then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import("./pages/RegisterPage.jsx").then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage.jsx").then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage.jsx").then((m) => ({ default: m.ResetPasswordPage })));
const DashboardPage = lazy(() => import("./pages/DashboardPage.jsx").then((m) => ({ default: m.DashboardPage })));
const EndpointsPage = lazy(() => import("./pages/EndpointsPage.jsx").then((m) => ({ default: m.EndpointsPage })));
const EndpointFormPage = lazy(() => import("./pages/EndpointFormPage.jsx").then((m) => ({ default: m.EndpointFormPage })));
const EndpointDetailPage = lazy(() => import("./pages/EndpointDetailPage.jsx").then((m) => ({ default: m.EndpointDetailPage })));
const ApiTesterPage = lazy(() => import("./pages/ApiTesterPage.jsx").then((m) => ({ default: m.ApiTesterPage })));
const MonitoringHistoryPage = lazy(() => import("./pages/MonitoringHistoryPage.jsx").then((m) => ({ default: m.MonitoringHistoryPage })));
const IncidentsPage = lazy(() => import("./pages/IncidentsPage.jsx").then((m) => ({ default: m.IncidentsPage })));
const IncidentDetailPage = lazy(() => import("./pages/IncidentDetailPage.jsx").then((m) => ({ default: m.IncidentDetailPage })));
const AnomaliesPage = lazy(() => import("./pages/AnomaliesPage.jsx").then((m) => ({ default: m.AnomaliesPage })));
const DependenciesPage = lazy(() => import("./pages/DependenciesPage.jsx").then((m) => ({ default: m.DependenciesPage })));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage.jsx").then((m) => ({ default: m.AnalyticsPage })));
const KnowledgeBasePage = lazy(() => import("./pages/KnowledgeBasePage.jsx").then((m) => ({ default: m.KnowledgeBasePage })));
const DocumentViewerPage = lazy(() => import("./pages/DocumentViewerPage.jsx").then((m) => ({ default: m.DocumentViewerPage })));
const AiAssistantPage = lazy(() => import("./pages/AiAssistantPage.jsx").then((m) => ({ default: m.AiAssistantPage })));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage.jsx").then((m) => ({ default: m.NotificationsPage })));
const WorkspacesPage = lazy(() => import("./pages/WorkspacesPage.jsx").then((m) => ({ default: m.WorkspacesPage })));
const TeamMembersPage = lazy(() => import("./pages/TeamMembersPage.jsx").then((m) => ({ default: m.TeamMembersPage })));
const ProfilePage = lazy(() => import("./pages/ProfilePage.jsx").then((m) => ({ default: m.ProfilePage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage.jsx").then((m) => ({ default: m.SettingsPage })));
const NotificationSettingsPage = lazy(() => import("./pages/NotificationSettingsPage.jsx").then((m) => ({ default: m.NotificationSettingsPage })));
const ActivityLogsPage = lazy(() => import("./pages/ActivityLogsPage.jsx").then((m) => ({ default: m.ActivityLogsPage })));

function PageLoader() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center text-xs text-slate-500">
      Loading view...
    </div>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#090d16] text-xs text-slate-500">
        Restoring APIWatch session...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/workspaces" element={<Navigate to="/app/workspaces" replace />} />

        <Route
          path="/app"
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="/app/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="endpoints" element={<EndpointsPage />} />
          <Route path="endpoints/new" element={<EndpointFormPage />} />
          <Route path="endpoints/:endpointId" element={<EndpointDetailPage />} />
          <Route path="endpoints/:endpointId/edit" element={<EndpointFormPage />} />
          <Route path="tester" element={<ApiTesterPage />} />
          <Route path="monitoring" element={<MonitoringHistoryPage />} />
          <Route path="anomalies" element={<AnomaliesPage />} />
          <Route path="dependencies" element={<DependenciesPage />} />
          <Route path="incidents" element={<IncidentsPage />} />
          <Route path="incidents/:incidentId" element={<IncidentDetailPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="knowledge" element={<KnowledgeBasePage />} />
          <Route path="knowledge/documents/:documentId" element={<DocumentViewerPage />} />
          <Route path="assistant" element={<AiAssistantPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="workspaces" element={<WorkspacesPage />} />
          <Route path="team" element={<TeamMembersPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="settings/notifications" element={<NotificationSettingsPage />} />
          <Route path="activity" element={<ActivityLogsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
