import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Login } from './features/auth/Login';
import { AccessRequestsPage } from './features/access-requests/AccessRequestsPage';
import { EmployeesPage } from './features/employees/EmployeesPage';
import { HrProjectRequestsPage } from './features/employees/HrProjectRequestsPage';
import { EmployeeDashboard } from './features/dashboard/EmployeeDashboard';
import { MyEnvironmentsPage } from './features/dashboard/MyEnvironmentsPage';
import { OrganizationPage } from './features/organization/OrganizationPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { HelpSupportPage } from './features/support/HelpSupportPage';
import { GlobalSearch } from './components/common/GlobalSearch';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { useSession } from './hooks/useSession';
import { apiClient } from './api/client';
import {
  ArrowRight,
  Bell,
  BriefcaseBusiness,
  Building2,
  Check,
  CheckCheck,
  ChevronRight,
  Command,
  FolderKanban,
  LayoutDashboard,
  Layers3,
  LifeBuoy,
  LockKeyhole,
  Menu,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';

type Dashboard = {
  employees: number;
  activeEmployees: number;
  departments: number;
  teams: number;
  projects: number;
  pendingRequests: number;
  pendingApprovals: number;
  byDepartment: { name: string; employees: number }[];
  recentEmployees: {
    id: string;
    designation: string;
    status: string;
    user: { id: string; name: string; email: string };
    department: { name: string } | null;
  }[];
};
const nav = [
  {
    label: 'WORKSPACE',
    items: [
      ['Overview', LayoutDashboard],
      ['Employees', Users],
      ['Departments', Building2],
      ['Teams', Layers3],
      ['Projects', FolderKanban],
      ['My environments', BriefcaseBusiness],
    ],
  },
  {
    label: 'ACCESS MANAGEMENT',
    items: [
      ['Roles & permissions', ShieldCheck],
      ['Access requests', LockKeyhole],
      ['Approvals', CheckCheck],
      ['Environments', BriefcaseBusiness],
    ],
  },
  {
    label: 'ORGANIZATION',
    items: [
      ['Notifications', Bell],
      ['Settings', Settings],
    ],
  },
] as const;
export default function App() {
  const [authenticated, setAuthenticated] = useState(() =>
      Boolean(localStorage.getItem('teamsphere.token')),
    ),
    session = useSession(),
    [page, setPage] = useState('Overview'),
    [dark, setDark] = useState(() => localStorage.getItem('teamsphere.theme') !== 'light'),
    [mobile, setMobile] = useState(false),
    [toast, setToast] = useState(''),
    [confirmSignOut, setConfirmSignOut] = useState(false),
    [signingOut, setSigningOut] = useState(false);
  const isOrgAdmin = (session.data?.data.roles ?? []).some((role) =>
    ['Super Admin', 'HR Admin', 'Manager'].includes(role),
  );
  const isHrAdmin = (session.data?.data.roles ?? []).includes('HR Admin');
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiClient.get<{ data: Dashboard }>('/dashboard'),
    enabled: authenticated && session.isSuccess && isOrgAdmin,
    retry: false,
  });
  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2600);
  };
  const toggleTheme = () =>
    setDark((current) => {
      const next = !current;
      localStorage.setItem('teamsphere.theme', next ? 'dark' : 'light');
      document.documentElement.dataset.theme = next ? 'dark' : 'light';
      return next;
    });
  const signOut = async () => {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${localStorage.getItem('teamsphere.token') ?? ''}` },
      });
    } catch {
      // Clear the local session even if the API is unavailable.
    } finally {
      localStorage.removeItem('teamsphere.token');
      localStorage.removeItem('teamsphere.user');
      setAuthenticated(false);
      setSigningOut(false);
      setConfirmSignOut(false);
    }
  };
  const isSuperAdmin = session.data?.data.roles.includes('Super Admin') ?? false;
  useEffect(() => {
    if (
      page === 'Audit logs' ||
      (isSuperAdmin && page === 'Access requests') ||
      (!isSuperAdmin && page === 'Approvals')
    )
      setPage('Overview');
  }, [isSuperAdmin, page]);
  const permissions = session.data?.data.permissions ?? [];
  const required: Record<string, string | undefined> = {
    Overview: undefined,
    Employees: 'employees.view',
    'Project requests': 'accessRequests.view',
    Departments: 'departments.view',
    Teams: 'teams.view',
    Projects: 'projects.view',
    'My environments': 'projects.view',
    'Roles & permissions': 'roles.view',
    'Access requests': 'accessRequests.view',
    Approvals: 'accessRequests.approve',
    Environments: 'environments.view',
    Notifications: 'notifications.view',
    Settings: undefined,
  };
  const canManageEnvironments = permissions.some((permission) =>
    ['environments.create', 'environments.edit', 'environments.delete', '*.*'].includes(permission),
  );
  const allowed = (label: string) =>
    !(label === 'Approvals' && !isSuperAdmin) &&
    !(isSuperAdmin && label === 'Access requests') &&
    !(label === 'My environments' && isOrgAdmin) &&
    !(label === 'Environments' && !canManageEnvironments) &&
    (!required[label] || permissions.includes(required[label]!) || permissions.includes('*.*'));
  if (!authenticated) return <Login onLogin={() => setAuthenticated(true)} />;
  const data = dashboard.data?.data;
  const organizationName = session.data?.data.organizationName ?? 'Your workspace';
  return (
    <div className={dark ? 'app dark' : 'app'}>
      <aside className={`sidebar ${mobile ? 'mobile-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <Command size={18} />
          </div>
          <span>teamsphere</span>
          <button className="icon-button sidebar-close" onClick={() => setMobile(false)}>
            <X size={17} />
          </button>
        </div>
        <div className="org-switch">
          <span className="org-icon">{organizationName[0]?.toUpperCase() ?? 'T'}</span>
          <span className="org-copy">
            <b>{organizationName}</b>
            <small>Workspace</small>
          </span>
        </div>
        <div className="side-scroll">
          {nav.map((group) => {
            const items = group.items.filter(([label]) => allowed(label));
            return items.length ? (
              <div className="nav-group" key={group.label}>
                <div className="nav-heading">{group.label}</div>
                {items.map(([label, Icon]) => {
                  const visibleLabel =
                    label === 'Access requests' && isHrAdmin
                      ? 'Project requests'
                      : label === 'Access requests' && !isOrgAdmin
                        ? 'Request access'
                        : label;
                  return (
                    <button
                      key={label}
                      onClick={() => {
                        setPage(visibleLabel);
                        setMobile(false);
                      }}
                      className={`nav-item ${page === visibleLabel ? 'selected' : ''}`}
                    >
                      <Icon size={17} />
                      <span>{visibleLabel}</span>
                      {label === 'Approvals' && data?.pendingApprovals ? (
                        <span className="nav-count">{data.pendingApprovals}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null;
          })}
        </div>
        <div className="sidebar-bottom">
          <button
            className="nav-item"
            onClick={() => {
              setPage('Help & support');
              setMobile(false);
            }}
          >
            <LifeBuoy size={17} />
            Help & support
          </button>
          <button className="profile" onClick={() => setConfirmSignOut(true)}>
            <div className="avatar me">
              {session.data?.data.name?.slice(0, 1).toUpperCase() ?? '?'}
            </div>
            <span className="profile-copy">
              <b>{session.data?.data.name ?? 'Loading account'}</b>
              <small>
                {(session.data?.data.roles ?? []).join(', ') || 'Loading permissions'} · Sign out
              </small>
            </span>
          </button>
        </div>
      </aside>
      {mobile && <div className="scrim" onClick={() => setMobile(false)} />}
      <main className="main">
        <header className="topbar">
          <div className="crumb">
            <button className="icon-button mobile-menu" onClick={() => setMobile(true)}>
              <Menu size={19} />
            </button>
            <span>{organizationName}</span>
            <ChevronRight size={14} />
            <b>{page}</b>
          </div>
          <div className="top-actions">
            <GlobalSearch onNavigate={setPage} />
            <button className="icon-button theme-button" onClick={toggleTheme} title="Toggle theme">
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button className="icon-button bell-button" onClick={() => setPage('Notifications')}>
              <Bell size={18} />
            </button>
          </div>
        </header>
        <div className="content">
          <div className="page-head">
            <div>
              <div className="eyebrow">
                <span className="live-dot" />
                {new Date()
                  .toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                  })
                  .toUpperCase()}
              </div>
              <h1>
                {page === 'Overview'
                  ? `Welcome, ${session.data?.data.name?.split(' ')[0] ?? 'there'}`
                  : page}
              </h1>
              {page === 'Overview' && (
                <p>
                  {isOrgAdmin
                    ? 'Live information from your organization workspace.'
                    : 'Your projects, access, and request status.'}
                </p>
              )}
            </div>
          </div>
          {page === 'My environments' ? (
            <MyEnvironmentsPage onRequest={() => setPage('Request access')} notify={notify} />
          ) : page === 'Request access' ? (
            <AccessRequestsPage notify={notify} title="Request access" />
          ) : page === 'Access requests' || page === 'Project requests' ? (
            isHrAdmin ? (
              <HrProjectRequestsPage notify={notify} />
            ) : (
              <AccessRequestsPage notify={notify} />
            )
          ) : page === 'Approvals' ? (
            <AccessRequestsPage notify={notify} title="Approval center" />
          ) : page === 'Employees' ? (
            <EmployeesPage notify={notify} />
          ) : page === 'Settings' ? (
            <SettingsPage dark={dark} onTheme={toggleTheme} />
          ) : page === 'Help & support' ? (
            <HelpSupportPage />
          ) : page !== 'Overview' ? (
            <OrganizationPage page={page} notify={notify} onNavigate={setPage} />
          ) : !isOrgAdmin ? (
            <EmployeeDashboard
              name={session.data?.data.name ?? 'there'}
              onRequest={() => setPage('Request access')}
              onEnvironments={() => setPage('My environments')}
            />
          ) : dashboard.isLoading ? (
            <div className="panel" style={{ padding: 32 }}>
              Loading workspace data…
            </div>
          ) : dashboard.isError ? (
            <div className="panel" style={{ padding: 32 }}>
              <h3>Could not load workspace data</h3>
              <p>
                {dashboard.error instanceof Error
                  ? dashboard.error.message
                  : 'Check that the API and database are running.'}
              </p>
              <button className="button primary" onClick={() => void dashboard.refetch()}>
                Retry
              </button>
            </div>
          ) : (
            <>
              <section className="metric-grid overview-metrics">
                <Metric
                  title="Employees"
                  value={data?.employees ?? 0}
                  detail={`${data?.activeEmployees ?? 0} active`}
                  icon={<Users size={18} />}
                  tint="purple"
                />
                <Metric
                  title="Active projects"
                  value={data?.projects ?? 0}
                  detail="In this workspace"
                  icon={<FolderKanban size={18} />}
                  tint="green"
                />
              </section>
              <section className="analytics-grid workspace-only">
                <article className="panel requests-panel">
                  <div className="panel-head">
                    <div>
                      <h3>Workspace overview</h3>
                      <p>Live organization totals</p>
                    </div>
                  </div>
                  <div className="request-list">
                    <div className="request-item">
                      <div className="request-copy">
                        <b>Access requests waiting</b>
                        <p>All requests in the workspace</p>
                      </div>
                      <b>{data?.pendingRequests ?? 0}</b>
                    </div>
                    <div className="request-item">
                      <div className="request-copy">
                        <b>Teams</b>
                        <p>Configured teams</p>
                      </div>
                      <b>{data?.teams ?? 0}</b>
                    </div>
                  </div>
                  {!isSuperAdmin && (
                    <button
                      className="text-link"
                      onClick={() => setPage(isOrgAdmin ? 'Access requests' : 'Request access')}
                    >
                      {isOrgAdmin ? 'Review access requests' : 'Request access'}{' '}
                      <ArrowRight size={14} />
                    </button>
                  )}
                </article>
              </section>
              <article className="panel employees-panel">
                <div className="panel-head">
                  <div>
                    <h3>Employees</h3>
                    <p>{data?.employees ?? 0} organization members</p>
                  </div>
                  <button className="button light-button" onClick={() => setPage('Employees')}>
                    View directory <ArrowRight size={14} />
                  </button>
                </div>
                {data?.recentEmployees.length ? (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Email</th>
                          <th>Designation</th>
                          <th>Department</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentEmployees.map((e) => (
                          <tr key={e.id}>
                            <td>
                              <b>{e.user.name}</b>
                            </td>
                            <td>{e.user.email}</td>
                            <td>{e.designation}</td>
                            <td>{e.department?.name ?? 'Unassigned'}</td>
                            <td>{e.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="empty">
                    No employee records yet. Add your first employee to get started.
                  </p>
                )}
              </article>
            </>
          )}
        </div>
      </main>
      {confirmSignOut && (
        <ConfirmDialog
          title="Sign out?"
          description="You will be signed out of your TeamSphere workspace on this device."
          confirmLabel="Sign out"
          pending={signingOut}
          onCancel={() => setConfirmSignOut(false)}
          onConfirm={() => void signOut()}
        />
      )}
      {toast && (
        <div className="toast">
          <Check size={16} />
          {toast}
        </div>
      )}
    </div>
  );
}
function Metric({
  title,
  value,
  detail,
  icon,
  tint,
}: {
  title: string;
  value: number;
  detail: string;
  icon: React.ReactNode;
  tint: string;
}) {
  return (
    <article className="metric-card">
      <div className="metric-top">
        <div className={`metric-icon ${tint}`}>{icon}</div>
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-title">{title}</div>
      <div className="metric-bottom">
        <span>{detail}</span>
      </div>
    </article>
  );
}
