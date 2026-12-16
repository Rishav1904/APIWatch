import React, { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FlaskConical,
  GitBranch,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Radio,
  Search,
  Server,
  Settings,
  Shield,
  Sun,
  User,
  Users,
  Waves,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import { useSocket, useSocketEvent } from "../context/SocketContext.jsx";
import { useToast } from "../context/ToastContext.jsx";
import { wsApi } from "../services/api.js";
import { formatRelativeTime } from "../utils/formatters.js";

const NAV_GROUPS = [
  {
    label: "Observability",
    items: [
      { to: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/app/endpoints", label: "Endpoints", icon: Server },
      { to: "/app/anomalies", label: "Anomalies", icon: Waves },
      { to: "/app/dependencies", label: "Service Map", icon: GitBranch },
      { to: "/app/monitoring", label: "History", icon: Clock },
      { to: "/app/tester", label: "API Tester", icon: FlaskConical },
    ],
  },
  {
    label: "Incident & AI",
    items: [
      { to: "/app/incidents", label: "Incidents", icon: AlertTriangle },
      { to: "/app/analytics", label: "Analytics", icon: BarChart3 },
      { to: "/app/knowledge", label: "Knowledge Base", icon: BookOpen },
      { to: "/app/assistant", label: "AI Assistant", icon: Bot },
    ],
  },
  {
    label: "Workspace",
    items: [
      { to: "/app/workspaces", label: "Workspaces", icon: Shield },
      { to: "/app/team", label: "Team Members", icon: Users },
      { to: "/app/notifications", label: "Notifications", icon: Bell },
      { to: "/app/activity", label: "Activity Logs", icon: History },
      { to: "/app/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function AppLayout() {
  const { user, workspaces, activeWorkspace, activeWorkspaceId, role, selectWorkspace, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { connected } = useSocket();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [wsDropdown, setWsDropdown] = useState(false);
  const [notifDropdown, setNotifDropdown] = useState(false);
  const [userDropdown, setUserDropdown] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setWsDropdown(false);
        setNotifDropdown(false);
        setUserDropdown(false);
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const api = useMemo(() => (activeWorkspaceId ? wsApi(activeWorkspaceId) : null), [activeWorkspaceId]);

  const { data: notifData } = useQuery({
    queryKey: ["notifications", activeWorkspaceId, "bell"],
    queryFn: () => api.notifications.list({ limit: 8 }),
    enabled: Boolean(api),
    refetchInterval: 30000,
  });

  const { data: endpointsData } = useQuery({
    queryKey: ["endpoints", activeWorkspaceId, "search"],
    queryFn: () => api.endpoints.list(),
    enabled: Boolean(api),
    staleTime: 30000,
  });

  useSocketEvent("notification:created", (payload) => {
    queryClient.invalidateQueries({ queryKey: ["notifications", activeWorkspaceId] });
    if (payload?.notification) {
      toast({
        title: payload.notification.title,
        description: payload.notification.message,
        type: payload.notification.severity === "CRITICAL" ? "error" : "warning",
      });
    }
  });

  const breadcrumbs = useMemo(() => {
    const parts = location.pathname.replace(/^\/app\/?/, "").split("/").filter(Boolean);
    return parts.map((p, idx) => ({
      label: p.charAt(0).toUpperCase() + p.slice(1).replace(/-/g, " "),
      to: "/app/" + parts.slice(0, idx + 1).join("/"),
    }));
  }, [location.pathname]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !endpointsData?.endpoints) return [];
    return endpointsData.endpoints
      .filter((e) => e.name.toLowerCase().includes(q) || e.url.toLowerCase().includes(q))
      .slice(0, 6);
  }, [searchQuery, endpointsData]);

  const unreadCount = notifData?.unreadCount || 0;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen flex flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0d121f] transition-all duration-200 ${
          collapsed ? "w-[68px]" : "w-60"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        <div className="h-14 flex items-center justify-between px-3.5 border-b border-slate-200 dark:border-slate-800/80">
          <Link to="/app/dashboard" className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Activity className="h-4 w-4" />
            </div>
            {!collapsed && (
              <span className="font-semibold tracking-tight text-sm truncate">APIWatch</span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1 text-slate-500"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <p className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {group.label}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                          isActive
                            ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                            : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {!collapsed && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 text-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <Radio className={`h-3.5 w-3.5 ${connected ? "text-emerald-500" : "text-amber-500"}`} />
                {connected ? "Realtime Live" : "Reconnecting"}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-medium text-[10px]">
                {role}
              </span>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-14 flex items-center justify-between gap-3 px-4 lg:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#0d121f]/90 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Workspace Switcher */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setWsDropdown((o) => !o)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-medium hover:border-slate-300 dark:hover:border-slate-700"
              >
                <span className="h-2 w-2 rounded-full bg-indigo-500" />
                <span className="max-w-[140px] truncate">{activeWorkspace?.name || "Select Workspace"}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>
              {wsDropdown && (
                <div className="absolute left-0 mt-1.5 w-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg py-1.5 z-50">
                  <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Workspaces
                  </div>
                  {workspaces.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => {
                        selectWorkspace(w.id);
                        setWsDropdown(false);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 ${
                        w.id === activeWorkspaceId ? "bg-indigo-50/70 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 font-medium" : ""
                      }`}
                    >
                      <span className="truncate">{w.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                        {w.role}
                      </span>
                    </button>
                  ))}
                  <div className="border-t border-slate-100 dark:border-slate-800 mt-1 pt-1 px-2">
                    <Link
                      to="/app/workspaces"
                      onClick={() => setWsDropdown(false)}
                      className="block px-2 py-1.5 text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Manage workspaces →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Breadcrumbs */}
            <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
              {breadcrumbs.map((b, idx) => (
                <React.Fragment key={b.to}>
                  {idx > 0 && <span>/</span>}
                  <Link to={b.to} className="hover:text-slate-800 dark:hover:text-slate-200 truncate">
                    {b.label}
                  </Link>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Search */}
            <div className="relative hidden sm:block">
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 w-52 lg:w-64">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search endpoints..."
                  className="bg-transparent text-xs outline-none w-full placeholder:text-slate-400"
                />
              </div>
              {searchOpen && searchResults.length > 0 && (
                <div className="absolute right-0 mt-1.5 w-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg py-1.5 z-50">
                  {searchResults.map((ep) => (
                    <button
                      key={ep.id}
                      type="button"
                      onMouseDown={() => {
                        navigate(`/app/endpoints/${ep.id}`);
                        setSearchQuery("");
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium truncate">{ep.name}</span>
                      <span className="text-[10px] text-slate-400">{ep.healthStatus}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifDropdown((o) => !o)}
                aria-label="Notifications"
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
              {notifDropdown && (
                <div className="absolute right-0 mt-1.5 w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg z-50 overflow-hidden">
                  <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-semibold">Notifications</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await api?.notifications.markAllRead();
                        queryClient.invalidateQueries({ queryKey: ["notifications", activeWorkspaceId] });
                      }}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {(notifData?.items || []).length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">No notifications</p>
                    ) : (
                      notifData.items.map((n) => (
                        <div
                          key={n.id}
                          onClick={async () => {
                            if (!n.is_read) {
                              await api?.notifications.markRead(n.id);
                              queryClient.invalidateQueries({ queryKey: ["notifications", activeWorkspaceId] });
                            }
                            setNotifDropdown(false);
                            if (n.incident_id) navigate(`/app/incidents/${n.incident_id}`);
                          }}
                          className={`p-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                            !n.is_read ? "bg-indigo-50/40 dark:bg-indigo-500/5" : ""
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium truncate">{n.title}</span>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {formatRelativeTime(n.created_at)}
                            </span>
                          </div>
                          <p className="text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <Link
                    to="/app/notifications"
                    onClick={() => setNotifDropdown(false)}
                    className="block text-center py-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    View all notifications
                  </Link>
                </div>
              )}
            </div>

            {/* User menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserDropdown((o) => !o)}
                className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
              >
                <div className="h-6 w-6 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[11px] font-semibold">
                  {user?.name?.charAt(0)?.toUpperCase() || "U"}
                </div>
                <span className="hidden md:inline max-w-[110px] truncate">{user?.name}</span>
              </button>
              {userDropdown && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg py-1.5 z-50 text-xs">
                  <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                    <p className="font-medium truncate">{user?.name}</p>
                    <p className="text-slate-500 truncate">{user?.email}</p>
                  </div>
                  <Link
                    to="/app/profile"
                    onClick={() => setUserDropdown(false)}
                    className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <User className="h-3.5 w-3.5" /> Profile & Security
                  </Link>
                  <Link
                    to="/app/settings/notifications"
                    onClick={() => setUserDropdown(false)}
                    className="flex items-center gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Bell className="h-3.5 w-3.5" /> Alert Preferences
                  </Link>
                  <button
                    type="button"
                    onClick={async () => {
                      setUserDropdown(false);
                      await logout();
                      navigate("/login");
                    }}
                    className="w-full text-left flex items-center gap-2 px-3 py-2 text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
