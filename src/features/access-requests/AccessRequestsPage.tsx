import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Clock3, Plus, ShieldCheck, X } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useSession } from '../../hooks/useSession';
import { PermissionGuard } from '../../components/common/PermissionGuard';

type Envelope<T> = { data: T; meta?: { total: number } };
type Environment = { id: string; name: string };
type Project = {
  id: string;
  name: string;
  key: string;
  environments: { environment: Environment }[];
};
type Request = {
  id: string;
  justification: string;
  status: string;
  createdAt: string;
  requester?: { name: string; email: string };
  project: { name: string; key: string };
  environment?: { name: string; slug: string };
  approvals?: { decision: string; comment?: string; createdAt: string }[];
};
type EmployeeWorkflowRequest = {
  id: string;
  type: string;
  justification: string;
  createdAt: string;
  requester: { name: string; email: string };
  employee: { user: { name: string; email: string } };
  project?: { name: string; key: string } | null;
};
export function AccessRequestsPage({
  notify,
  title = 'Access requests',
}: {
  notify: (message: string) => void;
  title?: string;
}) {
  const qc = useQueryClient();
  const session = useSession();
  const [showForm, setShowForm] = useState(false),
    [projectId, setProjectId] = useState(''),
    [environmentIds, setEnvironmentIds] = useState<string[]>([]),
    [justification, setJustification] = useState('');
  const canSubmit =
    (session.data?.data.permissions ?? []).includes('accessRequests.submit') ||
    (session.data?.data.permissions ?? []).includes('*.*');
  const projects = useQuery({
    queryKey: ['projects', 'requestable'],
    queryFn: () => apiClient.get<Envelope<Project[]>>('/projects?limit=100&requestable=true'),
    enabled: (title === 'Access requests' || title === 'Request access') && canSubmit,
  });
  const requests = useQuery({
    queryKey: ['access-requests'],
    queryFn: () => apiClient.get<Envelope<Request[]>>('/access-requests?limit=100'),
  });
  const isSuperAdmin = (session.data?.data.roles ?? []).includes('Super Admin');
  const employeeWorkflowRequests = useQuery({
    queryKey: ['employee-workflow-requests'],
    queryFn: () =>
      apiClient.get<Envelope<EmployeeWorkflowRequest[]>>(
        '/employee-workflow-requests?status=PENDING',
      ),
    enabled: title === 'Approval center' && isSuperAdmin,
  });
  const mutation = useMutation({
    mutationFn: (body: unknown) =>
      apiClient.post<Envelope<Request[]>>('/access-requests/bulk', body),
    onSuccess: (result) => {
      notify(
        `${result.data.length} environment access request${result.data.length === 1 ? '' : 's'} submitted`,
      );
      setShowForm(false);
      setJustification('');
      setEnvironmentIds([]);
      void qc.invalidateQueries({ queryKey: ['access-requests'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not submit request'),
  });
  const approve = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiClient.post(`/approvals/${id}/decision`, { decision }),
    onSuccess: () => {
      notify('Decision recorded');
      void qc.invalidateQueries({ queryKey: ['access-requests'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not record decision'),
  });
  const decideEmployeeWorkflow = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiClient.post(`/employee-workflow-requests/${id}/decision`, { decision }),
    onSuccess: () => {
      notify('Employee request decision recorded');
      void qc.invalidateQueries({ queryKey: ['employee-workflow-requests'] });
      void qc.invalidateQueries({ queryKey: ['employees'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['resource', 'Notifications'] });
    },
    onError: (e) => notify(e instanceof Error ? e.message : 'Could not decide employee request'),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate({ projectId, environmentIds, justification });
  };
  const busy =
    (canSubmit &&
      (title === 'Access requests' || title === 'Request access') &&
      projects.isLoading) ||
    requests.isLoading;
  const error =
    (canSubmit && (title === 'Access requests' || title === 'Request access') && projects.error) ||
    requests.error;
  const availableEnvironments =
    projects.data?.data
      .find((project) => project.id === projectId)
      ?.environments.map((mapping) => mapping.environment) ?? [];
  return (
    <div className="feature-page">
      <div className="feature-title">
        <div>
          <h2>{title}</h2>
          <p>Request project access and review the decision history.</p>
        </div>
        {(title === 'Access requests' || title === 'Request access') && (
          <PermissionGuard
            permission="accessRequests.submit"
            permissions={session.data?.data.permissions ?? []}
          >
            <button className="button primary" onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} />
              Request access
            </button>
          </PermissionGuard>
        )}
      </div>
      {showForm && (
        <form className="panel request-form" onSubmit={submit}>
          <h3>Request project access</h3>
          <p>A Super Admin reviews access requests for the selected project environments.</p>
          <div className="form-grid">
            <label>
              Project
              <select
                required
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setEnvironmentIds([]);
                }}
              >
                <option value="">Select a project</option>
                {(projects.data?.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.key}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="wide">
              <legend>Environments</legend>
              <small>
                Select one or more mapped environments. Each selection creates a separate approval
                request.
              </small>
              {!projectId ? (
                <small>Choose a project first.</small>
              ) : availableEnvironments.length ? (
                availableEnvironments.map((env) => (
                  <label className="check-option" key={env.id}>
                    <input
                      type="checkbox"
                      checked={environmentIds.includes(env.id)}
                      onChange={(event) =>
                        setEnvironmentIds((current) =>
                          event.target.checked
                            ? [...current, env.id]
                            : current.filter((id) => id !== env.id),
                        )
                      }
                    />
                    {env.name}
                  </label>
                ))
              ) : (
                <small>No environments are mapped to this project.</small>
              )}
            </fieldset>
            <label className="wide">
              Business justification
              <textarea
                required
                minLength={10}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Explain what you need access for…"
              />
            </label>
          </div>
          <div className="form-actions">
            <button type="button" className="button secondary" onClick={() => setShowForm(false)}>
              Cancel
            </button>
            <button
              className="button primary"
              disabled={mutation.isPending || !projectId || environmentIds.length === 0}
            >
              <ShieldCheck size={15} />
              {mutation.isPending ? 'Submitting…' : 'Submit request'}
            </button>
          </div>
        </form>
      )}
      <section className="panel request-history">
        <div className="panel-head">
          <div>
            <h3>Request history</h3>
            <p>Your requests and requests assigned for review</p>
          </div>
          <span className="select-button">
            <Clock3 size={14} />
            {requests.data?.meta?.total ?? requests.data?.data.length ?? 0} total
          </span>
        </div>
        {busy ? (
          <div className="feature-loading">Loading access requests…</div>
        ) : error ? (
          <div className="feature-error">
            {error instanceof Error ? error.message : 'Could not load requests'}
          </div>
        ) : requests.data?.data.length ? (
          <div className="history-list">
            {requests.data.data.map((r) => (
              <article className="history-item" key={r.id}>
                <div className="history-main">
                  <div className="history-id">{r.id.slice(0, 8).toUpperCase()}</div>
                  <div>
                    <b>
                      {r.requester?.name ?? 'You'} · {r.project.name}
                    </b>
                    <p>
                      {r.environment?.name && (
                        <>
                          <strong>Environment: {r.environment.name}</strong> ·{' '}
                        </>
                      )}
                      {r.justification}
                    </p>
                    <small>{new Date(r.createdAt).toLocaleString()}</small>
                  </div>
                </div>
                <div className="history-right">
                  <span className={`status ${r.status.toLowerCase()}`}>
                    <i />
                    {r.status}
                  </span>
                  {r.status === 'PENDING' && isSuperAdmin && (
                    <PermissionGuard
                      permission="accessRequests.approve"
                      permissions={session.data?.data.permissions ?? []}
                    >
                      <div className="history-actions">
                        <button
                          className="button secondary"
                          disabled={approve.isPending}
                          onClick={() => approve.mutate({ id: r.id, decision: 'REJECTED' })}
                        >
                          <X size={14} />
                          Reject
                        </button>
                        <button
                          className="button primary"
                          disabled={approve.isPending}
                          onClick={() => approve.mutate({ id: r.id, decision: 'APPROVED' })}
                        >
                          <Check size={14} />
                          Approve
                        </button>
                      </div>
                    </PermissionGuard>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="feature-empty">
            <ShieldCheck size={23} />
            <b>No requests yet</b>
            <span>Submit a project request to start the approval workflow.</span>
            <button className="text-link" onClick={() => setShowForm(true)}>
              Create a request <ArrowRight size={14} />
            </button>
          </div>
        )}
      </section>
      {title === 'Approval center' && isSuperAdmin && (
        <section className="panel request-history">
          <div className="panel-head">
            <div>
              <h3>Employee workflow requests</h3>
              <p>Reactivation and project assignment requests waiting for your review.</p>
            </div>
            <span className="select-button">
              <Clock3 size={14} />
              {employeeWorkflowRequests.data?.data.length ?? 0} pending
            </span>
          </div>
          {employeeWorkflowRequests.isLoading ? (
            <div className="feature-loading">Loading employee requests...</div>
          ) : employeeWorkflowRequests.error ? (
            <div className="feature-error">
              {employeeWorkflowRequests.error instanceof Error
                ? employeeWorkflowRequests.error.message
                : 'Could not load employee requests'}
            </div>
          ) : employeeWorkflowRequests.data?.data.length ? (
            <div className="history-list">
              {employeeWorkflowRequests.data.data.map((request) => (
                <article className="history-item" key={request.id}>
                  <div className="history-main">
                    <div className="history-id">
                      {request.type === 'REACTIVATION' ? 'REACTIVATE' : 'PROJECT'}
                    </div>
                    <div>
                      <b>
                        {request.type === 'REACTIVATION' ? 'Reactivate' : 'Add to project'} ·{' '}
                        {request.employee.user.name}
                      </b>
                      <p>
                        {request.project
                          ? `${request.project.name} (${request.project.key}) · `
                          : ''}
                        {request.justification}
                      </p>
                      <small>
                        Requested by {request.requester.name} ·{' '}
                        {new Date(request.createdAt).toLocaleString()}
                      </small>
                    </div>
                  </div>
                  <div className="history-right">
                    <div className="history-actions">
                      <button
                        className="button secondary"
                        disabled={decideEmployeeWorkflow.isPending}
                        onClick={() =>
                          decideEmployeeWorkflow.mutate({ id: request.id, decision: 'REJECTED' })
                        }
                      >
                        <X size={14} />
                        Reject
                      </button>
                      <button
                        className="button primary"
                        disabled={decideEmployeeWorkflow.isPending}
                        onClick={() =>
                          decideEmployeeWorkflow.mutate({ id: request.id, decision: 'APPROVED' })
                        }
                      >
                        <Check size={14} />
                        Approve
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="feature-empty">
              <ShieldCheck size={23} />
              <b>No employee requests pending</b>
              <span>New Manager and HR Admin requests will appear here.</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
