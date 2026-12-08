import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { UserRole } from '../../types';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  roles: UserRole[];
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  doctor: 'Clinical Reviewer',
  lab_professional: 'Lab Professional',
  patient: 'Patient Portal',
  developer: 'Security Engineer',
};

const BREADCRUMB_TITLES: Record<string, string> = {
  '/': 'Diagnostic Health Overview',
  '/patients': 'Patients',
  '/tests': 'Diagnostic Tests',
  '/results': 'Test Results',
  '/toxicity': 'Toxicity Analysis',
  '/analytics': 'Health Analytics',
  '/reports': 'Reports',
  '/history': 'Medical History',
  '/settings': 'Settings & Laboratory Configuration',
  '/dev-security': 'Developer Security Control Center',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    patients: Array<{ id: number; patient_code: string; full_name: string }>;
    reports: Array<{ id: number; report_code: string; report_title: string; patient_name: string; collection_date: string }>;
    tests: Array<{ id: number; test_code: string; test_name: string; unit: string }>;
  } | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    Array<{ id: number; title: string; message: string; severity: string; is_read: number; created_at: string }>
  >([]);

  const patientProfilePath = user?.patientId ? `/patients/${user.patientId}` : '/patients';

  const navItems: NavItem[] = [
    { label: 'Dashboard', to: '/', icon: LayoutDashboard, roles: ['admin', 'doctor', 'lab_professional', 'patient'] },
    {
      label: user?.role === 'patient' ? 'My Profile' : 'Patients',
      to: user?.role === 'patient' ? patientProfilePath : '/patients',
      icon: Users,
      roles: ['admin', 'doctor', 'lab_professional', 'patient'],
    },
    { label: 'Diagnostic Tests', to: '/tests', icon: FlaskConical, roles: ['admin', 'doctor', 'lab_professional', 'patient'] },
    { label: 'Test Results', to: '/results', icon: ClipboardList, roles: ['admin', 'doctor', 'lab_professional', 'patient'] },
    { label: 'Toxicity Analysis', to: '/toxicity', icon: ShieldAlert, roles: ['admin', 'doctor', 'lab_professional', 'patient'] },
    { label: 'Health Analytics', to: '/analytics', icon: BarChart3, roles: ['admin', 'doctor', 'lab_professional', 'patient'] },
    { label: 'Reports', to: '/reports', icon: FileText, roles: ['admin', 'doctor', 'lab_professional', 'patient'] },
    { label: 'Medical History', to: '/history', icon: History, roles: ['admin', 'doctor', 'lab_professional', 'patient'] },
    { label: 'Settings', to: '/settings', icon: Settings, roles: ['admin'] },
    ...(user?.role === 'developer' && user?.mfaVerified
      ? [{ label: 'Security Control', to: '/dev-security', icon: Settings, roles: ['developer'] as UserRole[] }]
      : []),
  ];

  const visibleNav = navItems.filter((item) => user && item.roles.includes(user.role));

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!user) return;
    api
      .get<typeof notifications>('/api/auth/notifications')
      .then(setNotifications)
      .catch(() => {});
  }, [user, location.pathname]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get<NonNullable<typeof searchResults>>(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then(setSearchResults)
        .catch(() => setSearchResults(null));
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const markRead = async (id: number) => {
    await api.patch(`/api/auth/notifications/${id}/read`);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const pathBase = '/' + (location.pathname.split('/')[1] ?? '');
  const currentTitle = BREADCRUMB_TITLES[pathBase] ?? 'Clinical View';
  const todayLabel = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-[#1F3A5F] text-white">
      <div className="flex items-center justify-between border-b border-white/15 px-4 py-3.5">
        <Link to="/" className="flex items-center gap-2.5 overflow-hidden">
          <Activity className="h-5 w-5 shrink-0 text-[#8CD1CC]" strokeWidth={1.75} />
          {(!collapsed || isMobile) && (
            <div className="leading-tight">
              <div className="font-serif-heading text-sm font-semibold tracking-tight text-white">
                Diagnostic HMS
              </div>
              <div className="text-[11px] text-white/70">Clinical Pathology & LIMS</div>
            </div>
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-[4px] p-1 text-white/80 hover:bg-white/10"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-[4px] p-1 text-white/75 hover:bg-white/10 hover:text-white"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active =
            item.to === '/'
              ? location.pathname === '/'
              : location.pathname === item.to || location.pathname.startsWith(item.to + '/');

          return (
            <Link
              key={item.to}
              to={item.to}
              title={collapsed && !isMobile ? item.label : undefined}
              className={`transition-clinical flex items-center gap-2.5 rounded-[4px] px-2.5 py-2 text-[13px] font-medium ${
                active
                  ? 'bg-[#2A7F7A] text-white'
                  : 'text-white/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/15 p-3">
        {(!collapsed || isMobile) && user && (
          <div className="mb-2 px-1">
            <div className="truncate text-xs font-medium text-white">{user.name}</div>
            <div className="text-[11px] text-white/70">{ROLE_LABELS[user.role]}</div>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="transition-clinical flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-xs font-medium text-white/85 hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.5} />
          {(!collapsed || isMobile) && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#FAF8F5] text-[#1E2630]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-[#E6E2DB] md:block ${
          collapsed ? 'w-16' : 'w-60'
        } transition-all duration-150`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64 shrink-0">{renderSidebarContent(true)}</div>
          <div
            className="flex-1 bg-[#1E2630]/40"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E6E2DB] bg-white px-4 py-2.5 md:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-[4px] border border-[#E6E2DB] p-1.5 text-[#1E2630] md:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <div className="text-xs text-[#6B7280]">
                <span className="font-medium text-[#1F3A5F]">Diagnostic HMS</span>
                <span className="mx-1.5">/</span>
                <span className="font-medium text-[#1E2630]">{currentTitle}</span>
              </div>
            </div>

            {/* Global Search */}
            <div className="relative w-full max-w-sm order-3 sm:order-2 sm:w-72 md:w-80">
              <div className="flex items-center rounded-[4px] border border-[#E6E2DB] bg-[#FAF8F5] px-2.5 py-1.5 focus-within:border-[#2A7F7A] focus-within:bg-white">
                <Search className="mr-2 h-3.5 w-3.5 text-[#6B7280]" strokeWidth={1.5} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search patient, ID, report ID, test..."
                  className="w-full bg-transparent text-xs text-[#1E2630] placeholder-[#6B7280] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults(null);
                    }}
                    className="text-[#6B7280] hover:text-[#1E2630]"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                )}
              </div>

              {searchResults && (
                <div className="absolute right-0 left-0 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded-[4px] border border-[#E6E2DB] bg-white p-2">
                  {searchResults.patients.length === 0 &&
                  searchResults.reports.length === 0 &&
                  searchResults.tests.length === 0 ? (
                    <div className="px-2 py-3 text-xs text-[#6B7280]">
                      No authorized records matched "{searchQuery}".
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {searchResults.patients.length > 0 && (
                        <div>
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                            Patients
                          </div>
                          {searchResults.patients.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                setSearchResults(null);
                                navigate(`/patients/${p.id}`);
                              }}
                              className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left text-xs hover:bg-[#FAF8F5]"
                            >
                              <span className="font-medium text-[#1E2630]">{p.full_name}</span>
                              <span className="text-[#6B7280] tabular-nums">{p.patient_code}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.reports.length > 0 && (
                        <div>
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                            Reports
                          </div>
                          {searchResults.reports.map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                setSearchResults(null);
                                navigate(`/reports/${r.id}`);
                              }}
                              className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left text-xs hover:bg-[#FAF8F5]"
                            >
                              <span className="truncate font-medium text-[#1E2630]">
                                {r.report_code} — {r.patient_name}
                              </span>
                              <span className="ml-2 text-[#6B7280]">{r.collection_date}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.tests.length > 0 && (
                        <div>
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                            Diagnostic Tests
                          </div>
                          {searchResults.tests.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                setSearchResults(null);
                                navigate('/tests');
                              }}
                              className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left text-xs hover:bg-[#FAF8F5]"
                            >
                              <span className="font-medium text-[#1E2630]">{t.test_name}</span>
                              <span className="text-[#6B7280]">{t.test_code}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Status Controls */}
            <div className="order-2 flex items-center gap-3 sm:order-3">
              <span className="hidden text-xs text-[#6B7280] lg:inline tabular-nums">
                {todayLabel}
              </span>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  className="relative rounded-[4px] border border-[#E6E2DB] bg-white p-1.5 text-[#1E2630] hover:bg-[#FAF8F5]"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" strokeWidth={1.5} />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B83A3A] px-1 text-[10px] font-medium text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-full z-40 mt-1.5 w-80 rounded-[4px] border border-[#E6E2DB] bg-white p-3">
                    <div className="mb-2 flex items-center justify-between border-b border-[#E6E2DB] pb-1.5">
                      <span className="text-xs font-semibold text-[#1F3A5F]">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-[#6B7280] hover:text-[#1E2630]"
                      >
                        Close
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-3 text-xs text-[#6B7280]">No notifications.</p>
                    ) : (
                      <div className="max-h-72 space-y-2 overflow-y-auto">
                        {notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`rounded-[4px] border p-2 text-xs ${
                              n.is_read === 0
                                ? 'border-[#D8E5E3] bg-[#F7FAF9]'
                                : 'border-[#E6E2DB] bg-white'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`font-medium ${
                                  n.severity === 'critical' ? 'text-[#B83A3A]' : 'text-[#1E2630]'
                                }`}
                              >
                                {n.title}
                              </span>
                              {n.is_read === 0 && (
                                <button
                                  type="button"
                                  onClick={() => markRead(n.id)}
                                  className="text-[11px] text-[#2A7F7A] hover:underline"
                                >
                                  Mark read
                                </button>
                              )}
                            </div>
                            <p className="mt-0.5 text-[#6B7280]">{n.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* User Profile & Role Indicator */}
              {user && (
                <div className="flex items-center gap-2 border-l border-[#E6E2DB] pl-3">
                  <div className="hidden text-right sm:block">
                    <div className="text-xs font-medium text-[#1E2630]">{user.name}</div>
                    <div className="text-[11px] text-[#2A7F7A]">{ROLE_LABELS[user.role]}</div>
                  </div>
                  {user.role === 'admin' && (
                    <Link
                      to="/settings"
                      className="rounded-[4px] border border-[#E6E2DB] p-1.5 text-[#6B7280] hover:bg-[#FAF8F5] hover:text-[#1F3A5F]"
                      title="Laboratory Settings"
                    >
                      <Settings className="h-4 w-4" strokeWidth={1.5} />
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 md:px-6">{children}</main>
      </div>
    </div>
  );
}
