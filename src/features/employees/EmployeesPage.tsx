import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardList,
  Download,
  Pencil,
  Plus,
  Search,
  UserRoundCheck,
  UserRoundPlus,
  UserX,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useDebounce } from '../../hooks/useDebounce';
import { useSession } from '../../hooks/useSession';
import { PermissionGuard } from '../../components/common/PermissionGuard';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';

type Envelope<T> = { data: T; meta: { total: number; page: number; limit: number } };
type Employee = {
  id: string;
  designation: string;
  status: string;
  user: {
    id: string;
    name: string;
    email: string;
    userRoles?: { role: { id: string; name: string } }[];
  };
  department?: { id: string; name: string } | null;
  projects?: { project: { id: string; name: string; key: string } }[];
};
type Department = { id: string; name: string };
type Role = { id: string; name: string };
export function EmployeesPage({ notify }: { notify: (message: string) => void }) {
  const qc = useQueryClient();
  const session = useSession();
  const [search, setSearch] = useState(''),
    [showForm, setShowForm] = useState(false),
    [editingId, setEditingId] = useState(''),
    [page, setPage] = useState(1),
    [pendingDeactivate, setPendingDeactivate] = useState<Employee | null>(null),
    [workflowForm, setWorkflowForm] = useState<{
      kind: 'REACTIVATION' | 'PROJECT_ASSIGNMENT';
      employee: Employee;
    } | null>(null),
    [workflowProjectId, setWorkflowProjectId] = useState(''),
    [workflowJustification, setWorkflowJustification] = useState('');
  const q = useDebounce(search, 250);
  const emptyForm = {
    name: '',
    email: '',
    password: '',
    designation: '',
    departmentId: '',
    roleId: '',
    status: 'ACTIVE',
  };
  const [form, setForm] = useState(emptyForm);
  const employees = useQuery({
    queryKey: ['employees', q, page],
    queryFn: () =>
      apiClient.get<Envelope<Employee[]>>(
        `/employees?search=${encodeURIComponent(q)}&page=${page}&limit=10`,
      ),
  });
  const departments = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiClient.get<Envelope<Department[]>>('/departments?limit=100'),
  });
  const canAssignRoles =
    (session.data?.data.permissions ?? []).includes('roles.assign') ||
    (session.data?.data.permissions ?? []).includes('*.*');
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiClient.get<Envelope<Role[]>>('/roles?limit=100'),
    enabled: canAssignRoles,
  });
  const actorRoles = session.data?.data.roles ?? [];
  const isSuperAdmin = actorRoles.includes('Super Admin'),
    isManager = actorRoles.includes('Manager'),
    isHrAdmin = actorRoles.includes('HR Admin');
  const projects = useQuery({
    queryKey: ['projects', 'employee-assignment'],
    queryFn: () =>
      apiClient.get<Envelope<{ id: string; name: string; key: string }[]>>('/projects?limit=100'),
    enabled: isHrAdmin,
  });
  const canBeRequestTarget = (employee: Employee) =>
    employee.user.id !== session.data?.data.id &&
    employee.designation.trim().toLowerCase() !== 'workspace administrator' &&
    !employee.user.userRoles?.some((item) => item.role.name === 'Super Admin');
  const create = useMutation({
    mutationFn: (body: unknown) => apiClient.post('/employees', body),
    onSuccess: () => {
      notify('Employee created');
      setShowForm(false);
      setForm(emptyForm);
      void qc.invalidateQueries({ queryKey: ['employees'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not create employee'),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) =>
      apiClient.patch(`/employees/${id}`, body),
    onSuccess: () => {
      notify('Employee updated');
      setShowForm(false);
      setEditingId('');
      setForm(emptyForm);
      void qc.invalidateQueries({ queryKey: ['employees'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not update employee'),
  });
  const deactivate = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/employees/${id}`),
    onSuccess: () => {
      notify('Employee deactivated');
      void qc.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not deactivate employee'),
  });
  const reactivate = useMutation({
    mutationFn: (id: string) => apiClient.post(`/employees/${id}/reactivate`, {}),
    onSuccess: () => {
      notify('Employee reactivated');
      void qc.invalidateQueries({ queryKey: ['employees'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['resource', 'Notifications'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not reactivate employee'),
  });
  const workflowRequest = useMutation({
    mutationFn: () =>
      apiClient.post(
        workflowForm?.kind === 'REACTIVATION'
          ? '/employee-workflow-requests/reactivation'
          : '/employee-workflow-requests/project-assignment',
        workflowForm?.kind === 'REACTIVATION'
          ? { employeeId: workflowForm.employee.id, justification: workflowJustification }
          : {
              employeeId: workflowForm?.employee.id,
              projectId: workflowProjectId,
              justification: workflowJustification,
            },
      ),
    onSuccess: () => {
      notify('Request sent to Super Admin');
      setWorkflowForm(null);
      setWorkflowProjectId('');
      setWorkflowJustification('');
      void qc.invalidateQueries({ queryKey: ['employee-workflow-requests'] });
      void qc.invalidateQueries({ queryKey: ['resource', 'Notifications'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not submit request'),
  });
  const download = () => {
    const rows = employees.data?.data ?? [];
    const csv = [
      'Name,Email,Designation,Department,Status',
      ...rows.map((e) =>
        [e.user.name, e.user.email, e.designation, e.department?.name ?? '', e.status]
          .map((x) => `"${x.replaceAll('"', '""')}"`)
          .join(','),
      ),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'teamsphere-employees.csv';
    a.click();
    URL.revokeObjectURL(url);
  };
  const edit = (employee: Employee) => {
    setForm({
      name: employee.user.name,
      email: employee.user.email,
      password: '',
      designation: employee.designation,
      departmentId: employee.department?.id ?? '',
      roleId: employee.user.userRoles?.[0]?.role.id ?? '',
      status: employee.status,
    });
    setEditingId(employee.id);
    setShowForm(true);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body: Record<string, unknown> = {
      ...form,
      departmentId: editingId ? form.departmentId || null : form.departmentId || undefined,
    };
    if (editingId && !form.password) delete body.password;
    if (editingId) delete body.status;
    if (editingId) update.mutate({ id: editingId, body });
    else create.mutate(body);
  };
  return (
    <div className="feature-page">
      <div className="feature-title">
        <div>
          <h2>Employee directory</h2>
          <p>Manage organization members, their details, and active status.</p>
        </div>
        <div className="inline-actions">
          <button className="button secondary" onClick={download}>
            <Download size={15} />
            Export current page
          </button>
          <PermissionGuard
            permission="employees.create"
            permissions={session.data?.data.permissions ?? []}
          >
            <button
              className="button primary"
              onClick={() => {
                setEditingId('');
                setForm(emptyForm);
                setShowForm((v) => !v);
              }}
            >
              <Plus size={16} />
              Add employee
            </button>
          </PermissionGuard>
        </div>
      </div>
      {showForm && (
        <div
          className={editingId ? 'edit-modal-backdrop' : ''}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowForm(false);
              setEditingId('');
            }
          }}
        >
          <form className="panel request-form" onSubmit={submit}>
            <h3>
              <UserRoundPlus size={17} /> {editingId ? 'Edit employee' : 'Add an employee'}
            </h3>
            <p>
              {editingId
                ? 'Update employee profile and access. Leave the password empty to keep it unchanged.'
                : 'New accounts receive Viewer access by default. Assign a role here if you have permission.'}
            </p>
            <div className="form-grid">
              <label>
                Full name
                <input
                  required
                  minLength={2}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Alex Morgan"
                />
              </label>
              <label>
                Work email
                <input
                  required
                  type="email"
                  value={form.email}
                  readOnly={Boolean(editingId)}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="alex@company.com"
                />
              </label>
              <label>
                {editingId ? 'New password (optional)' : 'Initial password'}
                <input
                  required={!editingId}
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              </label>
              <label>
                Designation
                <input
                  required
                  value={form.designation}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                />
              </label>
              <label>
                Department
                <select
                  value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                >
                  <option value="">Unassigned</option>
                  {(departments.data?.data ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              {canAssignRoles && (
                <label>
                  Role
                  <select
                    value={form.roleId}
                    onChange={(e) => setForm({ ...form, roleId: e.target.value })}
                  >
                    <option value="">Viewer (default)</option>
                    {(roles.data?.data ?? []).map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setShowForm(false);
                  setEditingId('');
                  setForm(emptyForm);
                }}
              >
                Cancel
              </button>
              <button className="button primary" disabled={create.isPending || update.isPending}>
                {update.isPending
                  ? 'Saving...'
                  : editingId
                    ? 'Save changes'
                    : create.isPending
                      ? 'Creating...'
                      : 'Create employee'}
              </button>
            </div>
          </form>
        </div>
      )}
      {workflowForm && (
        <div
          className="edit-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setWorkflowForm(null);
          }}
        >
          <form
            className="panel request-form"
            onSubmit={(event) => {
              event.preventDefault();
              workflowRequest.mutate();
            }}
          >
            <h3>
              {workflowForm.kind === 'REACTIVATION'
                ? 'Request employee reactivation'
                : 'Request project assignment'}
            </h3>
            <p>
              {workflowForm.employee.user.name} · Current projects:{' '}
              <b>
                {workflowForm.employee.projects?.length
                  ? workflowForm.employee.projects.map((item) => item.project.name).join(', ')
                  : 'Not in any project'}
              </b>
              . Send this request to a Super Admin for approval.
            </p>
            <div className="form-grid">
              {workflowForm.kind === 'PROJECT_ASSIGNMENT' && (
                <label className="wide">
                  Project
                  <select
                    required
                    value={workflowProjectId}
                    onChange={(event) => setWorkflowProjectId(event.target.value)}
                  >
                    <option value="">Select a project</option>
                    {(projects.data?.data ?? [])
                      .filter(
                        (project) =>
                          !workflowForm.employee.projects?.some(
                            (item) => item.project.id === project.id,
                          ),
                      )
                      .map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name} · {project.key}
                        </option>
                      ))}
                    {!(projects.data?.data ?? []).some(
                      (project) =>
                        !workflowForm.employee.projects?.some(
                          (item) => item.project.id === project.id,
                        ),
                    ) && (
                      <option value="" disabled>
                        No unassigned projects available
                      </option>
                    )}
                  </select>
                </label>
              )}
              <label className="wide">
                Business justification
                <textarea
                  required
                  minLength={10}
                  maxLength={1000}
                  value={workflowJustification}
                  onChange={(event) => setWorkflowJustification(event.target.value)}
                  placeholder={
                    workflowForm.kind === 'REACTIVATION'
                      ? 'Explain why this employee needs their account restored.'
                      : 'Explain why this employee needs to join the selected project.'
                  }
                />
              </label>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setWorkflowForm(null)}
              >
                Cancel
              </button>
              <button
                className="button primary"
                disabled={
                  workflowRequest.isPending ||
                  (workflowForm.kind === 'PROJECT_ASSIGNMENT' &&
                    (projects.isLoading || !workflowProjectId))
                }
              >
                {workflowRequest.isPending ? 'Submitting…' : 'Send request'}
              </button>
            </div>
          </form>
        </div>
      )}{' '}
      <section className="panel directory-panel">
        <div className="directory-controls">
          <label className="table-search">
            <Search size={15} />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name or email"
            />
          </label>
          <span>{employees.data?.meta.total ?? 0} employees</span>
        </div>
        {employees.isLoading ? (
          <div className="feature-loading">Loading employeesâ€¦</div>
        ) : employees.error ? (
          <div className="feature-error">
            {employees.error instanceof Error
              ? employees.error.message
              : 'Could not load employees'}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>EMPLOYEE</th>
                  <th>DESIGNATION</th>
                  <th>DEPARTMENT</th>
                  <th>STATUS</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(employees.data?.data ?? []).map((e) => (
                  <tr key={e.id}>
                    <td>
                      <div className="person-cell">
                        <div className="avatar">
                          {e.user.name
                            .split(' ')
                            .map((x) => x[0])
                            .slice(0, 2)
                            .join('')}
                        </div>
                        <span>
                          <b>{e.user.name}</b>
                          <small>{e.user.email}</small>
                        </span>
                      </div>
                    </td>
                    <td>{e.designation}</td>
                    <td>{e.department?.name ?? 'â€”'}</td>
                    <td>
                      <span className={`status ${e.status.toLowerCase()}`}>
                        <i />
                        {e.status}
                      </span>
                    </td>
                    <td>
                      <PermissionGuard
                        permission="employees.edit"
                        permissions={session.data?.data.permissions ?? []}
                      >
                        <button
                          className="icon-button"
                          title="Edit employee"
                          onClick={() => edit(e)}
                        >
                          <Pencil size={16} />
                        </button>
                      </PermissionGuard>
                      <PermissionGuard
                        permission="employees.delete"
                        permissions={session.data?.data.permissions ?? []}
                      >
                        <button
                          className="icon-button"
                          title="Deactivate employee"
                          disabled={e.status !== 'ACTIVE' || deactivate.isPending}
                          onClick={() => setPendingDeactivate(e)}
                        >
                          <UserX size={16} />
                        </button>
                      </PermissionGuard>
                      {e.status === 'INACTIVE' && isSuperAdmin && (
                        <button
                          className="icon-button"
                          title="Reactivate employee"
                          disabled={reactivate.isPending}
                          onClick={() => reactivate.mutate(e.id)}
                        >
                          <UserRoundCheck size={16} />
                        </button>
                      )}
                      {e.status === 'INACTIVE' && isManager && canBeRequestTarget(e) && (
                        <button
                          className="icon-button"
                          title="Request reactivation"
                          onClick={() => {
                            setWorkflowProjectId('');
                            setWorkflowJustification('');
                            setWorkflowForm({ kind: 'REACTIVATION', employee: e });
                          }}
                        >
                          <ClipboardList size={16} />
                        </button>
                      )}
                      {e.status === 'ACTIVE' && isHrAdmin && canBeRequestTarget(e) && (
                        <button
                          className="icon-button"
                          title="Request project assignment"
                          onClick={() => {
                            setWorkflowProjectId('');
                            setWorkflowJustification('');
                            setWorkflowForm({ kind: 'PROJECT_ASSIGNMENT', employee: e });
                          }}
                        >
                          <ClipboardList size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!employees.data?.data.length && (
              <div className="feature-empty">No employees match this search.</div>
            )}
          </div>
        )}
        <div className="table-foot">
          <span>
            Page {page} Â· {employees.data?.meta.total ?? 0} records
          </span>
          <div>
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              â†
            </button>
            <button
              disabled={!employees.data || page * 10 >= employees.data.meta.total}
              onClick={() => setPage((p) => p + 1)}
            >
              â†’
            </button>
          </div>
        </div>
      </section>
      {pendingDeactivate && (
        <ConfirmDialog
          title="Deactivate employee?"
          description={`${pendingDeactivate.user.name} will no longer be able to sign in. Their employee record will remain in the directory as inactive.`}
          confirmLabel="Deactivate"
          pending={deactivate.isPending}
          onCancel={() => setPendingDeactivate(null)}
          onConfirm={() =>
            deactivate.mutate(pendingDeactivate.id, { onSuccess: () => setPendingDeactivate(null) })
          }
        />
      )}
    </div>
  );
}
