import { useQuery } from '@tanstack/react-query';
import { Bell, KeyRound, Palette, UserRound } from 'lucide-react';
import { apiClient } from '../../api/client';
type Session = {
  id: string;
  name: string;
  email: string;
  organizationId: string;
  organizationName: string;
  roles: string[];
  permissions: string[];
};
const resourceNames: Record<string, string> = {
  employees: 'employees',
  departments: 'departments',
  teams: 'teams',
  projects: 'projects',
  roles: 'roles',
  accessRequests: 'access requests',
  auditLogs: 'audit logs',
  environments: 'environments',
  notifications: 'notifications',
};
const actionNames: Record<string, string> = {
  view: 'View',
  create: 'Create',
  edit: 'Edit',
  delete: 'Delete',
  approve: 'Approve',
  submit: 'Submit',
  export: 'Export',
  assign: 'Assign',
};
function permissionLabel(permission: string) {
  if (permission === '*.*') return 'Full workspace access';
  const [resource, action] = permission.split('.');
  const verb = actionNames[action];
  const noun = resourceNames[resource] ?? resource;
  if (!verb) return permission;
  return `${verb} ${noun}`;
}
export function SettingsPage({ dark, onTheme }: { dark: boolean; onTheme: () => void }) {
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => apiClient.get<{ data: Session }>('/auth/me'),
  });
  const user = session.data?.data;
  return (
    <div className="feature-page">
      <div className="feature-title">
        <div>
          <h2>Workspace settings</h2>
          <p>Your account, appearance, and current access.</p>
        </div>
      </div>
      <div className="settings-grid">
        <section className="panel setting-card">
          <div className="setting-title">
            <UserRound size={17} />
            <div>
              <b>Account</b>
              <small>Signed-in identity</small>
            </div>
          </div>
          {session.isLoading ? (
            <div className="feature-loading">Loading account…</div>
          ) : session.error ? (
            <div className="feature-error">
              {session.error instanceof Error ? session.error.message : 'Could not load account'}
            </div>
          ) : (
            <dl>
              <dt>Name</dt>
              <dd>{user?.name}</dd>
              <dt>Email</dt>
              <dd>{user?.email}</dd>
              <dt>Organization</dt>
              <dd>{user?.organizationName}</dd>
              <dt>Role</dt>
              <dd>{user?.roles.join(', ')}</dd>
            </dl>
          )}
        </section>
        <section className="panel setting-card">
          <div className="setting-title">
            <Palette size={17} />
            <div>
              <b>Appearance</b>
              <small>Choose how TeamSphere looks</small>
            </div>
          </div>
          <div className="setting-action">
            <span>{dark ? 'Dark theme' : 'Light theme'}</span>
            <button className="button secondary" onClick={onTheme}>
              {dark ? 'Switch to light' : 'Switch to dark'}
            </button>
          </div>
        </section>
        <section className="panel setting-card">
          <div className="setting-title">
            <KeyRound size={17} />
            <div>
              <b>Permissions</b>
              <small>Actions available to your assigned roles</small>
            </div>
          </div>
          <div className="permission-chips">
            {(user?.permissions ?? []).map((p) => (
              <span key={p} title={p}>
                {permissionLabel(p)}
              </span>
            ))}
          </div>
        </section>
        <section className="panel setting-card">
          <div className="setting-title">
            <Bell size={17} />
            <div>
              <b>Notifications</b>
              <small>In-app updates are enabled for this account</small>
            </div>
          </div>
          <div className="setting-action">
            <span>Access decisions, role changes, and approvals</span>
            <span className="status active">
              <i />
              Enabled
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
