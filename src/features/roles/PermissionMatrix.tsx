import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Save, ShieldCheck, X } from 'lucide-react';
import { apiClient } from '../../api/client';

type Permission = { id: string; resource: string; action: string; scope: string };
type Role = {
  id: string;
  name: string;
  isSystem: boolean;
  permissions: { permission: Permission }[];
};
type Envelope<T> = { data: T };
const resourceLabels: Record<string, string> = {
  employees: 'Employees',
  departments: 'Departments',
  teams: 'Teams',
  projects: 'Projects',
  roles: 'Roles',
  accessRequests: 'Access requests',
  auditLogs: 'Audit logs',
  environments: 'Environments',
  notifications: 'Notifications',
};

export function PermissionMatrix({
  notify,
  canEditSystemRoles = false,
}: {
  notify: (message: string) => void;
  canEditSystemRoles?: boolean;
}) {
  const qc = useQueryClient();
  const [roleId, setRoleId] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [showNameForm, setShowNameForm] = useState(false),
    [newRoleName, setNewRoleName] = useState('');
  const roles = useQuery({
    queryKey: ['roles-matrix'],
    queryFn: () => apiClient.get<Envelope<Role[]>>('/roles?limit=100'),
  });
  const permissions = useQuery({
    queryKey: ['permissions'],
    queryFn: () => apiClient.get<Envelope<Permission[]>>('/permissions'),
  });
  const role = roles.data?.data.find((x) => x.id === roleId) ?? roles.data?.data[0];
  const canEditRole = Boolean(role && (!role.isSystem || canEditSystemRoles));
  useEffect(() => {
    if (!roleId && role) setRoleId(role.id);
    if (role) setSelected(role.permissions.map((x) => x.permission.id));
  }, [role, roleId]);
  const grouped = useMemo(() => {
    const groups: Record<string, Permission[]> = {};
    for (const permission of permissions.data?.data ?? [])
      (groups[permission.resource] ??= []).push(permission);
    return groups;
  }, [permissions.data]);
  const save = useMutation({
    mutationFn: () => apiClient.put(`/roles/${role?.id}/permissions`, { permissionIds: selected }),
    onSuccess: () => {
      notify('Permission matrix saved');
      void qc.invalidateQueries({ queryKey: ['roles-matrix'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not save permissions'),
  });
  const create = useMutation({
    mutationFn: (name: string) =>
      apiClient.post<Envelope<Role>>(`/roles/${role?.id}/duplicate`, { name }),
    onSuccess: async (result) => {
      notify('Role created');
      setShowNameForm(false);
      setNewRoleName('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['roles-matrix'] }),
        qc.invalidateQueries({ queryKey: ['resource', 'Roles & permissions'] }),
        qc.invalidateQueries({ queryKey: ['roles'] }),
      ]);
      setRoleId(result.data.id);
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not create role'),
  });
  const toggle = (id: string) =>
    setSelected((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  const submitName = (event: FormEvent) => {
    event.preventDefault();
    const name = newRoleName.trim();
    if (name) create.mutate(name);
  };
  if (roles.isLoading || permissions.isLoading)
    return <div className="feature-loading">Loading permission matrix…</div>;
  if (roles.error || permissions.error)
    return (
      <div className="feature-error">
        {roles.error instanceof Error
          ? roles.error.message
          : permissions.error instanceof Error
            ? permissions.error.message
            : 'Could not load permissions'}
      </div>
    );
  return (
    <section className="panel matrix-panel">
      <div className="panel-head">
        <div>
          <h3>
            <ShieldCheck size={16} /> Permission matrix
          </h3>
          <p>Changes are validated again by the API for every protected operation.</p>
        </div>
        <div className="inline-actions">
          <button
            className="button secondary"
            onClick={() => {
              setNewRoleName('');
              setShowNameForm((value) => !value);
            }}
            disabled={!role || create.isPending}
          >
            <Plus size={14} />
            Create role from selected
          </button>
          <button
            className="button primary"
            onClick={() => save.mutate()}
            disabled={!canEditRole || save.isPending}
          >
            <Save size={14} />
            {save.isPending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
      <label className="role-select">
        Role
        <select value={role?.id ?? ''} onChange={(e) => setRoleId(e.target.value)}>
          {roles.data?.data.map((r) => (
            <option value={r.id} key={r.id}>
              {r.name}
              {r.isSystem ? ' · default' : ''}
            </option>
          ))}
        </select>
      </label>
      {showNameForm && (
        <form className="role-name-form" onSubmit={submitName}>
          <label>
            New role name
            <input
              autoFocus
              required
              minLength={2}
              maxLength={80}
              value={newRoleName}
              onChange={(event) => setNewRoleName(event.target.value)}
              placeholder="For example, QA Lead"
            />
          </label>
          <div className="inline-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => setShowNameForm(false)}
            >
              <X size={14} />
              Cancel
            </button>
            <button
              className="button primary"
              disabled={create.isPending || newRoleName.trim().length < 2}
            >
              <Check size={14} />
              {create.isPending ? 'Creating…' : 'Create role'}
            </button>
          </div>
        </form>
      )}
      {role?.isSystem && (
        <div className="matrix-note">
          {role.name === 'Super Admin'
            ? 'Super Admin permissions are editable. Employee view/edit and Roles view/edit/assign stay enabled so you can manage employee roles.'
            : canEditSystemRoles
              ? 'You can edit this built-in role. Changes affect everyone assigned to it.'
              : 'Default roles are read-only. Create a role from this preset to customize its permissions.'}
        </div>
      )}
      {!role?.isSystem && (
        <div className="matrix-note">
          Select or clear permissions, then save changes for this role.
        </div>
      )}
      <div className="matrix-table-wrap">
        <table className="matrix-table">
          <thead>
            <tr>
              <th>RESOURCE</th>
              {['view', 'create', 'edit', 'delete', 'approve', 'submit', 'export', 'assign'].map(
                (action) => (
                  <th key={action}>{action.toUpperCase()}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {Object.entries(grouped).map(([resource, items]) => (
              <tr key={resource}>
                <th>{resourceLabels[resource] ?? resource}</th>
                {['view', 'create', 'edit', 'delete', 'approve', 'submit', 'export', 'assign'].map(
                  (action) => {
                    const match = items.find((p) => p.action === action);
                    const requiredAdminPermission =
                      role?.name === 'Super Admin' &&
                      ((resource === 'roles' && ['view', 'edit', 'assign'].includes(action)) ||
                        (resource === 'employees' && ['view', 'edit'].includes(action)));
                    return (
                      <td key={action}>
                        {match ? (
                          <label className="permission-cell" title={`${resource}.${action}`}>
                            <input
                              type="checkbox"
                              checked={selected.includes(match.id)}
                              disabled={!canEditRole || requiredAdminPermission}
                              onChange={() => toggle(match.id)}
                            />
                            <span>{action}</span>
                          </label>
                        ) : (
                          <span className="not-applicable">—</span>
                        )}
                      </td>
                    );
                  },
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small className="matrix-foot">
        Permission scope comes from the permission record and is enforced on the server.
      </small>
    </section>
  );
}
