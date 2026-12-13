import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  FileClock,
  FolderKanban,
  Layers3,
  Plus,
  ShieldCheck,
  BriefcaseBusiness,
  Download,
  Pencil,
  Trash2,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { PermissionMatrix } from '../roles/PermissionMatrix';
import { useSession } from '../../hooks/useSession';
import { PermissionGuard } from '../../components/common/PermissionGuard';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';

type RecordItem = Record<string, unknown> & { id: string };
type Envelope<T> = { data: T; meta?: { total: number } };
const configs: Record<
  string,
  {
    path: string;
    title: string;
    icon: typeof Building2;
    fields: { name: string; key: string; required?: boolean }[];
  }
> = {
  Departments: {
    path: '/departments',
    title: 'Departments',
    icon: Building2,
    fields: [{ name: 'name', key: 'name' }],
  },
  Teams: {
    path: '/teams',
    title: 'Teams',
    icon: Layers3,
    fields: [
      { name: 'name', key: 'name' },
      { name: 'Department ID', key: 'departmentId' },
    ],
  },
  Projects: {
    path: '/projects',
    title: 'Projects',
    icon: FolderKanban,
    fields: [
      { name: 'Project name', key: 'name' },
      { name: 'Project key', key: 'key' },
    ],
  },
  'Roles & permissions': {
    path: '/roles',
    title: 'Roles & permissions',
    icon: ShieldCheck,
    fields: [
      { name: 'Role name', key: 'name' },
      { name: 'Description', key: 'description' },
    ],
  },
  Environments: {
    path: '/environments',
    title: 'Environments',
    icon: BriefcaseBusiness,
    fields: [
      { name: 'Environment name', key: 'name' },
      { name: 'Slug', key: 'slug' },
      { name: 'Environment URL', key: 'url' },
    ],
  },
  'Audit logs': { path: '/audit-logs', title: 'Audit logs', icon: FileClock, fields: [] },
  Notifications: { path: '/notifications', title: 'Notifications', icon: Bell, fields: [] },
};
export function OrganizationPage({
  page,
  notify,
  onNavigate,
}: {
  page: string;
  notify: (message: string) => void;
  onNavigate?: (page: string) => void;
}) {
  const config = configs[page];
  const session = useSession();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false),
    [editingId, setEditingId] = useState(''),
    [values, setValues] = useState<Record<string, string>>({}),
    [environmentIds, setEnvironmentIds] = useState<string[]>([]),
    [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  const list = useQuery({
    queryKey: ['resource', page],
    queryFn: () => apiClient.get<Envelope<RecordItem[]>>(config.path + '?limit=100'),
  });
  const environments = useQuery({
    queryKey: ['resource', 'Environments'],
    queryFn: () => apiClient.get<Envelope<RecordItem[]>>('/environments?limit=100'),
    enabled: page === 'Projects' && (showForm || Boolean(editingId)),
  });
  const departments = useQuery({
    queryKey: ['resource', 'Departments'],
    queryFn: () => apiClient.get<Envelope<RecordItem[]>>('/departments?limit=100'),
    enabled: page === 'Teams' && (showForm || Boolean(editingId)),
  });
  const create = useMutation({
    mutationFn: (body: unknown) => apiClient.post(config.path, body),
    onSuccess: () => {
      notify(`${config.title.replace(/s$/, '')} created`);
      setShowForm(false);
      setValues({});
      setEnvironmentIds([]);
      void qc.invalidateQueries({ queryKey: ['resource', page] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not save changes'),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) =>
      apiClient.patch(`${config.path}/${id}`, body),
    onSuccess: () => {
      notify(`${config.title.replace(/s$/, '')} updated`);
      setEditingId('');
      setValues({});
      setEnvironmentIds([]);
      void qc.invalidateQueries({ queryKey: ['resource', page] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not update project'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiClient.delete(`${config.path}/${id}`),
    onSuccess: () => {
      notify(`${config.title.replace(/s$/, '')} deleted`);
      void qc.invalidateQueries({ queryKey: ['resource', page] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      if (page === 'Roles & permissions') {
        void qc.invalidateQueries({ queryKey: ['roles-matrix'] });
        void qc.invalidateQueries({ queryKey: ['roles'] });
      }
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not delete record'),
  });
  const markRead = useMutation({
    mutationFn: (id: string) => apiClient.patch(`/notifications/${id}/read`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['resource', page] }),
  });
  const markAll = useMutation({
    mutationFn: () => apiClient.post('/notifications/read-all', {}),
    onSuccess: () => {
      notify('All notifications marked read');
      void qc.invalidateQueries({ queryKey: ['resource', page] });
    },
  });
  const rows = list.data?.data ?? [];
  const Icon = config.icon;
  const isSuperAdmin = (session.data?.data.roles ?? []).includes('Super Admin');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = page === 'Projects' ? { ...values, environmentIds } : values;
    if (editingId) update.mutate({ id: editingId, body });
    else create.mutate(body);
  };
  const editResource = (row: RecordItem) => {
    const mapped = Array.isArray(row.environments) ? (row.environments as RecordItem[]) : [];
    const fields = Object.fromEntries(
      config.fields.map((field) => [field.key, String(row[field.key] ?? '')]),
    );
    setValues({
      ...fields,
      ...(page === 'Projects' ? { status: String(row.status ?? 'ACTIVE') } : {}),
    });
    setEnvironmentIds(
      mapped.map((environment) => String(environment.environmentId ?? '')).filter(Boolean),
    );
    setShowForm(false);
    setEditingId(row.id);
  };
  const titleFor = (row: RecordItem) =>
    String(row.name ?? row.action ?? row.title ?? row.resource ?? row.id);
  const subFor = (row: RecordItem) => {
    const value =
      row.description ??
      row.slug ??
      row.key ??
      row.email ??
      row.body ??
      row.resourceId ??
      row.createdAt ??
      '';
    return String(value);
  };
  const notificationTarget = (row: RecordItem) => {
    if (row.type === 'ACCESS_REQUEST' || row.type === 'EMPLOYEE_WORKFLOW_REQUEST')
      return isSuperAdmin ? 'Approvals' : null;
    if (row.type === 'ACCESS_DECISION') return 'Request access';
    if (row.type === 'EMPLOYEE_WORKFLOW_DECISION')
      return (session.data?.data.roles ?? []).includes('HR Admin')
        ? 'Project requests'
        : 'Employees';
    if (row.type === 'EMPLOYEE_DEACTIVATED' || row.type === 'EMPLOYEE_REACTIVATED')
      return 'Employees';
    return 'Overview';
  };
  const openNotification = (row: RecordItem) => {
    if (!row.readAt) markRead.mutate(row.id);
    const destination = notificationTarget(row);
    if (destination) onNavigate?.(destination);
  };
  const exportCsv = () => {
    const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    const csv = [
      headers.join(','),
      ...rows.map((row) =>
        headers.map((h) => `"${String(row[h] ?? '').replaceAll('"', '""')}"`).join(','),
      ),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `teamsphere-${page.toLowerCase().replaceAll(' ', '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('CSV downloaded');
  };
  const createPermissions: Record<string, string> = {
    Departments: 'departments.create',
    Teams: 'teams.create',
    Projects: 'projects.create',
    'Roles & permissions': 'roles.create',
    Environments: 'environments.create',
  };
  return (
    <div className="feature-page">
      <div className="feature-title">
        <div>
          <h2>{config.title}</h2>
          <p>
            {page === 'Projects' &&
            !(session.data?.data.permissions ?? []).some((permission) =>
              ['projects.create', 'projects.edit', '*.*'].includes(permission),
            )
              ? 'Projects currently assigned to you.'
              : 'Organization data and activity, scoped to your workspace.'}
          </p>
        </div>
        <div className="inline-actions">
          {page === 'Audit logs' && (
            <button className="button secondary" onClick={exportCsv}>
              <Download size={14} />
              Export CSV
            </button>
          )}
          {page === 'Notifications' && (
            <button
              className="button secondary"
              onClick={() => markAll.mutate()}
              disabled={markAll.isPending}
            >
              Mark all read
            </button>
          )}
          {config.fields.length > 0 && (
            <PermissionGuard
              permission={createPermissions[page] ?? ''}
              permissions={session.data?.data.permissions ?? []}
            >
              <button
                className="button primary"
                onClick={() => {
                  setEditingId('');
                  setValues({});
                  setEnvironmentIds([]);
                  setShowForm((v) => !v);
                }}
              >
                <Plus size={16} />
                Add {config.title.replace(/s$/, '').toLowerCase()}
              </button>
            </PermissionGuard>
          )}
        </div>
      </div>
      {(showForm || Boolean(editingId)) && (
        <form className="panel request-form" onSubmit={submit}>
          <h3>
            <Icon size={17} />{' '}
            {editingId
              ? `Edit ${config.title.replace(/s$/, '').toLowerCase()}`
              : `New ${config.title.replace(/s$/, '').toLowerCase()}`}
          </h3>
          <div className="form-grid">
            {config.fields.map((field) => (
              <label key={field.key}>
                {field.name}
                {page === 'Teams' && field.key === 'departmentId' ? (
                  <select
                    required
                    value={values[field.key] ?? ''}
                    onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                  >
                    <option value="">Select a department</option>
                    {(departments.data?.data ?? []).map((department) => (
                      <option key={department.id} value={department.id}>
                        {String(department.name)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={field.key === 'url' ? 'url' : 'text'}
                    required={field.required !== false}
                    minLength={['name', 'key', 'slug'].includes(field.key) ? 2 : undefined}
                    pattern={
                      field.key === 'url'
                        ? 'https?://.+'
                        : field.key === 'slug'
                          ? '[a-z0-9]+(?:-[a-z0-9]+)*'
                          : undefined
                    }
                    maxLength={field.key === 'key' ? 10 : undefined}
                    title={
                      field.key === 'slug'
                        ? 'Use lowercase letters and numbers separated by single hyphens.'
                        : field.key === 'url'
                          ? 'Enter an http or https URL.'
                          : undefined
                    }
                    value={values[field.key] ?? ''}
                    onChange={(e) =>
                      setValues({
                        ...values,
                        [field.key]:
                          field.key === 'slug' ? e.target.value.toLowerCase() : e.target.value,
                      })
                    }
                  />
                )}
              </label>
            ))}
            {editingId && page === 'Projects' && (
              <label>
                Project status
                <select
                  value={values.status ?? 'ACTIVE'}
                  onChange={(e) => setValues({ ...values, status: e.target.value })}
                >
                  <option value="ACTIVE">Active</option>
                  <option value="ARCHIVED">Archived</option>
                  <option value="COMPLETED">Completed</option>
                </select>
              </label>
            )}
            {page === 'Projects' && (
              <fieldset className="wide">
                <legend>Available environments (select at least one)</legend>
                {environments.isLoading ? (
                  <small>Loading environments…</small>
                ) : environments.data?.data.length ? (
                  environments.data.data.map((environment) => (
                    <label className="check-option" key={environment.id}>
                      <input
                        type="checkbox"
                        checked={environmentIds.includes(environment.id)}
                        onChange={(event) =>
                          setEnvironmentIds((current) =>
                            event.target.checked
                              ? [...current, environment.id]
                              : current.filter((id) => id !== environment.id),
                          )
                        }
                      />
                      {String(environment.name)}
                    </label>
                  ))
                ) : (
                  <small>Create environments before creating a project.</small>
                )}
              </fieldset>
            )}
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setShowForm(false);
                setEditingId('');
                setValues({});
                setEnvironmentIds([]);
              }}
            >
              Cancel
            </button>
            <button
              className="button primary"
              disabled={
                create.isPending ||
                update.isPending ||
                (page === 'Projects' && (environments.isLoading || environmentIds.length === 0)) ||
                (page === 'Teams' && departments.isLoading)
              }
            >
              {update.isPending
                ? 'Saving...'
                : editingId
                  ? 'Save changes'
                  : create.isPending
                    ? 'Saving...'
                    : 'Create'}
            </button>
          </div>
        </form>
      )}
      <section className="panel organization-list">
        <div className="panel-head">
          <div>
            <h3>{config.title} directory</h3>
            <p>{list.data?.meta?.total ?? rows.length} records</p>
          </div>
        </div>
        {list.isLoading ? (
          <div className="feature-loading">Loading {config.title.toLowerCase()}…</div>
        ) : list.error ? (
          <div className="feature-error">
            {list.error instanceof Error ? list.error.message : 'Could not load records'}
          </div>
        ) : rows.length ? (
          <div className="org-record-list">
            {rows.map((row) => (
              <article
                className={`org-record ${page === 'Notifications' && notificationTarget(row) ? 'notification-link' : ''}`}
                key={row.id}
                onClick={
                  page === 'Notifications' && notificationTarget(row)
                    ? () => openNotification(row)
                    : undefined
                }
                onKeyDown={
                  page === 'Notifications' && notificationTarget(row)
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          openNotification(row);
                        }
                      }
                    : undefined
                }
                role={page === 'Notifications' && notificationTarget(row) ? 'link' : undefined}
                tabIndex={page === 'Notifications' && notificationTarget(row) ? 0 : undefined}
              >
                <div className="org-record-icon">
                  <Icon size={17} />
                </div>
                <div>
                  <b>{titleFor(row)}</b>
                  <small>{subFor(row)}</small>
                </div>
                <span>{String(row.status ?? (row.readAt ? 'Read' : 'Active'))}</span>
                {['Departments', 'Teams', 'Projects', 'Environments'].includes(page) && (
                  <PermissionGuard
                    permission={
                      (
                        {
                          Departments: 'departments.edit',
                          Teams: 'teams.edit',
                          Projects: 'projects.edit',
                          Environments: 'environments.edit',
                        } as Record<string, string>
                      )[page]
                    }
                    permissions={session.data?.data.permissions ?? []}
                  >
                    <button
                      className="icon-button tiny"
                      title={'Edit ' + config.title.replace(/s$/, '').toLowerCase()}
                      onClick={() => editResource(row)}
                    >
                      <Pencil size={15} />
                    </button>
                  </PermissionGuard>
                )}
                {(['Departments', 'Teams', 'Environments'].includes(page) ||
                  (page === 'Roles & permissions' && (isSuperAdmin || row.isSystem !== true))) && (
                  <PermissionGuard
                    permission={
                      (
                        {
                          Departments: 'departments.delete',
                          Teams: 'teams.delete',
                          Environments: 'environments.delete',
                          'Roles & permissions': 'roles.delete',
                        } as Record<string, string>
                      )[page]
                    }
                    permissions={session.data?.data.permissions ?? []}
                  >
                    <button
                      className="icon-button tiny danger"
                      title={
                        page === 'Roles & permissions' && row.name === 'Super Admin'
                          ? 'The Super Admin role cannot be deleted'
                          : 'Delete ' + config.title.replace(/s$/, '').toLowerCase()
                      }
                      disabled={
                        remove.isPending ||
                        (page === 'Roles & permissions' && row.name === 'Super Admin')
                      }
                      onClick={() => setPendingDelete({ id: row.id, name: titleFor(row) })}
                    >
                      <Trash2 size={15} />
                    </button>
                  </PermissionGuard>
                )}
                {page === 'Notifications' && !row.readAt && (
                  <button
                    className="text-link"
                    onClick={(event) => {
                      event.stopPropagation();
                      markRead.mutate(row.id);
                    }}
                  >
                    Mark read
                  </button>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="feature-empty">
            <Icon size={22} />
            <b>No {config.title.toLowerCase()} yet</b>
            <span>Add one to begin organizing your workspace.</span>
          </div>
        )}
      </section>
      {pendingDelete && (
        <ConfirmDialog
          title={`Delete ${page === 'Roles & permissions' ? 'role' : config.title.replace(/s$/, '').toLowerCase()}?`}
          description={`“${pendingDelete.name}” will be permanently deleted. This action cannot be undone.`}
          confirmLabel="Delete"
          pending={remove.isPending}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() =>
            remove.mutate(pendingDelete.id, { onSuccess: () => setPendingDelete(null) })
          }
        />
      )}
      {page === 'Roles & permissions' &&
        (session.data?.data.permissions.includes('roles.edit') ||
          session.data?.data.permissions.includes('*.*')) && (
          <PermissionMatrix
            notify={notify}
            canEditSystemRoles={(session.data?.data.roles ?? []).includes('Super Admin')}
          />
        )}
    </div>
  );
}
